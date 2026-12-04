---
run: 84
model: Qwen3.8-27B
platform: Hugging Face
reported_as: "Qwen3.8-27B Low Effort"
effort: Low
reasoning_effort: low
context: null
context_tokens: null
prompt_variant: none
cost_usd: null
---

# Response

Yes — Kilotest has tested the IPC home page and its report does address accessibility. Here's what it shows.

## The test

- **Page:** International Paralympic Committee home page — `https://www.paralympic.org/`
- **Report:** `261128T2330-aam`, completed **2026-11-28** (the latest, and most recent, report for this page)
- Kilotest audits the page with an ensemble of 13 rule engines (Axe, HTML CodeSniffer, QualWeb, IBM Accessibility Checker, WAVE, ASLint, Testaro, etc.) across ~1,300 rules covering **accessibility, usability, and W3C web standards** (HTML/CSS/ARIA/WCAG).

## Overall result: not fully accessible

The report flags **77 distinct issues** across **857 elements** reported as violating one or more rules. By severity:

| Priority | Issue count |
| --- | --- |
| Highest | 23 |
| High | 16 |
| Low | 11 |
| Lowest | 27 |

So the page has significant accessibility problems, not just minor ones.

## The most serious findings (highest priority)

These are the ones most likely to block users with disabilities. The clearest accessibility impacts:

- **Poor color contrast** (`contrastAA`) — content that's hard to read; flagged independently by 7 engines (Axe, WAVE, IBM, CodeSniffer, etc.)
- **Keyboard navigation problems** — `focusDiscrepancy` (Tab-focusable elements wrong), `focusableHidden` (focusable element hidden), and `focusableOperable` (focusability/operability conflict)
- **Missing/invalid ARIA and naming** — `ariaMissing`, `ariaAttributeBad`, plus unnamed controls and links: `controlNoText`, `inputNoText`, `linkNoText`, `imageLinkNoText`, `iframeTitleBad`, `figureNoText` — meaning screen-reader users may not be able to tell what links/inputs/figures/frames are
- **Structure problems** — `landmarkInNav`, `listItemOrphan`
- **Device-orientation lock** — `cssBansElementRotate` (forces sideways reading after rotation)
- **Broken internal link** — `internalLinkBroken`

The rest of the highest-priority list (e.g., `attributeBad`, `attributeValueBad`, `parentBad`, `parentMissing`, `scriptElementBad`, `metaCharsetLate`, `targetEmpty`, `duplicateID`) are largely web-standards/malformed-code issues that can *indirectly* impair assistive technology, but aren't themselves direct accessibility violations.

## Notable high-priority issues

- `visibleLabelNotInName` — visible labels not reflected in accessible names (affecting 5 engines)
- `activeEmbedding` — interactive controls nested inside a link/button
- `targetTiny` / `targetsNear` — very small or too-close tap targets
- `animationLong` and `spontaneousMotion` (low) — motion that could harm motion-sensitive users

---

**Bottom line:** Kilotest's most recent audit (Nov 28, 2026) indicates the IPC home page has meaningful accessibility shortcomings — especially around color contrast, keyboard operability/focus, and missing accessible names on links, inputs, figures, and embedded content. It is **not** in good standing.

You can view the full report yourself at:

- `https://kilotest.com/listIssues.html/261128T2330-aam` (issue list)
- `https://kilotest.com/fullReport.json/261128T2330-aam` (full JSON, ~2.1 MB)

Want me to drill into any specific issue — e.g., pull the exact elements and rule-engine diagnoses behind the contrast failures or the keyboard-navigation problems?
