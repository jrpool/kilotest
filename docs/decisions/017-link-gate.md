---
date: 2026-12-21
status: accepted
---

# Link gate

## Context and problem

Kilotest publishes four drill-down report pages: `listIssues` (the issues found in a report), `listViolators` (the elements violating an issue's rules, with links onward), and `listDiagnoses` (the rule engines' diagnoses of one element). Serving a `listDiagnoses` page requires reading a report, which averages about 0.8 MB.

Request logs for the week ending 2026-12-21 showed a bulk scraper fetching `listDiagnoses` pages at up to 215,000 requests per day: about 620,000 requests in 6 days, covering most of the 403,877 existing diagnoses URLs. The scraper:

- Ignores `robots.txt`, which already disallows `/listDiagnoses.html/` and `/listViolators.html/`.
- Fetches HTML pages only, never `style.css` or other assets.
- Rotates about 15 desktop Chrome user-agent versions.
- Sends requests from hundreds of changing addresses in Chinese residential-proxy networks (CHINANET, UNICOM, CMNET) and in hosting ranges (EGIHosting `23.230.0.0/16`, Alibaba `47.74.0.0/15`, `47.76.0.0/14`, `47.80.0.0/13`, Huawei `116.204.0.0/18`, Tencent `142.86.0.0/17`).
- Imitates browser fetch-metadata headers, sending `Sec-Fetch-Site: same-origin` and `Sec-Fetch-User: ?1` on almost all its requests, indistinguishable from a user clicking a link.

Analysis of about 4.5 days of Caddy access logs showed that about 80% of the scraper's diagnoses requests replay links at least a day old (stored links, not fresh navigation), and that only 1 of 192,817 diagnoses requests came from the same address as a fetch of the matching `listViolators` page within the previous 2 hours. That single request was probably the operator's own. Essentially no navigation from `listViolators` to `listDiagnoses` by other visitors exists to be disturbed.

Serving this traffic costs parsing a ~0.8 MB report per request, and it inflates request metrics. The crawler's behavior (fresh user agents, rotating residential addresses, browser-faithful headers) defeats the usual defenses. The same exposure exists for `fullReport.json`, which serves an entire report and is linked only from pages: a client that cannot reach diagnoses content directly can fetch the full reports instead.

## Options considered

- **`robots.txt` and `nofollow` alone**: already in place; the crawler ignores both.
- **Address blocks**: addresses rotate through residential-proxy networks; blocking the identified hosting ranges helps but leaves most of the traffic.
- **A cache of diagnoses pages**: removes the parsing cost but still serves the traffic, keeps stale URLs valid forever, and rewards the scraping.
- **Serving diagnoses inline on `listViolators`**: changes the page contract for everyone and raises its cost.
- **A cookie set by `listViolators` and required by `listDiagnoses`**: fails for agents and scripts that do not process cookies, and any client can harvest a cookie once and replay it from other addresses.
- **Requiring a `Referer` header**: the header is absent on many legitimate requests (privacy tools, agents, copied links) and is trivially forged; the crawler already sends plausible referers.
- **`Sec-Fetch-*` headers**: rejected after the log measurement showed the crawler emits `same-origin`/`?1`, the same values a real link click produces.
- **An in-memory table of addresses that recently loaded `listViolators`**: equivalent gating effect (the same 1-in-192,817 pass rate), but it loses state on restart, needs eviction logic, and keys requests to addresses observed at two times; the signed-link design was preferred for keeping no state.
- **JavaScript that rewrites a link's `href` on click**: excludes non-JavaScript clients, relies on the client clock, and probably does not stop the crawler, whose browser-faithful behavior suggests a real headless browser that may run scripts.
- **Proof-of-work**: punishes legitimate agents and accessibility tools disproportionately.

## Decision

### Signed links

Every link that a page emits to a gated resource ends with a segment of the form `<time>-<signature>`, where:

- the gated resources are `listDiagnoses` pages (emitted by `listViolators` pages) and `fullReport.json` downloads (emitted by `listIssues`, `listViolators`, and `listDiagnoses` pages through the shared `getPageDataStrings` helper);
- `<time>` is the time the linking page was built, in Unix seconds written in base 36;
- `<signature>` is the first 16 characters of the base64url HMAC-SHA256 of the resource identifier (`listDiagnoses/{issueID}/{reportID}/{catalogIndex}` or `fullReport.json/{reportID}`), the time, and the client address key, under a key derived from `AUTH_CODE` with a fixed label (distinct from the metrics-exclusion cookie value, which is a plain hash of `AUTH_CODE`);
- the client address key is the request's attributed IP address in full for IPv4, or its 64-bit prefix for IPv6 (privacy extensions rotate only the interface half).

A request for a gated resource is served only when its path tail either is not a well-formed URL for that resource (which the handler answers with its own error, as before) or carries a final segment that is a fresh (less than 2 hours old), valid signature for the resource and the requesting address. `listIssues`, `listViolators`, and `listDiagnoses` responses are sent `Cache-Control: private`, because their links are signed per client.

### Refusal

A refused request is answered with 403 and a small page built without reading the report: `web/listDiagnoses/refusal.html` names the issue and element and links to the matching `listViolators` page, and `web/reportRefusal.html` links to the report's `listIssues` page. Both are sent with `Cache-Control: no-store` and `X-Robots-Tag: noindex`. No extra logging is added: the request log's 403 lines are the marker.

### Exempt agents

Requests whose user agent is `Claude-User`, `ChatGPT-User`, or `Perplexity-User` are exempt, because those are user-driven agents fetching on a user's behalf and following deep links written for them rather than navigating from a parent page.

### Consequences

- Replaying stored diagnoses links fails after 2 hours (about 80% of the crawler's requests) or from another address (the rest): the measured pass rate for the gate is 1 in 192,817.
- `fullReport.json` gets the same protection: it is linked only from pages, so no legitimate client loses a route it needed, and machine clients can still fetch reports through the API's `getReport` path, which is ungated.
- A copied or bookmarked diagnoses or download URL expires; its failure leads to the refusal page and then to `listViolators` or `listIssues`.
- A user whose address changes between the parent fetch and the click (rare relays and VPNs) sees the refusal page and can click through again.
- API responses are unchanged: `/api/listViolators` and `/api/listDiagnoses` keep returning plain three-segment paths, which web clients resolve to the refusal page.
- `listViolators` and `listDiagnoses` responses carry `X-Robots-Tag: noindex, nofollow`, and the diagnoses links carry `rel="nofollow"`, for crawlers that do not read `robots.txt`.
- Requests for a report that no longer exists, on the drill-down pages and on `fullReport.json`, are answered 410 Gone instead of 400 with an abuse dump; `getReport` reports `missing: true` on `ENOENT` so callers can distinguish a routine prune from a defective read.
- The retired page names `diagnoses` and `reportIssue` (whose redirects could never produce servable pages) are answered 410 Gone rather than redirected.

## Confirmation

The gate's effect is observable in the request log: successful (200) `listDiagnoses.html` and `fullReport.json` responses should fall from tens of thousands per day to roughly the count of real navigation, while 403 responses for the same paths rise. Refusals need no separate logging. If the scraper adapts by fetching each linking page within 2 hours and from a stable address, or pivots to the ungated `/api/*` paths, the pass rate rises and this decision should be revisited; the Caddy-level blocking of the identified hosting ranges remains an optional complementary measure, documented in [SERVICE.md](../SERVICE.md).
