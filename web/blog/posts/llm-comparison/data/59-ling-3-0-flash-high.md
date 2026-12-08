---
run: 59
model: Ling-3.0-flash
platform: Hugging Face
reported_as: "Ling-3.0-flash High Effort"
effort: High
reasoning_effort: high
context: null
context_tokens: null
prompt_variant: none
cost_usd: null
---

# Response

Yes, Kilotest answers this question — and it has already tested the home page of the International Paralympic Committee. Here is what the report says:

---

## Kilotest Report: IPC Home Page

**Page tested:** `https://www.paralympic.org/` (home)
**Report completed:** November 28, 2026
**Rule engines used:** 12 (Axe, HTML CodeSniffer, QualWeb, Nu Html Checker, WAVE, Testaro, and others — about 1,300 rules total)

---

### Overall Results

| Metric | Value |
| --- | --- |
| Distinct issues found | **77** |
| Elements reported as violators | **857** |
| **Highest** priority issues | **23** |
| **High** priority issues | **16** |
| **Low** priority issues | **11** |
| **Lowest** priority issues | **27** |

The page was found to have significant accessibility, usability, and web standards problems.

---

### Key Accessibility Issues Found (Highest & High Priority)

These are the issues most relevant to users with disabilities:

| Issue | Summary | Impact on a User |
| --- | --- | --- |
| **contrastAA** | Contrast poor | Content is difficult to understand *(flagged by 7 engines)* |
| **ariaAttributeBad** | ARIA attribute invalid | Item behavior violates user expectations |
| **ariaMissing** | ARIA attribute missing | Item behaves improperly |
| **focusableHidden** | Focusable element hidden | Keyboard-only user cannot navigate properly |
| **focusDiscrepancy** | Tab-focusable elements wrong | Item selections by keyboard-only user are useless or impossible |
| **controlNoText** | Control not named | User cannot get help on how to operate a form item |
| **inputNoText** | Input not named | User cannot get help on what information to enter |
| **linkNoText** | Link not named | User cannot get help understanding what a link points to |
| **imageLinkNoText** | Image link not named | Same as above |
| **figureNoText** | Figure not named | User cannot get help on the topic of a figure |
| **iframeTitleBad** | iframe not named | User cannot get help on the topic of an embedded page |
| **internalLinkBroken** | Internal link broken | User cannot reach a promised page location |
| **duplicateID** | ID not unique | User may be pointed to the wrong item |
| **parentBad / parentMissing** | Parent invalid/missing | User cannot properly operate items / keyboard-only user cannot operate custom tools |
| **activeEmbedding** | Control child of link or button | User cannot reliably choose an item to click or tap |
| **targetsNear / targetTiny** | Small targets too near / very small | User cannot reliably click or tap |
| **hoverIndication** | Hover indication poor | User cannot explore the page reliably with a mouse |
| **visibleLabelNotInName** | Visible label not in name | User cannot get help choosing a form control |
| **roleBad** | Role invalid | User cannot get help on the nature of an item |
| **metaCharsetLate** | Meta charset declared too late | Browser may display incorrect text |

Additional high-priority issues include: animation that may harm motion-sensitive users, obsolete/invalid HTML elements and attributes, CSS errors, landmark confusion, heading structure problems, and more.

---

### Bottom Line

**No, the IPC home page is not fully accessible to users with disabilities**, according to Kilotest's comprehensive audit. The most critical concerns are:

1. **Poor color contrast** (affecting users with low vision) — flagged by 7 different rule engines
2. **Missing or invalid ARIA attributes** — breaking screen reader expectations
3. **Unnamed controls, links, images, figures, and iframes** — preventing screen reader users from understanding the page
4. **Hidden or mismanaged focus** — blocking keyboard-only navigation
5. **Small or closely-spaced targets** — difficult for users with motor impairments
6. **Broken internal links** — preventing navigation

These findings indicate that users relying on screen readers, keyboards, or other assistive technologies would face substantial barriers on the IPC home page.

> **Note:** This is the latest Kilotest report (from Nov 28, 2026). If the IPC has since updated its site, a retest can be requested via Kilotest's `requestRetest` tool.
