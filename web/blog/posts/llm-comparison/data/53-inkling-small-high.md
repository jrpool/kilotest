---
run: 53
model: Inkling-Small
platform: Hugging Face
reported_as: "Inkling-Small High Effort"
effort: High
reasoning_effort: high
context: null
context_tokens: null
prompt_variant: none
cost_usd: null
---

# Response

Yes. Kilotest does answer the question — it has tested the home page of the International Paralympic Committee and reports a large number of accessibility and standards violations, which indicates the page is **not fully accessible**.

## What Kilotest shows

- **Site:** International Paralympic Committee (`s-btxlaz`)
- **Page tested:** “home” — `https://www.paralympic.org/` (`p-x4h2rpiw`)
- **Latest report:** `261128T2330-aam` (completed 2026-11-28)
- **Test setup:** Chromium browser, 12 rule engines (including Axe, WAVE, Alfa, Html Checker API, QualWeb, Pour, ASLint, etc.) [^1][^2]

## Summary of findings

The report found violations in **77 issue categories**, with this priority breakdown:

- **Highest:** 23
- **High:** 16
- **Low:** 11
- **Lowest:** 27
- **Violator elements:** 857 [^2]

Notable high/highest-impact issues reported include:

- **Poor contrast** (`contrastAA`) — reported by 7 engines
- **Missing/invalid ARIA** (`ariaMissing`, `ariaAttributeBad`)
- **Invalid HTML/attributes** (`attributeBad`, `attributeValueBad`, `parseError`)
- **Unnamed controls/links** (`linkNoText`, `inputNoText`, `controlNoText`, `imageLinkNoText`)
- **Focus problems** (`focusableHidden`, `focusDiscrepancy`, `focusableOperable`)
- **Broken internal links** (`internalLinkBroken`)
- **Duplicate IDs** (`duplicateID`)
- **Unnamed iframes/figures** (`iframeTitleBad`, `figureNoText`)
- **Motion/animation risks** (`animationLong`)
- **Obsolete elements** (`elementObsolete`, `attributeObsolete`) [^2]

## Bottom line

Kilotest does not give a simple “pass/fail” accessibility certification, but it reports extensive rule violations across multiple engines and priorities. That means the page has significant accessibility barriers for users with disabilities (e.g., contrast problems, missing names for controls/links, invalid markup, keyboard-focus issues, and broken links).

Sources:

- Site list confirming the site: [^1]
- Page list with report ID: [^2]
- Report summary with counts and issues: [^3]

[^1]: [Kilotest tested sites and pages](https://kilotest.com/listPages.html/s-btxlaz)
[^2]: [Kilotest report 261128T2330-aam](https://kilotest.com/listIssues.html/261128T2330-aam)
[^3]: [Full report JSON for 261128T2330-aam](https://kilotest.com/fullReport.json/261128T2330-aam)
