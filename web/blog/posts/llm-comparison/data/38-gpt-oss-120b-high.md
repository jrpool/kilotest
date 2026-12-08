---
run: 38
model: gpt-oss-120b
platform: Hugging Face
reported_as: "gpt-oss-120b High Effort"
effort: High
reasoning_effort: high
context: null
context_tokens: null
prompt_variant: none
cost_usd: null
---

# Response

**Yes – Kilotest has already tested the International Paralympic Committee’s home page** ( `https://www.paralympic.org` ) and produced a detailed accessibility report.

| Item | Details |
| ------ | --------- |
| **Site / Page** | *International Paralympic Committee* – page “home” (URL: `https://www.paralympic.org`) |
| **Report ID** | `261128T2330-aam` – completed **2026‑11‑28** (4 days ago)【link】 |
| **Testing engine** | Chromium (default device) with a suite of 12 rule engines (IBM Accessibility Checker, Axe, WAVE, SureA11y, etc.)【link】 |
| **Overall count** | **857 elements** were flagged as violators. |
| **Issues by priority** | • **Highest priority:** 23  <br>• **High priority:** 16  <br>• **Low priority:** 11  <br>• **Lowest priority:** 27 |
| **Typical highest‑priority problems** (selected examples) | • **`ariaAttributeBad`** – invalid ARIA attributes (SureA11y, HTML Checker) <br>• **`ariaMissing`** – missing ARIA attributes <br>• **`contrastAA`** – insufficient colour contrast (Axe, WAVE, SureA11y) <br>• **`controlNoText`** – form controls without visible names <br>• **`focusableHidden`** – focusable elements that are hidden <br>• **`duplicateID`** – non‑unique element IDs <br>• **`iframeTitleBad`** – iframes lacking a title <br>• **`imageLinkNoText`** – image links without accessible text |
| **Other notable issues** | • Poor heading structure (`h1Not1`) <br>• Invalid or missing landmarks (`landmarkConfusion`, `landmarkInNav`) <br>• Small or poorly‑spaced touch targets (`targetsNear`, `targetSmall`, `targetTiny`) <br>• Meta‑charset declared too late (`metaCharsetLate`) |

## What this means

Kilotest’s automated audit shows **a large number of accessibility violations**, many of which are classified as *highest* or *high* priority. These issues affect core WCAG 2.1 success criteria such as:

* **Contrast** (AA/AAA) – text may be hard to read.
* **ARIA & roles** – interactive elements may not be announced correctly to assistive technologies.
* **Form labeling** – users of screen readers may not understand form controls.
* **Keyboard navigation** – focusable hidden elements and focus‑operability conflicts can block keyboard‑only users.
* **Duplicate IDs & improper landmarks** – can confuse assistive‑technology navigation.

In short, **the home page is not currently meeting essential accessibility standards** according to Kilotest’s report.

---

## Sources

* List of tested sites showing *International Paralympic Committee* (site ID `s-btxlaz`) – `https://kilotest.com/api/listSites`【link】
* Page list for that site, confirming the “home” page and its latest report ID – `https://kilotest.com/api/listPages/s-btxlaz`【link】
* Full issue list for the report `261128T2330-aam` – `https://kilotest.com/api/listIssues/261128T2330-aam`【link】

(Where “【link】” points to the respective Kilotest API endpoint cited above.)
