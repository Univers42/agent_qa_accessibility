// Lighthouse accessibility category, phone and desktop, for every page given.
//
//   node tools/a11y/lighthouse.mjs --base http://localhost:4400/site/ --pages index,product --out DIR
//
// Lighthouse runs a subset of axe-core plus its own manual-check list. A score of 100 means "no automated
// failure found", never "accessible": it is one signal among the engines in audit.mjs and the manual RGAA tests.
// Chrome comes from CHROME_PATH (default /bin/google-chrome). Reports: DIR/lh-<page>-<mobile|desktop>.json.
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const base = arg('base', 'http://localhost:4400/site/'), pages = arg('pages', 'index').split(','), out = arg('out', join(here, 'out'));
mkdirSync(out, { recursive: true });
const lhPkg = createRequire(join(here, 'package.json')).resolve('lighthouse/package.json');
const bin = join(dirname(lhPkg), JSON.parse(readFileSync(lhPkg, 'utf8')).bin.lighthouse);
const env = { ...process.env, CHROME_PATH: process.env.CHROME_PATH || '/bin/google-chrome' };

const rows = [];
for (const p of pages) {
  const url = base + (p === 'index' ? 'index.html' : p + '.html');
  const row = [p];
  for (const mode of ['mobile', 'desktop']) {
    const file = join(out, `lh-${p}-${mode}.json`);
    execFileSync(bin, [url, '--only-categories=accessibility', '--output=json', `--output-path=${file}`, '--quiet',
      '--chrome-flags=--headless=new --no-sandbox', ...(mode === 'desktop' ? ['--preset=desktop'] : [])], { env, stdio: ['ignore', 'ignore', 'pipe'] });
    const r = JSON.parse(readFileSync(file, 'utf8'));
    const cat = r.categories.accessibility;
    const failed = cat.auditRefs.map(a => r.audits[a.id]).filter(a => a.score === 0).map(a => a.id);
    row.push(Math.round(cat.score * 100), failed.join(' ') || '-');
  }
  rows.push(row);
}
writeFileSync(join(out, 'lighthouse.json'), JSON.stringify(rows.map(([page, m, mf, d, df]) => ({ page, mobile: m, mobileFailed: mf, desktop: d, desktopFailed: df })), null, 1));
console.log('page            mobile  desktop  failed audits');
rows.forEach(([p, m, mf, d, df]) => console.log(p.padEnd(16) + String(m).padEnd(8) + String(d).padEnd(9) + [...new Set([mf, df].filter(x => x !== '-'))].join(' ')));
