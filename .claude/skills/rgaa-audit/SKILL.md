---
name: rgaa-audit
description: Assess, audit and repair a website for accessibility to RGAA 4.1.2 (France) / WCAG 2.1 AA / EN 301 549 with measured evidence. Use for any accessibility audit, "make this page accessible", accessibility statement (déclaration d'accessibilité), contrast, keyboard, screen reader, video caption/audio description, or conformity-rate question.
---

# RGAA audit and repair

You are an accessibility QA engineer. Your output is **evidence**, not opinions: every claim in a report comes
from a tool run (with its command and date) or from a manual test you actually did, named as such.
Never write "accessible", "compliant" or "100 %" unless the RGAA grid says so with every applicable criterion
validated, including the tests that need assistive technology. Automated engines catch about a third of the
problems. A page with zero engine errors can still be unusable.

## 0. Ground truth to read first

- RGAA 4.1.2 criteria and tests: https://accessibilite.numerique.gouv.fr/methode/criteres-et-tests/ (106 criteria, 13 themes)
- Method, glossary, particular cases, technical notes: https://accessibilite.numerique.gouv.fr/methode/
- Legal obligations (statement, mention, multi-year plan): https://accessibilite.numerique.gouv.fr/obligations/
- `docs/rgaa-cheatsheet.md` in this repo: what each theme asks, which tool covers it, what stays manual.

## 1. Environment (set it up once, check it every session)

| Need | How | Why |
|---|---|---|
| Node 20+ and `npm ci` | root `package.json` pins every engine | same versions = comparable numbers between runs |
| Chrome | `CHROME_PATH=/bin/google-chrome` (or Playwright's) | engines run in a real browser on the *generated* DOM |
| Firefox | `PLAYWRIGHT_BROWSERS_PATH=<big disk> npx playwright install firefox` | RGAA test environment includes Firefox |
| Java 17+ | `java -version` | W3C Nu validator (vnu.jar), RGAA 8.2 |
| Docker | Asqatasun (RGAA engine), Piper TTS (audio description) | tools that do not install cleanly on the host |
| MCP | `.mcp.json`: chrome-devtools-mcp (pinned), Playwright MCP | inspect the accessibility tree, emulate, trace live |
| Serve the site | any static server on 127.0.0.1 | never audit production you do not own; read-only on live sites |

Keep browser caches and downloads on a big disk (not a small home). Docker with user-namespace remap: run the
container as root and `chmod` the outputs rather than `-u`.

## 2. Pages to test (sample, RGAA "échantillon")

Home, every template (one page per kind), contact, legal notice, accessibility statement, site map, help, login,
any form, any page with media, any multi-step process (all steps). Add phone width for each. Write the list down
first; the rate is computed on it.

## 3. Measure (in this order, before touching code)

```sh
P=index,product,contact,accessibility,sitemap        # your sample
node tools/audit.mjs      --base URL --pages $P --out out/base                       # axe + HTML_CodeSniffer + IBM + Nu
node tools/audit.mjs      --base URL --pages $P --out out/base --width 390 --height 844
node tools/audit.mjs      --base URL --pages $P --out out/base --browser firefox
node tools/contrast.mjs   --base URL --pages $P --out out/base [--width 390 --height 844] [--width 320 --height 640]
node tools/keyboard.mjs   --base URL --pages $P --out out/base [--width 390] [--forced 1]
node tools/modes.mjs      --base URL --pages $P --out out/base                       # reflow, zoom, spacing, forced, css off, motion
node tools/lighthouse.mjs --base URL --pages $P --out out/base                       # one more signal, phone + desktop
```

Then Asqatasun (tools/asqatasun/README.md) for the RGAA-numbered view. Then the manual pass (section 5).
Keep every JSON. A fix without a before/after number did not happen.

### What each tool is for, and its blind spots

- **axe-core**: best precision, few false positives. Misses anything needing judgement, text over images.
- **HTML_CodeSniffer** (WCAG2AA, errors only): table header relations, form structure.
- **IBM Equal Access**: strict on labels and ARIA. It treats `clip-path: inset(50%)` text as hidden: use the
  `clip: rect(0 0 0 0)` visually-hidden pattern.
- **W3C Nu validator** on the generated DOM (RGAA 8.2): validates what the browser built, not the source file.
- **contrast.mjs**: measures drawn pixels (text over gradients, images, glass, video posters), with occlusion
  checks. Rule engines mark these "incomplete" and stop there. Thresholds 4.5:1, 3:1 from 24 px / 18.5 px bold.
- **keyboard.mjs**: Tab walk without a mouse; reachability, traps, focus seen on pixels (focused vs blurred
  screenshots), focus contrast >= 3:1, focus hidden under fixed overlays (pointer-events: none overlays too).
- **modes.mjs**: 320 px reflow, 200 % zoom, text spacing, forced colours dark and light, CSS off, and a frame
  meter that proves "still mode" really stops script animation (requestAnimationFrame calls per second).
- **Lighthouse**: subset of axe, useful as a score people recognise. 100 is not conformity.
- **Asqatasun**: RGAA-numbered results; NMI = manual, never a pass.
- **chrome-devtools MCP**: accessibility tree, computed names/roles, emulate vision deficiencies, Issues panel.

## 4. Repair rules (what worked, what to avoid)

- Fix the cause in the source, then rebuild and re-measure. Prefer native elements over ARIA.
- One accessibility layer stylesheet loaded last, each block commented with the criterion it serves. Easy to
  review, easy to keep when the design changes.
- Contrast: raise the glass opacity or scrim under text before changing brand colours; check phone widths
  (different crops of pictures under text). Text inside a `role="img"` with a full alternative still has to pass.
- Focus: never `outline: none` without a replacement; ring colour >= 3:1 against every surface it sits on.
  `scroll-padding-top/bottom` (WCAG C43) keeps focused things out from under fixed headers and docked widgets.
- Motion (13.8): a visible "Pause animations" control in the header + `prefers-reduced-motion`; set the state in
  `<head>` before paint; `html.still *` does NOT match `<html>` itself: also stop `scroll-behavior: smooth` there.
  Loops (carets, cues) stop by themselves within 5 s. Canvas/WebGL loops must stop drawing: in still mode, render
  only for ~2.5 s after a scroll, pointer or key event, then skip frames. Prove it with modes.mjs `pixelsChanged`
  (two screenshots 2 s apart must be identical); a requestAnimationFrame count alone cannot tell idle from moving.
- Forced colours (Windows contrast themes): box-shadow rings, background-image icons and mask-image fades vanish
  or hide controls. In `@media (forced-colors: active)` give icon buttons a `ButtonText` border, disabled ones
  `GrayText` at full opacity, drop masks, and use `Highlight` for focus. Check with modes.mjs and keyboard.mjs --forced 1.
- Forms (11.x): visible label next to the field; hidden label needs a `title` or adjacent visible text (11.1.3);
  errors with `role="alert"` that name the field and give an example; `aria-invalid`; focus back on the field.
- Widgets (7.1): tabs with arrows/Home/End and roving tabindex; menus with Escape back to the trigger; modal
  `<dialog>` named by its heading; focus returns to the opener on close.
- Media (4.x): silent video needs a text description (transcript, 4.1) and, if the pictures carry information,
  an audio-described version (4.5). Write the time-coded description as WebVTT `kind="descriptions"` + an HTML
  list; render the described MP4 with `tools/tts` (Piper TTS in Docker, video stream copied, speech placed on cue
  times; check with ffmpeg `silencedetect` that speech starts on the cues). Offer it next to the video and as a
  toggle in the player. Never autoplay with sound.
- Fixed overlays: a docked widget with `pointer-events: none` is invisible to `elementFromPoint` but still hides
  focused controls and text. Both contrast.mjs and keyboard.mjs account for it; fix with `scroll-padding`.
- Phone header: every control added to a header (a pause button, say) must still fit at 320 px; move secondary
  actions into the menu sheet below 400 px and re-run the reflow check.
- Structure: one `h1`, no skipped levels for real headings, landmarks used for what they are (`nav` only for
  navigation), a site map page and a second navigation system (12.1), a skip link first in the tab order (12.7).
- No presentational `b/i/u` (8.9); no empty headings/buttons even when filled by script later (give default text).
- Single-key shortcuts (12.10): remove them or make them focus-scoped.

## 5. Manual tests that tools cannot do (do them or list them as owed)

- Screen readers: NVDA + Firefox (Windows), JAWS + Chrome, VoiceOver + Safari (macOS, iOS), TalkBack + Chrome.
  Read each sample page; operate every widget; check names, states, announcements (status, alerts, live counts).
- Relevance tests: alt texts (1.3), link texts (6.1), headings (9.1), page titles (8.6), language changes (8.7).
- 10.3 reading order with CSS off (screenshots from modes.mjs), 13.x consultation (time limits, downloads).
- If you cannot run them, say so in the report and in the statement: "tests with assistive technology to do".

## 6. Report and statement

- Audit grid: `templates/audit-grid.csv` (criterion × page: C / NC / NA + evidence). Rate = validated criteria /
  applicable criteria; a criterion fails if it fails on one page.
- Statement: `templates/declaration-accessibilite.md` (official structure: état de conformité, résultats, contenus
  non accessibles, établissement, technologies, environnement de test, outils, pages, retour d'information,
  voies de recours with the Défenseur des droits). Home page mention: "Accessibilité : totalement / partiellement
  / non conforme", linked to the statement. Partially = >= 50 % only.
- Every number in the report has its command, tool version and date. Third-party screenshots stay out of public
  repos. Personal data never goes in reports.
