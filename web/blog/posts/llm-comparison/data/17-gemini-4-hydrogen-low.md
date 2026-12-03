---
run: 17
model: Gemini 4 Hydrogen
platform: Gemini
reported_as: "Gemini 4 Hydrogen Low Thinking Level, Chat mode (with Kilotest prefix)"
effort: Low
reasoning_effort: low
context: null
context_tokens: null
prompt_variant: kilotest prefix
mode: chat
cost_usd: null
---

# Response

**Yes.** Kilotest has tested the International Paralympic Committee (`[https://www.paralympic.org/](https://www.paralympic.org/)`) home page, and its automated audit indicates significant accessibility barriers for users with disabilities—flagging **77 distinct issues** across **857 page elements**.

## Report Overview

* **Page:** International Paralympic Committee — Home (`[https://www.paralympic.org/](https://www.paralympic.org/)`)
* **Latest Report ID:** `261128T2330-aam` (completed November 28, 2026)
* **Test Environment:** Chromium browser (default viewport)
* **Rule Engines:** 13 accessibility and standards engines ran, with 11 reporting violations (including Axe, WAVE, Alfa, IBM Accessibility Checker, HTML CodeSniffer, QualWeb, and Testaro)

## Issue Breakdown by Priority

| Priority | Issue Count | What It Means for Users |
| --- | --- | --- |
| **Highest** | 23 | Severe barriers blocking navigation, screen readers, or core controls |
| **High** | 16 | Significant usability or perception hurdles |
| **Low** | 11 | Moderate structural or readability friction |
| **Lowest** | 27 | Minor code, styling, or best-practice warnings |

## Key Highest-Priority Findings

Among the 23 highest-priority issues, Kilotest identifies barriers affecting screen-reader users, keyboard-only navigators, and low-vision visitors:

* **Visual Readability:** **Contrast poor** (`contrastAA`), flagged by 7 engines, making text difficult to read.
* **Screen Reader & Labeling Gaps:**
* **Control not named** (`controlNoText`), **input not named** (`inputNoText`), **link not named** (`linkNoText`), and **image link not named** (`imageLinkNoText`), leaving assistive technologies unable to announce what interactive elements do.
* **Figure not named** (`figureNoText`) and **iframe not named** (`iframeTitleBad`), depriving users of context for embedded content.

* **Keyboard Navigation Traps & Failures:**
* **Tab-focusable elements wrong** (`focusDiscrepancy`) and **focusable element hidden** (`focusableHidden`), breaking predictable keyboard tabbing.
* **Parent missing** (`parentMissing`) and **parent invalid** (`parentBad`), preventing keyboard operation of custom widgets.

* **Broken Structure & Markup:**
* **Internal link broken** (`internalLinkBroken`), preventing users from jumping to promised page sections.
* **ID not unique** (`duplicateID`), **invalid landmark child of navigation role** (`landmarkInNav`), and **list item orphan** (`listItemOrphan`), which confuse assistive technology page outlines.
* **Invalid ARIA and HTML attributes** (`ariaAttributeBad`, `ariaMissing`, `attributeBad`, `attributeValueBad`).

* **Orientation Lock:** **CSS bans element rotation** (`cssBansElementRotate`), forcing users who mount devices in a fixed orientation to read sideways.
