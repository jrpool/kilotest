---
run: 14
model: Ergo Cheapest Selection Mode
platform: Hugging Face
reported_as: "Ergo ($0.16)"
effort: null
reasoning_effort: null
context: null
context_tokens: null
prompt_variant: none
cost_usd: 0.16
---

# Response

**Yes—but Kilotest provides automated test evidence, not a definitive accessibility verdict.** It has tested the [International Paralympic Committee home page](https://www.paralympic.org/), and its [latest report](https://kilotest.com/listIssues.html/261128T2330-aam), completed **28 November 2026**, identifies substantial accessibility barriers.

## Overall results

The report contains **77 issue categories**, using Kilotest’s own priority classifications:

- **23 highest priority**
- **16 high priority**
- **11 low priority**
- **27 lowest priority**

It records **857 element-level violations**. These cover accessibility, usability, and web-standards problems, so they should not all be interpreted as separate WCAG failures.

## Notable accessibility findings

| Finding | What Kilotest reports |
| --- | --- |
| **Insufficient contrast** | [Six elements](https://kilotest.com/listViolators.html/contrastAA/261128T2330-aam) were flagged under WCAG 1.4.3. The **“GAMES NEWS”** heading had a contrast ratio of **2.85:1**, where **3:1** was required for that large text. Skip links were also flagged. |
| **Unnamed links and controls** | [Five empty links](https://kilotest.com/listViolators.html/linkNoText/261128T2330-aam) had no accessible name. The search input was reported as having [no name available to accessibility APIs](https://kilotest.com/listDiagnoses.html/inputNoText/261128T2330-aam/989), despite its placeholder text. |
| **Keyboard-navigation problems** | Testaro reported that the **“Skip to main content”** link and numerous navigation, search, article, and footer controls were focusable but were not reached during its Tab-navigation check. |
| **Unnamed figures and embedded content** | Five figures were reported without accessible names, and an iframe was reported as unnamed. |
| **Broken within-page navigation** | The **“Go to footer”** link points to `#si-footer`, but [no such anchor exists](https://kilotest.com/listDiagnoses.html/internalLinkBroken/261128T2330-aam/1894). |
| **Other barriers** | The report also includes invalid ARIA or attributes, duplicate IDs, structural errors, animation/motion concerns, very small targets, and visible labels not matching accessible names. |

## Bottom line

The report **does not support treating the home page as accessible without qualification**. It indicates potentially significant barriers for screen-reader users, keyboard-only users, and people with low vision or motion sensitivity.

However, Kilotest cannot establish that the page is unusable for every person with a disability, nor does it certify overall WCAG conformance. It tested one page automatically; a definitive assessment would also require manual keyboard and screen-reader testing, zoom/reflow checks, and evaluation with disabled users.
