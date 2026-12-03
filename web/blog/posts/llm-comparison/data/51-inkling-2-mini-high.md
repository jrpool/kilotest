---
run: 51
model: Inkling-2-Mini
platform: Hugging Face
reported_as: "Inkling-2-Mini High Effort"
effort: High
reasoning_effort: high
context: null
context_tokens: null
prompt_variant: none
cost_usd: null
---

# Response

Yes — Kilotest has tested the home page of the International Paralympic Committee (`https://www.paralympic.org/`), and its report clearly indicates that the page is **not fully accessible** to users with disabilities.

## What Kilotest reports (latest report: 261128T2330-aam, completed 2026-11-28)

**Methodology:** The page was tested in Chromium with 13 rule engines that tried to test it (Axe, WAVE, IBM Accessibility Checker, QualWeb, ASLint, HTML CodeSniffer, HTML Checker API, Testaro, and others). 11 engines reported rule violations. The report is standardized (not native engine output).

## Headline numbers:

- **77 issues** grouped by priority: 23 highest, 16 high, 11 low, 27 lowest
- **857 elements** reported as violators of rules belonging to those issues

## Highest-priority issues include:

- **Poor contrast (WCAG 1.4.3)** — content hard to understand; flagged in multiple elements (e.g., the "GAMES NEWS" H2 by 6 engines at once, and skip-link/header/footer "Go to…" links)
- **Control not named**, **image-link not named**, **link not named**, **iframe not named** — users can't get help on what interactive/embedded elements do
- **Focusable element hidden** (violates keyboard navigation), **Tab-focusable elements wrong** (e.g., elements that are focusable but unoperable), **script/attribute/CSS errors** ("Browser may display incorrect text"/"Page cannot be properly displayed"), **duplicate IDs**, and **broken internal links**
- Also: invalid ARIA attributes, mis-nested landmarks, heading/list semantics issues

**Other notable findings:** animation that may affect motion-sensitive users, excessive motion-sensitive/static-text issues, absolute font/line-height sizing, confusing link/button labeling, targets too small or clustered, keyboard-focusable content hidden inside the page, and page structure/heading issues (e.g., not exactly one `<h1>`, invisible/contradictory headings).

In short, Kilotest does answer the question, and its answer is that the International Paralympic Committee home page is **not accessible**: it fails WCAG 1.4.3 contrast (and related basics), has untouchable/mislabeled controls and links, keyboard-navigation problems, duplicate IDs, and broken internal links.

View the full report at `https://kilotest.com/listIssues.html/261128T2330-aam` (note: Kilotest's reports are automated front-end quality checks — they indicate the page falls short of accessibility expectations but do not constitute a legal conformance certification).
