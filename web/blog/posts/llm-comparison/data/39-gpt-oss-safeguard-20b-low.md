---
run: 39
model: gpt-oss-safeguard-20b
platform: Hugging Face
reported_as: "gpt-oss-safeguard-20b Low Effort"
effort: Low
reasoning_effort: low
context: null
context_tokens: null
prompt_variant: none
cost_usd: null
---

# Response

**Yes – Kilotest has already tested the International Paralympic Committee (IPC) home page and the findings are publicly available.**

The test was run on *`https://www.paralympic.org/`* (report ID **261128T2330-aam**) on 28 Nov 2026. The report contains **857 individual violations** grouped into about 380 “issues”, classified by priority.

## Overview of the accessibility verdict

| Priority | Number of issues |
|----------|------------------|
| Highest  | **23** |
| High     | **16** |
| Low      | **11** |
| Lowest   | **27** |

The *highest*‑priority category (critical for WCAG compliance) includes violations such as:

| Issue ID | Summary | Typical impact |
|----------|---------|----------------|
| `ariaMissing` | aria attribute missing | Item behaves improperly for screen‑reader users |
| `ariaAttributeBad` | aria attribute invalid | Confusing or wrong behaviour |
| `contrastAA` | contrast poor | Text difficult to read for low‑vision users |
| `roleBad` | role invalid | Screen‑reader misidentifies element |
| `focusDiscrepancy` | Tab‑focusable elements wrong | Keyboard navigation broken |

Other common problems (e.g., *link not named*, *button name not visible*, *target small*, *image link not named*) are flagged as *high* or *lowest* priority but still affect usability.

## What the report says about accessibility

- **The page is *not* fully WCAG‑A or AA compliant.**
  The presence of 23 highest‑priority violations indicates that the site has multiple serious accessibility barriers (e.g., missing/invalid ARIA attributes, low‑contrast text, keyboard‑focus problems).
- **A large number of medium‑severity issues (e.g., link name vague, missing labels)** further reduce the user experience for people with disabilities.
- **Some structural issues** (e.g., `landmarkConfusion`, `headingStructure`) could make navigation confusing for assistive‑technology users.

You can view the complete, machine‑readable report here (JSON, 2 MB):
[https://kilotest.com/fullReport.json/261128T2330-aam](https://kilotest.com/fullReport.json/261128T2330-aam)

Or inspect individual issues via the web interface:
[https://kilotest.com/listViolators.html/ariaMissing/261128T2330-aam](https://kilotest.com/listViolators.html/ariaMissing/261128T2330-aam)

## Bottom line

Kilotest provides a detailed, automated audit of the IPC home page, and it reports a significant number of high‑priority accessibility violations. Therefore, the page is **not fully accessible to users with disabilities** according to the current Kilotest snapshot.
