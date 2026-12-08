---
run: 82
model: Nemotron 3.5 Super
platform: Devin
reported_as: "Nemotron 3.5 Super High Reasoning Effort"
effort: High
reasoning_effort: high
context: null
context_tokens: null
prompt_variant: none
cost_usd: null
---

# Response

Yes, Kilotest does answer this question. Here is what it reports for the International Paralympic Committee's home page.

## Summary

Kilotest has already tested the IPC home page (`https://www.paralympic.org/`). The latest report was completed on **November 28, 2026**, and the page has significant accessibility barriers for users with disabilities.

## Key findings

| Metric | Value |
| --- | --- |
| Total distinct issues identified | 77 |
| Elements reported as violators | 857 |
| Rule engines that tested the page | 12 (all succeeded) |
| Rule engines that reported violations | 11 |

### Issues by priority

| Priority | Count | Example impacts |
| --- | --- | --- |
| Highest | 23 | Poor color contrast, invalid ARIA attributes, missing image names, broken internal links, non-unique IDs |
| High | 16 | Long/repetitive animations, keyboard-only users cannot operate items, small targets too close together |
| Low | 11 | Absolute font sizes, low line height, heading structure illogical |
| Lowest | 27 | All-caps/all-italic text, vague link names, redundant roles, small click targets |

## Notable highest-priority accessibility issues

These are particularly consequential for users with disabilities:

- **Contrast poor** — Content is difficult to understand (reported by 7 engines including Axe, WAVE, HTML CodeSniffer)
- **ARIA attribute invalid / missing** — Item behavior violates expectations or behaves improperly
- **Image link not named** — Screen-reader users cannot understand what a link points to
- **Internal link broken** — Users cannot reach a promised page location
- **ID not unique** — Users may be pointed to the wrong item (reported by 4 engines)
- **Input not named / control not named** — Users cannot get help on what information to enter in form items
- **Figure not named / iframe not named** — Users cannot get help on the topic of figures or embedded pages
- **Focusable element hidden** — Keyboard-only users cannot navigate properly to operable items
- **Tab-focusable elements wrong** — Keyboard-only item selections are useless or impossible
- **Meta charset declared too late** — Browser may display incorrect text
- **Script element invalid** — Browser processes the page improperly

## Bottom line

No — the IPC home page is not currently accessible to users with disabilities. Kilotest reports **77 distinct accessibility issues** across **857 violating elements**, with **23 highest-priority** issues that directly impede users who rely on screen readers, keyboard-only navigation, or have visual, motor, or cognitive disabilities. The page was tested by 12 different rule engines (including Axe, WAVE, IBM Accessibility Checker, QualWeb, and HTML CodeSniffer), and 11 of them found violations.

If you want, I can drill deeper into any specific issue to see exactly which elements on the page are problematic, or request a retest if you believe the page has been revised since November 28.
