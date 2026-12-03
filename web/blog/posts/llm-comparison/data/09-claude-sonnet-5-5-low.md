---
run: 9
model: Claude Sonnet 5.5
platform: Claude Code
reported_as: "Claude Sonnet 5.5 Low Effort"
effort: Low
reasoning_effort: low
context: null
context_tokens: null
prompt_variant: none
cost_usd: null
---

# Response

Yes. Kilotest has tested the IPC home page (`https://www.paralympic.org/`), and the results say it is not accessible to users with disabilities.

**What Kilotest is.** It runs a page through about 1,300 rules from 13 rule engines (Axe, Alfa, IBM Accessibility Checker, WAVE, HTML CodeSniffer and others). It groups the violations into issues, each with a priority and a plain-language statement of the impact on users. The latest IPC report was completed on 28 November 2026, and all 13 engines were able to test the page.

## What it found:

- 77 distinct issues, with 857 elements flagged as violators.
- By priority: 23 highest, 16 high, 11 low and 27 lowest.

**Highest-priority issues** are the ones most likely to block people outright:

- **Keyboard users:** Tab-focusable elements are wrong, and some focusable elements are hidden. Both are rated as making keyboard operation useless or impossible.
- **Screen reader users:** Several things have no accessible name, including links, image links, iframes, form inputs, controls and figures. Some list items are orphaned, some ARIA attributes are missing or invalid, and some landmarks are invalid.
- **Low vision:** Text contrast fails WCAG AA.
- **Page integrity:** Duplicate IDs, broken internal links, and invalid attributes, parents and script elements.
- **Mobile:** CSS bans element rotation, so users must read sideways after rotating their device.

**High-priority issues** include these:

- Long or repetitive animation, which can harm motion-sensitive users.
- Very small click targets.
- Small fonts.
- Poor hover indication.
- Invalid roles and invalid code.
- Visible labels that don't match accessible names.
- Inputs that rely on placeholders instead of names.
- Controls nested inside links or buttons.

## Caveats:

- Kilotest is automated, so it shows that barriers exist but cannot certify that the page is accessible. Some flagged items may be false positives, and a clean automated result would still not prove accessibility.
- It tested the home page only.
- It was not a manual test with assistive technology.
- Rule-based counts of violators overstate how many separate problems exist, because one underlying template flaw can flag many elements.

I can drill into any issue, for example `focusDiscrepancy`, `contrastAA` or `linkNoText`, to list the specific offending elements and how each violates the rules. The public report is at `https://kilotest.com/listIssues.html/261128T2330-aam`.
