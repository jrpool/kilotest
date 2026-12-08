---
run: 37
model: gpt-oss-120b
platform: Hugging Face
reported_as: "gpt-oss-120b Low Effort"
effort: Low
reasoning_effort: low
context: null
context_tokens: null
prompt_variant: none
cost_usd: null
---

# Response

## Answer

Yes – Kilotest has already tested the International Paralympic Committee’s home page (`https://www.paralympic.org/`) and produced a full accessibility report.

## What the report says

* The most recent test was completed on **2026‑11‑28 23:32 UTC** (report ID `261128T2330-aam`).
* The page was evaluated by 12 accessibility rule engines (Axe, WAVE, Testaro, etc.).
* **857 individual elements** were flagged as violators and grouped into **380 distinct issues**.
* The issues are classified by priority:

| Priority | Number of issues |
| ---------- | ------------------- |
| **Highest** | 23 |
| **High** | 16 |
| **Low** | 11 |
| **Lowest** | 27 |

* The highest‑priority issues include things such as:
  * **`ariaAttributeBad`** – invalid ARIA attributes (reported by the HTML Checker API)
  * **`ariaMissing`** – missing ARIA attributes (reported by SureA11y)
  * **`duplicateID`** – non‑unique element IDs (reported by several engines)
  * **`focusableHidden`** – focusable elements that are hidden (ASLint)
  * **`contrastAA`** – insufficient colour contrast (Axe, Accessibility Checker, etc.)
  * **`imageLinkNoText`** – image links without accessible text (QualWeb, WAVE)

* Lower‑priority findings include stylistic or semantic issues such as all‑caps text, excessive use of `<br>` for paragraphs, and inconsistent button or heading styles.

* The report also notes **no later report** exists, so this is the current assessment.

## How to view the full details

* **Issue list (level 2)** – `https://kilotest.com/listIssues.html/261128T2330-aam`
* **Specific issue details** – e.g., `https://kilotest.com/listViolators/contrastAA/261128T2330-aam`
* **Full JSON report** – `https://kilotest.com/api/getReport/261128T2330-aam` (≈ 2.1 MB)

## Bottom line

Kilotest confirms that the IPC home page has numerous accessibility violations, including several high‑priority problems that affect users with disabilities (ARIA misuse, missing labels, colour‑contrast failures, focusability issues, etc.). Addressing the highest‑priority items would be the first step toward improving accessibility for assistive‑technology users.
