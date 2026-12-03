---
run: 74
model: Muse-Glimmer-30B
platform: Hugging Face
reported_as: "Muse-Glimmer-30B High Effort"
effort: High
reasoning_effort: high
context: null
context_tokens: null
prompt_variant: none
cost_usd: null
---

# Response

Yes. Kilotest has tested the International Paralympic Committee home page and the results are retrievable.

* Site in Kilotest: **International Paralympic Committee** `s-btxlaz`
* Page in Kilotest: **home** `p-x4h2rpiw` – `https://www.paralympic.org/`
* Latest report: `261128T2330-aam`
  * completion date and time: 2026-11-28T23:32:00.000Z
  * days since the report was completed: 4
  * whether a later report about the same page exists: false

Test setup used in the report:

* job definition: native results reported = false, standardized results reported = true
* browser type used: chromium, device emulated: default
* rule engines that tried to test the page: Accessibility Checker, Alfa, ASLint, Axe, Editoria11y, Html Checker, Html Checker API, HTML CodeSniffer, Pour, QualWeb, SureA11y, Testaro, WAVE
* rule engines that reported rule violations: Accessibility Checker, Alfa, ASLint, Axe, Html Checker API, HTML CodeSniffer, Pour, QualWeb, SureA11y, Testaro, WAVE

Test results summary for report `261128T2330-aam`:

* counts of issues by priority:
  * highest: 23
  * high: 16
  * low: 11
  * lowest: 27
* number of elements reported as violators: 857

The report lists 77 classified issues. Examples from the latest issue list:

* `contrastAA` – contrast poor – priority highest – impact: Content is difficult to understand – rule engines: Accessibility Checker, Alfa, Axe, HTML CodeSniffer, Pour, SureA11y, WAVE
* `ariaAttributeBad` – aria attribute invalid – priority highest – impact: Item behavior violates user expectations – rule engines: Html Checker API
* `ariaMissing` – aria attribute missing – priority highest – impact: Item behaves improperly – rule engines: SureA11y
* `attributeBad` – attribute invalid – priority highest – impact: Item behaves improperly – rule engines: Html Checker API
* `attributeValueBad` – attribute value invalid – priority highest – impact: Item behaves improperly – rule engines: Html Checker API
* `controlNoText` – control not named – priority highest – impact: User cannot get help on how to operate a form item – rule engines: Pour
* `cssBansElementRotate` – CSS bans element rotation – priority highest – impact: User must read sideways after rotating a device – rule engines: Accessibility Checker
* `duplicateID` – ID not unique – priority highest – impact: User may be pointed to the wrong item – rule engines: ASLint, Html Checker API, HTML CodeSniffer, QualWeb
* `figureNoText` – figure not named – priority highest – impact: User cannot get help on the topic of a figure – rule engines: Accessibility Checker
* `focusableHidden` – focusable element hidden – priority highest – impact: Keyboard-only user cannot navigate properly to the operable items – rule engines: ASLint
* `iframeTitleBad` – iframe not named – priority highest – impact: User cannot get help on the topic of an embedded page – rule engines: ASLint, HTML CodeSniffer
* `imageLinkNoText` – image link not named – priority highest – impact: User cannot get help understanding what a link points to – rule engines: QualWeb, WAVE
* `inputNoText` – input not named – priority highest – impact: User cannot get help on what information to enter in a form item – rule engines: HTML CodeSniffer
* `internalLinkBroken` – internal link broken – priority highest – impact: User cannot reach a promised page location – rule engines: ASLint, HTML CodeSniffer
* `landmarkInNav` – invalid landmark child of navigation role – priority highest – impact: User cannot get help on how some of the page is organized – rule engines: ASLint
* `linkNoText` – link not named – priority highest – impact: User cannot get help understanding what a link points to – rule engines: QualWeb
* `listItemOrphan` – list item orphan – priority highest – impact: User cannot get help on whether an item is in a list – rule engines: Axe, Pour, SureA11y
* `metaCharsetLate` – meta charset declared too late – priority highest – impact: Browser may display incorrect text – rule engines: Html Checker API
* `parentBad` – parent invalid – priority highest – impact: User cannot properly operate an item – rule engines: Html Checker API
* `parentMissing` – parent missing – priority highest – impact: Keyboard-only user cannot operate a custom tool – rule engines: Alfa
* `scriptElementBad` – script element invalid – priority highest – impact: Browser processes the page improperly – rule engines: Html Checker API
* `targetEmpty` – target empty – priority highest – impact: Item is displayed improperly – rule engines: Html Checker API
* `focusDiscrepancy` – Tab-focusable elements wrong – priority highest – impact: Item selections by a keyboard-only user are useless or impossible – rule engines: Testaro

High priority issues include, e.g.:

* `animationLong` – animation long or repetitive – Motion-sensitive user may suffer harm
* `articleConfusion` – articles not distinctly named – User cannot get help on how some of the page is organized
* `attributeObsolete` – attribute obsolete – Page includes obsolete code that the browser may fail to process
* `parseError` – code invalid – Invalid code in the page may prevent a helper from working
* `activeEmbedding` – control child of link or button – User cannot reliably choose an item to click or tap
* etc.

Full issue list and drill-down is available via listIssues for the report.

Report details:

* `https://kilotest.com/api/listIssues/261128T2330-aam`
* Web view: `https://kilotest.com/listIssues.html/261128T2330-aam`

Page listing:

* `https://kilotest.com/api/listPages/s-btxlaz`

Site listing entry for International Paralympic Committee:

* identifier s-btxlaz, count of tested pages 1

The presence of 23 highest-priority and 16 high-priority classified issues, with 857 violator elements, indicates the home page is not fully accessible to users with disabilities as tested on 2026-11-28.
