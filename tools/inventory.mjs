// RGAA review inventory: everything a person must judge for relevance, dumped per page in one readable file.
//
//   node tools/a11y/inventory.mjs --base http://localhost:4400/site/ --pages index,product --out DIR
//
// Engines can say "this image has an alt"; only a person can say "this alt says what the image says". This script
// lists, from the generated DOM (after scripts ran, with the page walked so lazy parts exist), by RGAA theme:
//   1  images: <img>, <svg>, <canvas>, role="img", CSS background images, with their computed name or decorative state
//   2  frames            4  media: video/audio, links to media files, transcripts next to them
//   5  tables: caption, headers, scope       6  links: name, destination, context; same name -> different targets
//   7  widgets: ARIA roles, states, live regions       8  title, lang, lang changes, dir
//   9  headings outline, landmarks, lists     10 hidden-but-focusable, title-only info
//   11 form fields: label, required, autocomplete, errors   12 skip links, nav blocks, site map / search
//   13 new windows (target=_blank), downloads, meta refresh, autoplay
// Output: DIR/inventory.md (for people) and DIR/inventory.json (for diffs between runs).
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const pw = createRequire(join(here, 'package.json'))('playwright');
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const base = arg('base', 'http://localhost:4400/site/'), pages = arg('pages', 'index').split(','), out = arg('out', join(here, 'out'));
mkdirSync(out, { recursive: true });
const browser = await pw.chromium.launch({ executablePath: process.env.CHROME_PATH || '/bin/google-chrome', args: ['--no-sandbox'] });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
const all = {};

for (const p of pages) {
  const page = await ctx.newPage();
  await page.goto(base + (p === 'index' ? 'index.html' : p + '.html'), { waitUntil: 'load' });
  await page.waitForTimeout(1000);
  await page.evaluate(async () => { for (let y = 0; y < document.documentElement.scrollHeight; y += innerHeight * 0.8) { scrollTo({ top: y, behavior: 'instant' }); await new Promise(r => setTimeout(r, 40)); } scrollTo({ top: 0, behavior: 'instant' }); });
  const snap = await page.accessibility?.snapshot?.().catch(() => null);
  all[p] = await page.evaluate(() => {
    const t = s => (s || '').trim().replace(/\s+/g, ' ');
    const short = (s, n = 90) => { s = t(s); return s.length > n ? s.slice(0, n) + '…' : s; };
    const path = el => { const s = []; for (let n = el; n && n.nodeType === 1 && s.length < 3; n = n.parentElement) s.unshift(n.tagName.toLowerCase() + (n.id ? '#' + n.id : n.classList.length ? '.' + n.classList[0] : '')); return s.join('>'); };
    const byId = ids => (ids || '').split(/\s+/).map(i => document.getElementById(i)).filter(Boolean).map(e => t(e.textContent)).join(' ');
    // Accessible name, simplified (aria-labelledby > aria-label > alt/title/label > content).
    const name = el => {
      if (el.getAttribute('aria-labelledby')) return byId(el.getAttribute('aria-labelledby'));
      if (el.getAttribute('aria-label')) return t(el.getAttribute('aria-label'));
      if (el.tagName === 'IMG' || el.tagName === 'AREA' || (el.tagName === 'INPUT' && el.type === 'image')) return el.hasAttribute('alt') ? t(el.alt) : null;
      if (/^(INPUT|SELECT|TEXTAREA)$/.test(el.tagName)) { const l = el.labels && el.labels[0]; return l ? t(l.textContent) : t(el.title || el.placeholder || ''); }
      if (el.tagName.toLowerCase() === 'svg') { const ti = el.querySelector('title'); return ti ? t(ti.textContent) : null; }
      // Name from content: skip aria-hidden and display:none, use alt for images, and put a space around
      // every box that is not inline, as browsers do ("Whiteboard" + block "0:22" reads "Whiteboard 0:22").
      const content = n => n.nodeType === 3 ? n.textContent : n.nodeType !== 1 || n.getAttribute('aria-hidden') === 'true' || getComputedStyle(n).display === 'none' ? ''
        : n.tagName === 'IMG' ? ' ' + (n.alt || '') + ' ' : n.tagName.toLowerCase() === 'svg' ? (n.querySelector('title')?.textContent || '')
        : (getComputedStyle(n).display.startsWith('inline') && getComputedStyle(n).display !== 'inline-block' ? '' : ' ') + [...n.childNodes].map(content).join('') + (getComputedStyle(n).display.startsWith('inline') && getComputedStyle(n).display !== 'inline-block' ? '' : ' ');
      const c = t([...el.childNodes].map(content).join(''));
      return c || t(el.title || '');
    };
    const hidden = el => !!el.closest('[aria-hidden="true"]');
    const vis = el => el.checkVisibility ? el.checkVisibility() : !!el.getClientRects().length;
    const R = {};
    R.meta = { title: document.title, lang: document.documentElement.lang, dir: document.documentElement.dir || '', doctype: !!document.doctype, viewport: document.querySelector('meta[name=viewport]')?.content || '', refresh: !!document.querySelector('meta[http-equiv="refresh" i]') };
    R.images = [];
    document.querySelectorAll('img, svg, canvas, [role="img"], input[type="image"], area').forEach(el => {
      if (el.tagName.toLowerCase() === 'svg' && el.closest('button, a') && hidden(el)) return;   // icon inside a named control
      const deco = hidden(el) || (el.tagName === 'IMG' && el.getAttribute('alt') === '') || el.getAttribute('role') === 'presentation' || el.getAttribute('role') === 'none';
      R.images.push({ kind: el.getAttribute('role') === 'img' && el.tagName.toLowerCase() !== 'svg' ? 'role=img ' + el.tagName.toLowerCase() : el.tagName.toLowerCase(), src: (el.currentSrc || el.getAttribute('src') || '').split('/').pop().slice(0, 40), decorative: deco, name: deco ? '' : short(name(el) ?? '(no alternative)', 300), where: path(el), inLink: !!el.closest('a[href], button') });
    });
    R.cssImages = []; document.querySelectorAll('*').forEach(e => { const b = getComputedStyle(e).backgroundImage; if (b.includes('url(') && !b.includes('data:image/svg')) R.cssImages.push(path(e) + ' ' + b.match(/url\("?([^")]+)/)[1].split('/').pop()); });
    R.frames = [...document.querySelectorAll('iframe, frame')].map(f => ({ title: f.title, src: f.src }));
    R.media = [...document.querySelectorAll('video, audio, a[href$=".mp4"], a[href$=".webm"], a[href$=".mp3"]')].map(m => ({ el: m.tagName.toLowerCase(), src: (m.getAttribute('href') || m.currentSrc || '').split('/').pop(), autoplay: m.autoplay || false, controls: m.controls ?? null, title: m.dataset?.title || '', transcript: !!m.closest('.vidbox')?.querySelector('.tx-d'), audioDescribed: !!m.dataset?.ad || /-ad\.mp4$/.test(m.getAttribute('href') || '') }));
    R.tables = [...document.querySelectorAll('table')].map(tb => ({ caption: short(tb.caption?.textContent || tb.getAttribute('aria-label') || '(none)'), role: tb.getAttribute('role') || '', insideImg: !!tb.closest('[role="img"]'), th: tb.querySelectorAll('th').length, scoped: tb.querySelectorAll('th[scope]').length, headersAttr: tb.querySelectorAll('[headers]').length }));
    const links = [...document.querySelectorAll('a[href]')].filter(a => vis(a) || a.classList.contains('skip'));
    R.links = links.map(a => ({ name: short(name(a), 80), href: a.getAttribute('href'), title: a.title || '', blank: a.target === '_blank', context: short(a.closest('p, li, td, h2, h3, nav, footer')?.textContent || '', 80), where: path(a) }));
    const byName = {}; R.links.forEach(l => { (byName[l.name.toLowerCase()] = byName[l.name.toLowerCase()] || new Set()).add(l.href); });
    R.sameNameDifferentTarget = Object.entries(byName).filter(([, s]) => s.size > 1).map(([n, s]) => n + ' -> ' + [...s].join(' | '));
    R.emptyLinks = links.filter(a => !name(a)).map(path);
    R.widgets = [...document.querySelectorAll('[role]:not([role="img"]):not([role="presentation"]):not([role="none"]), [aria-expanded], [aria-pressed], [aria-selected], [aria-current], [aria-live], [role="status"], [role="alert"], dialog, details')].map(w => (w.getAttribute('role') || w.tagName.toLowerCase()) + ' "' + short(name(w), 40) + '"' + ['aria-expanded', 'aria-pressed', 'aria-selected', 'aria-current', 'aria-live', 'aria-modal'].filter(a => w.hasAttribute(a)).map(a => ` ${a}=${w.getAttribute(a)}`).join(''));
    R.buttons = [...document.querySelectorAll('button, [role="button"], input[type="submit"], input[type="button"]')].filter(vis).map(b => short(name(b), 60) || '(NO NAME) ' + path(b));
    R.langChanges = [...document.querySelectorAll('[lang]')].filter(e => e !== document.documentElement).map(e => e.lang + ': ' + short(e.textContent, 60));
    R.headings = [...document.querySelectorAll('h1,h2,h3,h4,h5,h6,[role="heading"]')].map(h => '  '.repeat(+(h.getAttribute('aria-level') || h.tagName[1]) - 1) + 'h' + (h.getAttribute('aria-level') || h.tagName[1]) + ' ' + short(h.textContent, 80) + (vis(h) ? '' : ' (hidden)'));
    R.landmarks = [...document.querySelectorAll('header, nav, main, footer, aside, [role="banner"], [role="navigation"], [role="main"], [role="contentinfo"], [role="complementary"], [role="search"], [role="region"], section[aria-label], section[aria-labelledby], form[aria-label]')].map(l => (l.getAttribute('role') || l.tagName.toLowerCase()) + ' ' + short(name(l) && l.matches('[aria-label],[aria-labelledby]') ? name(l) : '', 40) + (l.closest('main, article, aside, nav, section') && l.tagName === 'HEADER' ? ' (scoped)' : ''));
    R.lists = { ul: document.querySelectorAll('ul').length, ol: document.querySelectorAll('ol').length, dl: document.querySelectorAll('dl').length, fakeLists: [...document.querySelectorAll('p, div')].filter(e => /^\s*([•·\-–—*]|\d+[.)])\s/.test(e.textContent) && e.children.length < 2).length };
    R.fields = [...document.querySelectorAll('input:not([type="hidden"]), select, textarea')].map(f => ({ type: f.type, name: short(name(f), 60), visibleLabel: !!(f.labels && f.labels[0] && vis(f.labels[0]) && f.labels[0].getBoundingClientRect().width > 2), title: f.title || '', placeholder: f.placeholder || '', required: f.required || f.getAttribute('aria-required') === 'true', autocomplete: f.getAttribute('autocomplete') || '', describedby: byId(f.getAttribute('aria-describedby')) || '' }));
    R.fieldsets = document.querySelectorAll('fieldset').length;
    R.focusableHidden = [...document.querySelectorAll('a[href], button, input, select, textarea, [tabindex]:not([tabindex="-1"])')].filter(e => hidden(e) && !e.disabled).map(path);
    R.titleOnly = [...document.querySelectorAll('[title]')].filter(e => !/^(IFRAME|INPUT|ABBR)$/.test(e.tagName)).map(e => path(e) + ' title="' + short(e.title, 50) + '"');
    R.nav = { skipLinks: [...document.querySelectorAll('a[href^="#"]')].filter(a => /skip|aller|contenu|content/i.test(a.textContent)).map(a => t(a.textContent) + ' -> ' + a.getAttribute('href')), navs: [...document.querySelectorAll('nav')].map(n => name(n) && n.matches('[aria-label],[aria-labelledby]') ? name(n) : '(unnamed nav)'), sitemapLink: !!document.querySelector('a[href*="sitemap"]'), search: !!document.querySelector('[role="search"], input[type="search"], [data-palette]') };
    R.blankTargets = [...document.querySelectorAll('a[target="_blank"]')].map(a => short(name(a), 50) + ' -> ' + a.href);
    R.downloads = [...document.querySelectorAll('a[href$=".pdf"], a[href$=".doc"], a[href$=".docx"], a[href$=".zip"], a[download]')].map(a => short(name(a), 50) + ' -> ' + a.getAttribute('href'));
    return R;
  });
  await page.close();
}
await browser.close();
writeFileSync(join(out, 'inventory.json'), JSON.stringify(all, null, 1));
const md = ['# RGAA review inventory', '', `Base ${base} · ${new Date().toISOString()} · generated DOM, Chrome, still mode`, ''];
for (const [p, R] of Object.entries(all)) {
  md.push(`## ${p}`, '', `**8** title "${R.meta.title}" · lang ${R.meta.lang} · doctype ${R.meta.doctype} · meta refresh ${R.meta.refresh} · viewport "${R.meta.viewport}"`, '');
  md.push('**1 Images**', '', ...R.images.map(i => `- ${i.decorative ? 'decorative' : 'INFORMS'} · ${i.kind} ${i.src} · ${i.where}${i.inLink ? ' (in link/button)' : ''}${i.decorative ? '' : ' · "' + i.name + '"'}`), ...R.cssImages.map(c => `- css background · ${c}`), '');
  if (R.frames.length) md.push('**2 Frames**', '', ...R.frames.map(f => `- "${f.title}" ${f.src}`), '');
  if (R.media.length) md.push('**4 Media**', '', ...R.media.map(m => `- ${m.el} ${m.src} "${m.title}" · transcript ${m.transcript} · audio-described ${m.audioDescribed} · autoplay ${m.autoplay}`), '');
  if (R.tables.length) md.push('**5 Tables**', '', ...R.tables.map(x => `- caption "${x.caption}" · th ${x.th} (scoped ${x.scoped}) · headers attr ${x.headersAttr}${x.insideImg ? ' · inside role=img' : ''}`), '');
  md.push('**6 Links**', '', ...R.links.map(l => `- "${l.name}" → ${l.href}${l.blank ? ' (new window)' : ''}${l.title ? ' title="' + l.title + '"' : ''} · in: ${l.context}`), '');
  if (R.sameNameDifferentTarget.length) md.push('Same name, different targets:', '', ...R.sameNameDifferentTarget.map(s => `- ${s}`), '');
  if (R.emptyLinks.length) md.push('EMPTY LINKS: ' + R.emptyLinks.join(', '), '');
  md.push('**7 Widgets and states**', '', ...[...new Set(R.widgets)].map(w => `- ${w}`), '', 'Buttons: ' + [...new Set(R.buttons)].join(' · '), '');
  md.push('**8 Language changes**: ' + (R.langChanges.join(' · ') || 'none'), '');
  md.push('**9 Headings**', '', '```', ...R.headings, '```', '', 'Landmarks: ' + R.landmarks.join(' · '), '', `Lists: ${JSON.stringify(R.lists)}`, '');
  if (R.fields.length) md.push('**11 Fields**', '', ...R.fields.map(f => `- ${f.type} "${f.name}" · visible label ${f.visibleLabel} · title "${f.title}" · placeholder "${f.placeholder}" · required ${f.required} · autocomplete "${f.autocomplete}"`), '');
  md.push('**10/12/13** focusable inside aria-hidden: ' + (R.focusableHidden.join(', ') || 'none') + ' · title-only info: ' + (R.titleOnly.join(' · ') || 'none'), '', `Navigation: skip ${JSON.stringify(R.nav.skipLinks)} · navs ${JSON.stringify(R.nav.navs)} · site map link ${R.nav.sitemapLink} · search/command bar ${R.nav.search}`, '', `New windows: ${R.blankTargets.join(' · ') || 'none'} · downloads: ${R.downloads.join(' · ') || 'none'}`, '');
}
writeFileSync(join(out, 'inventory.md'), md.join('\n'));
console.log(`inventory written: ${join(out, 'inventory.md')} (${pages.length} pages)`);
