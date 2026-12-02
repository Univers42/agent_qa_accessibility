// Non-text contrast audit (RGAA 3.3 / WCAG 1.4.11): what identifies a control must reach 3:1 against what is next to it.
//
//   node tools/a11y/nontext.mjs --base http://localhost:4400/site/ --pages index,product --out DIR [--width 1440] [--height 900]
//
// Rule engines do not check this at all. Two measurements, on rendered pixels, screen by screen:
//  - icon-only controls (a button or link whose only visible content is an SVG): one screenshot as is, one with every
//    SVG hidden; the pixels that change are the icon, the second shot gives the ground behind it. The 95th percentile
//    of icon/ground ratios is kept (strokes are anti-aliased: the core of the stroke is what the eye reads).
//    Informative SVGs (role="img" with a name) are measured the same way.
//  - form fields: the box that draws the field (the field itself or, when it is transparent, the nearest ancestor
//    with a border or a fill) is sampled just outside, on its border and just inside. The field is identifiable when
//    its border or its fill reaches 3:1 against the outside.
// A control with visible text next to its icon is identified by the text (RGAA 3.2), so it is not listed here.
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
const W = +arg('width', 1440), H = +arg('height', 900);
// Still mode: the browser asks for reduced motion; sites with their own pause switch read it from localStorage.
// A11Y_STILL_KEY names that key (the ASAP site uses "asap-motion" = off/on). Empty = reduced motion only.
const stillKey = process.env.A11Y_STILL_KEY ?? 'asap-motion';
mkdirSync(out, { recursive: true });

const lin = c => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
const lum = (r, g, b) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
const ratio = (a, b) => { const x = lum(...a), y = lum(...b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
const pct = (arr, p) => { const s = [...arr].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.max(0, Math.floor(p * (s.length - 1))))]; };
const median = px => [0, 1, 2].map(k => pct(px.map(p => p[k]), 0.5));

const browser = await pw.chromium.launch({ executablePath: process.env.CHROME_PATH || '/bin/google-chrome', args: ['--no-sandbox', '--force-color-profile=srgb'] });
const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1, reducedMotion: 'reduce' });
await ctx.addInitScript(k => { try { if (k) localStorage.setItem(k, 'off'); } catch (e) {} }, stillKey);
const report = { base, width: W, height: H, date: new Date().toISOString(), pages: {} };

for (const p of pages) {
  const page = await ctx.newPage();
  await page.goto(base + (p === 'index' ? 'index.html' : p + '.html'), { waitUntil: 'load' });
  await page.waitForTimeout(1200);
  const total = await page.evaluate(() => document.documentElement.scrollHeight);
  const seen = new Map();
  // Pass 1 scrolls the page in steps; pass 2 centres each field no step could measure uncovered (a fixed header or a
  // floating character can sit on it at every step) and measures it there.
  const steps = [];
  for (let y = 0; y < total; y += Math.round(H * 0.85)) steps.push({ y });
  const fieldCount = await page.evaluate(() => document.querySelectorAll('input:not([type=hidden],[type=checkbox],[type=radio]), select, textarea').length);
  for (let i = 0; i < fieldCount; i++) steps.push({ field: i, late: true });
  for (const st of steps) {
    if (st.late) {
      const sel = await page.evaluate(i => { const el = document.querySelectorAll('input:not([type=hidden],[type=checkbox],[type=radio]), select, textarea')[i]; if (!el || !el.getClientRects().length) return null; el.scrollIntoView({ block: 'center', behavior: 'instant' }); const s = []; for (let n = el; n && n.nodeType === 1 && s.length < 4; n = n.parentElement) s.unshift(n.tagName.toLowerCase() + (n.id ? '#' + n.id : n.classList.length ? '.' + [...n.classList].slice(0, 2).join('.') : '')); return s.join(' > '); }, st.field);
      if (!sel || seen.has('field|' + sel)) continue;
    } else await page.evaluate(y => scrollTo({ top: y, behavior: 'instant' }), st.y);
    const y = await page.evaluate(() => Math.round(scrollY));
    await page.waitForTimeout(st.late ? 600 : 150);
    const c = await page.evaluate(() => {
      const vw = innerWidth, vh = innerHeight, res = { icons: [], fields: [] };
      const path = el => { const s = []; for (let n = el; n && n.nodeType === 1 && s.length < 4; n = n.parentElement) s.unshift(n.tagName.toLowerCase() + (n.id ? '#' + n.id : n.classList.length ? '.' + [...n.classList].slice(0, 2).join('.') : '')); return s.join(' > '); };
      const shown = el => { if (!el.getClientRects().length || el.closest('[hidden],dialog:not([open])')) return false; for (let n = el; n; n = n.parentElement) { const s = getComputedStyle(n); if (s.visibility !== 'visible' && n === el || +s.opacity < 0.05) return false; } return true; };
      const box = r => [Math.max(0, Math.floor(r.left)), Math.max(0, Math.floor(r.top)), Math.min(vw, Math.ceil(r.right)), Math.min(vh, Math.ceil(r.bottom))];
      const top = (el, x, y) => { const t = document.elementFromPoint(x, y); return !!t && (t === el || el.contains(t) || t.contains(el) || t.closest('svg') === el); };
      const visibleText = el => [...el.querySelectorAll('*')].concat(el).some(n => [...n.childNodes].some(t => t.nodeType === 3 && t.textContent.trim()) && n.getClientRects().length && getComputedStyle(n).clip !== 'rect(0px, 0px, 0px, 0px)' && getComputedStyle(n).clipPath !== 'inset(50%)' && n.offsetWidth > 1);
      document.querySelectorAll('svg').forEach(svg => {
        if (!shown(svg)) return;
        const ctl = svg.closest('a[href],button,summary,[role="button"],[role="tab"],[role="link"],label');
        const informative = svg.getAttribute('role') === 'img' && !svg.closest('[aria-hidden="true"]') && (svg.getAttribute('aria-label') || svg.querySelector('title'));
        if (!informative && !(ctl && !visibleText(ctl))) return;
        const b = box(svg.getBoundingClientRect()); if (b[2] - b[0] < 4 || b[3] - b[1] < 4) return;
        if (!top(svg, (b[0] + b[2]) / 2, (b[1] + b[3]) / 2) && !(ctl && top(ctl, (b[0] + b[2]) / 2, (b[1] + b[3]) / 2))) return;
        res.icons.push({ sel: path(ctl || svg), name: (ctl ? ctl.getAttribute('aria-label') || ctl.title : svg.getAttribute('aria-label')) || '', rect: b, disabled: !!(ctl && ctl.closest('[disabled],[aria-disabled="true"]')) });
      });
      const clear = c => /rgba\([^)]*,\s*0\)$/.test(c) || c === 'transparent';
      document.querySelectorAll('input:not([type=hidden],[type=checkbox],[type=radio]), select, textarea').forEach(el => {
        if (!shown(el)) return;
        let n = el;
        for (let k = 0; k < 4 && n; k++, n = n.parentElement) { const s = getComputedStyle(n); if ((parseFloat(s.borderTopWidth) > 0 && !clear(s.borderTopColor)) || !clear(s.backgroundColor)) break; }
        if (!n) n = el;
        const b = box(n.getBoundingClientRect());
        if (b[0] < 4 || b[1] < 4 || b[2] > vw - 4 || b[3] > vh - 4 || !top(el, ...[(b[0] + b[2]) / 2, (b[1] + b[3]) / 2])) return;
        // Part of the edge covered (fixed header, floating character): this scroll step would measure the cover, not
        // the field. Skip it; the field is measured at a step where its edges and their outside are uncovered.
        const xm = (b[0] + b[2]) / 2, ym = (b[1] + b[3]) / 2;
        if ([[xm, b[1] + 2], [xm, b[3] - 3], [xm, b[1] - 4], [xm, b[3] + 3], [b[0] + 2, ym], [b[2] - 3, ym]].some(([x, y]) => !top(n, x, y))) return;
        res.fields.push({ sel: path(el), drawnBy: path(n), name: el.labels?.[0]?.textContent.trim() || el.getAttribute('aria-label') || el.name, rect: b, radius: Math.min(parseFloat(getComputedStyle(n).borderTopLeftRadius) || 0, (b[3] - b[1]) / 2, (b[2] - b[0]) / 2) });
      });
      return res;
    });
    const A = PNG.sync.read(await page.screenshot({ type: 'png', animations: 'disabled', caret: 'hide' }));
    const px = (img, x, y) => { const i = (y * img.width + x) * 4; return [img.data[i], img.data[i + 1], img.data[i + 2]]; };
    if (c.icons.length) {
      const h = await page.addStyleTag({ content: 'svg{visibility:hidden!important}' });
      await page.waitForTimeout(60);
      const B = PNG.sync.read(await page.screenshot({ type: 'png', animations: 'disabled', caret: 'hide' }));
      await h.evaluate(n => n.remove());
      for (const ic of c.icons) {
        const r = []; const [x0, y0, x1, y1] = ic.rect;
        for (let yy = y0; yy < y1; yy++) for (let xx = x0; xx < x1; xx++) { const a = px(A, xx, yy), b = px(B, xx, yy); if (Math.max(...a.map((v, k) => Math.abs(v - b[k]))) >= 24) r.push(ratio(a, b)); }
        if (r.length < 4) continue;
        const got = +pct(r, 0.95).toFixed(2), key = 'icon|' + ic.sel + '|' + ic.name, prev = seen.get(key);
        if (!prev || got < prev.ratio) seen.set(key, { kind: 'icon', sel: ic.sel, name: ic.name, ratio: got, need: 3, y, disabled: ic.disabled });
      }
    }
    for (const f of c.fields) {
      // Sample the straight parts of the edge only (a pill has no straight sides), each point with its inward direction.
      const [x0, y0, x1, y1] = f.rect, r = Math.ceil(f.radius), pts = [];
      for (let xx = x0 + r + 2; xx < x1 - r - 2; xx += 2) { pts.push([xx, y0, 0, 1]); pts.push([xx, y1 - 1, 0, -1]); }
      for (let yy = y0 + r + 2; yy < y1 - r - 2; yy += 2) { pts.push([x0, yy, 1, 0]); pts.push([x1 - 1, yy, -1, 0]); }
      if (pts.length < 4) { seen.set('field|' + f.sel, { kind: 'field', sel: f.sel, name: f.name, ratio: 0, need: 3, y, error: 'could not sample around the field' }); continue; }
      const at = (q, d) => px(A, q[0] + q[2] * d, q[1] + q[3] * d);
      // Outside 4 px out; the edge is the strongest pixel from 1 px out (outer rings) to 2 px in (anti-aliasing); the fill 5 px in.
      const o = median(pts.map(q => at(q, -4)));
      const rb = pct(pts.map(q => Math.max(...[-1, 0, 1, 2].map(d => ratio(at(q, d), o)))), 0.5), ri = ratio(median(pts.map(q => at(q, 5))), o);
      const got = +Math.max(rb, ri).toFixed(2), key = 'field|' + f.sel, prev = seen.get(key);
      if (!prev || got < prev.ratio) seen.set(key, { kind: 'field', sel: f.sel, drawnBy: f.drawnBy, name: f.name, ratio: got, border: +rb.toFixed(2), fill: +ri.toFixed(2), need: 3, y });
    }
  }
  const all = [...seen.values()];
  // Inactive components (disabled) are exempt (WCAG 1.4.11); they are listed apart.
  report.pages[p] = { measured: all.length, fails: all.filter(r => r.ratio < r.need && !r.disabled), exempt: all.filter(r => r.ratio < r.need && r.disabled), lowest: all.sort((a, b) => a.ratio - b.ratio).slice(0, 8) };
  await page.close();
}
await browser.close();
writeFileSync(join(out, `nontext-${W}.json`), JSON.stringify(report, null, 1));
console.log(`non-text contrast ${W}x${H}\npage            measured  fail  exempt(disabled)`);
for (const [p, r] of Object.entries(report.pages)) console.log(p.padEnd(16) + String(r.measured).padEnd(10) + String(r.fails.length).padEnd(6) + r.exempt.length);
for (const [p, r] of Object.entries(report.pages)) r.fails.forEach(f => console.log(`  ${p}: ${f.ratio}:1 < 3 · ${f.kind} · ${f.sel} · "${f.name}"${f.kind === 'field' ? ` · border ${f.border}, fill ${f.fill}, drawn by ${f.drawnBy}` : ''}`));
