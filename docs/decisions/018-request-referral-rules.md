---
date: 2026-12-24
status: proposed
---

# Referral rules for test requests

## Context and problem

Immediate review (the `reviewImmediately` option of `requestNewTest` and `requestRetest`) creates a job at once for a request that passes every check, and refers a request to management review only if it is a request for a new test with a possible duplicate page or a similar site (see [ADR 011](011-site-page-ontology.md)). A request for a retest is refused only if the cited report has been superseded or a job for the page is already queued or claimed. The only other limits are the counts of queued jobs (`JOB_QUEUE_MAX`) and of requests awaiting approval (`TEST_REQUEST_QUEUE_MAX`), which bound how many jobs or requests wait at once, not how many are approved over time.

In December 2026 two MCP clients used immediate review to test many pages of one site each, and both batches required manual remediation. The Harvard Catalyst batch was remediated by the maintainer, leaving 10 pages. The Durga Group batch, of 2026-12-14, comprised 124 reports about 53 pages and exhibited four defects:

- **Pages of one type**: 30 blog posts, 9 product pages, and 3 business pages were tested, although the latest reports within each of these groups reported identical or nearly identical sets of issues. 41 pages were deleted, leaving one or two representatives of each page type.
- **Nonconformant page names**: Every page was named with its URL path (such as `blog/page/2` and `brand/pvc-pipe-bends`), and one page was named with the requester’s working label (“Sitemap audit final brand page”) rather than with a description of its purpose. The pages were renamed (as in “blog archive part 2” and “PVC conduit pipes”).
- **Rounds of retests**: Most pages were retested in two or three rounds, the first two as little as 10 minutes apart. Only the home page changed between its reports; on every other page the reports differed only by variation in the rule engines that could test the page and by issues, such as `spontaneousMotion`, that Testaro reports in some runs and not others.
- **Self-inflicted loss of coverage**: The requests arrived at 2, 42, 48, and 32 tests in the 07:00, 11:00, 12:00, and 17:00 hours. All rule engines tested the page in only 13 reports, the last of them created at 11:45. In the next 37 reports WAVE failed for lack of credits, and in the remaining 74, beginning at 12:06, the HTML Checker API also failed with HTTP 429. The batch thus degraded its own later reports, and could have degraded those of any concurrent requester. In remediation, the earlier and more complete reports were kept and the later ones deleted.

Remediation used only the management web forms (report deletion and registration revision), but it took many manual decisions about page types, representative pages, page names, and which reports to keep. The defects should instead be prevented when requests are submitted.

MCP and API requesters are anonymous, so no rule can apply to a requester. Every rule must apply to a site, a page, or the service as a whole.

## Considered options

- **Refusal rules**: Refuse requests that violate rules. Rejected, because every rule considered has legitimate exceptions (for example, a page served from another host but belonging to the site, or a second page with the same parent path but a different type), and a refusal would deny the requester any recourse except a new request with altered facts.
- **Referral rules**: Refer requests that violate rules to management review, as possible duplicates and similar sites already are. Chosen, because a referral delays rather than denies a legitimate request, and because the existing cap on requests awaiting approval turns any flood of referred requests into refusals once 20 are pending.
- **Probabilistic judgment**: Have an AI service judge whether a requested page is similar in its quality vulnerabilities to a tested page, whether it belongs to the requested site, and what it should be named. Deferred (see “Later work”), because the deterministic rules below approximate most of these judgments at no per-request cost and with predictable results, and because a judgment that a requester cannot anticipate is hard to explain in a response.
- **Rules from HTTP metadata**: Refer a retest if a `HEAD` request shows that the page has not been modified since it was last tested. Rejected, because pages generated per request commonly report the current time as their modification time or report none, and because an unchanged HTML document can be rendered differently after a change of its style sheets or scripts, where many accessibility repairs are made.
- **A mandatory home page**: Require every first request for a site to be a request to test its home page, by removing the page name from requests that name a new site. Rejected, because it would break the request contract of ADR 011 and would deny legitimate first requests for other pages, whereas the referral rule for first pages below achieves the same effect without either cost.

## Decision

### Referral reasons

Every request, whether for immediate or management review, is evaluated against the rules below, and the result records a list of _referral reasons_, each with a rule identifier and a sentence explaining the reason with the facts that triggered it. A request for immediate review with any referral reason is referred. A request for management review is not changed by its reasons, but they are shown to the manager with it.

Possible duplicates and similar sites, which ADR 011 defines, remain as they are, and each of them is also a referral reason, so that the decision to refer depends only on the list of reasons. The referral message of the response, which now attributes every referral to possible duplicates or similar sites, instead states the reasons.

The refusals of `submitTestRequest` are checked first and are unchanged. All rules are then evaluated, rather than stopping at the first violation, so that the requester and the manager see every reason at once. A referred request that finds the requests awaiting approval full is refused, as now, and the response still states its referral reasons.

### Rules for new tests

- **Rule 1 (site page count)**: The site already has at least `SITE_PAGE_REFERRAL_MIN` (default 12) registered pages. Registered pages, not tested pages, are counted, because a page is registered when its job is created, so a batch of requests cannot exceed the count while its jobs are still queued or claimed. The default permits the 12 pages left after the Durga Group remediation and the 10 left after the Harvard Catalyst remediation, and refers a request for a 13th page.
- **Rule 2 (sibling page)**: The requested URL, after redirects, has at least two path segments, and a registered page of the site has the same host, the same number of path segments, and the same path except for the last segment (for example, `/blog/b` when `/blog/a` is registered, or `/profiles/about/default.aspx?type=x` when the same path with another query is registered). Paths with one segment, such as `/about` and `/contact`, are exempt, because pages at the top level of a site usually have distinct purposes. This rule approximates a judgment of similarity of page types, and it is deliberately a referral rule: In the Harvard Catalyst site, `/Profiles/display/68408241` (a grant profile) and `/Profiles/display/67956083` (a publication profile) are siblings by this rule but different page types, and a manager would approve the second.
- **Rule 3 (first page not home)**: The request names a new site (by `siteName`), and neither the requested URL nor the URL to which it redirects has the root path. Both are considered, because some home pages redirect to a path such as `/en/`. A first test of a site should be of its home page, which is most representative of the site and which later requests can be compared with.
- **Rule 4 (other domain)**: The request identifies an existing site (by `siteID`), and the approximate registrable domain (`getDomain`) of the requested URL, after redirects, is that of none of the site’s registered pages. Under the site-assignment rules of ADR 011, a page served from another host can belong to the site, so a manager decides.
- **Rule 5 (page name form)**: The page name contains any of the characters `/`, `\`, `?`, `=`, `&`, `#`, `%`, `_`, `|`, or `~`, contains `://`, ends with a file extension such as `.html` or `.php`, or has more than `PAGE_NAME_REFERRAL_MAX` (default 60) characters. These are marks of a name copied from a URL or path rather than a description of the page’s purpose. Hyphens and apostrophes are not marks, because they occur in conformant names (such as “sign-up”).

### Rule for retests

- **Rule 6 (retest frequency)**: The page has already been tested at least `PAGE_DAY_TEST_MAX` (default 2) times in the preceding 24 hours, counting available and hidden reports by their job-creation times and counting queued and claimed jobs. A count is preferred to a minimum interval, because a requester repairing a page may legitimately retest it soon after a test: The Durga Group home page was retested 23 minutes after its first test, and its second report recorded real repairs. With the default, the first such retest is approved immediately, and later ones on the same day are referred.

### Rules for all requests

- **Rule 7 (service rate)**: At least `IMMEDIATE_HOUR_MAX` (default 20) jobs have been approved immediately in the preceding hour, across all sites. This rule protects the quotas and rate limits of the rule engines, whose exhaustion degrades the reports of every requester.
- **Rule 8 (site rate)**: At least `SITE_IMMEDIATE_DAY_MAX` (default 10) jobs for pages of the site have been approved immediately in the preceding 24 hours.

To support rules 7 and 8, the `sources` of each job record whether the job was approved immediately on request, which `JobOrigin.immediate` already determines but no job records. The counts include queued and claimed jobs, report shards, and available and hidden reports.

Each limit is configurable through its environment variable, as `JOB_QUEUE_MAX` and `TEST_REQUEST_QUEUE_MAX` are, and 0 disables its rule.

### Guidance in tool descriptions

The descriptions of `requestNewTest` (in the MCP tool, the API schema, the OpenAPI files, `llms.txt`, and the web form) state that a requester should request one representative page of each page type of a site, beginning with the home page, should name a page by its purpose or type rather than by its URL or path, and should name it distinctively enough not to constrain the names of pages that may be tested later (for example, “junction box sources blog post” rather than “blog post”). The description of `requestRetest` states that a page should be retested only after it has changed. They also state that requests violating these practices are referred to management review. Guidance is the cheapest measure and suffices for cooperative clients; the rules catch the others.

### Contract changes

This decision changes both contracts (see the contract-change steps in the README):

- The responses of `requestNewTest` and `requestRetest` gain a `referral reasons` list, and the referral message describes the reasons rather than assuming possible duplicates or similar sites. The MCP results gain the corresponding structured content.
- A request awaiting approval records its referral reasons, and the management approval form (`enqueueForm`) shows them.

### Effect on the motivating batch

Under these rules, with their defaults, the Durga Group batch would have proceeded as follows. The first test of the home page and its first retest would have been approved, and its later retests referred by rule 6. Every request for a page below the top level but one would have been referred by rule 5, because each was named with its path, and every such request after the first under each of `/blog/`, `/brand/`, and `/businesses/` would also have been referred by rule 2. The requests for the 8 top-level pages (about, blog, brand, businesses, contact, events, privacy, and terms), all created by 11:45, would have been approved, bringing the immediate approvals of the day to 10, after which rule 8 would have referred every request; rule 7 would not have been reached. The exception to rule 5, “Sitemap audit final brand page”, was the first request under `/brand/`, and so escaped rule 2 as well, but it was created at 11:46 and would have been referred by rule 8. The second and third rounds of retests would have been referred by rules 6 and 8. Once 20 referred requests were awaiting approval, the rest would have been refused. The rules overlap deliberately, so that a batch that evades one rule is likely to violate another.

## Later work

These measures require probabilistic judgment or larger changes, and are deferred until the rules above prove insufficient:

- **Candidate pages**: A read-only tool that, given a site whose home page has been tested, extracts the links of the home page, groups their URLs by path pattern, and proposes one representative URL of each group, with a proposed name. A request for a proposed candidate would be approved immediately, subject to rules 6 to 8, and other requests would be subject to all rules. A separate tool is preferred to a multistep exchange within `requestNewTest`, because it keeps each request a single call. Sites whose links are inserted by scripts would require rendering the home page.
- **Proposed names**: Proposing a site name for a new site from metadata such as `og:site_name`, and a page name from the page’s title and headings, for the requester to accept or replace, with referral if neither the proposal nor an acceptable alternative is used.
- **Similarity of findings**: After a test, comparing its report with the reports about the site’s other pages, and alerting a manager to a report whose set of issues is nearly identical to that of another page’s report, as an aid to remediation rather than prevention.

## Confirmation

To confirm the correctness of the implementation:

- Test each rule with requests on both sides of its condition, and test that a request with several violations is referred with all of their reasons.
- Test that a request for management review records its referral reasons without being otherwise changed, and that a referred request finding the requests awaiting approval full is refused with its reasons stated.
- Replay the request history of the Durga Group batch, reconstructed from the job-creation times, page identifiers, URLs, and names in its reports (the deleted ones remaining in the R2 backup), and verify the dispositions stated in “Effect on the motivating batch”.
- Verify that the tool descriptions and the documentation describe the referral rules, and run `npm run generate`, `npm test`, and `npm run lint`.
