---
run: 1
model: Beam-1.0-501B-A23B
platform: Hugging Face
reported_as: "Beam-1.0-501B-A23B Low Effort"
effort: Low
reasoning_effort: low
context: null
context_tokens: null
prompt_variant: none
cost_usd: null
---

# Response

Yes — Kilotest has tested the home page of the International Paralympic Committee (`https://www.paralympic.org/`).

## Report summary (latest report `261128T2330-aam`, completed 2026-11-28):

- Tested by **13 rule engines** (IBM Accessibility Checker, Alfa, ASLint, Axe, WAVE, QualWeb, etc.)
- **77 distinct issues** reported, across **857 elements** flagged as violators
- Issues by priority:
  - **Highest: 23**
  - **High: 16**
  - Low: 11
  - Lowest: 27

**Notable highest-priority issues** include poor color contrast (`contrastAA`), invalid ARIA attributes (`ariaAttributeBad`, `ariaMissing`), unnamed controls (`controlNoText`, `inputNoText`, `imageLinkNoText`, `linkNoText`, `iframeTitleBad`, `figureNoText`), invalid HTML attributes/values/parents (`attributeBad`, `attributeValueBad`, `parentBad`, `parentMissing`), duplicate IDs (`duplicateID`), broken internal links (`internalLinkBroken`), focus/tab-order problems (`focusableHidden`, `focusDiscrepancy`), late meta charset declaration (`metaCharsetLate`), and invalid CSS banning element rotation (`cssBansElementRotate`).

So by Kilotest's assessment, the page has **significant accessibility barriers**, with 23 highest-priority and 16 high-priority issues. You can browse the full issue list at `https://kilotest.com/listIssues.html/261128T2330-aam`.
