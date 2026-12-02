// PostToolUse(Write|Edit|MultiEdit) hook: fast static accessibility lint on the file just edited.
// It never blocks; it returns findings as context so the agent fixes them before moving on.
// Patterns are the ones that broke real audits (RGAA criterion in brackets). A finding is a lead, not a verdict:
// confirm with the browser tools (tools/audit.mjs, keyboard.mjs, contrast.mjs) before and after the fix.
import fs from 'node:fs';
import path from 'node:path';

let input = {};
try { input = JSON.parse(fs.readFileSync(0, 'utf8') || '{}'); } catch { process.exit(0); }
const file = input.tool_input?.file_path;
if (!file || !fs.existsSync(file) || !/\.(html?|css|m?js|jsx|tsx|vue|svelte|astro)$/.test(file)) process.exit(0);
const src = fs.readFileSync(file, 'utf8');
const ext = path.extname(file);
const rules = [
  [/<img(?![^>]*\balt=)[^>]*>/gi, '[1.1] <img> without alt: add alt="" if decorative, a text alternative if it informs.', /html|jsx|tsx|vue|svelte|astro/],
  [/outline\s*:\s*(none|0)\b(?![^}]*(box-shadow|border|outline-color))/gi, '[10.7] outline removed with no replacement in the same rule: keep a visible focus (outline or a 3:1 ring).', /css|html|astro|vue|svelte/],
  [/tabindex\s*=\s*["']?[1-9]/gi, '[12.8] positive tabindex: it breaks the tab order. Use 0 or reorder the DOM.', /./],
  [/<(div|span|li|p|img)\b[^>]*\bonclick=/gi, '[7.1/7.3] click handler on a non-interactive element: use <button> or <a href>.', /./],
  [/aria-hidden=["']true["'][^>]*>(?:(?!<\/).)*<(a|button|input|select|textarea)\b/gis, '[7.1] focusable element inside aria-hidden="true".', /html|jsx|tsx|vue|svelte|astro/],
  [/<(b|i|u|font|center|blink|marquee)(\s[^>]*)?>/gi, '[8.9] presentational tag: use <strong>/<em> for meaning or a <span> with CSS for looks.', /html|jsx|tsx|vue|svelte|astro/],
  [/\bautoplay\b(?![^>]*\bmuted\b)/gi, '[4.10/13.8] autoplay with sound or without a way to stop: no autoplay, or muted + pause control.', /html|jsx|tsx|vue|svelte|astro/],
  [/user-scalable\s*=\s*no|maximum-scale\s*=\s*1(\.0)?\b/gi, '[10.4] zoom blocked in the viewport meta.', /./],
  [/placeholder=["'][^"']+["'](?![^>]*(aria-label|aria-labelledby|\bid=|title=))/gi, '[11.1] field with a placeholder and maybe no label: placeholder is not a label.', /html|jsx|tsx|vue|svelte|astro/],
  [/<a\b(?![^>]*\bhref=)[^>]*>/gi, '[6.1/7.3] <a> without href is not focusable: use <button> for actions.', /html|jsx|tsx|vue|svelte|astro/],
  [/<(h[1-6]|button|a|label|p|th)\b[^>]*>\s*<\/\1>/gi, '[9.1/6.2/11.1] empty heading, button, link, label or cell: give it text (or remove it).', /html|jsx|tsx|vue|svelte|astro/],
  [/role=["'](button|link|tab|checkbox|switch|menuitem)["'](?![^>]*tabindex)/gi, '[7.1] ARIA widget role on a non-focusable element: add tabindex="0" and key handlers, or use the native element.', /html|jsx|tsx|vue|svelte|astro/],
  [/display\s*:\s*none[^}]*\}[^{]*\b(label|legend|caption)\b/gi, '[11.1] a label-like element hidden with display:none disappears for screen readers too: use a visually-hidden class.', /css/],
  [/clip-path\s*:\s*inset\(50%\)(?![^}]*clip\s*:)/gi, 'visually-hidden with clip-path only: some checkers (IBM) treat it as hidden from everyone. Use the clip: rect(0 0 0 0) pattern.', /css|html/],
  [/animation[^;]*infinite/gi, '[13.8] infinite animation: it must stop within 5 s or have a pause control and honour prefers-reduced-motion.', /css|html|js/],
  [/addEventListener\(\s*['"]keydown['"][^)]*\)\s*[^;]*e\.key\s*===\s*['"][a-z\/?]['"]/gi, '[12.10] single-key shortcut: it needs a way to turn it off or remap it, or to work only when the widget has focus.', /js|jsx|tsx|vue|svelte|astro|html/]
];
const lines = src.split('\n');
const lineOf = i => src.slice(0, i).split('\n').length;
const out = [];
for (const [re, msg, kinds] of rules) {
  if (!kinds.test(ext)) continue;
  for (const m of src.matchAll(re)) { out.push(`  L${lineOf(m.index)} ${msg}`); if (out.length > 14) break; }
}
if (out.length) process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PostToolUse', additionalContext: `Accessibility lint for ${path.basename(file)} (leads to confirm in a browser):\n` + [...new Set(out)].slice(0, 15).join('\n') } }));
