---
name: kilotest-overview
description: Kilotest uses an ensemble of 12 rule engines to test web pages for front-end quality, including accessibility, usability, and web standards such as HTML, CSS, ARIA, and WCAG. Use when learning which sites and pages have been tested and which reports about test results for a page are available, investigating the reported issues, and getting a page tested for the first time or retested.
---

# Kilotest overview and workflow

Kilotest tests web pages for front-end quality: accessibility, usability, and web standards, including HTML, CSS, ARIA, and WCAG.

Kilotest integrates an ensemble of 12 independent rule engines to test a web page and stores the results as a structured report, from which it exposes results at selectable granularities.

## Report hierarchy

Results are organized as a hierarchy:

- Tested sites.
- For each tested site, its tested pages.
- For each tested page, reports from the tests of the page.
- For each report, issues reported.
- For each issue, violators of rules belonging to the issue (a violator is an element or the whole page).
- For each violator, diagnoses by rule engines of its violations.

## Typical workflow

1. Call `listSites` to determine whether the site of the page has been tested, giving a URL or host name of the site, or a distinctive part of its name, as `query` to list only the matching sites. A name query matches every site whose name contains it, so words that the registered name lacks (such as “Inc.”) prevent a match.
2. If it has, call `listPages` with the identifier of the site to determine whether the page has been tested.
3. If the page has been tested:
   - Use `listIssues` to identify reports about the page and summarize the issues reported by one report, optionally with `minPriority` to list only the more important issues.
   - Use `listViolators` to inspect elements violating rules belonging to an issue.
   - Use `listDiagnoses` to inspect diagnoses by rule engines of violations of applicable rules by an element.
   - Use `getReport` to get a link from which to download an entire JSON report (typically 0.5 to 2 MB) for analysis by code; do not try to read the report itself.
   - Use `requestRetest` if the latest report is obsolete and you want the page retested, setting `reviewImmediately` to true for immediate review. Request a retest only after the page has changed; frequent retests are referred to management review.
4. If the page has not been tested:
   - Use `requestNewTest` if you want the page tested, giving either the identifier of its site as `siteID`, if the site is in the `listSites` output, or else the name of its site as `siteName`, and setting `reviewImmediately` to true for immediate review.
   - Request one representative page of each page type of a site, beginning with its home page, and name a page by its purpose rather than by its URL or path. Requests contrary to these practices are referred to management review.
   - A `siteName` matching that of a tested site is refused, so give the `siteID` of a site in the `listSites` output.

Each identifier in a tool result is named after the parameter that it feeds, so pass it unchanged, and each result suggests the next tool calls, with the arguments already known. Never guess an identifier.

## Test request processing

A test or retest request is reviewed by management, unless `reviewImmediately` is true. If approved, the testing is typically performed within a day.

A request with `reviewImmediately` set to true is reviewed immediately, unless it triggers a referral rule (for example, the page or its site may already have been tested, or the request is contrary to the request practices described above). In that case the request is referred to management review, and the result lists the referral reasons and the pages and sites concerned, whose results you can use at once. If the request is approved, you get a report identifier. You can then use `awaitTest`, with the identifier, to await test completion, which typically takes 2 to 4 minutes, or you can later use `listIssues` with the identifier to check the status.

## Reporting to users

When reporting test results to users:

- Do not assume a requested test or retest has produced a report until Kilotest confirms this.
- You may quote the Kilotest classification of issues into priorities, but identify any additional prioritization recommendations as your own.
- You may quote recommendations for remediation made by rule engines in diagnoses, but identify any additional remediation recommendations as your own.

## Further documentation

- `https://kilotest.com/llms.txt`
- `https://kilotest.com/llms-full.txt`
