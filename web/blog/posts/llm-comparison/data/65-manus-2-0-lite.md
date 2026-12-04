---
run: 65
model: Manus 2.0 Lite
platform: Manus
reported_as: "Manus 2.0 Lite"
effort: null
reasoning_effort: null
context: null
context_tokens: null
prompt_variant: none
cost_usd: null
---

# Response

Kilotest does have a report on exactly this page, so it can answer the question — but only in its own terms: as a list of specific rule violations, not a pass/fail verdict.

## What Kilotest tested

The International Paralympic Committee site (`s-btxlaz`) has one tested page, its home page at `https://www.paralympic.org/`. The latest report, `261128T2330-aam`, completed on 28 November 2026 at 23:32 UTC — roughly 21 hours before your question. It ran 13 rule engines against the page in Chromium at a default 1920×1080 viewport; 11 of them reported violations. It covers that one page and one snapshot only.

## What it reports

Kilotest classifies the findings into **77 distinct issues** and **857 elements flagged as violators**:

| Priority | Issues | Examples |
| --- | --- | --- |
| Highest | 23 | keyboard focus errors, poor contrast, unnamed links and form controls |
| High | 16 | obsolete elements, invalid roles, tiny or crowded tap targets |
| Low | 11 | illogical heading structure, poor link indication, spontaneous motion |
| Lowest | 27 | all-caps text, inconsistent link styling, redundant ARIA |

The issues map to 22 distinct WCAG 2.x success criteria, plus 10 guideline-level concerns. The most consequential findings:

| Finding | WCAG | Elements |
| --- | --- | --- |
| Tab-focusable elements wrong (focusable but not reached by Tab, or vice versa) | 2.1.1 | 115 |
| Attribute values invalid | 1.3.1 | 44 |
| List items outside a list structure | 1.3.1 | 36 |
| Attributes invalid | 1.3.1 | 29 |
| Invalid landmark inside navigation role | 1.3.6 | 9 |
| Contrast poor (e.g. the "GAMES NEWS" heading at 2.85:1 against a 3:1 requirement) | 1.4.3 | 6 |
| Image links with no accessible name | 2.4.4 | 6 |
| Links with no accessible name | 2.4.4 | 5 |
| Figures with no accessible name | 1.1.1 | 5 |
| Duplicate IDs | 4.1 | 4 |
| ARIA attributes missing | 4.1.2 | 3 |
| Unnamed iframes, unnamed search input, hidden focusable element, broken skip link (`#si-footer` target missing) | 4.1.2 / 1.3.1 | 1–2 each |

There is also a broader contrast problem: a further 91 elements fall short of the enhanced 7:1 threshold (1.4.6).

## How much weight to put on it

Kilotest explicitly reports rule violations rather than a conformance judgment: the report carries no score, no "accessible/not accessible" flag, and no certification. Automated testing like this reliably catches structural and markup defects but cannot evaluate whether the page is actually usable with a screen reader, switch device, or magnification — and some individual diagnoses are plainly noisy. The "linked image missing alternative text" finding, for instance, points at the IPC logo, whose markup does contain `alt="IPC logo"`, and one iframe finding is attributed to `<body>` rather than an iframe. Kilotest itself provides a mechanism for disputing individual diagnoses.

Worth noting in context: the page loads a third-party accessibility overlay (UserWay, visible as the "Accessibility Menu" and "Enable accessibility for low vision" controls), which does not remove the underlying defects listed above.

## Bottom line

Yes, Kilotest answers the question, and its answer is effectively negative: with 23 highest-priority issues and 857 flagged elements — including 115 keyboard-focus problems, unnamed links, an unlabelled search box, and contrast failures — the IPC home page is not fully accessible and presents real barriers to keyboard-only, screen-reader, and low-vision users. Confirming the full extent, and distinguishing true defects from false positives, would require manual testing with assistive technology.

The report is public at [kilotest.com/listIssues.html/261128T2330-aam](https://kilotest.com/listIssues.html/261128T2330-aam).
