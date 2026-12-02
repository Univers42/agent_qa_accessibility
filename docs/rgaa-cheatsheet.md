# RGAA 4.1.2 — 13 themes, what they ask, how to check

Source: https://accessibilite.numerique.gouv.fr/methode/criteres-et-tests/ (106 criteria). Status per criterion
and page: C (conforme), NC (non conforme), NA (non applicable). Rate = C / (C + NC) over criteria; a criterion is
NC if it fails on any page of the sample. Levels A and AA only (AAA criteria are optional, see the AAA list).
The criterion texts and levels in `templates/audit-grid.csv` are quoted from RGAA 4.1.2 (DINUM, Licence Ouverte /
Open Licence Etalab 2.0). Status AT = code and tools pass, the screen-reader restitution test is owed.

| # | Theme | What it asks (short) | Automated help | Stays manual |
|---|---|---|---|---|
| 1 | Images | alternative present (1.1), decorative ignored (1.2), alternative relevant (1.3), captcha (1.4-1.5), long descriptions (1.6-1.7), text in images (1.8), captions (1.9) | audit.mjs (missing alt, role=img names), inventory.mjs (every image and its alternative) | relevance of every alternative |
| 2 | Frames | iframe title, relevant | audit.mjs | relevance |
| 3 | Colours | info not by colour alone (3.1), text contrast 4.5/3 (3.2), UI and graphics contrast 3:1 (3.3) | contrast.mjs (pixels, --states 1 for opened states), nontext.mjs (icons, field edges), keyboard.mjs (focus ring contrast), modes.mjs forced colours | colour-only meaning |
| 4 | Media | transcript (4.1), captions (4.3), audio description (4.5), identification (4.7), controls by keyboard (4.11), no autoplay sound (4.10), alternatives for non-temporal media | examples tests (players), tools/tts | relevance of transcripts and descriptions |
| 5 | Tables | data tables have caption/headers/scope, layout tables linearise | audit.mjs (HTMLCS, IBM) | caption relevance |
| 6 | Links | explicit link text with context (6.1), no empty link (6.2) | audit.mjs | relevance |
| 7 | Scripts | widgets have name, role, value, states (7.1), keyboard-operable (7.3), context changes announced (7.4), status messages (7.5) | audit.mjs, keyboard.mjs, examples tests | screen-reader behaviour |
| 8 | Mandatory elements | doctype, valid code (8.2 Nu), lang (8.3-8.5), title (8.5-8.6), language changes (8.7), dir (8.10), no presentational tags (8.9) | audit.mjs (vnu), hooks lint | relevance of titles, language changes |
| 9 | Structure | headings (9.1), landmarks and structure (9.2), lists (9.3), quotes (9.4) | audit.mjs, heading/landmark dump in devtools MCP | heading relevance |
| 10 | Presentation | CSS for layout (10.1), content with CSS off (10.2), order (10.3), 200 % text (10.4), colours declared (10.5), links visible (10.6), focus visible (10.7), hidden content (10.8), info not by shape/position (10.9-10.10), reflow 320 (10.11), text spacing (10.12), hover/focus content (10.13), CSS-only content (10.14) | modes.mjs, keyboard.mjs | reading order with CSS off, 10.13 behaviour |
| 11 | Forms | labels (11.1-11.2), consistent labels (11.3), labels next to fields (11.4), groups (11.5-11.7), lists (11.8), buttons (11.9), required and errors (11.10), suggestions (11.11), legal/financial confirmation (11.12), autocomplete (11.13) | audit.mjs, examples tests | wording |
| 12 | Navigation | two systems (12.1, site map + menu or search), consistent (12.2), site map (12.3-12.5), landmarks/skip (12.6-12.7), tab order (12.8), no trap (12.9), single-key shortcuts (12.10), hover content reachable (12.11) | keyboard.mjs, examples tests | consistency |
| 13 | Consultation | time limits (13.1), new windows (13.2), downloadable documents (13.3-13.5), flash (13.7), moving content stoppable (13.8), orientation (13.9), complex gestures (13.10), pointer cancel (13.11), motion actuation (13.12) | modes.mjs motion meter | documents, gestures |

## Obligations (France, loi 2005-102 art. 47, décret 2019-768)

- Home page mention: "Accessibilité : totalement / partiellement / non conforme", linking to the statement.
- Statement page reachable from every page (footer), using the official model
  (https://accessibilite.numerique.gouv.fr/ressources/modele-de-declaration/).
- Multi-year plan (schéma pluriannuel, ≤ 3 years) and yearly action plan, published.
- Feedback channel and recourse to the Défenseur des droits.
- "Partiellement conforme" needs a rate ≥ 50 %; below, or with no audit, "non conforme".
