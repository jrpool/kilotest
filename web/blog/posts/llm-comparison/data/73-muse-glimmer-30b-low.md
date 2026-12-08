---
run: 73
model: Muse-Glimmer-30B
platform: Hugging Face
reported_as: "Muse-Glimmer-30B Low Effort"
effort: Low
reasoning_effort: low
context: null
context_tokens: null
prompt_variant: none
cost_usd: null
---

# Response

Yes. Kilotest has a test for the International Paralympic Committee home page.

* Site: International Paralympic Committee — `s-btxlaz`
* Page: home — `p-x4h2rpiw`
  URL: `https://www.paralympic.org/`
* Latest report: `261128T2330-aam`
  Completion: 2026-11-28T23:32:00.000Z, 4 days ago. No later report exists.

The job was run with standardized results on Chromium, default device emulation, against 13 rule engines.
Rule engines that could test the page: Accessibility Checker, Alfa, ASLint, Axe, Editoria11y, Html Checker, Html Checker API, HTML CodeSniffer, Pour, QualWeb, SureA11y, Testaro, WAVE.
Rule engines that reported rule violations: Accessibility Checker, Alfa, ASLint, Axe, Html Checker API, HTML CodeSniffer, Pour, QualWeb, SureA11y, Testaro, WAVE.

Test results summary for report `261128T2330-aam`:

* Counts of issues by priority:
  * highest: 23
  * high: 16
  * low: 11
  * lowest: 27
* Number of elements reported as violators: 857

Examples of issues reported in the latest report:

* `contrastAA` — summary: contrast poor, priority: highest, impact on a user: Content is difficult to understand. Rule engines with violations: Accessibility Checker, Alfa, Axe, HTML CodeSniffer, Pour, SureA11y, WAVE.
* `ariaAttributeBad` — summary: aria attribute invalid, priority: highest, impact: Item behavior violates user expectations. Rule engines: Html Checker API.
* `ariaMissing` — summary: aria attribute missing, priority: highest, impact: Item behaves improperly. Rule engines: SureA11y.
* `attributeBad` — summary: attribute invalid, priority: highest, impact: Item behaves improperly. Rule engines: Html Checker API.
* `attributeValueBad` — summary: attribute value invalid, priority: highest, impact: Item behaves improperly. Rule engines: Html Checker API.
* `controlNoText` — summary: control not named, priority: highest, impact: User cannot get help on how to operate a form item. Rule engines: Pour.
* `cssBansElementRotate` — summary: CSS bans element rotation, priority: highest, impact: User must read sideways after rotating a device. Rule engines: Accessibility Checker.
* `duplicateID` — summary: ID not unique, priority: highest, impact: User may be pointed to the wrong item. Rule engines: ASLint, Html Checker API, HTML CodeSniffer, QualWeb.
* `figureNoText` — summary: figure not named, priority: highest, impact: User cannot get help on the topic of a figure. Rule engines: Accessibility Checker.

The full issue list for the report is available at the Kilotest listIssues view for `261128T2330-aam`, e.g. basics about all issues reported in the report with identifiers, summaries, priorities, impacts and reporting rule engines. Detailed violator and diagnosis data can be drilled down via listViolators / listDiagnoses for each issue.

So Kilotest does answer the accessibility question and it currently reports a large number of front-end quality / accessibility violations on the home page, including 23 highest-priority issues.
