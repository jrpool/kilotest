---
run: 46
model: Hy4
platform: Hugging Face
reported_as: "Hy4 Low Effort"
effort: Low
reasoning_effort: low
context: null
context_tokens: null
prompt_variant: none
cost_usd: null
---

# Response

## Short answer

**Yes—partly.** Kilotest has tested the exact page, the International Paralympic Committee’s **home** page at `https://www.paralympic.org/` ([page listing](https://kilotest.com/listPages.html/s-btxlaz)). But it does **not** give a single, definitive “accessible / inaccessible” verdict. It publishes rule-engine findings about front-end quality—accessibility, usability, HTML/CSS/ARIA and WCAG-related issues—not a certification or a test with disabled users.

Its latest [report, `261128T2330-aam`](https://kilotest.com/listIssues.html/261128T2330-aam), was completed **28 November 2026 at 23:32 UTC**; Kilotest says there was no later report at the time of retrieval.

## What the latest report says

The report identifies:

- **77 issue types**
  - **23 highest priority**
  - **16 high**
  - **11 low**
  - **27 lowest**
- **857 page elements reported as violators**
- **11 rule engines** reporting violations; no attempted engine failed to test the page.

So **39 of the 77 issues are classified high or highest priority**. Not every issue is exclusively a disability-access failure—Kilotest also covers usability and web standards—but many are explicitly accessibility-related.

### Representative highest-priority findings

Kilotest reports barriers including:

- **Poor text contrast** — classified under WCAG 1.4.3, with the stated impact “Content is difficult to understand.” For example, six engines flagged the “GAMES NEWS” heading; Axe measured **2.85:1** against an expected **3:1** for large bold text ([diagnosis](https://kilotest.com/listDiagnoses.html/contrastAA/261128T2330-aam/1347)).
- **Unnamed links** — five `<a>` elements were reported as having no accessible name; one diagnosis says the target “doesn’t have an accessible name, or it’s empty” ([issue](https://kilotest.com/listViolators.html/linkNoText/261128T2330-aam), [diagnosis](https://kilotest.com/listDiagnoses.html/linkNoText/261128T2330-aam/1632)).
- **Unnamed form controls and inputs** — e.g., the search input has a placeholder but no name available to an accessibility API ([diagnosis](https://kilotest.com/listDiagnoses.html/inputNoText/261128T2330-aam/989)).
- **Keyboard-focus problems** — the “Skip to main content” link was reported as focusable but not reached by Tab navigation, under WCAG 2.1.1 ([diagnosis](https://kilotest.com/listDiagnoses.html/focusDiscrepancy/261128T2330-aam/956)).
- **Missing ARIA state** — a checkbox with `role="switch"` was reported as missing `aria-checked` ([diagnosis](https://kilotest.com/listDiagnoses.html/ariaMissing/261128T2330-aam/185)).
- **Unnamed iframe** — an iframe was reported as requiring a non-empty `title` ([diagnosis](https://kilotest.com/listDiagnoses.html/iframeTitleBad/261128T2330-aam/1938)).
- Other highest-priority categories include duplicate IDs, broken internal links, invalid or missing attributes, invalid parents, hidden focusable elements, unnamed figures/image links, orphan list items, invalid landmarks, and CSS that bans element rotation.

High-priority findings also include long or repetitive animation, focusability/operability conflicts, small text, poor hover indication, placeholder-only inputs, invalid roles, small or closely spaced targets, and visible labels not included in accessible names.

## Bottom line

Kilotest **does provide evidence relevant to the question**, and that evidence is strongly negative: as of the 28 November 2026 test, it reported numerous potentially serious accessibility barriers, especially involving contrast, accessible names, keyboard focus, ARIA and form controls. It therefore **does not support a claim that the home page was fully accessible**.

However, because Kilotest returns **rule-violation findings rather than a binary accessibility verdict**, it should not be read as a definitive yes/no answer about whether every user with a disability can use the page. The complete machine-readable results are available in the [full JSON report](https://kilotest.com/fullReport.json/261128T2330-aam).
