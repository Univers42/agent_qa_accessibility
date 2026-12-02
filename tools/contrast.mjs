// Pixel contrast audit (RGAA 3.2 / WCAG 1.4.3) for text over anything: gradients, images, glass, video posters.
//
//   node tools/a11y/contrast.mjs --base http://localhost:4400/site/ --pages index,product --out DIR [--width 1440] [--height 900] [--still 1]
//
// Rule engines skip text they cannot resolve (axe marks it "incomplete"). This script measures what is drawn:
// for each screen of the page it takes two screenshots, one normal and one with every glyph made transparent.
// The pixels that change are the glyphs; the same pixels in the second shot are the real background behind them.
// For a solid text colour, the contrast is computed between that colour (with every ancestor's opacity applied)
// and each background pixel under the glyphs; the 10th percentile is kept, so text partly over a bright area fails.
// Gradient-filled text uses the drawn pixels themselves. Thresholds: 4.5:1, or 3:1 from 24 px (18.5 px bold).
// Text inside aria-hidden illustrations and in logos is listed separately (RGAA 3.2 particular cases).
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const req = createRequire(join(here, 'package.json'));
const { PNG } = req('pngjs');
const pw = req('playwright');
// Still mode: the browser asks for reduced motion; sites with their own pause switch read it from localStorage.
// A11Y_STILL_KEY names that key (the ASAP site uses "asap-motion" = off/on). Empty = reduced motion only.
const STILL_KEY = process.env.A11Y_STILL_KEY ?? 'asap-motion';
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const base = arg('base', 'http://localhost:4400/site/'), pages = arg('pages', 'index').split(','), out = arg('out', join(here, 'out'));
const W = +arg('width', 1440), H = +arg('height', 900), still = arg('still', '1') === '1';
mkdirSync(out, { recursive: true });

const lin = c => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
const lum = (r, g, b) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
const ratio = (a, b) => { const x = lum(...a), y = lum(...b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
const pct = (arr, p) => { const s = [...arr].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.max(0, Math.floor(p * (s.length - 1))))]; };

const browser = await pw.chromium.launch({ executablePath: process.env.CHROME_PATH || '/bin/google-chrome', args: ['--no-sandbox', '--force-color-profile=srgb', '--disable-lcd-text'] });
const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1, reducedMotion: still ? 'reduce' : 'no-preference' });
if (still) await ctx.addInitScript(k => { try { if (k) localStorage.setItem(k, 'off'); } catch (e) {} }, STILL_KEY);
const report = { base, width: W, height: H, still, date: new Date().toISOString(), pages: {} };

for (const p of pages) {
  const page = await ctx.newPage();
  await page.goto(base + (p === 'index' ? 'index.html' : p + '.html'), { waitUntil: 'load' });
  await page.waitForTimeout(1500);
  const total = await page.evaluate(() => document.documentElement.scrollHeight);
  const seen = new Map();
  for (let y = 0; y < total; y += Math.round(H * 0.85)) {
    await page.evaluate(y => scrollTo({ top: y, behavior: 'instant' }), y);
    await page.waitForTimeout(150);
    const cands = await page.evaluate(() => {
      const res = [], vw = innerWidth, vh = innerHeight;
      const path = el => { const s = []; for (let n = el; n && n.nodeType === 1 && s.length < 4; n = n.parentElement) s.unshift(n.tagName.toLowerCase() + (n.id ? '#' + n.id : n.classList.length ? '.' + [...n.classList].slice(0, 2).join('.') : '')); return s.join(' > '); };
      const parse = c => { const m = c.match(/rgba?\(([^)]+)\)/); if (!m) return null; const v = m[1].split(/[ ,/]+/).filter(Boolean).map(Number); return [v[0], v[1], v[2], v.length > 3 ? v[3] : 1]; };
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      const byEl = new Map();
      // Fixed overlays that ignore the pointer (a docked illustration, for one) still hide what scrolls under them.
      // Text under them is obscured for the moment, not low-contrast: it is skipped here and measured on another screen.
      const covers = [...document.querySelectorAll('body *')].filter(n => { const c = getComputedStyle(n); return c.position === 'fixed' && c.pointerEvents === 'none' && c.visibility === 'visible' && c.display !== 'none' && +c.opacity > 0.05; })
        .map(n => n.getBoundingClientRect()).filter(r => r.width > 8 && r.height > 8 && r.width * r.height < vw * vh * 0.5);
      const under = (x0, y0, x1, y1) => covers.some(r => x0 < r.right && x1 > r.left && y0 < r.bottom && y1 > r.top);
      for (let t = walker.nextNode(); t; t = walker.nextNode()) {
        if (!t.textContent.trim()) continue;
        const el = t.parentElement; if (!el || el.closest('script,style,noscript,template,svg')) continue;
        if (!byEl.has(el)) byEl.set(el, []); byEl.get(el).push(t);
      }
      byEl.forEach((nodes, el) => {
        const cs = getComputedStyle(el);
        if (cs.visibility !== 'visible' || el.closest('[hidden],dialog:not([open])')) return;
        for (let n = el; n; n = n.parentElement) { const c = getComputedStyle(n); if (c.clipPath === 'inset(50%)' || c.clip === 'rect(0px, 0px, 0px, 0px)' || (c.position === 'absolute' && n.offsetWidth <= 1 && n.offsetHeight <= 1)) return; }   // visually hidden text
        let op = 1; for (let n = el; n; n = n.parentElement) op *= +getComputedStyle(n).opacity;
        if (op < 0.05) return;
        const rects = [];
        // A text box covered by something else (a fixed header, a dialog) is measured where it is visible, not under the cover.
        const mine = (x, y) => { const top = document.elementFromPoint(x, y); return !!top && (top === el || el.contains(top) || top.contains(el)); };
        nodes.forEach(t => { const r = document.createRange(); r.selectNodeContents(t); [...r.getClientRects()].forEach(b => { const x0 = Math.max(0, Math.floor(b.left)), y0 = Math.max(0, Math.floor(b.top)), x1 = Math.min(vw, Math.ceil(b.right)), y1 = Math.min(vh, Math.ceil(b.bottom)); if (x1 - x0 > 2 && y1 - y0 > 2 && !under(x0, y0, x1, y1) && mine((x0 + x1) / 2, (y0 + y1) / 2) && mine(x0 + 2, (y0 + y1) / 2) && mine(x1 - 2, (y0 + y1) / 2)) rects.push([x0, y0, x1, y1]); }); });
        if (!rects.length) return;
        const fill = parse(cs.webkitTextFillColor || cs.color), col = parse(cs.color);
        const gradient = (cs.backgroundClip === 'text' || cs.webkitBackgroundClip === 'text') || (fill && fill[3] === 0);
        res.push({ sel: path(el), text: el.textContent.trim().replace(/\s+/g, ' ').slice(0, 60), rects, color: gradient ? null : (fill && fill[3] > 0 ? fill : col), op, size: parseFloat(cs.fontSize), weight: +cs.fontWeight || 400,
          hidden: !!el.closest('[aria-hidden="true"]'), logo: !!el.closest('.logo,.brand,[class*="wordmark"]'), disabled: !!el.closest('[disabled],[aria-disabled="true"]') });
      });
      return res;
    });
    const shotA = PNG.sync.read(await page.screenshot({ type: 'png', animations: 'disabled', caret: 'hide' }));
    await page.addStyleTag({ content: '*,*::before,*::after{color:transparent!important;-webkit-text-fill-color:transparent!important;text-shadow:none!important;transition:none!important;caret-color:transparent!important;text-decoration-color:transparent!important}' }).then(h => page.evaluate(n => n.setAttribute('data-a11y-hide', ''), h));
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
      if (!prev || got < prev.ratio) seen.set(key, { sel: c.sel, text: c.text, ratio: +got.toFixed(2), need, size: c.size, weight: c.weight, method: c.color ? 'colour over measured background' : 'drawn pixels', y, hidden: c.hidden, logo: c.logo, disabled: c.disabled });
    }
  }
  const all = [...seen.values()];
  const fails = all.filter(r => r.ratio < r.need);
  report.pages[p] = { measured: all.length, fails: fails.filter(r => !r.hidden && !r.logo && !r.disabled), exempt: fails.filter(r => r.hidden || r.logo || r.disabled), lowest: all.filter(r => !r.hidden && !r.logo).sort((a, b) => a.ratio / a.need - b.ratio / b.need).slice(0, 8) };
  await page.close();
}
await browser.close();
writeFileSync(join(out, `contrast-${W}.json`), JSON.stringify(report, null, 1));
console.log(`contrast ${W}x${H}${still ? ' (still mode)' : ''}\npage            measured  fail  exempt(illustration/logo)`);
for (const [p, r] of Object.entries(report.pages)) console.log(p.padEnd(16) + String(r.measured).padEnd(10) + String(r.fails.length).padEnd(6) + r.exempt.length);
