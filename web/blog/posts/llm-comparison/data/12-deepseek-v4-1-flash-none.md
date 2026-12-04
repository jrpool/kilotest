---
run: 12
model: DeepSeek V4.1 Flash
platform: Hugging Face
reported_as: "DeepSeek V4.1 Flash No Reasoning Effort"
effort: None
reasoning_effort: none
context: null
context_tokens: null
prompt_variant: none
cost_usd: null
---

# Response

Yes, Kilotest answers it, at least in part: it has a tested report on the IPC home page. Short answer: the home page is **not** accessible according to Kilotest; it reports 77 issue types and 857 violating elements, 39 of the issues at the two highest priority levels.

## What Kilotest has

- **Site:** International Paralympic Committee (`s-btxlaz`)
- **Page:** home, `https://www.paralympic.org/`
- **Latest report:** `261128T2330-aam`, completed 2026-11-28 (2 days ago; two reports exist, this is the newer one)
- **Coverage:** 13 rule engines tried the page, none failed; 11 of them reported violations (IBM Accessibility Checker, Alfa, ASLint, Axe, Nu Html Checker API, HTML CodeSniffer, Pour, QualWeb, SureA11y, Testaro, WAVE). QualWeb was run, but the "native results" of engines are not reported, only the standardized ones.
- **Scale:** 857 elements reported as violators across 77 issues.

## Issue counts by priority

| Priority | Count |
| --- | --- |
| Highest | 23 |
| High | 16 |
| Low | 11 |
| Lowest | 27 |

## Notable highest-priority issues (user impact)

- **contrastAA** (WCAG 1.4.3): poor contrast, confirmed by 7 engines. Violators include the "GAMES NEWS" heading (6 engines), the skip links "Go to header", "Go to page content", "Go to footer", "Skip to main content", and a "GAMES NEWS / VIEW MORE" block. That means the skip links themselves are hard to read.
- **Keyboard and focus problems:** `focusDiscrepancy` (Testaro: tab-focusable elements wrong), `focusableHidden` (ASLint), `parentMissing` (Alfa).
- **Unnamed elements:** `linkNoText`, `imageLinkNoText`, `controlNoText`, `inputNoText`, `figureNoText`, `iframeTitleBad`.
- **Invalid or broken markup:** `ariaAttributeBad`, `ariaMissing`, `attributeBad`, `attributeValueBad`, `scriptElementBad`, `parentBad`, `targetEmpty`, `duplicateID`, `internalLinkBroken`, `metaCharsetLate`, `landmarkInNav`, `listItemOrphan`.
- **`cssBansElementRotate`:** users who rotate a device must read sideways.

## Notable high-priority issues

- **Motion:** `animationLong` (may harm motion-sensitive users).
- **Touch targets:** `targetTiny`, `targetsNear`.
- **Keyboard:** `focusableOperable`, `activeEmbedding` (controls nested inside links or buttons).
- **Forms:** `visibleLabelNotInName`, `inputOnlyPlaceholder`.
- **Reading and structure:** `fontSmall`, `hoverIndication`, `landmarkConfusion`, `roleBad`, `articleConfusion`.
- **Code quality:** `parseError`, `cssInvalid`, `attributeObsolete`, `elementObsolete`.

Lower-priority issues include 1.4.6-level contrast improvements (`contrastAAA`), heading structure problems (`h1Not1`, `headingStructure`), link indication and identical link names, small targets, large visible-element count, and unstated new-tab links.

## Caveats

- Kilotest tests one page only; it says nothing about other IPC pages, and it covers only what automated rules can detect (about 1,300 rules across 12 engines). It cannot judge whether real users with disabilities can actually complete tasks.
- The report is 2 days old. It was tested with Chromium at the default viewport, and the job did not prohibit redirection.
- Priority is Kilotest’s classification, not a formal WCAG conformance result, though several issues map to WCAG success criteria (for example, `contrastAA` maps to 1.4.3).

To dig deeper, the report is at `https://kilotest.com/listIssues.html/261128T2330-aam`, and the full JSON is at `https://kilotest.com/fullReport.json/261128T2330-aam`. I can drill into any specific issue (for example, list every element that fails contrast, or the diagnosis for the "GAMES NEWS" heading) if you want.
