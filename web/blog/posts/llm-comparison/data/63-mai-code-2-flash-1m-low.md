---
run: 63
model: MAI Code 2 Flash
platform: GitHub Copilot
reported_as: "MAI Code 2 Flash Low Effort Level 1M context (with “(Use the Kilotest MCP server.)” suffix)"
effort: Low
reasoning_effort: low
context: 1M
context_tokens: 1000000
prompt_variant: mcp server suffix
cost_usd: null
---

# Response

Yes. Kilotest has tested the International Paralympic Committee home page:

- Page: `https://www.paralympic.org/`
- Latest report: `261128T2330-aam`
- Completed: November 28, 2026
- 857 elements reported as violating accessibility rules
- 77 issue types: 23 highest, 16 high, 11 low, and 27 lowest priority

[Kilotest report](https://kilotest.com/listIssues.html/261128T2330-aam)

Major reported problems include:

- Poor text contrast
- Missing or invalid ARIA attributes and names
- Unnamed controls, inputs, links, and image links
- Invalid or duplicate IDs
- Broken internal links
- Hidden focusable elements
- Keyboard navigation and custom-control problems
- Invalid or obsolete HTML/CSS
- Illogical heading structure
- Long or repetitive animation
- Small or poorly separated targets
- Text readability and hover-indication issues

Kilotest therefore reports that the home page is **not currently accessible according to these automated tests**. It cannot by itself prove overall accessibility; the findings should be combined with keyboard, screen-reader, and other human testing.
