---
run: 29
model: GPT-6 Luna
platform: GitHub Copilot
reported_as: "GPT-6 Luna High Effort 872K context (with “(Use the Kilotest MCP server.)” suffix)"
effort: High
reasoning_effort: high
context: 872K
context_tokens: 872000
prompt_variant: mcp server suffix
cost_usd: null
---

# Response

**Yes—Kilotest has tested the International Paralympic Committee’s [homepage](https://www.paralympic.org/).** Its latest report, completed November 28, 2026, flags substantial accessibility concerns. The report lists **77 categorized issues**: 23 highest priority, 16 high, 11 low, and 27 lowest; it reports 857 elements as violators. No later report was listed when I checked.

Examples include:

- **Poor contrast** (highest priority; WCAG 1.4.3), including the “GAMES NEWS” heading and several skip links.
- **Unnamed links** (highest priority; WCAG 2.4.4).
- **Form inputs flagged as unnamed**, including the “Search Now” input.

See the [full Kilotest issue report](https://kilotest.com/listIssues.html/261128T2330-aam) for details. This is useful evidence that the page has issues to investigate, but it’s an automated test of one page—not a definitive judgment of overall accessibility or a substitute for testing with disabled users.
