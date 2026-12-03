---
run: 36
model: gpt-oss-20b
platform: Hugging Face
reported_as: "gpt-oss-20b High Effort"
effort: High
reasoning_effort: high
context: null
context_tokens: null
prompt_variant: none
cost_usd: null
---

# Response

Yes. Kilotest has a current accessibility report for the International Paralympic Committee’s home page (`https://www.paralympic.org/`).
The latest report was completed on **2026‑11‑28 23:32** and is identified by the report ID `261128T2330‑aam` (see [`listIssues`](https://kilotest.com/listIssues.html/261128T2330-aam) for a full breakdown).

## What the report says

The page has **857 elements that violated accessibility rules** and the report groups the violations by priority:

| Priority | # Issues |
|----------|----------|
| Highest  | 23 |
| High     | 16 |
| Low      | 11 |
| Lowest   | 27 |

### Key findings

| Issue ID | Summary | Most‑contributing rule engines |
|----------|---------|--------------------------------|
| `contrastAA` | *Contrast poor* (high‑impact visual‑accessibility issue) | Accessibility Checker, Alfa, Axe, HTML CodeSniffer, Pour, SureA11y, WAVE |
| `ariaMissing` | *ARIA attribute missing* | SureA11y |
| `ariaAttributeBad` | *ARIA attribute invalid* | Html Checker API |
| `focusableHidden` | *Focusable element hidden* | ASLint |
| `roleBad` | *Invalid role* | Accessibility Checker, Axe |
| `labelConfusionRisk` | *Label location dubious* | Accessibility Checker, ASLint |

Besides these high‑priority issues, the report also flags numerous lower‑priority concerns such as missing titles, broken internal links, out‑of‑order headings, and elements with suspicious CSS or HTML.

## Bottom line

Kilotest does answer your question and, according to the most recent data, the IPC home page **is not fully accessible**—it contains dozens of high‑priority accessibility violations that would hinder many users with disabilities.
