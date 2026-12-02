// Stop hook: before the agent ends a turn in which it changed UI files, remind it of the evidence it owes.
// It reads the transcript path the harness gives and looks for UI edits and for runs of the audit tools.
import fs from 'node:fs';
let input = {};
try { input = JSON.parse(fs.readFileSync(0, 'utf8') || '{}'); } catch { process.exit(0); }
if (input.stop_hook_active) process.exit(0);
let t = '';
try { t = fs.readFileSync(input.transcript_path, 'utf8').slice(-400000); } catch { process.exit(0); }
const edited = /"file_path":"[^"]+\.(html?|css|m?js|jsx|tsx|vue|svelte|astro)"/.test(t) && /"name":"(Write|Edit|MultiEdit)"/.test(t);
if (!edited) process.exit(0);
const ran = k => new RegExp(`tools/${k}\\.mjs`).test(t);
const missing = ['audit', 'keyboard', 'contrast'].filter(k => !ran(k));
if (missing.length) {
  process.stdout.write(JSON.stringify({ decision: 'block', reason: `UI files changed but no measurement was run for: ${missing.map(m => 'tools/' + m + '.mjs').join(', ')}. Run them on the changed pages (desktop and 390 px) and report the numbers, or say plainly why they could not run. Never report a fix as done without a re-measure.` }));
}
