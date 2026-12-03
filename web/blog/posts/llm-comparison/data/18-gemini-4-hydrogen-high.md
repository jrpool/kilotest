---
run: 18
model: Gemini 4 Hydrogen
platform: Gemini
reported_as: "Gemini 4 Hydrogen High Thinking Level, Chat mode (with Kilotest prefix)"
effort: High
reasoning_effort: high
context: null
context_tokens: null
prompt_variant: kilotest prefix
mode: chat
cost_usd: null
---

# Response

**Yes — partially.** Kilotest has audited the International Paralympic Committee’s home page (`[https://www.paralympic.org/](https://www.paralympic.org/)`) using an automated ensemble of **13 rule engines** covering WCAG, ARIA, HTML, CSS, and usability standards. While automated audits cannot replace manual testing with assistive technology to certify full accessibility, Kilotest’s findings show that the page currently has **substantial automated accessibility barriers** rather than passing conformance checks.

---

## Report Overview

In the latest report (`261128T2330-aam`, completed November 28, 2026 at 23:32 UTC; site ID `s-btxlaz`, page ID `p-x4h2rpiw`), **11 of the 13 rule engines** reported rule violations, totaling **77 distinct issues** across **857 violating elements**:

| Priority Level | Issue Count | Example Barriers Reported |
| --- | --- | --- |
| **Highest** | **23** | Poor color contrast, unlabeled links/inputs/iframes, broken internal skip links, keyboard tab-focus discrepancies, duplicate IDs, invalid/missing ARIA attributes |
| **High** | **16** | Small font size, repetitive/long animations, unlabeled/undistinct landmarks and articles, nested interactive controls, tiny or crowded click/touch targets |
| **Low** | **11** | Absolute font sizes and line heights, low line height, poor visual link indication, identically named links, missing or illogical `h1`/heading hierarchy |
| **Lowest** | **27** | Unannounced new-tab links, vague link text, content outside landmarks, redundant ARIA/roles/tabindex, all-caps or all-italic text blocks |

*(Note: `Editoria11y` and W3C `Html Checker` ran without reporting violations; `Accessibility Checker`, `Alfa`, `ASLint`, `Axe`, `Html Checker API`, `HTML CodeSniffer`, `Pour`, `QualWeb`, `SureA11y`, `Testaro`, and `WAVE` all flagged violations.)*

---

## Key Accessibility Barriers Reported

* **Visual Contrast & Readability:**
* **Poor text contrast (`contrastAA` — Highest, WCAG 1.4.3):** Flagged by 7 rule engines across 6 elements, including the `"GAMES NEWS"` heading and skip/navigation links (`"Skip to main content"`, `"Go to header"`, `"Go to page content"`, `"Go to footer"`).
* **Orientation lock (`cssBansElementRotate` — Highest):** CSS rules restrict element rotation when a user rotates a mobile or tablet screen.
* **Motion & typography (`animationLong`, `fontSmall` — High):** Long or repetitive animations pose risks to motion-sensitive users, alongside text rendered below readable size thresholds.

* **Screen Reader & Accessible Naming Failures:**
* **Unlabeled links and image links (`linkNoText`, `imageLinkNoText` — Highest, WCAG 2.4.4):** At least 5 anchor links and an image link lack accessible text names, leaving screen-reader users without destination context.
* **Unlabeled form controls (`inputNoText`, `controlNoText` — Highest, WCAG 4.1.2):** Form controls—including the `"Search Now"` search field—lack proper accessible names. Additional high-priority findings flag placeholder-only inputs (`inputOnlyPlaceholder`) and mismatches between visible labels and accessible names (`visibleLabelNotInName`).
* **Unlabeled embedded frames & figures (`iframeTitleBad`, `figureNoText` — Highest):** Embedded `iframe` and `figure` elements lack descriptive titles or labels.

* **Keyboard Navigation & Motor Accessibility:**
* **Keyboard tab-focus discrepancies (`focusDiscrepancy` — Highest, WCAG 2.1.1):** Over 80 elements—spanning main menu items, `"READ MORE"`/`"VIEW MORE"` links, social links, and search buttons—exhibited tab-focus issues for keyboard-only users.
* **Hidden focusable elements & missing widget parents (`focusableHidden`, `parentMissing` — Highest):** Keyboard users can encounter hidden focusable elements, and custom interactive components lack required parent roles.
* **Target sizing & nested controls (`activeEmbedding`, `targetsNear`, `targetTiny` — High):** Interactive controls are nested inside links or buttons, and small interactive targets sit too close together for users with motor impairments.

* **Page Structure, Navigation & Markup Validity:**
* **Broken internal links (`internalLinkBroken` — Highest, WCAG 1.3.1):** Internal skip/navigation links such as `"Go to footer"` fail to resolve to a valid target on the page.
* **Duplicate IDs & invalid ARIA/HTML (`duplicateID`, `ariaAttributeBad`, `ariaMissing`, `landmarkInNav`, `listItemOrphan` — Highest):** Non-unique `id` attributes (flagged by 4 engines), invalid or missing ARIA attributes, landmarks nested inside navigation roles, and orphaned list items interfere with how screen readers parse page structure.
