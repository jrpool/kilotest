---
run: 72
model: Mistral-Large-4-1T-A52B
platform: Hugging Face
reported_as: "Mistral-Large-4-1T-A52B High Effort"
effort: High
reasoning_effort: high
context: null
context_tokens: null
prompt_variant: none
cost_usd: null
---

# Response

Yes — the International Paralympic Committee is in Kilotest's tested sites (`s-btxlaz`, 1 tested page). Let me look up its pages and reports.The home page (`https://www.paralympic.org/`) has a report from November 28, 2026. Let me pull its issues.Yes — Kilotest has tested the International Paralympic Committee's home page, and its answer is that **the page is not fully accessible**: it has substantial WCAG/accessibility violations. Here's what Kilotest reports:

## The test and report

- **Site:** International Paralympic Committee (`s-btxlaz`), page "home" at `https://www.paralympic.org/`
- **Latest report:** `261128T2330-aam`, completed **2026-11-28** (4 days ago; an earlier report `261128T2327-ggc` from the same day also exists, and this is the latest)
- **Method:** Chromium browser, emulated with `reducedMotion: no-preference`, tested against ~1,300 rules from an ensemble of **12 rule engines** (Axe, IBM Accessibility Checker, Alfa, ASLint, HTML CodeSniffer, W3C Html Checker, QualWeb, WAVE, SureA11y, Pour, Testaro, Editoria11y). **11 of the 12 engines reported violations.**
- **Scale of findings:** **857 elements** flagged as violators, grouped into **77 issues**: **23 highest-priority, 16 high, 11 low, 27 lowest**

Full report: [kilotest.com/listIssues.html/261128T2330-aam](https://kilotest.com/listIssues.html/261128T2330-aam) (JSON: [fullReport.json/261128T2330-aam](https://kilotest.com/fullReport.json/261128T2330-aam), ~2.1 MB)

## Highest-priority accessibility problems found (23 "highest" issues)

Notable ones especially relevant to users with disabilities:

- **Poor text contrast** (`contrastAA`, WCAG 1.4.3) — flagged by 7 engines, e.g. the "GAMES NEWS" heading (6 engines) and the "Skip to main content" / "Go to header" / "Go to page content" / "Go to footer" skip links. [Details](https://kilotest.com/listViolators.html/contrastAA/261128T2330-aam)
- **Keyboard focus problems** (`focusDiscrepancy`, WCAG 2.1.1) — ~90 Tab-focusable elements are wrong, meaning "item selections by a keyboard-only user are useless or impossible" — including the main nav links (PARALYMPIC GAMES, SPORTS, NEWS, IMPACT, IPC), the Search button/input, language selector (ES), social links (Facebook, Instagram, Twitter, Youtube, Tiktok), many "READ MORE" links, and footer links. [Details](https://kilotest.com/listViolators.html/focusDiscrepancy/261128T2330-aam)
- **Unnamed controls/inputs** (`controlNoText`, `inputNoText`) — the "Search Now" search input is not properly named, so assistive-tech users can't tell what to enter. [Details](https://kilotest.com/listViolators.html/controlNoText/261128T2330-aam)
- **Unnamed image links** (`imageLinkNoText`, WCAG 2.4.4) — 6 image links with no accessible name (e.g. the logo image link). [Details](https://kilotest.com/listViolators.html/imageLinkNoText/261128T2330-aam)
- **Broken internal links** (`internalLinkBroken`) — the "Go to footer" skip link points to a nonexistent target. [Details](https://kilotest.com/listViolators.html/internalLinkBroken/261128T2330-aam)
- Others at highest priority include invalid/missing ARIA attributes, duplicate IDs, unnamed iframes and figures, orphaned list items, hidden focusable elements, invalid parent elements, late meta charset, invalid script elements, and more.

## High-priority issues (16)

Including long/repetitive animation (motion-sensitive users may be harmed), controls nested inside links/buttons, keyboard focusability/operability conflicts, obsolete attributes/elements, invalid code (parse errors), small/too-close click targets, vague visible-label-vs-name mismatches, unnamed landmarks, and placeholder-only form labels.

## Bottom line

Kilotest's report indicates the IPC home page **fails numerous WCAG success criteria at the highest severity** — most critically poor color contrast, broken keyboard tab-focus behavior across ~90 elements, and unnamed controls and image links — so as of the November 28, 2026 report, the page presents real barriers for users with visual, motor, and screen-reader disabilities. If you want a fresher assessment, Kilotest can retest the page via `requestRetest` on report `261128T2330-aam`.
