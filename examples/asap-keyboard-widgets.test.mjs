// Keyboard-only scenarios for every interactive module of the ASAP concept site. No mouse call anywhere:
// only page.keyboard, page.goto and reads of the DOM. Each test names the RGAA criteria it backs.
//
//   A11Y_BASE=http://localhost:4400/site/ node --test --test-concurrency=1 "tools/a11y/tests/*.test.mjs"
//
// Needs the site served (see tools/a11y/README.md) and Chrome at CHROME_PATH (default /bin/google-chrome).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const pw = createRequire(join(here, '../package.json'))('playwright');
const BASE = process.env.A11Y_BASE || 'http://localhost:4400/site/';
const PAGES = ['index', 'product', 'platform', 'agents', 'extensions', 'developers', 'company', 'accessibility', 'sitemap'];
const url = p => BASE + (p === 'index' ? 'index.html' : p + '.html');
let browser;

before(async () => { browser = await pw.chromium.launch({ executablePath: process.env.CHROME_PATH || '/bin/google-chrome', args: ['--no-sandbox'] }); });
after(async () => { await browser.close(); });

async function open(p, { width = 1440, height = 900, still = true } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height }, reducedMotion: still ? 'reduce' : 'no-preference' });
  if (still) await ctx.addInitScript(() => { try { if (!sessionStorage.getItem('kb-test')) { localStorage.setItem('asap-motion', 'off'); sessionStorage.setItem('kb-test', '1'); } } catch (e) {} });
  const page = await ctx.newPage();
  const errors = []; page.on('pageerror', e => errors.push(String(e)));
  await page.goto(url(p), { waitUntil: 'load' });
  await page.waitForTimeout(900);
  page.errors = errors;
  return page;
}
const active = page => page.evaluate(() => { const a = document.activeElement; return a ? { tag: a.tagName.toLowerCase(), cls: String(a.className), id: a.id, text: (a.getAttribute('aria-label') || a.textContent || '').trim().slice(0, 60) } : null; });
const is = (page, sel) => page.evaluate(sel => !!document.activeElement && document.activeElement.matches(sel), sel);
async function tabTo(page, sel, max = 400, key = 'Tab') {
  for (let i = 0; i < max; i++) { await page.keyboard.press(key); if (await is(page, sel)) return true; }
  throw new Error(`Tab never reached ${sel}`);
}
const done = async page => { assert.deepEqual(page.errors, [], 'no script error'); await page.context().close(); };

test('every page: first Tab is the skip link, and it moves focus into main (RGAA 12.7)', async () => {
  for (const p of PAGES) {
    const page = await open(p);
    await page.keyboard.press('Tab');
    assert.ok(await is(page, 'a.skip[href="#main"]'), `${p}: first Tab reaches the skip link`);
    assert.ok(await page.evaluate(() => { const r = document.activeElement.getBoundingClientRect(); return r.width > 20 && r.height > 10 && r.top >= 0; }), `${p}: skip link is visible when focused`);
    // After the skip link, the next Tab must reach the first focusable element at or after the start of <main>.
    const expected = await page.evaluate(() => { const m = document.getElementById('main'); const all = [...document.querySelectorAll('a[href],button,input,select,textarea,summary,[tabindex]:not([tabindex="-1"])')].filter(e => e.checkVisibility() && !e.disabled); const i = all.findIndex(e => m.compareDocumentPosition(e) & (Node.DOCUMENT_POSITION_FOLLOWING | Node.DOCUMENT_POSITION_CONTAINED_BY)); return i < 0 ? null : all[i].outerHTML.slice(0, 120); });
    await page.keyboard.press('Enter');
    await page.keyboard.press('Tab');
    assert.equal(await page.evaluate(() => document.activeElement.outerHTML.slice(0, 120)), expected, `${p}: Tab after the skip link goes to the first control of <main> (or after it)`);
    await done(page);
  }
});

test('header menus open, move and close with the keyboard only (RGAA 7.1, 7.3, 12.9)', async () => {
  const page = await open('index');
  await tabTo(page, '.nav-x');
  const id = await page.evaluate(() => document.activeElement.dataset.menu);
  assert.equal(await page.evaluate(() => document.activeElement.getAttribute('aria-expanded')), 'false');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(150);
  assert.equal(await page.evaluate(id => document.querySelector(`.nav-x[data-menu="${id}"]`).getAttribute('aria-expanded'), id), 'true', 'Enter opens the panel');
  assert.ok(await page.evaluate(id => !!document.activeElement.closest(`#mg-${id}`), id), 'focus moves into the panel');
  const first = (await active(page)).text;
  await page.keyboard.press('ArrowDown');
  assert.notEqual((await active(page)).text, first, 'ArrowDown moves to the next link');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(150);
  assert.equal(await page.evaluate(id => document.querySelector(`.nav-x[data-menu="${id}"]`).getAttribute('aria-expanded'), id), 'false', 'Escape closes the panel');
  assert.ok(await is(page, `.nav-top[data-menu="${id}"]`), 'focus returns to the menu link');
  await page.keyboard.press('ArrowDown');
  assert.ok(await page.evaluate(id => !!document.activeElement.closest(`#mg-${id}`), id), 'ArrowDown on a menu link opens its panel');
  await page.keyboard.press('Escape');
  await done(page);
});

test('"Pause animations" toggles still mode from the keyboard and keeps focus (RGAA 13.8)', async () => {
  const page = await open('index', { still: false });
  await page.evaluate(() => { localStorage.removeItem('asap-motion'); });
  await page.reload({ waitUntil: 'load' }); await page.waitForTimeout(600);
  const still0 = await page.evaluate(() => document.documentElement.classList.contains('still'));
  await tabTo(page, '[data-motion]');
  await Promise.all([page.waitForNavigation({ waitUntil: 'load' }), page.keyboard.press('Enter')]);
  await page.waitForTimeout(600);
  assert.equal(await page.evaluate(() => document.documentElement.classList.contains('still')), !still0, 'state flipped');
  assert.equal(await page.evaluate(() => document.querySelector('[data-motion]').getAttribute('aria-pressed')), String(!still0), 'aria-pressed follows');
  assert.ok(await is(page, '[data-motion]'), 'focus is back on the button after the reload');
  await done(page);
});

test('command bar: Ctrl+K opens, arrows move, Escape closes and gives focus back (RGAA 7.1, 7.3, 12.9)', async () => {
  const page = await open('product');
  await tabTo(page, '.toc a');
  const back = await active(page);
  await page.keyboard.press('Control+k');
  await page.waitForTimeout(150);
  assert.ok(await is(page, '.pal-in input[role="combobox"]'), 'focus in the combobox');
  await page.keyboard.type('pa');
  const n = await page.evaluate(() => document.querySelectorAll('#pal-list [role="option"]').length);
  assert.ok(n > 0, 'typing filters the list');
  const a1 = await page.evaluate(() => document.activeElement.getAttribute('aria-activedescendant'));
  await page.keyboard.press('ArrowDown');
  const a2 = await page.evaluate(() => document.activeElement.getAttribute('aria-activedescendant'));
  if (n > 1) assert.notEqual(a1, a2, 'ArrowDown moves the active option');
  await page.waitForTimeout(600);   // the count is written 400 ms after typing stops, so it is read once
  assert.ok((await page.evaluate(() => document.getElementById('pal-n').textContent)).length > 0, 'result count is announced (role=status)');
  await page.keyboard.press('Escape');
  assert.deepEqual(await active(page), back, 'focus returns where it was');
  await done(page);
});

test('product tabs: arrows, Home and End move selection and focus (RGAA 7.1)', async () => {
  const page = await open('index');
  await tabTo(page, '[role="tab"][aria-selected="true"]');
  const sel = () => page.evaluate(() => document.activeElement.id + '|' + document.activeElement.getAttribute('aria-selected'));
  const s0 = await sel();
  await page.keyboard.press('ArrowRight'); const s1 = await sel();
  assert.notEqual(s0, s1); assert.ok(s1.endsWith('|true'), 'focused tab is selected');
  await page.keyboard.press('End'); const sEnd = await sel();
  await page.keyboard.press('Home'); const sHome = await sel();
  assert.notEqual(sEnd, sHome);
  assert.equal(await page.evaluate(() => document.getElementById('view').getAttribute('aria-labelledby')), (await sel()).split('|')[0], 'panel is named by the selected tab');
  await done(page);
});

test('video players: open, audio description, stay inside, close back to the link (RGAA 4.1, 4.5, 4.11, 7.1, 12.9)', async () => {
  for (const p of ['index', 'product', 'platform', 'agents']) {
    const page = await open(p);
    const links = await page.evaluate(() => document.querySelectorAll('a.vid').length);
    assert.ok(links > 0, `${p} has videos`);
    for (let k = 0; k < links; k++) {
      await tabTo(page, `a.vid[data-tx]`, 500);
      // move to the k-th video link
      for (let j = 0; j < k; j++) await tabTo(page, 'a.vid[data-tx]', 50);
      const title = await page.evaluate(() => document.activeElement.dataset.title);
      await page.keyboard.press('Enter');
      await page.waitForTimeout(300);
      assert.ok(await page.evaluate(() => document.querySelector('dialog.player')?.open), `${p} "${title}": Enter opens the player`);
      assert.equal(await page.evaluate(() => document.getElementById('p-title').textContent), title, 'dialog named after the video');
      assert.ok(await page.evaluate(() => !!document.querySelector('dialog.player video track[kind="descriptions"]')), 'text descriptions track present');
      for (let t = 0; t < 6; t++) { await page.keyboard.press('Tab'); assert.ok(await page.evaluate(() => !!document.activeElement.closest('dialog.player') || document.activeElement === document.body), 'focus stays in the modal'); }
      if (await page.evaluate(() => !document.querySelector('.p-ad').hidden)) {
        await tabTo(page, '.p-ad', 10);
        await page.keyboard.press('Space'); await page.waitForTimeout(200);
        assert.equal(await page.evaluate(() => document.querySelector('.p-ad').getAttribute('aria-pressed')), 'true');
        assert.match(await page.evaluate(() => document.querySelector('dialog.player video source').getAttribute('src')), /-ad\.mp4$/, 'described version loaded');
        await page.keyboard.press('Space'); await page.waitForTimeout(100);
      }
      await page.keyboard.press('Escape'); await page.waitForTimeout(200);
      assert.ok(await page.evaluate(() => !document.querySelector('dialog.player').open), 'Escape closes');
      assert.equal(await page.evaluate(() => document.activeElement.dataset.title), title, 'focus back on the link that opened it');
      await page.evaluate(() => document.activeElement.blur());
      await page.evaluate(() => scrollTo(0, 0));
      await page.keyboard.press('Shift+Tab').catch(() => {});
      await page.goto(url(p), { waitUntil: 'load' }); await page.waitForTimeout(500);
    }
    await done(page);
  }
});

test('video transcripts open and close with Enter (RGAA 4.1, 7.3)', async () => {
  const page = await open('index');
  await tabTo(page, '.tx-d summary');
  await page.keyboard.press('Enter');
  assert.ok(await page.evaluate(() => document.activeElement.parentElement.open), 'opened');
  assert.ok(await page.evaluate(() => document.activeElement.parentElement.querySelectorAll('li').length > 2), 'time-coded steps listed');
  await page.keyboard.press('Enter');
  assert.ok(await page.evaluate(() => !document.activeElement.parentElement.open), 'closed');
  await done(page);
});

test('forms: error named, announced and tied to the field; focus goes back to it (RGAA 11.10, 11.11, 7.5)', async () => {
  const page = await open('index');
  await tabTo(page, 'input#em');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(100);
  assert.ok(await is(page, 'input#em'), 'focus stays on the field');
  assert.equal(await page.evaluate(() => document.getElementById('em').getAttribute('aria-invalid')), 'true');
  const msg = await page.evaluate(() => document.getElementById('em-err').textContent);
  assert.match(msg, /Work email: this field is empty/, 'message names the field');
  assert.equal(await page.evaluate(() => document.getElementById('em-err').getAttribute('role')), 'alert');
  await page.keyboard.type('bad');
  await page.keyboard.press('Enter');
  assert.match(await page.evaluate(() => document.getElementById('em-err').textContent), /not an email address\. Enter an address like/, 'format error gives an example');
  await page.keyboard.press('Control+a'); await page.keyboard.type('name@company.com'); await page.keyboard.press('Enter');
  assert.equal(await page.evaluate(() => document.getElementById('em-err').textContent), '');
  assert.equal(await page.evaluate(() => document.getElementById('em').getAttribute('aria-invalid')), 'false');
  await done(page);
});

test('phone menu: opens with Enter and Space, closes with Escape back to the button (RGAA 7.1, 12.9)', async () => {
  for (const key of ['Enter', 'Space']) {
    const page = await open('company', { width: 390, height: 844 });
    await tabTo(page, '.nav-burger');
    await page.keyboard.press(key); await page.waitForTimeout(200);
    assert.ok(await page.evaluate(() => document.querySelector('dialog.mnav')?.open), `${key} opens the menu`);
    assert.ok(await page.evaluate(() => !!document.activeElement.closest('dialog.mnav')), 'focus inside the menu');
    await tabTo(page, 'dialog.mnav summary', 20);
    await page.keyboard.press('Enter');
    assert.ok(await page.evaluate(() => document.activeElement.parentElement.open), 'a section opens with Enter');
    await page.keyboard.press('Escape'); await page.waitForTimeout(200);
    assert.ok(await page.evaluate(() => !document.querySelector('dialog.mnav').open), 'Escape closes');
    assert.ok(await is(page, '.nav-burger'), 'focus back on the menu button');
    await done(page);
  }
});

test('extensions: search, arrows between tiles, detail sheet, show more (RGAA 7.1, 7.3, 7.5, 12.9)', async () => {
  const page = await open('extensions');
  await tabTo(page, '.mk-find input');
  await page.keyboard.type('zzzz-nothing');
  await page.waitForTimeout(150);
  assert.ok(await page.evaluate(() => !document.querySelector('.mk-none').hidden), 'no-result message shown');
  await page.keyboard.press('Escape');
  assert.equal(await page.evaluate(() => document.querySelector('.mk-find input').value), '', 'Escape clears the search');
  await tabTo(page, '.mk-tile');
  const t0 = (await active(page)).text;
  await page.keyboard.press('ArrowRight');
  assert.notEqual((await active(page)).text, t0, 'ArrowRight moves to the next tile');
  const name = await page.evaluate(() => document.activeElement.querySelector('.mk-name, strong, h3')?.textContent || '');
  await page.keyboard.press('Enter'); await page.waitForTimeout(200);
  assert.ok(await page.evaluate(() => document.querySelector('dialog.mk-sheet').open), 'Enter opens the sheet');
  assert.ok(await page.evaluate(() => !!document.activeElement.closest('dialog.mk-sheet')), 'focus in the sheet');
  if (name) assert.equal(await page.evaluate(() => document.getElementById('mk-sheet-name').textContent), name.trim(), 'sheet named after the tile');
  await page.keyboard.press('Escape'); await page.waitForTimeout(150);
  assert.ok(await page.evaluate(() => document.activeElement.classList.contains('mk-tile')), 'focus back on a tile');
  await done(page);
});

test('agent roster: arrow keys change the selected agent (RGAA 7.1)', async () => {
  const page = await open('index');
  await tabTo(page, 'button.bot');
  const a = (await active(page)).text;
  await page.keyboard.press('ArrowRight'); await page.waitForTimeout(150);
  assert.notEqual((await active(page)).text, a, 'focus moved to the next agent');
  await done(page);
});

test('no single-key shortcut fires outside a field (RGAA 12.10)', async () => {
  for (const p of ['index', 'product', 'extensions']) {
    const page = await open(p);
    await page.keyboard.press('Tab');   // focus on the skip link, outside any field
    const before = await page.evaluate(() => ({ a: document.activeElement.outerHTML.slice(0, 80), d: document.querySelectorAll('dialog[open], .pal:not([hidden])').length, u: location.href, still: document.documentElement.className }));
    for (const k of 'abcdefghijklmnopqrstuvwxyz0123456789/?.,;[]-='.split('')) await page.keyboard.press(k === '/' ? 'Slash' : k);
    const later = await page.evaluate(() => ({ a: document.activeElement.outerHTML.slice(0, 80), d: document.querySelectorAll('dialog[open], .pal:not([hidden])').length, u: location.href, still: document.documentElement.className }));
    assert.deepEqual(later, before, `${p}: printable keys alone change nothing`);
    await done(page);
  }
});
