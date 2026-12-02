# Accessibility rules for any UI change (RGAA 4.1.2 / WCAG 2.1 AA)

Applies to every edit of HTML, CSS, JS or components. The PostToolUse hook lints the edited file; the Stop hook
asks for measurements when UI files changed.

1. Native first: `<button>` for actions, `<a href>` for navigation, `<label for>` for fields, `<dialog>` for modals,
   `<details>` for disclosures. ARIA only to add what HTML cannot say, and then the full pattern (keys, states).
2. Every interactive element: reachable with Tab, operable with Enter/Space (and arrows inside composite widgets),
   visible focus with >= 3:1 contrast, name that contains its visible text, no keyboard trap.
3. Text contrast >= 4.5:1 (>= 3:1 from 24 px, or 18.5 px bold); controls and meaningful graphics >= 3:1. Measure
   on pixels when text sits on images, gradients or glass.
4. Images: `alt=""` for decoration, real alternative for information; complex images get a long description;
   `role="img"` + `aria-label` for CSS/SVG/canvas illustrations that inform; `aria-hidden="true"` for decoration.
5. Structure: one `h1`, logical heading levels, landmarks (`header`, `nav`, `main`, `footer`), `lang` on `html` and
   on passages in another language, unique and meaningful `<title>`.
6. Forms: visible label next to the field, required state before submit, errors with `role="alert"` naming the
   field and giving a fix example, `aria-invalid`, `autocomplete` on personal data fields.
7. Motion: nothing moves, blinks or scrolls by itself for more than 5 s without a pause control; honour
   `prefers-reduced-motion`; provide a site-wide pause; no autoplay with sound.
8. Media: transcript for audio/video, captions for speech, audio description when the picture carries information,
   controls reachable by keyboard.
9. Layout: no horizontal page scroll at 320 px; text spacing overrides (WCAG 1.4.12) cut nothing; 200 % zoom loses
   nothing; content shown on hover/focus is dismissable (Escape), hoverable and persistent.
10. Never mark something done without a re-run of the tools on the changed pages, at desktop and phone width.
