// Pixel contrast audit (RGAA 3.2 / WCAG 1.4.3) for text over anything: gradients, images, glass, video posters.
//
//   node tools/a11y/contrast.mjs --base http://localhost:4400/site/ --pages index,product --out DIR [--width 1440] [--height 900] [--still 1] [--settle ms] [--states 1] [--keys Control+k]
//
// Rule engines skip text they cannot resolve (axe marks it "incomplete"). This script measures what is drawn:
// for each screen of the page it takes two screenshots, one normal and one with every glyph made transparent.
// The pixels that change are the glyphs; the same pixels in the second shot are the real background behind them.
// For a solid text colour, the contrast is computed between that colour (with every ancestor's opacity applied)
// and each background pixel under the glyphs; the 10th percentile is kept, so text partly over a bright area fails.
// Gradient-filled text and placeholders use the drawn pixels themselves. Thresholds: 4.5:1, or 3:1 from 24 px (18.5 px bold).
// Text inside aria-hidden illustrations and in logos is listed separately (RGAA 3.2 particular cases).
//
// A page at rest is not the whole page. With --states 1 the script also measures every state a visitor can open:
// all <details> opened (scroll pass), then, one at a time from a fresh load, every visible menu button
// (aria-expanded="false"), unselected tab, dialog opener, video link, and each shortcut given with --keys.
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const req = createRequire(join(here, 'package.json'));
const { PNG } = req('pngjs');
const pw = req('playwright');
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const base = arg('base', 'http://localhost:4400/site/'), pages = arg('pages', 'index').split(','), out = arg('out', join(here, 'out'));
const W = +arg('width', 1440), H = +arg('height', 900), still = arg('still', '1') === '1', states = arg('states', '0') === '1';
const keys = arg('keys', 'Control+k').split(',').filter(Boolean);
// Still mode: the browser asks for reduced motion; sites with their own pause switch read it from localStorage.
// A11Y_STILL_KEY names that key (the ASAP site uses "asap-motion" = off/on). Empty = reduced motion only.
const stillKey = process.env.A11Y_STILL_KEY ?? 'asap-motion';
// Wait after each scroll before measuring. With motion allowed, scroll-reveal fades take ~1 s: measure the resting state.
const settle = +arg('settle', still ? 150 : 1800);
// What a visitor can open. Elements inside a closed menu are reached through the state that opens it.
// Submit buttons are pressed twice: with the fields empty (error messages) and filled (confirmation).
const TRIGGERS = 'button[aria-expanded="false"], [role="tab"][aria-selected="false"], [aria-haspopup="dialog"], [aria-haspopup="true"], [aria-haspopup="menu"], a.vid, form button[type="submit"], form input[type="submit"]';
mkdirSync(out, { recursive: true });

const lin = c => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
const lum = (r, g, b) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
const ratio = (a, b) => { const x = lum(...a), y = lum(...b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
const pct = (arr, p) => { const s = [...arr].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.max(0, Math.floor(p * (s.length - 1))))]; };

const browser = await pw.chromium.launch({ executablePath: process.env.CHROME_PATH || '/bin/google-chrome', args: ['--no-sandbox', '--force-color-profile=srgb', '--disable-lcd-text'] });
const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1, reducedMotion: still ? 'reduce' : 'no-preference' });
if (still) await ctx.addInitScript(k => { try { if (k) localStorage.setItem(k, 'off'); } catch (e) {} }, stillKey);
const report = { base, width: W, height: H, still, states, date: new Date().toISOString(), pages: {} };

// Measure every text drawn on the current screen; keep the worst reading per element in `seen`.
async function measure(page, seen, where) {
  // A playing video or a running entrance animation changes pixels between the two shots: pause media and let
  // finite animations end first (an opened player dialog was read at 1:1 when its title box sat over moving frames).
  await page.evaluate(() => { document.querySelectorAll('video, audio').forEach(m => m.pause());
    return Promise.race([Promise.all(document.getAnimations().filter(a => a.effect?.getComputedTiming().iterations !== Infinity).map(a => a.finished.catch(() => {}))), new Promise(r => setTimeout(r, 2000))]); });
  const cands = await page.evaluate(() => {
    const res = [], vw = innerWidth, vh = innerHeight;
    const path = el => { const s = []; for (let n = el; n && n.nodeType === 1 && s.length < 4; n = n.parentElement) s.unshift(n.tagName.toLowerCase() + (n.id ? '#' + n.id : n.classList.length ? '.' + [...n.classList].slice(0, 2).join('.') : '')); return s.join(' > '); };
    const parse = c => { const m = c.match(/rgba?\(([^)]+)\)/); if (!m) return null; const v = m[1].split(/[ ,/]+/).filter(Boolean).map(Number); return [v[0], v[1], v[2], v.length > 3 ? v[3] : 1]; };
    // Fixed overlays that ignore the pointer (a docked illustration, for one) still hide what scrolls under them.
    // Text under them is obscured for the moment, not low-contrast: it is skipped here and measured on another screen.
    const covers = [...document.querySelectorAll('body *')].filter(n => { const c = getComputedStyle(n); return c.position === 'fixed' && c.pointerEvents === 'none' && c.visibility === 'visible' && c.display !== 'none' && +c.opacity > 0.05; })
      .map(n => n.getBoundingClientRect()).filter(r => r.width > 8 && r.height > 8 && r.width * r.height < vw * vh * 0.5);
    const under = (x0, y0, x1, y1) => covers.some(r => x0 < r.right && x1 > r.left && y0 < r.bottom && y1 > r.top);
    // A text box covered by something else (a fixed header, a dialog) is measured where it is visible, not under the cover.
    const mine = (el, x, y) => { const top = document.elementFromPoint(x, y); return !!top && (top === el || el.contains(top) || top.contains(el)); };
    const hiddenText = el => { if (getComputedStyle(el).visibility !== 'visible' || el.closest('[hidden],dialog:not([open])')) return true;
      for (let n = el; n; n = n.parentElement) { const c = getComputedStyle(n); if (c.clipPath === 'inset(50%)' || c.clip === 'rect(0px, 0px, 0px, 0px)' || (c.position === 'absolute' && n.offsetWidth <= 1 && n.offsetHeight <= 1)) return true; } return false; };
    const opacity = el => { let op = 1; for (let n = el; n; n = n.parentElement) op *= +getComputedStyle(n).opacity; return op; };
    const keep = (el, x0, y0, x1, y1) => x1 - x0 > 2 && y1 - y0 > 2 && !under(x0, y0, x1, y1) && mine(el, (x0 + x1) / 2, (y0 + y1) / 2) && mine(el, x0 + 2, (y0 + y1) / 2) && mine(el, x1 - 2, (y0 + y1) / 2);
    const clipBox = b => [Math.max(0, Math.floor(b.left)), Math.max(0, Math.floor(b.top)), Math.min(vw, Math.ceil(b.right)), Math.min(vh, Math.ceil(b.bottom))];
    const flags = el => ({ hidden: !!el.closest('[aria-hidden="true"]'), logo: !!el.closest('.logo,.brand,[class*="wordmark"]'), disabled: !!el.closest('[disabled],[aria-disabled="true"]') });

    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    const byEl = new Map();
    for (let t = walker.nextNode(); t; t = walker.nextNode()) {
      if (!t.textContent.trim()) continue;
      const el = t.parentElement; if (!el || el.closest('script,style,noscript,template,svg')) continue;
      if (!byEl.has(el)) byEl.set(el, []); byEl.get(el).push(t);
    }
    byEl.forEach((nodes, el) => {
      if (hiddenText(el)) return;
      const cs = getComputedStyle(el), op = opacity(el);
      if (op < 0.05) return;
      const rects = [];
      nodes.forEach(t => { const r = document.createRange(); r.selectNodeContents(t); [...r.getClientRects()].forEach(b => { const box = clipBox(b); if (keep(el, ...box)) rects.push(box); }); });
      if (!rects.length) return;
      const fill = parse(cs.webkitTextFillColor || cs.color), col = parse(cs.color);
      const gradient = (cs.backgroundClip === 'text' || cs.webkitBackgroundClip === 'text') || (fill && fill[3] === 0);
      res.push({ sel: path(el), text: el.textContent.trim().replace(/\s+/g, ' ').slice(0, 60), rects, color: gradient ? null : (fill && fill[3] > 0 ? fill : col), op, size: parseFloat(cs.fontSize), weight: +cs.fontWeight || 400, ...flags(el) });
    });
    // Text in form fields is not in text nodes: typed values and placeholders (a placeholder is text too, WCAG 1.4.3).
    document.querySelectorAll('input:not([type=hidden],[type=checkbox],[type=radio],[type=range],[type=color],[type=file]), textarea').forEach(el => {
      const ph = !el.value && el.placeholder; if (!el.value && !ph) return;
      if (hiddenText(el)) return;
      const cs = getComputedStyle(el), op = opacity(el); if (op < 0.05) return;
      const b = el.getBoundingClientRect(), px = k => parseFloat(cs[k]) || 0;
      const box = clipBox({ left: b.left + px('borderLeftWidth') + px('paddingLeft'), right: b.right - px('borderRightWidth') - px('paddingRight'), top: b.top + px('borderTopWidth') + px('paddingTop'), bottom: b.bottom - px('borderBottomWidth') - px('paddingBottom') });
      if (!keep(el, ...box)) return;
      res.push({ sel: path(el) + (ph ? '::placeholder' : ''), text: (ph || el.value).slice(0, 60), rects: [box], color: ph ? null : parse(cs.color), op, size: parseFloat(cs.fontSize), weight: +cs.fontWeight || 400, ...flags(el) });
    });
    return res;
  });
  const shotA = PNG.sync.read(await page.screenshot({ type: 'png', animations: 'disabled', caret: 'hide' }));
  await page.addStyleTag({ content: '*,*::before,*::after,*::placeholder{color:transparent!important;-webkit-text-fill-color:transparent!important;text-shadow:none!important;transition:none!important;caret-color:transparent!important;text-decoration-color:transparent!important}' }).then(h => page.evaluate(n => n.setAttribute('data-a11y-hide', ''), h));
  await page.waitForTimeout(60);
  const shotB = PNG.sync.read(await page.screenshot({ type: 'png', animations: 'disabled', caret: 'hide' }));
  await page.evaluate(() => document.querySelectorAll('style[data-a11y-hide]').forEach(n => n.remove()));
  for (const c of cands) {
    const solid = [], drawn = [];
    for (const [x0, y0, x1, y1] of c.rects) for (let yy = y0; yy < y1; yy++) for (let xx = x0; xx < x1; xx++) {
      const i = (yy * shotA.width + xx) * 4, a = shotA.data, b = shotB.data;
      const d = Math.max(Math.abs(a[i] - b[i]), Math.abs(a[i + 1] - b[i + 1]), Math.abs(a[i + 2] - b[i + 2]));
      if (d < 24) continue;
      const bg = [b[i], b[i + 1], b[i + 2]];
      drawn.push(ratio([a[i], a[i + 1], a[i + 2]], bg));
      if (c.color) { const al = c.color[3] * c.op; solid.push(ratio([0, 1, 2].map(k => c.color[k] * al + bg[k] * (1 - al)), bg)); }
    }
    if (drawn.length < 4) continue;
    const large = c.size >= 24 || (c.weight >= 700 && c.size >= 18.5);
    const need = large ? 3 : 4.5;
    const got = c.color ? pct(solid, 0.1) : pct(drawn, 0.95);
    const key = c.sel + '|' + c.text;
    const prev = seen.get(key);
    if (!prev || got < prev.ratio) seen.set(key, { sel: c.sel, text: c.text, ratio: +got.toFixed(2), need, size: c.size, weight: c.weight, method: c.color ? 'colour over measured background' : 'drawn pixels', where, hidden: c.hidden, logo: c.logo, disabled: c.disabled });
  }
}

const url = p => base + (p === 'index' ? 'index.html' : p + '.html');
const open = async (page, p) => { await page.goto(url(p), { waitUntil: 'load' }); await page.waitForTimeout(states ? 900 : 1500); };

for (const p of pages) {
  const page = await ctx.newPage();
  await open(page, p);
  const seen = new Map();
  // Scroll pass: the page at rest, or with every disclosure opened when states are measured.
  if (states) await page.evaluate(() => document.querySelectorAll('details').forEach(d => { d.open = true; }));
  const total = await page.evaluate(() => document.documentElement.scrollHeight);
  for (let y = 0; y < total; y += Math.round(H * 0.85)) {
    await page.evaluate(y => scrollTo({ top: y, behavior: 'instant' }), y);
    await page.waitForTimeout(settle);
    await measure(page, seen, states ? 'details open, y=' + y : y);
  }
  const opened = [];
  if (states) {
    // Each trigger from a fresh load, so one state never hides or shifts another.
    const list = await page.evaluate(sel => [...document.querySelectorAll(sel)].map((el, i) => ({ i, shown: !!el.getClientRects().length && getComputedStyle(el).visibility === 'visible' && !el.closest('[hidden],[inert]'),
      name: (el.getAttribute('aria-label') || el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 40), submit: !!el.form && el.type === 'submit' })).filter(t => t.shown), TRIGGERS);
    for (const t of list) for (const fill of t.submit ? [false, true] : [false]) {
      await open(page, p);
      // Hold the element itself: the selector names the closed state, and hovering may already open it.
      const el = await page.locator(TRIGGERS).nth(t.i).elementHandle();
      try {
        await el.scrollIntoViewIfNeeded({ timeout: 2000 });
        if (fill) await el.evaluate(b => b.form.querySelectorAll('input:not([type=hidden],[type=submit],[type=checkbox],[type=radio])').forEach(i => { i.value = i.type === 'email' ? 'name@example.com' : i.type === 'tel' ? '0102030405' : i.type === 'number' ? '1' : 'Test'; }));
        // A pointer click first; a trigger shown only on hover or focus (a menu chevron) is opened from the keyboard.
        try { await el.click({ timeout: 2000 }); } catch (e) { await el.focus(); await page.keyboard.press('Enter'); }
        if (await el.getAttribute('aria-expanded') === 'false') await el.evaluate(b => b.click());
        if (await el.getAttribute('aria-expanded') === 'false') throw new Error('still closed');
      } catch (e) { opened.push({ state: t.name, error: 'could not activate' }); continue; }
      await page.waitForTimeout(500);
      const label = (t.submit ? (fill ? 'submitted filled: ' : 'submitted empty: ') : 'opened: ') + t.name;
      await measure(page, seen, label);
      opened.push({ state: label });
    }
    for (const k of keys) {
      await open(page, p);
      await page.keyboard.press(k); await page.waitForTimeout(500);
      await measure(page, seen, 'key: ' + k);
      opened.push({ state: 'key ' + k });
    }
  }
  const all = [...seen.values()];
  const fails = all.filter(r => r.ratio < r.need);
  report.pages[p] = { measured: all.length, states: opened, fails: fails.filter(r => !r.hidden && !r.logo && !r.disabled), exempt: fails.filter(r => r.hidden || r.logo || r.disabled), lowest: all.filter(r => !r.hidden && !r.logo).sort((a, b) => a.ratio / a.need - b.ratio / b.need).slice(0, 8) };
  await page.close();
}
await browser.close();
writeFileSync(join(out, `contrast-${W}${states ? '-states' : ''}.json`), JSON.stringify(report, null, 1));
console.log(`contrast ${W}x${H}${still ? ' (still mode)' : ''}${states ? ' with opened states' : ''}\npage            measured  states  fail  exempt(illustration/logo)`);
for (const [p, r] of Object.entries(report.pages)) console.log(p.padEnd(16) + String(r.measured).padEnd(10) + String(r.states.length).padEnd(8) + String(r.fails.length).padEnd(6) + r.exempt.length);
for (const [p, r] of Object.entries(report.pages)) r.fails.forEach(f => console.log(`  ${p}: ${f.ratio}:1 < ${f.need} · ${f.sel} · "${f.text}" · ${f.where}`));
