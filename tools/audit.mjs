// Multi-engine accessibility audit for static pages, used for RGAA 4.1 (WCAG 2.1 A + AA) checks.
//
//   node tools/a11y/audit.mjs --base http://localhost:4400/site/ --pages index,product --out /some/dir \
//        [--browser chrome|firefox] [--width 1440] [--height 900]
//
// Engines (each is independent, so one engine's blind spot is often another's hit):
//   axe-core 4.14         WCAG 2.0/2.1/2.2 A+AA rules and best practices
//   HTML_CodeSniffer 2.5  WCAG2AA standard, errors only (warnings and notices need a person)
//   IBM Equal Access 4.0  WCAG 2.1 A+AA rule set, violations only
//   W3C Nu validator      RGAA 8.2: validity of the *generated* source (DOM after scripts ran)
//   Chrome Issues         DevTools Issues panel via CDP (Audits domain), Chrome only
// Lighthouse runs separately (lighthouse.mjs). None of these replaces the manual RGAA tests: see the audit grid.
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const req = createRequire(join(here, 'package.json'));
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const base = arg('base', 'http://localhost:4400/site/');
const pages = arg('pages', 'index').split(',');
const out = arg('out', join(here, 'out'));
const which = arg('browser', 'chrome');
const W = +arg('width', 1440), H = +arg('height', 900);
mkdirSync(join(out, 'dom'), { recursive: true });

const pw = req('playwright');
const axePath = req.resolve('axe-core/axe.min.js');
const htmlcsPath = req.resolve('html_codesniffer/build/HTMLCS.js');
const acePath = join(dirname(req.resolve('accessibility-checker-engine/package.json')), 'ace.js');
const vnu = join(dirname(req.resolve('vnu-jar/package.json')), 'build/dist/vnu.jar');

const launch = which === 'firefox'
  ? pw.firefox.launch()
  : pw.chromium.launch({ executablePath: process.env.CHROME_PATH || '/bin/google-chrome', args: ['--no-sandbox'] });
const browser = await launch;
const ctx = await browser.newContext({ viewport: { width: W, height: H } });
const report = { base, browser: which, width: W, height: H, date: new Date().toISOString(), pages: {} };

for (const p of pages) {
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  // Chrome's own checks (DevTools > Issues): missing labels, form-field ids, low contrast, deprecated ARIA, CSP…
  const issues = [];
  if (which !== 'firefox') {
    const cdp = await ctx.newCDPSession(page);
    cdp.on('Audits.issueAdded', ({ issue }) => { const d = issue.details || {}; const k = Object.keys(d)[0]; issues.push(issue.code + (k && d[k].violatingNodeAttribute ? ' ' + d[k].violatingNodeAttribute : '') + (k && d[k].violationType ? ' ' + d[k].violationType : '') + (k && d[k].errorType ? ' ' + d[k].errorType : '')); });
    await cdp.send('Audits.enable');
  }
  const url = base + (p === 'index' ? 'index.html' : p + '.html');
  await page.goto(url, { waitUntil: 'load' });
  await page.waitForTimeout(1500);
  // Walk the page so scroll-revealed and lazily built parts exist, then return to the top.
  await page.evaluate(async () => {
    for (let y = 0; y < document.documentElement.scrollHeight; y += innerHeight * 0.8) { scrollTo(0, y); await new Promise(r => setTimeout(r, 60)); }
    scrollTo(0, document.documentElement.scrollHeight); await new Promise(r => setTimeout(r, 400)); scrollTo(0, 0);
  });
  await page.waitForTimeout(1200);
  const r = { url, errors, chromeIssues: issues };

  await page.addScriptTag({ path: axePath });
  r.axe = await page.evaluate(async () => {
    const res = await axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'] }, resultTypes: ['violations', 'incomplete'] });
    const pick = v => ({ id: v.id, impact: v.impact, tags: v.tags.filter(t => /^wcag\d/.test(t)), help: v.help, nodes: v.nodes.map(n => ({ target: n.target.join(' '), summary: (n.failureSummary || '').slice(0, 300) })) });
    return { violations: res.violations.map(pick), incomplete: res.incomplete.map(pick) };
  });

  await page.addScriptTag({ path: htmlcsPath });
  r.htmlcs = await page.evaluate(() => new Promise(done => {
    HTMLCS.process('WCAG2AA', document, () => {
      const path = el => { const s = []; for (let n = el; n && n.nodeType === 1 && s.length < 5; n = n.parentElement) s.unshift(n.tagName.toLowerCase() + (n.id ? '#' + n.id : n.classList.length ? '.' + [...n.classList].slice(0, 2).join('.') : '')); return s.join(' > '); };
      const m = HTMLCS.getMessages();
      done({ errors: m.filter(x => x.type === 1).map(x => ({ code: x.code, msg: x.msg.slice(0, 240), el: x.element && x.element.nodeType === 1 ? path(x.element) : String(x.element && x.element.nodeName) })), warnings: m.filter(x => x.type === 2).length, notices: m.filter(x => x.type === 3).length });
    });
  }));

  await page.addScriptTag({ path: acePath });
  r.ibm = await page.evaluate(async () => {
    const c = new ace.Checker();
    let rep;
    try { rep = await c.check(document, ['WCAG_2_1']); } catch (e) { rep = await c.check(document, ['IBM_Accessibility']); }
    const bad = rep.results.filter(x => x.value[0] === 'VIOLATION' && x.value[1] === 'FAIL');
    const review = rep.results.filter(x => x.value[0] === 'VIOLATION' && (x.value[1] === 'POTENTIAL' || x.value[1] === 'MANUAL'));
    const pick = x => ({ rule: x.ruleId, msg: (x.message || '').slice(0, 240), path: x.path && (x.path.dom || '').slice(-140) });
    return { violations: bad.map(pick), needsReview: review.length, reviewRules: [...new Set(review.map(x => x.ruleId))] };
  });

  // Generated source for the validator. Elements added only by these audit scripts are removed first.
  const dom = await page.evaluate(() => {
    document.querySelectorAll('#HTMLCS-wrapper, link[href*="HTMLCS"], style[data-htmlcs]').forEach(n => n.remove());
    return '<!DOCTYPE html>\n' + document.documentElement.outerHTML;
  });
  writeFileSync(join(out, 'dom', p + '.html'), dom);
  report.pages[p] = r;
  await page.close();
}
await browser.close();

// RGAA 8.2: validate the generated source of every page in one validator run.
let vn = { messages: [] };
try {
  const res = execFileSync('java', ['-jar', vnu, '--format', 'json', '--exit-zero-always', ...pages.map(p => join(out, 'dom', p + '.html'))], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64e6 });
  vn = JSON.parse(res || '{"messages":[]}');
} catch (e) { vn = JSON.parse(e.stderr || e.stdout || '{"messages":[]}'); }
for (const p of pages) {
  const mine = vn.messages.filter(m => (m.url || '').endsWith('/' + p + '.html'));
  report.pages[p].vnu = { errors: mine.filter(m => m.type === 'error').map(m => ({ line: m.lastLine, msg: m.message.slice(0, 240), extract: (m.extract || '').slice(0, 120) })), warnings: mine.filter(m => m.type !== 'error').map(m => m.message.slice(0, 160)) };
}

writeFileSync(join(out, `audit-${which}-${W}.json`), JSON.stringify(report, null, 1));
const rows = pages.map(p => { const r = report.pages[p]; return [p, r.axe.violations.reduce((a, v) => a + v.nodes.length, 0) + ` (${r.axe.violations.length} rules)`, r.htmlcs.errors.length, r.ibm.violations.length, r.vnu.errors.length, r.errors.length, r.chromeIssues.length]; });
console.log(`${which} ${W}x${H}\npage            axe-nodes(rules)  htmlcs  ibm  nu-errors  js-errors  chrome-issues`);
rows.forEach(r => console.log(r[0].padEnd(16) + String(r[1]).padEnd(18) + String(r[2]).padEnd(8) + String(r[3]).padEnd(5) + String(r[4]).padEnd(11) + String(r[5]).padEnd(11) + r[6]));
