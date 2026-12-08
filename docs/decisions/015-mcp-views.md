---
date: 2026-12-08
status: accepted
---

# MCP views

## Context and problem

Until now, each Kilotest MCP tool returned the response of the REST responder of the same name unchanged, as both its structured content and, serialized as one line of JSON, its text content. Those responses are designed for REST clients ([ADR 001](001-api-design.md)): they use long natural-language keys, embed REST and web URLs for every listed item, and repeat a 3 KB description of the whole tool collection.

GitHub issue #259 collected the difficulties that models had with the MCP tools. Besides documentation defects (fixed separately), several difficulties arose from the shape of the results:

- Models found results too long to read and resorted to parsing them with Python, or lost the end of a truncated list.
- Models called tools with a parameter named `identifier`, because every identifier in the results was so named and the REST URL templates in them used `{identifier}` placeholders.
- A model called `getReport`, whose result (a whole report, typically 0.5 to 2 MB) exceeded its context.
- A model that called `listPages` with an invented site identifier received an ordinary result whose page list was null, and concluded that the page had not been tested.

Measurements with `scripts/measure-mcp.ts` on a local corpus of 9 reports gave these maximum sizes of the text content (the structured content was the same size): `listSites` 5.7 KB, `listPages` 5.7 KB, `listIssues` 48 KB, `listViolators` 101 KB, `listDiagnoses` 1.2 MB, and `getReport` 1.0 MB. The largest `listDiagnoses` result described the `html` element, to which page-wide violations are attributed: 1,836 diagnoses, each repeating a 450-byte description of how to question it.

## Considered options

- **Slim the REST responses for all clients.** This would help MCP clients, but would break the REST contract, and the REST clients have reported no such difficulties.
- **Add a parameter to each REST responder selecting a compact shape.** This would mix two presentations in every responder, enlarging the modules that hold the logic of finding results.
- **Convert REST responses into MCP results in a separate view layer.** Each MCP tool calls its REST responder and passes the response to a pure function that produces the MCP result. The responders and the REST contract are unchanged.

## Decision

The third option. The view layer consists of two modules beside `mcp.ts`:

- `mcpSchemas.ts` holds the Zod schemas of the structured content of the MCP results. They are registered as the output schemas of the tools, so the MCP SDK validates every result, and `scripts/generate-lhm.ts` copies them into `lhm.plugin.json`, since the LobeHub plugin uses the MCP endpoint.
- `mcpViews.ts` holds one view per tool. A view converts a REST response into structured content and renders that content as text. It returns an error message instead when the response reports an error.

The results follow these conventions:

- **Compact structured content.** Keys are short and in camelCase. The tool-collection description, the REST and web URLs, and the instructions addressed to REST clients are omitted.
- **Identifiers named after parameters.** An identifier in a result is named after the parameter that it feeds: `siteID`, `pageID`, `reportID`, `issueID`, `catalogIndex`. A model can therefore pass it without translation.
- **Suggested next calls.** Each result ends with a `next` list of suggested tool calls, each with the arguments already known, the names of the arguments that the caller must supply, and the purpose of the call. One list per result, rather than links in every item, keeps the suggestions from multiplying the size of a result.
- **Readable text content.** The text content is a rendering of the structured content: a few lines of facts, Markdown tables of listed items, and the suggested next calls. It is rendered from the structured content, never from the REST response, so the two cannot disagree. The MCP specification recommends, but does not require, that a tool returning structured content also return it serialized as JSON in its text content. That recommendation is deliberately not followed, because the serialized JSON is what models found hard to read.
- **No repetition.** Identical diagnoses of an element (same rule engine, rule, description, and severity) are listed once, with the sum of their counts. The inner text of an element is truncated to 200 characters, enough to recognize the element; the start tag, XPath, and bounding box identify it exactly.
- **Links instead of whole reports.** The MCP `getReport` result gives the size of a report and a link (an MCP resource link) from which to download it, instead of the report itself. Its view is the one view that does not convert a REST response, since the REST response contains the whole report; it is given only the size of the report.
- **Tool errors.** A view of a REST response reporting a missing or unusable site, report, issue, or element is a tool error (`isError: true`) with a message naming the tool that gives valid identifiers. Error results have no structured content, and the MCP SDK does not validate them.

The REST API sorts the issues in a report by priority, highest first, and then by summary, rather than by summary alone, so that a reader or client that stops early loses the least important issues. The MCP results inherit this order.

### Confirmation

`mcpViews.test.ts` converts responses of the REST responders on the fixture corpus, verifies that the structured content conforms to its output schema without extra keys, and verifies the text rendering. `scripts/measure-mcp.ts` compares result sizes with those recorded before this decision.

## Consequences

- The structured content of the MCP results changes incompatibly. A release containing these changes requires a new major version.
- The ChatGPT app directory advertises the input schemas of the tools. The only changes to them are the new optional `query` parameter of `listSites` and `minPriority` parameter of `listIssues`, which only the MCP tools accept. Calls made under the previous schemas remain valid, so the legacy-contract handling in `mcp.ts` is not needed for this change.
- Each REST responder now has two kinds of consumers: REST clients and its MCP view. A change in a REST response requires a matching change in the view. The views are typed with the return types of the responders, so many such mismatches are caught by the type checker, and the view tests catch others.

## Implementation

The tools are converted in this order, each with its tests, documentation, and regenerated files:

1. The view layer and `listIssues`, the most used of the large results.
2. The other read tools: `listSites`, `listPages`, `listViolators`, and `listDiagnoses`.
3. The request and wait tools: `requestNewTest`, `requestRetest`, `awaitTest`, `questionDiagnosis`, and `requestFeature`.
4. `getReport`, whose MCP result becomes the size and basic facts of the report with a link to the report, instead of the report itself.
5. Optional filters: `minPriority` for `listIssues` and a name or URL query for `listSites`.
