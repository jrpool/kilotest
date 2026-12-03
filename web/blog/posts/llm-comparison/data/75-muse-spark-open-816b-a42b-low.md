---
run: 75
model: Muse-Spark-Open-816B-A42B
platform: Hugging Face
reported_as: "Muse-Spark-Open-816B-A42B Low Effort"
effort: Low
reasoning_effort: low
context: null
context_tokens: null
prompt_variant: none
cost_usd: null
---

# Response

Yes. **Kilotest has tested the home page of the International Paralympic Committee.**

* **Site:** `International Paralympic Committee` — siteID `s-btxlaz` in Kilotest
* **Page:** `home` — `https://www.paralympic.org/` — pageID `p-x4h2rpiw`
* **Latest report:** `261128T2330-aam` completed `2026-11-28T23:32:00.000Z` — 4 days ago as of 2026-12-02, no later report exists. One earlier report `261128T2327-ggc` (2026-11-28T23:27) also exists.
* **Full report:** `https://kilotest.com/listIssues.html/261128T2330-aam`  — JSON: `https://kilotest.com/fullReport.json/261128T2330-aam` — size 2,149,059 bytes.

## What Kilotest reports

Kilotest generates findings with **Testaro** testing a page against ~1300 rules from 12 rule engines, classified by **Testilo** into ~380 issues. This job used Chromium (default device) and all 13 configured engines tried to test; 11 reported violations: Accessibility Checker (IBM), Alfa, ASLint, Axe, Html Checker API, HTML CodeSniffer, Pour, QualWeb, SureA11y, Testaro, WAVE.

The page had **77 distinct issue types** and **857 elements** reported as violators:

* **23 highest priority** issues
* **16 high priority**
* **11 low priority**
* **27 lowest priority**

### Examples of reported issues (by priority):

## Highest (user may be blocked / misdirected):

* `contrastAA` — contrast poor — *Content is difficult to understand* — 7 engines
* `ariaAttributeBad` — aria attribute invalid
* `ariaMissing` — aria attribute missing
* `duplicateID` — ID not unique — *User may be pointed to the wrong item*
* `linkNoText` — link not named, `imageLinkNoText` — image link not named, `inputNoText` — input not named, `controlNoText` — control not named
* `internalLinkBroken` — internal link broken
* `listItemOrphan` — list item orphan
* `parentBad` / `parentMissing` — parent invalid/missing
* `focusableHidden` — focusable element hidden — *Keyboard-only user cannot navigate*
* `focusDiscrepancy` — Tab-focusable elements wrong — *Keyboard-only selections are useless or impossible*
* `cssBansElementRotate` — CSS bans element rotation — *User must read sideways after rotating device*

## High:

* `animationLong` — animation long or repetitive — *Motion-sensitive user may suffer harm*
* `activeEmbedding` — control child of link or button
* `focusableOperable` — element focusability and operability conflict — *Keyboard-only user cannot operate item*
* `targetsNear` — small targets too near, `targetTiny` — target very small — *Cannot reliably tap/click*
* `visibleLabelNotInName` — visible label not in name
* `roleBad` — role invalid, `parseError` — code invalid

**Low / Lowest** include: `contentBeyondLandmarks`, `headingStructure`, `linkIndication`, `fontSizeAbsolute` — *Cannot adjust text size*, `zIndexNotZero`, `allCaps`/`allItalics` — *Text difficult to read*, `spontaneousMotion`, etc.

In short: Kilotest reports the home page **fails many accessibility, usability and standards checks**, including 23 highest-priority issues that directly affect disability-related use (contrast, keyboard navigation, ARIA, naming of links/controls, landmark structure).

You can drill down:

* List all 77 issues: `listIssues` with `261128T2330-aam`
* For any issue, e.g. `contrastAA`: `https://kilotest.com/listViolators.html/contrastAA/261128T2330-aam`
* To retest: `requestRetest` with reportID `261128T2330-aam`

Would you like a detailed breakdown of violators for the highest-priority issues (e.g., contrast, keyboard, ARIA)?
