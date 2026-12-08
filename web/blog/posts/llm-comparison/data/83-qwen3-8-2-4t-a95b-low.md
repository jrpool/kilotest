---
run: 83
model: Qwen3.8-2.4T-A95B
platform: Hugging Face
reported_as: "Qwen3.8-2.4T-A95B Low Effort"
effort: Low
reasoning_effort: low
context: null
context_tokens: null
prompt_variant: none
cost_usd: null
---

# Response

**Yes, Kilotest answers this question.** The International Paralympic Committee home page (`https://www.paralympic.org/`) has been tested — the latest report (`261128T2330-aam`) was completed on **November 28, 2026**, four days ago.

## Summary of findings

Kilotest ran the page against ~1,300 rules from 13 rule engines (IBM Accessibility Checker, Siteimprove Alfa, ASLint, Deque Axe, Editoria11y, W3C Html Checker, HTML CodeSniffer, Pour, QualWeb, SureA11y, Testaro, WAVE), and **11 of them reported violations**. Overall:

- **857 elements** were flagged as violators
- Issue counts by priority: **23 highest, 16 high, 11 low, 27 lowest**

## Highest-priority issues (most impactful for disabled users)

| Issue | Impact on users |
| --- | --- |
| **Contrast poor** (WCAG AA failures, flagged by 7 engines) | Content difficult to understand for low-vision users |
| **Tab-focusable elements wrong** / **focusable element hidden** | Keyboard-only users can't navigate or operate items properly |
| **Link not named**, **image link not named**, **input not named**, **control not named** | Screen-reader users get no help understanding links and form fields |
| **CSS bans element rotation** | Users must read sideways after rotating a device |
| **ARIA attribute invalid/missing**, invalid attributes and values | Elements behave improperly for assistive tech |
| **ID not unique**, **internal link broken**, **iframe not named** | Wrong destinations, unusable embedded content |
| **List item orphan**, **parent missing/invalid** | Page structure is miscommunicated to helpers |
| **Meta charset declared too late** | Browser may display incorrect text |

## Other notable issues (high priority)

- Long/repetitive animation and spontaneous motion — risks for motion-sensitive users
- Tiny click/tap targets and targets too close together — hard for users with motor impairments
- Small fonts, inputs with only placeholders as labels, inconsistent landmark naming, invalid roles and code

## Bottom line

According to this report, the IPC home page has **substantial accessibility problems**: 23 highest-priority issues affecting keyboard navigation, screen-reader support, color contrast, and orientation handling — meaning many users with disabilities would face significant barriers.

You can see the full issue list at [kilotest.com/listIssues.html/261128T2330-aam](https://kilotest.com/listIssues.html/261128T2330-aam). If you'd like, I can drill down into any specific issue (e.g., which elements have poor contrast or which links are unnamed) or request a fresh retest.
