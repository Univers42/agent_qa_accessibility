// Template: keyboard-only scenarios for a new site. Copy to tests/, set PAGES, then add one test per widget
// (menus, dialogs, tabs, carousels, players, forms) using only page.keyboard. See examples/ for a full suite.
//
//   A11Y_BASE=http://127.0.0.1:4400/ node --test --test-concurrency=1 "tests/*.test.mjs"   (a glob: Node 24 reads a bare directory as a module)
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const pw = createRequire(join(here, '../package.json'))('playwright');
const BASE = process.env.A11Y_BASE || 'http://127.0.0.1:4400/';
const PAGES = (process.env.A11Y_PAGES || 'index').split(',');
const url = p => BASE + p + '.html';
let browser;
before(async () => { browser = await pw.chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, args: ['--no-sandbox'] }); });
after(async () => { await browser.close(); });

async function open(p, { width = 1440, height = 900 } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height }, reducedMotion: 'reduce' });
  const page = await ctx.newPage();
  page.errors = []; page.on('pageerror', e => page.errors.push(String(e)));
  await page.goto(url(p), { waitUntil: 'load' });
  return page;
}
const is = (page, sel) => page.evaluate(sel => !!document.activeElement && document.activeElement.matches(sel), sel);
async function tabTo(page, sel, max = 400) {
  for (let i = 0; i < max; i++) { await page.keyboard.press('Tab'); if (await is(page, sel)) return; }
  throw new Error(`Tab never reached ${sel}`);
}
const done = async page => { assert.deepEqual(page.errors, [], 'no script error'); await page.context().close(); };

test('first Tab reaches a visible skip link to the main content (RGAA 12.7)', async () => {
  for (const p of PAGES) {
    const page = await open(p);
    await page.keyboard.press('Tab');
    assert.ok(await page.evaluate(() => { const a = document.activeElement; return a.tagName === 'A' && /^#/.test(a.getAttribute('href') || '') && a.getBoundingClientRect().width > 10; }), `${p}: skip link first`);
    await done(page);
  }
});

test('printable keys alone trigger nothing outside a field (RGAA 12.10)', async () => {
  for (const p of PAGES) {
    const page = await open(p);
    await page.keyboard.press('Tab');
    const snap = () => page.evaluate(() => [document.activeElement.outerHTML.slice(0, 80), document.querySelectorAll('dialog[open],[aria-modal="true"]:not([hidden])').length, location.href].join('|'));
    const before = await snap();
    for (const k of 'abcdefghijklmnopqrstuvwxyz0123456789'.split('')) await page.keyboard.press(k);
    await page.keyboard.press('Slash');
    assert.equal(await snap(), before, `${p}: single keys changed something`);
    await done(page);
  }
});

// Add, per widget: open with Enter/Space, move with arrows, Escape closes, focus returns to the trigger,
// focus stays inside modal dialogs, states (aria-expanded, aria-selected, aria-pressed) follow.
