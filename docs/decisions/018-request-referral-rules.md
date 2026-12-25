---
date: 2026-12-24
status: proposed
---

# Referral rules for test requests

## Context and problem

Immediate review (the `reviewImmediately` option of `requestNewTest` and `requestRetest`) creates a job at once for a request that passes every check, and refers a request to management review only if it is a request for a new test with a possible duplicate page or a similar site (see [ADR 011](011-site-page-ontology.md)). A request for a retest is refused only if the cited report has been superseded or a job for the page is already queued or claimed. The only other limits are the counts of queued jobs (`JOB_QUEUE_MAX`) and of requests awaiting approval (`TEST_REQUEST_QUEUE_MAX`), which bound how many jobs or requests wait at once, not how many are approved over time.

MCP clients have used immediate review to test and shortly thereafter retest many similar same-site pages named deviantly from the naming patterns embodied in the registry, and the frequency of tests has sometimes caused rate-limit blocking and exhaustion of API credits before a manager became aware of the exhaustion. Remediation of the effects on the registry and the report inventory was time-consuming. That experience indicated that tighter restrictions on immediate review would be beneficial, including restrictions on:

- similar pages likely to have the same violations
- pages with nonconformant names
- frequent retests

MCP and API requesters are anonymous, so no rule can apply to a requester. Every rule must apply to a site, a page, or the service as a whole.

## Considered options

- **Refusal rules**: Refuse requests that violate rules. Rejected, because every rule considered has legitimate exceptions (for example, a page served from another host but belonging to the site, or a second page with the same parent path but a different type), and a refusal would deny the requester any recourse except a new request with altered facts.
- **Referral rules**: Refer requests that violate rules to management review, as possible duplicates and similar sites already are. Chosen, because a referral delays rather than denies a legitimate request, and because the existing cap on requests awaiting approval turns any flood of requests into refusals once the count of pending requests reaches the cap.
- **Probabilistic judgment**: Have an AI service judge whether a requested page is similar in its quality vulnerabilities to a tested page, whether it belongs to the requested site, and what it should be named. Deferred (see “Later work”), because the deterministic rules below approximate most of these judgments at no per-request cost and with predictable results, and because a judgment that a requester cannot anticipate is hard to explain in a response.
- **Rules from HTTP metadata**: Refer a retest if a `HEAD` request shows that the page has not been modified since it was last tested. Rejected, because pages generated per request commonly report the current time as their modification time or report none, and because an unchanged HTML document can be rendered differently after a change of its style sheets or scripts, where many accessibility repairs are made.
- **A mandatory home page**: Require every first request for a site to be a request to test its home page, by removing the page name from requests that name a new site. Rejected, because this requirement would break the request contract of ADR 011 and in some cases a manager could decide a non-home first test page should be permitted.

## Decision

### Referral reasons

Every request, whether for immediate or management review, is evaluated against the rules below, and the result records a list of _referral reasons_, each with a rule identifier and a sentence explaining the reason with the facts that triggered it. A request for immediate review with any referral reason is referred, i.e. forwarded to management for review. A request for management review is not changed by its reasons, but they are shown to the manager with it.

Possible duplicates and similar sites, which ADR 011 defines, remain as they are, and each of them is also a referral reason, so that the decision to refer depends only on the list of reasons. The referral message of the response, which now attributes every referral to possible duplicates or similar sites, instead states the reasons.

The refusals of `submitTestRequest` are checked first and are unchanged. All rules are then evaluated, rather than stopping at the first violation, so that the requester and the manager see every reason at once. A request that finds the requests awaiting approval full is, as now, refused instead of referred, and the response states the refusal reason and any reasons that would otherwise have caused a referral.

### Rules for new tests

- **Rule 1 (site page count)**: The site already has at least `SITE_PAGE_REFERRAL_MIN` (default 12) registered pages. Registered pages, not tested pages, are counted, because a page is registered when its job is created, so a batch of requests cannot exceed the count while its jobs are still queued or claimed.
- **Rule 2 (sibling page)**: The requested URL, after redirects, has at least two path segments, and a registered page of the site has the same host, the same number of path segments, and the same path except for the last segment (for example, `/blog/b` when `/blog/a` is registered, or `/profiles/about/default.aspx?type=x` when the same path with another query is registered). Paths with one segment, such as `/about` and `/contact`, are exempt, because pages at the top level of a site usually have distinct purposes. This rule approximates a judgment of similarity of page types.
- **Rule 3 (first page not home)**: The request names a new site (by `siteName`), and neither the requested URL nor the URL to which it redirects has the root path. Both are considered, because some home pages redirect to a path such as `/en/`. A first test of a site should generally be of its home page, which is most representative of the site and which later requests can be compared with.
- **Rule 4 (other domain)**: The request identifies an existing site (by `siteID`), and the approximate registrable domain (`getDomain`) of the requested URL, after redirects, is that of none of the site’s registered pages. Under the site-assignment rules of ADR 011, a page served from another host can belong to the site, so a manager decides.
- **Rule 5 (page name format)**: The page name contains any of the characters `\`, `?`, `=`, `#`, `%`, `_`, `|`, `"`, `“`, `”`, `‘`, and `~`; contains `://`; contains two or more consecutive segments of the path of the requested URL or of the URL to which it redirects, joined by slashes (as in `blog/page/2`), ignoring case; ends with a file extension such as `.html` or `.php`; or has more characters than `PAGE_NAME_REFERRAL_MAX` (default 90). The character list does not include hyphen-minuses (`-`), apostrophes (`'`), right single quotation marks (`’`), and slashes (`/`), because they occur in conformant names (such as “solid-waste containers”, “King’s College”, and “TCP/IP settings”).
- **Rule 6 (site name format)**: The request names a new site (by `siteName`), and the site name contains `://`, begins with `www.`, or, ignoring case, is the host of the requested URL or of the URL to which it redirects, with or without `www.`. Under ADR 011 a site is a brand as presented to visitors, not a hostname. Unlike page names, site names are not tested for single characters or length, because brands deliberately include characters such as `/`, `_`, `.`, and `!`, and because the bounds on site names already limit their length. A brand that is itself a domain name is referred by this rule, but only once, when its site is created.

### Rule for retests

- **Rule 7 (retest frequency)**: The page has already been tested at least `PAGE_DAY_TEST_MAX` (default 2) times in the preceding 24 hours, counting available reports by their job-creation times and counting queued and claimed jobs. A count is preferred to a minimum interval, because a requester repairing a page may legitimately retest it soon after a test. With the default, the first such retest is approved immediately, and later ones on the same day are referred. Hidden reports are ignored, because report hiding is a rare response of management to a request from a page owner.

### Rules for all requests

- **Rule 8 (service rate)**: At least `IMMEDIATE_HOUR_MAX` (default 10) jobs have been approved immediately in the preceding hour, across all sites. This rule protects the quotas and rate limits of the rule engines, whose exhaustion degrades the reports of every requester.
- **Rule 9 (site rate)**: At least `SITE_IMMEDIATE_DAY_MAX` (default 10) jobs for pages of the site have been approved immediately in the preceding 24 hours.

Rules 8 and 9 count the entries in a record of immediate approvals (`db/immediateApprovals.json`), each of which records the time of an immediate approval and the identifiers of the page and of the site under which the test was requested. Because immediate approvals are made only by `submitTestRequest`, under `testRequestsLock`, the entry is added there, and every addition removes the entries more than 24 hours old, so the record remains small. The record is in a file rather than in memory, so that a restart does not reset the counts, and it is not backed up, because it is useful only for 24 hours. It counts approved tests whatever their outcome, including tests whose jobs later fail and whose reports are later deleted or hidden, because rules 8 and 9 limit the use of shared resources, not the number of reports. Counting jobs, report shards, and reports instead was rejected, because it would omit such tests, would require scanning four collections, and would require every report extract to carry an approval time and an approval flag permanently for a use that ends after 24 hours.

As a matter of provenance rather than of these rules, the `sources` property of each job requested through the API or MCP interface, and thus of its report, records whether the job was approved immediately or after management review, which `JobOrigin.immediate` already determines but no job records. This fact differs from `sources.reviewImmediately`, which records only what the requester asked for: A request for immediate review that is referred and then approved by a manager has `reviewImmediately` true but was approved after management review.

Each limit is configurable through its environment variable, as `JOB_QUEUE_MAX` and `TEST_REQUEST_QUEUE_MAX` are, and 0 disables its limit (for rule 5, only the length restriction is disabled).

### Guidance in tool descriptions

The descriptions of `requestNewTest` (in the MCP tool, the API schema, the OpenAPI files, `llms.txt`, and the web form) state that a requester should request one representative page of each page type of a site, beginning with the home page, should name a page by its purpose or type rather than by its URL or path, and should name it distinctively enough not to constrain the names of pages that may be tested later (for example, “junction box sources blog post” rather than “blog post”). The description of `requestRetest` states that a page should be retested only after it has changed. They also state that requests violating these practices are referred to management review. Guidance is the cheapest measure and suffices for cooperative clients; the rules catch the others.

### Contract changes

This decision changes both contracts (see the contract-change steps in the README):

- The responses of `requestNewTest` and `requestRetest` gain a `referral reasons` list, and the referral message describes the reasons rather than assuming possible duplicates or similar sites. The MCP results gain the corresponding structured content.
- A request awaiting approval records its referral reasons, and the management approval form (`enqueueForm`) shows them.

## Later work

Some additional measures, if implemented, will require probabilistic judgment or larger changes and are deferred:

- **Candidate pages**: A read-only tool that, given a site whose home page has been tested, crawls the site (subject to `robots.txt` and rate limiting) until it can propose a set of representative pages with their URLs and proposed names. A request for a proposed candidate would be approved immediately, subject to rules 8 and 9, and other requests would be subject to all rules. A separate tool is preferred to a multistep exchange within `requestNewTest`, because it keeps each request a single call. Sites whose links are inserted by scripts would require rendering the crawled pages.
- **Proposed names**: Proposing a site name for a new site from metadata such as `og:site_name`, and a page name from the page’s title and headings, for the requester to accept or replace, with referral if the client chooses neither the proposal nor an accepted alternative.
- **Replacement of some referrals with cost recovery**: A mechanism whereby clients can compensate Kilotest for its testing and storage costs in order to eliminate referrals that do not protect (as does rule 8) the health of the service.

## Confirmation

To confirm the correctness of the implementation:

- Test each rule with requests on both sides of its condition, and test that a request with several violations is referred with all of their reasons.
- Test that a request for management review records its referral reasons without being otherwise changed, and that a request finding the requests awaiting approval full is refused and not referred, with the refusal reason and any referral reasons that would have applied in its absence stated.
- Test that each immediate approval adds an entry to the record of immediate approvals, that entries more than 24 hours old are removed, that the counts of rules 8 and 9 are unchanged by a restart, and that the `sources` property of each job requested through the API or MCP interface records whether it was approved immediately.
- Verify that the tool descriptions and the documentation describe the referral rules, and run `npm run generate`, `npm test`, and `npm run lint`.
