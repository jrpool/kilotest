---
run: 6
model: Claude Haiku 5.5
platform: Claude Code
reported_as: "Claude Haiku 5.5 Extra Effort"
effort: Extra
reasoning_effort: extra
context: null
context_tokens: null
prompt_variant: none
cost_usd: null
---

# Response

Yes, Kilotest has tested it. The International Paralympic Committee is in Kilotest with one tested page, the home page at `https://www.paralympic.org/`. The latest report finished on November 28, 2026.

Kilotest doesn't give a pass/fail accessibility verdict. It lists rule violations, and this report is long. Eleven of the 13 rule engines that tested the page reported violations. The report flags 857 elements across 77 issue types, which Kilotest ranks by priority: 23 highest, 16 high, 11 low, and 27 lowest.

The highest-priority findings fall into a few groups:

- **Low text contrast** (contrastAA), flagged by seven engines. Kilotest says this makes content difficult to understand.
- **Unnamed form fields** (controlNoText, inputNoText). Users can't get help on what to enter or operate.
- **Unnamed links, images, figures, and iframes** (linkNoText, imageLinkNoText, figureNoText, iframeTitleBad). Users can't tell where a link goes or what a figure shows.
- **Keyboard focus problems** (focusDiscrepancy, focusableHidden). Keyboard-only users can't reliably operate some items.
- **Rotation lock** (cssBansElementRotate). Kilotest says users must read sideways after rotating a device.
- **Invalid or missing markup and ARIA** (ariaMissing, ariaAttributeBad, duplicateID, parentMissing, and others). The impact varies, from items behaving improperly to users being pointed at the wrong item.

Two caveats. These are automated checks run in a default emulated Chromium setup, so they don't test with screen readers or real keyboard navigation, and they can miss problems. Some lower-priority items are flagged as risks rather than confirmed failures. Still, the highest-priority findings are enough to say the page has real barriers.

I can pull the specific elements behind any of these issues, such as the contrast failures, or request a retest if the page has changed since November 28.

Sources:

- [Kilotest report for the IPC home page (261128T2330-aam)](https://kilotest.com/listIssues.html/261128T2330-aam)
