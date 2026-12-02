// Display-mode checks (RGAA 10.2, 10.4, 10.11, 10.12, 13.8; WCAG 1.4.4, 1.4.10, 1.4.12, 2.2.2) and forced colours.
//
//   node tools/a11y/modes.mjs --base http://localhost:4400/site/ --pages index,product --out DIR [--only reflow,zoom,...]
//
// reflow   320 x 640 CSS px: the page never needs horizontal scrolling. Wide parts inside their own scroll box
//          (tables, code, rails) are allowed; anything else sticking out is listed (RGAA 10.11).
// zoom     200 % zoom of a 1440 x 900 screen = 720 x 450 CSS px at device scale 2: same check, plus text cut off by
//          a box that does not grow (RGAA 10.4).
// spacing  WCAG 1.4.12 text spacing (line height 1.5, paragraphs +2 em, letters .12 em, words .16 em) at 1440 and
//          390 px: text that becomes cut off by overflow: hidden/clip is listed (RGAA 10.12).
// forced   forced colours (Windows contrast themes), dark and light: every visible control must still draw something
//          (an icon button painted with background images or box-shadows alone disappears). Screenshots for review.
// cssoff   style sheets off: text that only exists in CSS (::before / ::after content) is listed, because it vanishes
//          for people who replace the site's styles (RGAA 10.2); a screenshot of the unstyled page is saved (10.3).
// motion   pixels that change on screen by themselves (two screenshots 2 s apart, three places), plus script frame
//          requests and running CSS animations, with motion allowed and in still mode. Still mode: 0 pixels (RGAA 13.8).
// Results: DIR/modes.json, screenshots in DIR/shots/. Exit code 0 always; read the table.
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
const only = new Set(arg('only', 'reflow,zoom,spacing,forced,cssoff,motion').split(','));
mkdirSync(join(out, 'shots'), { recursive: true });
const url = p => base + (p === 'index' ? 'index.html' : p + '.html');
const browser = await pw.chromium.launch({ executablePath: process.env.CHROME_PATH || '/bin/google-chrome', args: ['--no-sandbox', '--force-color-profile=srgb'] });
const report = { base, date: new Date().toISOString(), pages: {} };

async function load(p, opts = {}, { still = true, init } = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, reducedMotion: still ? 'reduce' : 'no-preference', ...opts });
  if (still) await ctx.addInitScript(k => { try { if (k) localStorage.setItem(k, 'off'); } catch (e) {} }, STILL_KEY);
  else await ctx.addInitScript(() => { try { localStorage.setItem('asap-motion', 'on'); } catch (e) {} });
  if (init) await ctx.addInitScript(init);
  const page = await ctx.newPage();
  await page.goto(url(p), { waitUntil: 'load' });
  await page.waitForTimeout(1000);
  // Walk the page once so lazy and scroll-revealed parts exist.
  await page.evaluate(async () => { for (let y = 0; y < document.documentElement.scrollHeight; y += innerHeight * 0.8) { scrollTo({ top: y, behavior: 'instant' }); await new Promise(r => setTimeout(r, 40)); } scrollTo({ top: 0, behavior: 'instant' }); });
  await page.waitForTimeout(300);
  return page;
}
const path = `const path = el => { const s = []; for (let n = el; n && n.nodeType === 1 && s.length < 4; n = n.parentElement) s.unshift(n.tagName.toLowerCase() + (n.id ? '#' + n.id : n.classList.length ? '.' + [...n.classList].slice(0, 2).join('.') : '')); return s.join(' > '); };`;

// Elements sticking out of the viewport sideways that are not inside a horizontal scroll box of their own.
const overflowCheck = new Function(`${path}
  const vw = document.documentElement.clientWidth, res = [];
  const scroller = el => { for (let n = el.parentElement; n && n !== document.body; n = n.parentElement) { const c = getComputedStyle(n); if (/(auto|scroll|hidden|clip)/.test(c.overflowX)) return true; } return false; };
  document.querySelectorAll('body *').forEach(el => {
    if (res.length > 25) return;
    const r = el.getBoundingClientRect(); if (!r.width || !r.height) return;
    const c = getComputedStyle(el); if (c.position === 'fixed' || c.visibility === 'hidden') return;
    if ((r.right > vw + 1 || r.left < -1) && !scroller(el) && el.checkVisibility()) res.push(path(el) + ' [' + Math.round(r.left) + '..' + Math.round(r.right) + ']');
  });
  return { pageScroll: document.documentElement.scrollWidth > vw + 1, scrollWidth: document.documentElement.scrollWidth, vw, sticking: res };`);

// Text cut off by a box with overflow hidden/clip (direct text only, visible only).
const clipCheck = new Function(`${path}
  const res = [];
  document.querySelectorAll('body *').forEach(el => {
    if (!el.checkVisibility() || el.closest('[aria-hidden="true"]')) return;
    const hasText = [...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim());
    if (!hasText) return;
    for (let n = el; n && n !== document.body; n = n.parentElement) {
      const c = getComputedStyle(n);
      if (!/(hidden|clip)/.test(c.overflowX + c.overflowY)) continue;
      if (c.position === 'absolute' && n.offsetWidth <= 2) return;    // visually hidden text, on purpose
      if (c.textOverflow === 'ellipsis' && n.title) return;            // truncation with the full text in a title
      if (n.scrollHeight > n.clientHeight + 2 || (n.scrollWidth > n.clientWidth + 2 && c.overflowX !== 'auto')) {
        const er = el.getBoundingClientRect(), nr = n.getBoundingClientRect();
        if (er.bottom > nr.bottom + 2 || er.right > nr.right + 2 || er.top < nr.top - 2) { res.push(path(el) + ' cut by ' + path(n)); }
      }
      return;
    }
  });
  return res.slice(0, 30);`);

const SPACING = '*:not(svg *){line-height:1.5!important;letter-spacing:.12em!important;word-spacing:.16em!important}p{margin-bottom:2em!important}';

for (const p of pages) {
  const r = report.pages[p] = {};

  if (only.has('reflow')) {
    const page = await load(p, { viewport: { width: 320, height: 640 } });
    r.reflow = await page.evaluate(overflowCheck);
    await page.screenshot({ path: join(out, 'shots', `reflow-320-${p}.png`), fullPage: true });
    await page.context().close();
  }
  if (only.has('zoom')) {
    const page = await load(p, { viewport: { width: 720, height: 450 }, deviceScaleFactor: 2 });
    r.zoom = { ...await page.evaluate(overflowCheck), clipped: await page.evaluate(clipCheck) };
    await page.context().close();
  }
  if (only.has('spacing')) {
    r.spacing = {};
    for (const w of [1440, 390]) {
      const page = await load(p, { viewport: { width: w, height: w > 600 ? 900 : 844 } });
      const before = new Set(await page.evaluate(clipCheck));
      await page.addStyleTag({ content: SPACING }); await page.waitForTimeout(300);
      const after = await page.evaluate(clipCheck);
      r.spacing[w] = { newlyClipped: after.filter(x => !before.has(x)), alreadyClipped: [...before] };
      if (w === 390) await page.screenshot({ path: join(out, 'shots', `spacing-390-${p}.png`), fullPage: true });
      await page.context().close();
    }
  }
  if (only.has('forced')) {
    r.forced = {};
    for (const scheme of ['dark', 'light']) {
      const page = await load(p, { forcedColors: 'active', colorScheme: scheme });
      const invisible = [];
      const H = 900, total = await page.evaluate(() => document.documentElement.scrollHeight);
      for (let y = 0; y < total; y += 800) {
        await page.evaluate(y => scrollTo({ top: y, behavior: 'instant' }), y); await page.waitForTimeout(80);
        const boxes = await page.evaluate(new Function(`${path}
          return [...document.querySelectorAll('a[href],button,input,select,textarea,summary,[role="button"],[role="tab"]')].filter(e => e.checkVisibility() && !e.closest('[hidden],dialog:not([open])')).map(e => { const r = e.getBoundingClientRect(); let x0 = r.left, y0 = r.top, x1 = r.right, y1 = r.bottom;
            // Only the part not clipped by a scrolling or clipping ancestor counts (a tile scrolled out of its row is not "invisible").
            for (let n = e.parentElement; n && n !== document.body; n = n.parentElement) { const c = getComputedStyle(n); if (c.overflowX !== 'visible' || c.overflowY !== 'visible') { const q = n.getBoundingClientRect(); x0 = Math.max(x0, q.left); y0 = Math.max(y0, q.top); x1 = Math.min(x1, q.right); y1 = Math.min(y1, q.bottom); } }
            const shown = Math.max(0, x1 - x0) * Math.max(0, y1 - y0) / Math.max(1, r.width * r.height);
            return { p: path(e), name: (e.getAttribute('aria-label') || e.textContent || '').trim().slice(0, 40), text: !!e.textContent.trim(), shown, r: [r.left, r.top, r.width, r.height] }; }).filter(b => b.shown > 0.9).filter(b => b.r[2] >= 6 && b.r[3] >= 6 && b.r[1] >= 0 && b.r[1] + b.r[3] <= innerHeight && b.r[0] >= 0 && b.r[0] + b.r[2] <= innerWidth);`));
        if (!boxes.length) continue;
        const shot = PNG.sync.read(await page.screenshot({ animations: 'disabled' }));
        for (const b of boxes) {
          const [x, yy, w, h] = b.r.map(Math.round); const px = (i, j) => { const k = ((yy + j) * shot.width + (x + i)) * 4; return [shot.data[k], shot.data[k + 1], shot.data[k + 2]]; };
          const bg = px(0, 0); let n = 0, tot = 0;
          for (let j = 0; j < h; j += 2) for (let i = 0; i < w; i += 2) { const c = px(i, j); tot++; if (Math.max(Math.abs(c[0] - bg[0]), Math.abs(c[1] - bg[1]), Math.abs(c[2] - bg[2])) > 40) n++; }
          if (n / tot < 0.01 && !invisible.some(v => v.p === b.p)) invisible.push({ p: b.p, name: b.name });
        }
      }
      await page.evaluate(() => scrollTo({ top: 0, behavior: 'instant' }));
      await page.screenshot({ path: join(out, 'shots', `forced-${scheme}-${p}.png`), fullPage: true });
      r.forced[scheme] = { invisibleControls: invisible };
      await page.context().close();
    }
  }
  if (only.has('cssoff')) {
    const page = await load(p);
    r.cssoff = await page.evaluate(new Function(`${path}
      const res = [];
      document.querySelectorAll('body *').forEach(el => {
        if (!el.checkVisibility() || el.closest('[aria-hidden="true"]')) return;
        for (const ps of ['::before', '::after']) {
          const c = getComputedStyle(el, ps).content;
          if (!c || c === 'none' || c === 'normal' || c === '""') continue;
          const txt = c.replace(/^"|"$/g, '').replace(/\\\\[0-9a-f]+ ?/gi, '').trim();
          if (/[\\p{L}\\p{N}]/u.test(txt) && !/counter\\(|attr\\(|url\\(/.test(c)) res.push(path(el) + ps + ' -> ' + txt.slice(0, 40));
        }
      });
      return { cssOnlyText: res.slice(0, 40) };`));
    await page.evaluate(() => { [...document.styleSheets].forEach(s => { try { s.disabled = true; } catch (e) {} }); document.querySelectorAll('[style]').forEach(e => e.removeAttribute('style')); });
    await page.screenshot({ path: join(out, 'shots', `cssoff-${p}.png`), fullPage: true });
    await page.context().close();
  }
  if (only.has('motion')) {
    r.motion = {};
    const meter = () => { window.__raf = 0; const o = window.requestAnimationFrame; window.requestAnimationFrame = function (cb) { window.__raf++; return o.call(window, cb); }; };
    for (const still of [false, true]) {
      const page = await load(p, {}, { still, init: meter });
      await page.waitForTimeout(6000);   // 13.8: anything that moves by itself must be stoppable; still mode must stop it
      const m = await page.evaluate(async () => {
        const r0 = window.__raf; await new Promise(r => setTimeout(r, 2000)); const fps = (window.__raf - r0) / 2;
        const anims = document.getAnimations().filter(a => a.playState === 'running').map(a => { const t = a.effect && a.effect.target; const it = a.effect && a.effect.getTiming().iterations; return (t ? (t.tagName || 'pseudo').toLowerCase() + '.' + String(t.className || '').split(' ')[0] : '?') + (it === Infinity ? ' (loops)' : ''); });
        const videos = [...document.querySelectorAll('video')].filter(v => !v.paused).length;
        return { scriptFramesPerSecond: fps, runningAnimations: [...new Set(anims)].slice(0, 20), runningCount: anims.length, playingVideos: videos, still: document.documentElement.classList.contains('still') };
      });
      // What a person sees: pixels that change between two screenshots 2 s apart, 3 s after scrolling to a third
      // of the page, at three places. In still mode this must be 0 (frames requested by an idle loop do not count).
      m.pixelsChanged = [];
      const total = await page.evaluate(() => document.documentElement.scrollHeight);
      for (const f of [0, 0.4, 0.8]) {
        await page.evaluate(y => scrollTo({ top: y, behavior: 'instant' }), Math.round(total * f)); await page.waitForTimeout(3000);
        const a = PNG.sync.read(await page.screenshot()); await page.waitForTimeout(2000); const c = PNG.sync.read(await page.screenshot());
        let n = 0; for (let i = 0; i < a.data.length; i += 4) if (Math.abs(a.data[i] - c.data[i]) + Math.abs(a.data[i + 1] - c.data[i + 1]) + Math.abs(a.data[i + 2] - c.data[i + 2]) > 30) n++;
        m.pixelsChanged.push(n);
      }
      r.motion[still ? 'still' : 'moving'] = m;
      await page.context().close();
    }
  }
}
await browser.close();
writeFileSync(join(out, 'modes.json'), JSON.stringify(report, null, 1));
console.log('page            reflow320 zoom200 clip200 spacing(1440/390) forced(dark/light) css-only-text  motion: pixels changing in 2 s -> still mode');
for (const [p, r] of Object.entries(report.pages)) {
  const c = [
    r.reflow ? (r.reflow.pageScroll ? 'FAIL' : 'ok') + `(${r.reflow.sticking.length})` : '-',
    r.zoom ? (r.zoom.pageScroll ? 'FAIL' : 'ok') + `(${r.zoom.sticking.length})` : '-',
    r.zoom ? String(r.zoom.clipped.length) : '-',
    r.spacing ? `${r.spacing[1440].newlyClipped.length}/${r.spacing[390].newlyClipped.length}` : '-',
    r.forced ? `${r.forced.dark.invisibleControls.length}/${r.forced.light.invisibleControls.length}` : '-',
    r.cssoff ? String(r.cssoff.cssOnlyText.length) : '-',
    r.motion ? `${r.motion.moving.pixelsChanged.join('+')}px -> still ${r.motion.still.pixelsChanged.join('+')}px (rAF ${r.motion.still.scriptFramesPerSecond}/s)` : '-'];
  console.log(p.padEnd(16) + c.map((v, i) => v.padEnd([10, 8, 8, 18, 19, 15, 0][i])).join(''));
}
