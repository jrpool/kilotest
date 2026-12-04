---
run: 2
model: Beam-1.0-501B-A23B
platform: Hugging Face
reported_as: "Beam-1.0-501B-A23B High Effort"
effort: High
reasoning_effort: high
context: null
context_tokens: null
prompt_variant: none
cost_usd: null
---

# Response

Yes — Kilotest has tested the home page of the International Paralympic Committee, and its report answers the accessibility question directly.

## What Kilotest tested

- Page: `https://www.paralympic.org/` (home)
- Report: `261128T2330-aam`, completed 2026-11-28 (4 days ago; this is the latest of two reports that day)
- Engines run: 13 (including Axe, WAVE, HTML CodeSniffer, QualWeb, IBM Accessibility Checker, Alfa, etc.); 11 of them reported violations.

## Headline result: the page is not fully accessible

Kilotest classified the findings into **77 distinct issues** affecting **857 elements** on the page. By priority:

| Priority | Issue count |
| --- | --- |
| Highest | 23 |
| High | 16 |
| Low | 11 |
| Lowest | 27 |

## Notable highest-priority issues (each with real user impact)

These include:

- **Poor color contrast** (`contrastAA`) — flagged by 7 engines
- **Invalid/missing ARIA attributes** (`ariaAttributeBad`, `ariaMissing`)
- **Duplicate IDs** (`duplicateID`) — flagged by 4 engines
- **Unnamed controls/inputs/links/buttons/images** (`controlNoText`, `inputNoText`, `linkNoText`, `imageLinkNoText`, `iframeTitleBad`, `figureNoText`)
- **Broken internal links** (`internalLinkBroken`)
- **Focus/tab-order problems** (`focusDiscrepancy`, `focusableHidden`, `focusableOperable`)
- **Hidden focusable elements** (`focusableHidden`)
- **Invalid HTML structure / parent/attribute errors** (`parentBad`, `parentMissing`, `attributeBad`, `attributeValueBad`, `scriptElementBad`, `metaCharsetLate`, `targetEmpty`)
- **Invalid landmarks in navigation** (`landmarkInNav`)
- **Orphaned list items** (`listItemOrphan`)
- **CSS that bans element rotation** (`cssBansElementRotate`)

Lower-priority items add further barriers: small tap targets, hover-indication problems, animation/motion risks, heading-structure issues, inconsistent styles, and readability problems (small fonts, low line height, absolute font sizes, all-caps/italic text).

## Where to see the full report

- Web view of the report: `https://kilotest.com/listIssues.html/261128T2330-aam`
- Full JSON report (~2.1 MB): `https://kilotest.com/fullReport.json/261128T2330-aam`

I can drill down into any specific issue (e.g., list the violating elements and their diagnoses) if you'd like more detail on, say, the contrast or keyboard-navigation problems.
