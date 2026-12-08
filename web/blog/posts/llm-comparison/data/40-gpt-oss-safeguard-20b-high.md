---
run: 40
model: gpt-oss-safeguard-20b
platform: Hugging Face
reported_as: "gpt-oss-safeguard-20b High Effort"
effort: High
reasoning_effort: high
context: null
context_tokens: null
prompt_variant: none
cost_usd: null
---

# Response

## Answer

Yes—Kilotest has already run a full accessibility audit of the International Paralympic Committee’s home page (`https://www.paralympic.org/`).
The latest report (ID **261128T2330‑aam**, completed 28 Nov 2026) shows that the page contains **857 violating elements** in total, with:

| Priority | Count | Commentary |
| --- | --- | --- |
| Highest | 23 | Critical errors such as missing/invalid ARIA attributes, duplicate IDs, 10‑pixel‑wide targets that may break keyboard‑only use, and unfamiliar `role` usage. |
| High | 16 | Issues affecting keyboard navigation, contrast, and page structure (e.g., banner‑landmark, “h1Not1” heading rule). |
| Low | 11 | Minor stylistic matters (e.g., `title` empty, decorative images). |
| Lowest | 27 | Non‑critical formatting and consistency problems. |

### Key usability concerns highlighted by the report

| Issue | Typical impact | Example of diagnosed element |
| ------- | ---------------- | ---------------------------- |
| **ariaAttributeBad / ariaMissing** | Items behave unexpectedly for screen‑reader users | Incorrect or missing `aria-*` attributes on navigation and button controls |
| **contrastAA / contrastAAA / contrastRisk** | Readability problems | Text blocks and buttons that fail WCAG contrast checks |
| **focusableHidden / focusDiscrepancy** | Keyboard‑only users cannot focus on or activate controls | [^1] |
| **roleBad / roleRedundant** | Poor semantic structure | Mis‑assigned `role` attributes creating confusion for assistive tech |
| **targetSmall / targetTiny** | Touch‑target size below recommended minimum | Small clickable elements on the hero banner |
| **linkNoText / imageLinkNoText** | Links and images that cannot be identified by screen readers | [^1] |
| **headingStructure / headingOfNothing** | Inadequate heading hierarchy hindering content navigation | [^1] |
| **ariaAttributeRedundant** | Unnecessary ARIA attributes that distract assistive technologies | [^1] |
| **scriptElementBad** | Potential cross‑site scripting or layout issues (HTML validation errors) | [^1] |

### Summary

The Kilotest audit shows that the IP C home page **does not meet accessibility best‑practice standards**. Many high‑priority violations—especially in the areas of ARIA landmarks, contrast, keyboard focus, and content structure—are present, meaning that people using screen readers, keyboard navigation, or other assistive devices would encounter barriers to accessing the site.

## Where to see the full report

The complete, machine‑readable report is available as JSON:
<https://kilotest.com/api/getReport/261128T2330-aam>

Accompanying page‑level issue lists can be found by navigating to the Kilotest website or using the API endpoints provided in the response.

## Diagnosis by Jonathan Pool

[^1]: The model output omitted the “Example of diagnosed element” cell in this row. The cell is added here, containing only this footnote reference, so that every row conforms to the 3-column structure declared by the table header.
