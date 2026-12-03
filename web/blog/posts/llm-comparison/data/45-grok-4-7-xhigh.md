---
run: 45
model: Grok 4.7
platform: GitHub Copilot
reported_as: "Grok 4.7 XHigh Reasoning Effort"
effort: XHigh
reasoning_effort: xhigh
context: null
context_tokens: null
prompt_variant: none
cost_usd: null
---

# Response

Yes. Kilotest has tested the home page of the International Paralympic Committee and reports that it is not accessible.

The tested page is `https://www.paralympic.org/` (page name "home", site identifier `s-btxlaz`). The latest report is `261128T2330-aam`, completed 2026-11-28 at 23:32 UTC, two days before the query. An earlier report from the same day (`261128T2327-ggc`) is not the latest. No later report exists.

The job used Chromium, allowed redirection, and reported standardized results from an ensemble of about 1,300 rules. Thirteen engines attempted the test. None failed to run. Eleven reported violations: Accessibility Checker, Alfa, ASLint, Axe, Html Checker API, HTML CodeSniffer, Pour, QualWeb, SureA11y, Testaro, and WAVE. Editoria11y and the Nu Html Checker ran and reported none. Native engine results were not included.

The report classifies the failures as **77 issues** affecting **857 elements**:

| Priority | Count |
| --- | --- |
| highest | 23 |
| high | 16 |
| low | 11 |
| lowest | 27 |

Kilotest does not publish a pass/fail score or a legal conclusion. It reports rule violations and groups them into issues. A page with 23 highest-priority issues, including unnamed controls, links, figures, and inputs, poor contrast, broken internal links, invalid ARIA, and broken keyboard focus, is not reported as accessible.

## Highest priority

- `cssBansElementRotate`: CSS bans element rotation. The user must read sideways after rotating a device. Accessibility Checker.
- `duplicateID`: ID not unique. The user may be pointed to the wrong item. ASLint, Html Checker API, HTML CodeSniffer, QualWeb.
- `focusDiscrepancy`: Tab-focusable elements wrong. Keyboard selections are useless or impossible. Testaro.
- `ariaAttributeBad`: ARIA attribute invalid. Item behavior violates expectations. Html Checker API.
- `ariaMissing`: ARIA attribute missing. Item behaves improperly. SureA11y.
- `attributeBad`: attribute invalid. Item behaves improperly. Html Checker API.
- `attributeValueBad`: attribute value invalid. Item behaves improperly. Html Checker API.
- `contrastAA`: contrast poor. Content is difficult to understand. Accessibility Checker, Alfa, Axe, HTML CodeSniffer, Pour, SureA11y, WAVE.
- `controlNoText`: control not named. The user cannot get help operating a form item. Pour.
- `figureNoText`: figure not named. The user cannot get help on a figure. Accessibility Checker.
- `focusableHidden`: focusable element hidden. A keyboard-only user cannot navigate properly. ASLint.
- `iframeTitleBad`: iframe not named. The user cannot get help on an embedded page. ASLint, HTML CodeSniffer.
- `imageLinkNoText`: image link not named. The user cannot tell what a link points to. QualWeb, WAVE.
- `inputNoText`: input not named. The user cannot tell what to enter. HTML CodeSniffer.
- `internalLinkBroken`: internal link broken. The user cannot reach a promised location. ASLint, HTML CodeSniffer.
- `landmarkInNav`: invalid landmark child of navigation role. The user cannot get help on page organization. ASLint.
- `linkNoText`: link not named. The user cannot tell what a link points to. QualWeb.
- `listItemOrphan`: list item orphan. The user cannot tell whether an item is in a list. Axe, Pour, SureA11y.
- `metaCharsetLate`: meta charset declared too late. The browser may display incorrect text. Html Checker API.
- `parentBad`: parent invalid. The user cannot properly operate an item. Html Checker API.
- `parentMissing`: parent missing. A keyboard-only user cannot operate a custom tool. Alfa.
- `scriptElementBad`: script element invalid. The browser processes the page improperly. Html Checker API.
- `targetEmpty`: target empty. The item is displayed improperly. Html Checker API.

## High priority

- `cssInvalid`: CSS invalid. The page cannot be properly displayed. Html Checker API.
- `animationLong`: animation long or repetitive. A motion-sensitive user may suffer harm. ASLint.
- `articleConfusion`: articles not distinctly named. Accessibility Checker.
- `attributeObsolete`: attribute obsolete. ASLint.
- `parseError`: code invalid. A helper may fail. Html Checker API.
- `activeEmbedding`: control child of a link or button. The user cannot reliably click or tap. Html Checker API, Pour, SureA11y, Testaro.
- `focusableOperable`: focusability and operability conflict. A keyboard-only user cannot operate an item. Testaro.
- `elementObsolete`: element obsolete. QualWeb.
- `fontSmall`: font small. Text is difficult to read. Testaro.
- `hoverIndication`: hover indication poor. Testaro.
- `inputOnlyPlaceholder`: input has a placeholder instead of a name. Testaro.
- `landmarkConfusion`: landmarks not distinctly named. Axe, Pour.
- `roleBad`: role invalid. Accessibility Checker, Axe.
- `targetsNear`: small targets too near each other. Testaro.
- `targetTiny`: target very small. Alfa, Pour, SureA11y.
- `visibleLabelNotInName`: visible label not in the accessible name. Accessibility Checker, Alfa, Axe, QualWeb, SureA11y.

## Low priority

- `decorativeElementExposed`: decorative element exposed. Html Checker API.
- `fontSizeAbsolute`: font size absolute. Alfa.
- `headingOfNothing`: heading heads nothing. Alfa.
- `headingStructure`: heading structure illogical. HTML CodeSniffer.
- `lineHeightAbsolute`: line height absolute. Alfa.
- `lineHeightLow`: line height low. Testaro.
- `linkIndication`: link indication poor. Testaro.
- `linkTextsSame`: links named identically. Testaro.
- `mainNotTop`: main is a child of a landmark. QualWeb.
- `h1Not1`: not exactly one `h1`. ASLint, Axe, Pour.
- `spontaneousMotion`: page content moves spontaneously. A motion-sensitive user may suffer harm. Testaro.

## Lowest priority

These are mostly readability, consistency, and redundancy findings: all-capital text, all-italic text, redundant ARIA, button name not visible, container size not a percentage, content beyond landmarks, dubious double breaks, inconsistent button, heading, and link styles, dubious label location, risky labeling, large visible-element count, link destination not a URL, vague link name, list-like break use, role assigned instead of implicit, redundant role, unstated new-tab behavior, redundant tabindex, small targets, improvable AAA contrast, untestable contrast, text distortion, empty or invalid title attributes, and non-zero z-index.

The full JSON report is about 2.1 MB at `https://kilotest.com/fullReport.json/261128T2330-aam`. The issue list for web users is at `https://kilotest.com/listIssues.html/261128T2330-aam`.
