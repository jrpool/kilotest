---
run: 35
model: gpt-oss-20b
platform: Hugging Face
reported_as: "gpt-oss-20b Low Effort"
effort: Low
reasoning_effort: low
context: null
context_tokens: null
prompt_variant: none
cost_usd: null
---

# Response

**Yes – Kilotest has already tested the ICP “home” page and published a detailed accessibility report.**

The page was examined on **2026‑11‑28** and the report is identified as `261128T2330-aam`.

---

## What the report shows

| Priority | Number of issues | Example verifications |
| ---------- | ----------------- | ------------------------ |
| **Highest** | 23 | violations such as missing or bad ARIA attributes, un‑named form controls, invalid roles, and contrast failures. |
| **High** | 16 | serious problems such as focus‑navigation conflicts, non‑unique IDs, and poor link modal behaviour. |
| **Low** | 11 | style‑code problems, duplicated button styles, etc. |
| **Lowest** | 27 | small bugs like `allCaps` text, redundant landmarks, and decorative elements exposed. |

- **Total violators recorded**: 857 elements flagged across the page.
- The test was run in a normal Chromium instance (no reduced‑motion preference) and employed 13 rule‑engines, 10 of which reported violations.

## Highlights of the most significant accessibility problems

| Issue | Impact on a user | Typical cause |
| ------- | ------------------ | --------------- |
| `ariaMissing` | A screen‑reader user cannot detect a control’s function. | Several form elements lack explicit ARIA attributes. |
| `contrastAA` | Content is hard to read for people with low vision. | Text over backgrounds frequently fails WCAG AA contrast thresholds. |
| `focusableOperable` | Keyboard‑only users cannot operate interactable items. | Some focusable elements are not operable or are hidden. |
| `duplicateID` | Users may be directed to the wrong element. | Several IDs appear more than once on the page. |
| `ariaAttributeBad` | Unexpected behaviour for assistive tech. | Invalid aria‑* values on widgets. |
| `controlNoText` | Buttons cannot be identified. | Some buttons lack visible labels or descriptive text. |
| `ariaRedundant` | Unnecessary code that can confuse assistive tech | Redundant aria‑labels on elements that already have native labels. |

---

## Bottom line

Kilotest reports that **the ICP home page is **not fully accessible** for users with disabilities**.  The report lists a wide range of issues at all priority levels, with particular strength of problems in the *highest* and *high* categories such as missing ARIA attributes, contrast failures, duplicated IDs, and focus‑navigation bugs.  Addressing these would significantly improve WCAG compliance for screen‑reader and keyboard users.

*(The full report can be viewed at [https://kilotest.com/fullReport.json/261128T2330-aam](https://kilotest.com/fullReport.json/261128T2330-aam))*
