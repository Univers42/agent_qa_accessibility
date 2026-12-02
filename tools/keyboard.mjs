// Keyboard-only audit (RGAA 7.3, 10.7, 12.8, 12.9 — WCAG 2.1.1, 2.1.2, 2.4.3, 2.4.7, 1.4.11; 2.4.11 as a warning).
//
//   node tools/a11y/keyboard.mjs --base http://localhost:4400/site/ --pages index,product --out DIR \
//        [--browser chrome|firefox] [--width 1440] [--height 900] [--forced 1] [--still 1]
//
// For each page it presses Tab from the top until focus comes back to where it started, without ever touching
// a mouse, and checks:
//   reach     every visible, enabled, tabbable element is reached by Tab (missing = keyboard users cannot get there)
//   trap      focus never stays on the same element after Tab (RGAA 12.9)
//   visible   the focused element looks different from the unfocused one: two screenshots of the same area,
//             focused then blurred, must differ on enough pixels (RGAA 10.7). The changed pixels must also reach
//             3:1 against what was there before (WCAG 1.4.11 focus indicator, RGAA 3.3 by extension).
//   obscured  the focused element is at least partly visible, not under the fixed header or another overlay
//             (WCAG 2.2 2.4.11, AA in WCAG 2.2; reported as a warning for RGAA 4.1)
//   order     no positive tabindex; tab order follows the DOM (RGAA 12.8). Big visual jumps are listed for review.
//   pointer   elements that look clickable (cursor: pointer) but are not focusable and not inside a focusable
//             element or a label: possible mouse-only controls (RGAA 7.3), listed for review.
// --forced 1 runs the same walk with forced colours (Windows contrast themes): box-shadow focus rings disappear
// there, outlines stay. Results: DIR/keyboard-<browser>-<W>[-forced].json and a table on stdout.
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const req = createRequire(join(here, 'package.json'));
const pw = req('playwright');
const { PNG } = req('pngjs');
// Still mode: the browser asks for reduced motion; sites with their own pause switch read it from localStorage.
// A11Y_STILL_KEY names that key (the ASAP site uses "asap-motion" = off/on). Empty = reduced motion only.
const STILL_KEY = process.env.A11Y_STILL_KEY ?? 'asap-motion';
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const base = arg('base', 'http://localhost:4400/site/'), pages = arg('pages', 'index').split(','), out = arg('out', join(here, 'out'));
const which = arg('browser', 'chrome'), W = +arg('width', 1440), H = +arg('height', 900);
const forced = arg('forced', '0') === '1', still = arg('still', '1') === '1';
mkdirSync(out, { recursive: true });

const lin = c => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
const lum = (r, g, b) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
const ratio = (a, b) => { const x = lum(...a), y = lum(...b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };

const browser = which === 'firefox' ? await pw.firefox.launch()
  : await pw.chromium.launch({ executablePath: process.env.CHROME_PATH || '/bin/google-chrome', args: ['--no-sandbox', '--force-color-profile=srgb'] });
const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1, reducedMotion: still ? 'reduce' : 'no-preference', forcedColors: forced ? 'active' : 'none' });
if (still) await ctx.addInitScript(k => { try { if (k) localStorage.setItem(k, 'off'); } catch (e) {} }, STILL_KEY);
const report = { base, browser: which, width: W, height: H, forced, still, date: new Date().toISOString(), pages: {} };

// Runs in the page: list what Tab should reach, and what looks clickable without being focusable.
function inventory() {
  const SEL = 'a[href], area[href], button, input:not([type="hidden"]), select, textarea, summary, iframe, video[controls], audio[controls], [tabindex], [contenteditable=""], [contenteditable="true"]';
  const shown = el => (el.checkVisibility ? el.checkVisibility({ visibilityProperty: true, contentVisibilityAuto: true }) : !!el.getClientRects().length) && !el.closest('[inert]');
  const name = el => (el.getAttribute('aria-label') || el.getAttribute('title') || el.textContent || el.getAttribute('placeholder') || el.getAttribute('alt') || el.value || '').trim().replace(/\s+/g, ' ').slice(0, 50);
  const path = el => { const s = []; for (let n = el; n && n.nodeType === 1 && s.length < 4; n = n.parentElement) s.unshift(n.tagName.toLowerCase() + (n.id ? '#' + n.id : n.classList.length ? '.' + [...n.classList].slice(0, 2).join('.') : '')); return s.join(' > '); };
  const tabbable = [], skipped = [], positive = [];
  let k = 0;
  document.querySelectorAll(SEL).forEach(el => {
    el.dataset.kb = String(k++);
    const ti = el.getAttribute('tabindex');
    if (ti !== null && +ti > 0) positive.push(path(el));
    if (el.disabled || !shown(el)) return;
    if (el.matches('summary') && el.parentElement && !el.parentElement.matches('details')) return;
    if (el.closest('details:not([open])') && !(el.matches('summary') && el.parentElement.matches('details'))) return;
    if (ti !== null && +ti < 0) { skipped.push({ kb: el.dataset.kb, path: path(el), name: name(el) }); return; }
    if (el.matches('[tabindex]') && !el.matches('a[href],button,input,select,textarea,summary,iframe,video,audio') && ti === null) return;
    tabbable.push({ kb: el.dataset.kb, path: path(el), name: name(el) });
  });
  const focusable = el => el.closest(SEL.replace('[tabindex]', '[tabindex]:not([tabindex="-1"])') + ', label');
  const pointer = [];
  document.querySelectorAll('body *').forEach(el => {
    if (pointer.length > 40) return;
    const cs = getComputedStyle(el);
    if (cs.cursor !== 'pointer' || !shown(el) || focusable(el)) return;
    if (el.parentElement && getComputedStyle(el.parentElement).cursor === 'pointer' && !focusable(el.parentElement)) return;   // report the outermost one
    if (el.closest('[aria-hidden="true"]') && !el.querySelector('a,button,input')) { /* decorative, but clickable: still report */ }
    pointer.push({ path: path(el), name: name(el) });
  });
  return { tabbable, skipped, positive, pointer };
}

function focusInfo() {
  const el = document.activeElement;
  if (!el || el === document.body || el === document.documentElement) return { body: true };
  if (!el.dataset.kb) el.dataset.kb = 'x' + Math.random().toString(36).slice(2, 7);
  const r = el.getBoundingClientRect(), vw = innerWidth, vh = innerHeight;
  const cx = Math.min(vw - 1, Math.max(0, r.left + r.width / 2)), cy = Math.min(vh - 1, Math.max(0, r.top + r.height / 2));
  const top = document.elementFromPoint(cx, cy);
  let covered = !!top && top !== el && !el.contains(top) && !top.contains(el);
  let coverPath = covered ? (top.closest('header,nav,dialog,[class*="nav"],[class*="agent"]') || top).className.toString().slice(0, 40) : '';
  // Overlays that let the pointer through (pointer-events: none) are invisible to elementFromPoint but still hide
  // what is under them: a fixed illustration, a speech bubble. Covered = at least half of the focused box under one.
  if (!covered) for (const n of document.querySelectorAll('body *')) {
    if (n === el || n.contains(el) || el.contains(n)) continue;
    const c = getComputedStyle(n);
    if (c.pointerEvents !== 'none' || (c.position !== 'fixed' && c.position !== 'sticky') || c.visibility !== 'visible' || c.display === 'none' || +c.opacity < 0.05) continue;
    const o = n.getBoundingClientRect(); if (o.width * o.height > vw * vh * 0.5) continue;
    const ix = Math.max(0, Math.min(r.right, o.right) - Math.max(r.left, o.left)), iy = Math.max(0, Math.min(r.bottom, o.bottom) - Math.max(r.top, o.top));
    if (ix * iy >= 0.5 * r.width * r.height) { covered = true; coverPath = String(n.className).slice(0, 40); break; }
  }
  const inView = r.bottom > 0 && r.right > 0 && r.top < vh && r.left < vw;
  const path = []; for (let n = el; n && n.nodeType === 1 && path.length < 4; n = n.parentElement) path.unshift(n.tagName.toLowerCase() + (n.id ? '#' + n.id : n.classList.length ? '.' + [...n.classList].slice(0, 2).join('.') : ''));
  let fv = false; try { fv = el.matches(':focus-visible'); } catch (e) {}
  return { kb: el.dataset.kb, path: path.join(' > '), name: (el.getAttribute('aria-label') || el.textContent || el.getAttribute('placeholder') || '').trim().replace(/\s+/g, ' ').slice(0, 50),
    rect: [r.left, r.top, r.width, r.height].map(Math.round), inView, covered, coverPath, focusVisible: fv, top: Math.round(r.top + scrollY) };
}

// Wait until the page stops scrolling (smooth scroll after a long focus jump), at most 2 s.
async function settle(page) {
  let last = -1;
  for (let i = 0; i < 40; i++) {
    const y = await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => r(scrollY + ',' + scrollX)))));
    if (y === last) return;
    last = y;
  }
}
const clipOf = ([x, y, w, h]) => {
  const pad = 8, x0 = Math.max(0, Math.floor(x - pad)), y0 = Math.max(0, Math.floor(y - pad));
  const x1 = Math.min(W, Math.ceil(x + w + pad)), y1 = Math.min(H, Math.ceil(y + h + pad));
  return x1 - x0 > 2 && y1 - y0 > 2 ? { x: x0, y: y0, width: x1 - x0, height: y1 - y0 } : null;
};
function diff(a, b) {
  let n = 0; const rs = [];
  for (let i = 0; i < a.data.length; i += 4) {
    const d = Math.max(Math.abs(a.data[i] - b.data[i]), Math.abs(a.data[i + 1] - b.data[i + 1]), Math.abs(a.data[i + 2] - b.data[i + 2]));
    if (d > 40) { n++; if (rs.length < 4000) rs.push(ratio([a.data[i], a.data[i + 1], a.data[i + 2]], [b.data[i], b.data[i + 1], b.data[i + 2]])); }
  }
  rs.sort((x, y) => y - x);
  // Contrast of the indicator: the median of the 25 % most-changed pixels (the ring itself, not its anti-aliased edge).
  const top = rs.slice(0, Math.max(1, Math.floor(rs.length / 4)));
  return { changed: n, contrast: top.length ? +top[Math.floor(top.length / 2)].toFixed(2) : 1 };
}

for (const p of pages) {
  const page = await ctx.newPage();
  const errors = []; page.on('pageerror', e => errors.push(String(e)));
  await page.goto(base + (p === 'index' ? 'index.html' : p + '.html'), { waitUntil: 'load' });
  await page.waitForTimeout(1200);
  const inv = await page.evaluate(inventory);
  const seq = [], problems = { trap: [], noVisibleFocus: [], lowContrastFocus: [], obscured: [], offscreen: [] };
  let first = null, same = 0, prev = null, bodyHits = 0;
  const max = inv.tabbable.length * 2 + 60;
  for (let i = 0; i < max; i++) {
    await page.keyboard.press('Tab');
    await settle(page);
    const f = await page.evaluate(focusInfo);
    if (f.body) { if (++bodyHits > 2) break; continue; }
    if (f.kb === first) break;
    if (first === null) first = f.kb;
    if (prev === f.kb) { if (++same >= 2) { problems.trap.push(f); break; } continue; }
    same = 0; prev = f.kb;
    seq.push(f);
    if (!f.inView) { problems.offscreen.push(f); continue; }
    if (f.covered) problems.obscured.push(f);
    // The ring may be drawn on the element or on a close wrapper (:focus-within on a search box or a pill form).
    // Areas tried: the element, then up to two ancestors no larger than 6 times the element and 40 % of the screen.
    const areas = [f.rect, ...await page.evaluate(([w, h]) => { const el = document.activeElement, r0 = el.getBoundingClientRect(), out = [];
      for (let n = el.parentElement, k = 0; n && k < 2; n = n.parentElement, k++) { const r = n.getBoundingClientRect(); if (r.width * r.height <= Math.max(6 * r0.width * r0.height, 1) && r.width * r.height < w * h * 0.4) out.push([r.left, r.top, r.width, r.height]); }
      return out; }, [W, H])].map(clipOf).filter(Boolean);
    if (!areas.length) continue;
    const shots = []; for (const clip of areas) shots.push(PNG.sync.read(await page.screenshot({ clip, animations: 'disabled', caret: 'hide' })));
    await page.evaluate(() => { window.__kbEl = document.activeElement; document.activeElement.blur(); });
    await page.waitForTimeout(30);
    const d = { changed: 0, contrast: 1 };
    for (let k = 0; k < areas.length; k++) {
      const x = diff(shots[k], PNG.sync.read(await page.screenshot({ clip: areas[k], animations: 'disabled', caret: 'hide' })));
      if (x.changed > d.changed) Object.assign(d, x);
    }
    // Back to the same element, as a keyboard user would be. focusVisible keeps the keyboard ring on.
    await page.evaluate(() => { try { window.__kbEl.focus({ focusVisible: true, preventScroll: true }); } catch (e) { window.__kbEl.focus({ preventScroll: true }); } });
    const need = Math.max(12, Math.round((Math.min(f.rect[2], W) + Math.min(f.rect[3], H)) * 0.5));
    f.changed = d.changed; f.focusContrast = d.contrast;
    if (d.changed < need) problems.noVisibleFocus.push(f);
    else if (d.contrast < 3) problems.lowContrastFocus.push(f);
  }
  const reached = new Set(seq.map(f => f.kb));
  const missing = inv.tabbable.filter(t => !reached.has(t.kb));
  // Order: in DOM order (data-kb numbering) unless positive tabindex; list jumps upwards of more than a screen.
  const jumps = []; for (let i = 1; i < seq.length; i++) if (seq[i].top < seq[i - 1].top - H) jumps.push(`${seq[i - 1].name || seq[i - 1].path} -> ${seq[i].name || seq[i].path}`);
  report.pages[p] = { tabbable: inv.tabbable.length, reached: seq.length, missing, trap: problems.trap, noVisibleFocus: problems.noVisibleFocus, lowContrastFocus: problems.lowContrastFocus,
    obscured: problems.obscured, offscreen: problems.offscreen, positiveTabindex: inv.positive, upwardJumps: jumps, rovingOrSkipped: inv.skipped, pointerOnly: inv.pointer, errors, sequence: seq.map(f => `${f.kb} ${f.name || f.path}`) };
  await page.close();
}
await browser.close();
const tag = `${which}-${W}${forced ? '-forced' : ''}`;
writeFileSync(join(out, `keyboard-${tag}.json`), JSON.stringify(report, null, 1));
console.log(`keyboard ${which} ${W}x${H}${forced ? ' forced-colors' : ''}${still ? ' still' : ''}`);
console.log('page            tabbable reached missing trap no-focus low-focus obscured offscreen +tabindex pointer-only');
for (const [p, r] of Object.entries(report.pages)) console.log(p.padEnd(16) + [r.tabbable, r.reached, r.missing.length, r.trap.length, r.noVisibleFocus.length, r.lowContrastFocus.length, r.obscured.length, r.offscreen.length, r.positiveTabindex.length, r.pointerOnly.length].map((v, i) => String(v).padEnd([9, 8, 8, 5, 9, 10, 9, 10, 10, 4][i])).join(''));
