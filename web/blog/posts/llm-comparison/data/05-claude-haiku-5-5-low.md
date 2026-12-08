---
run: 5
model: Claude Haiku 5.5
platform: Claude Code
reported_as: "Claude Haiku 5.5 Low Effort"
effort: Low
reasoning_effort: low
context: null
context_tokens: null
prompt_variant: none
cost_usd: null
---

# Response

Yes, Kilotest has a report on it. The International Paralympic Committee is in Kilotest's list of tested sites, and its home page, `https://www.paralympic.org/`, has been tested. The latest report was completed on 2026-11-28 at 23:32 UTC, so it's about a day old.

The report found violations, which means the home page fails a number of automated checks. It does not by itself establish whether the page is usable by people with disabilities overall. Kilotest ran 13 rule engines, and 11 reported violations. Across 857 elements, it classified the findings into issues by priority:

- **Highest priority (23 issues):** These include:
  - Poor text contrast (`contrastAA`)
  - Unnamed form controls, inputs, links, and image links (`controlNoText`, `inputNoText`, `linkNoText`, `imageLinkNoText`), which block screen-reader users from knowing what something does
  - Keyboard problems: focusable elements that are hidden, and tab order that doesn't match the page (`focusableHidden`, `focusDiscrepancy`)
  - Unnamed iframes (`iframeTitleBad`) and duplicate IDs (`duplicateID`)
  - Invalid ARIA attributes and roles, and list items that aren't in a list (`ariaMissing`, `roleBad`, `listItemOrphan`)
- **High priority (16 issues):** These include landmark confusion, targets that are very small or too close together, and a few text-size and line-height concerns.
- **Lower priority (11 low, 27 lowest):** These are mostly style or redundancy issues, such as redundant ARIA, all-caps text, and new-tab links.

Two limits apply. First, the report covers only the home page, so it says nothing about the rest of paralympic.org. Second, automated tools catch only part of accessibility problems. A violation count shows where the page fails checks, and it doesn't show how much those failures affect real users. For a fuller picture, the next step would be manual testing with screen readers and keyboard navigation.
