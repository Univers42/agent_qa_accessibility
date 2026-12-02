# agent_qa_accessibility

An accessibility QA agent for websites: it **assesses, audits and repairs** pages to **RGAA 4.1.2** (the French
legal framework) and **WCAG 2.1 AA** (EN 301 549), and backs every claim with a measurement.

It is a harness for Claude Code (and any agent that reads `AGENTS.md`): a skill with the method, an agent
definition, rules, hooks that lint every UI edit and refuse to end a turn without measurements, MCP servers for
live browser inspection, and command-line tools that produce JSON evidence.

Born on the ASAP site audit (2 December 2026). The `examples/` keyboard suite is that site's, kept as a model.

## Quick start

```sh
npm ci                                   # pinned engines: axe-core, HTML_CodeSniffer, IBM ace, vnu, Lighthouse, Playwright
export CHROME_PATH=/bin/google-chrome     # or a Playwright Chromium
npx playwright install firefox            # optional, for the Firefox run (set PLAYWRIGHT_BROWSERS_PATH to a big disk)
python3 -m http.server 4400 --bind 127.0.0.1 --directory <site>   # serve the site locally
B=http://127.0.0.1:4400/ P=index,contact,accessibility,sitemap
node tools/audit.mjs      --base $B --pages $P --out out/base
node tools/contrast.mjs   --base $B --pages $P --out out/base --width 390 --height 844
node tools/contrast.mjs   --base $B --pages $P --out out/base --states 1
node tools/nontext.mjs    --base $B --pages $P --out out/base
node tools/keyboard.mjs   --base $B --pages $P --out out/base
node tools/modes.mjs      --base $B --pages $P --out out/base
node tools/lighthouse.mjs --base $B --pages $P --out out/base
node tools/inventory.mjs  --base $B --pages $P --out out/inv
```

Page names map to `<base><name>.html` (`index` → `index.html`).

## Tools and why each one exists

| Tool | Checks | RGAA |
|---|---|---|
| `tools/audit.mjs` | axe-core, HTML_CodeSniffer (WCAG2AA), IBM Equal Access (WCAG 2.1), W3C Nu validator on the generated DOM, Chrome DevTools Issues; Chrome or Firefox, any width | many; 8.2 |
| `tools/contrast.mjs` | text contrast measured on rendered pixels (text over images, gradients, glass, placeholders), occlusion-aware; `--states 1` measures every opened state (menus, dialogs, tabs, players, form errors, details, shortcuts) | 3.2 |
| `tools/nontext.mjs` | non-text contrast on rendered pixels: icon-only controls and form field edges | 3.3 |
| `tools/inventory.mjs` | per-page dump of everything a person must judge (alternatives, link names and pairs, headings, landmarks, languages, fields, media, tables, new windows) | 1, 6, 8, 9, 11, 12, 13 (relevance) |
| `tools/keyboard.mjs` | Tab walk with no mouse: reachability, traps, focus visible on pixels, focus contrast, focus hidden under overlays, positive tabindex, mouse-only lookalikes; `--forced 1` for contrast themes | 7.3, 10.7, 12.8, 12.9 |
| `tools/modes.mjs` | 320 px reflow, 200 % zoom, text spacing, forced colours dark/light, CSS off, motion frame meter | 10.2, 10.4, 10.11, 10.12, 13.8 |
| `tools/lighthouse.mjs` | Lighthouse accessibility category, phone and desktop | signal only |
| `tools/asqatasun/` | Asqatasun 6 (RGAA 4.1.2 engine) in Docker, scenario API | numbered RGAA tests |
| `tools/tts/` | Piper TTS + ffmpeg in Docker: audio-described MP4 from a WebVTT description track | 4.5 |
| `examples/*.test.mjs` | `node --test` keyboard-only scenarios for every widget (menus, dialogs, tabs, players, forms) | 7.1, 7.3, 12.9, 12.10, 4.x, 11.x |

None of them replaces the manual tests with screen readers. See `.claude/skills/rgaa-audit/SKILL.md`.

## Harness layout

```
AGENTS.md / CLAUDE.md                 how an agent must work here (short)
.claude/skills/rgaa-audit/SKILL.md    the method: environment, sample, measure, repair rules, manual tests, report
.claude/agents/a11y-auditor.md        the agent: scope → baseline → triage → repair → re-measure → manual → report
.claude/rules/accessibility.md        rules for any UI edit
.claude/hooks/a11y-lint.mjs           PostToolUse: static lint of the edited file (alt, outline, tabindex, b/i/u…)
.claude/hooks/a11y-stop.mjs           Stop: blocks the end of a turn that changed UI without running the tools
.claude/settings.json                 hook wiring and tool permissions
.mcp.json                             chrome-devtools-mcp 1.11.0 and Playwright MCP, pinned
docs/rgaa-cheatsheet.md               13 themes: what they ask, which tool, what stays manual
templates/                            accessibility statement (official structure), audit grid CSV
```

## Rules of honesty

A report states the tool, version, command, date and pages for every number. "Accessible", "compliant" or a
rate are written only from a complete RGAA grid including assistive-technology tests. Until then the legal status
is "non conforme" (no complete audit) or "partiellement conforme" (rate ≥ 50 %). Never fake a pass.
