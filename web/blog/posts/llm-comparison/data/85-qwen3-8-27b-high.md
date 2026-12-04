---
run: 85
model: Qwen3.8-27B
platform: Hugging Face
reported_as: "Qwen3.8-27B High Effort"
effort: High
reasoning_effort: high
context: null
context_tokens: null
prompt_variant: none
cost_usd: null
---

# Response

Yes — Kilotest does answer this question. It audits the front-end quality of web pages (accessibility, usability, and W3C standards, including WCAG/ARIA), and it has already tested the home page of the International Paralympic Committee (`https://www.paralympic.org/`).

That said, Kilotest doesn't hand you a single "accessible / not accessible" verdict. Instead, its latest report enumerates the specific accessibility and usability issues found, so the answer is: **the page has a substantial number of reported problems, including many that directly affect people with disabilities.**

## What the report shows

- **Report:** `261128T2330-aam`, completed 2026-11-28 (4 days ago; this is the latest report, with one earlier one from the same day)
- **Issues by priority:** **23 highest**, 16 high, 11 low, 27 lowest (77 issues total)
- **857 elements** were reported as violators
- 11 rule engines reported violations (Axe/Deque, WAVE, HTML CodeSniffer, QualWeb, Alfa/Siteimprove, IBM Accessibility Checker, ASLint, Pour, SureA11y, Html Checker API, Testaro)

### Highest-priority issues (23) — most impactful for disabled users

| Issue | Impact on a user |
| --- | --- |
| **contrastAA** (contrast poor) | Content is difficult to read |
| **focusableHidden** (focusable element hidden) | Keyboard-only user cannot navigate properly |
| **focusDiscrepancy** (Tab-focusable elements wrong) | Keyboard-only selections are useless or impossible |
| **linkNoText / imageLinkNoText** (link not named) | Screen-reader users can't tell what a link points to |
| **controlNoText / inputNoText** (form control not named) | User can't get help operating a form item |
| **figureNoText** (figure not named) | User can't get help on the topic of a figure |
| **iframeTitleBad** (iframe not named) | User can't get help on an embedded page |
| **listItemOrphan** (list item orphan) | User can't tell whether an item is in a list |
| **cssBansElementRotate** (CSS bans element rotation) | User must read sideways after rotating a device |
| **parentMissing** (parent missing) | Keyboard-only user cannot operate a custom tool |
| **internalLinkBroken** (internal link broken) | User can't reach a promised page location |
| **duplicateID** (ID not unique) | User may be pointed to the wrong item |
| **ariaAttributeBad / ariaMissing / attributeBad / attributeValueBad / metaCharsetLate / parentBad / scriptElementBad / targetEmpty / landmarkInNav** | Invalid/improper markup and ARIA — improper behavior, and text may display incorrectly |

### High-priority issues worth flagging for accessibility

- **animationLong** (long/repetitive animation) — motion-sensitive users may be harmed
- **spontaneousMotion** (content moves spontaneously) — motion-sensitive users may be harmed
- **fontSmall** (small font), **lineHeightLow** (low line height), **font/line-height absolute** — text hard to read / can't be resized
- **hoverIndication / linkIndication** — hard to tell what's hoverable/clickable
- **targetsNear / targetTiny** (small, too-close targets) — hard to tap/click
- **visibleLabelNotInName**, **inputOnlyPlaceholder** — form controls can't be operated reliably
- **activeEmbedding**, **roleBad**, **landmarkConfusion**, **h1Not1** — page structure hard for helpers to describe

## Bottom line

Kilotest's data suggests the Paralympic home page is **not currently fully accessible**. It carries 23 highest-priority issues — including poor text contrast, hidden/wrong keyboard focus, unnamed links and form controls, and unnameable figures/iframes — each of which directly impairs screen-reader, keyboard, low-vision, and motion-sensitive users.

A few caveats:

- Kilotest's audit is an automated, front-end-only check — it flags rule violations, not a definitive WCAG compliance determination, and automated tools miss some issues that manual testing catches.
- You can drill deeper into any specific issue (the offending elements and the exact rule diagnoses) or pull the full 2 MB JSON report if you want the complete machine-readable detail.

Want me to drill into any particular issue — e.g., the contrast problems or the keyboard-focus ones — to see exactly which page elements are affected?
