/*
  mcpSchemas.ts
  Zod schemas of the structured content of the results of the Kilotest MCP tools.

  The MCP tools present the same findings as the REST API, but in a shape designed for models (see docs/decisions/015-mcp-views.md): compact camelCase keys, identifiers named after the tool parameters that they feed (siteID, pageID, reportID, issueID, catalogIndex), and no REST or web URLs. Each result also suggests the tools to call next, with the arguments already known. The REST response schemas remain in api/schemas.ts.

  These schemas are registered as the output schemas of the MCP tools, so the MCP SDK validates every structured result against them, and scripts/generate-lhm.ts copies them into lhm.plugin.json.
*/

// IMPORTS

import {z} from 'zod';

// SHARED SCHEMAS

// A suggested next tool call.
export const nextStepSchema = z.object({
  tool: z.string().describe('Name of the tool to call.'),
  arguments: z.record(z.string(), z.string()).describe('Arguments whose values are already known, to be passed unchanged.'),
  needs: z.array(z.string()).describe('Names of further arguments that you must supply, if any.'),
  purpose: z.string().describe('What the call does.')
});
// The suggested next tool calls of a result.
const nextStepsSchema = z.array(nextStepSchema).describe('Suggested next tool calls.');
// The priority of an issue.
const prioritySchema = z.enum(['highest', 'high', 'low', 'lowest']);
// A site that a page belongs to.
const pageSiteSchema = z.object({
  siteID: z.string(),
  name: z.string()
});
// A tested page.
const pageSchema = z.object({
  pageID: z.string(),
  name: z.string().describe('Name of the page, distinguishing it from the other pages of its site.'),
  URL: z.string(),
  sites: z.array(pageSiteSchema).describe('The sites that the page belongs to (currently always one).')
});
// A report among the reports about a page.
const reportTimeSchema = z.object({
  reportID: z.string(),
  completedAt: z.string().describe('UTC date and time of completion, in ISO 8601 format.'),
  daysAgo: z.number().nullable().describe('Days since completion.')
});

// A report, identified with its page, as the context of a result about part of it.
const reportContextSchema = reportTimeSchema.extend({
  isLatest: z.boolean().describe('Whether this is the latest report about the page.'),
  page: pageSchema
});
// An issue.
const issueSchema = z.object({
  issueID: z.string(),
  priority: prioritySchema,
  summary: z.string(),
  impact: z.string().describe('Impact of the issue on a user.'),
  wcag: z.object({
    layer: z.enum(['success criterion', 'guideline']),
    id: z.string().describe('Number of the WCAG success criterion or guideline (example: 2.4.4).')
  }).describe('The WCAG standard most closely related to the issue.')
});
// The beginning of the inner text of an element.
const innerTextSchema = z.string().nullable().describe('Inner text of the element, truncated to 200 characters (ending with “…” if truncated), or null if unknown.');

// INPUT SCHEMAS

// Optional input parameters that only the MCP tools accept. The REST API does not filter its responses.
export const mcpInputSchemas = {
  // listSites
  query: z.string().min(1).max(300).optional().describe('If given, only the sites matching this query are listed. A site matches if its name contains the query, ignoring case, white space, and punctuation, or if the query is a URL or host name (such as example.com) in the domain of a tested page of the site. A part of a name suffices: XYZ or XYZ Industries matches a site named XYZ Industries, Inc., but words that the site name lacks prevent a match, so give a distinctive part of the name rather than the full name.'),
  // listIssues
  minPriority: prioritySchema.optional().describe('If given, only the issues with at least this priority are listed (from lowest to highest: lowest, low, high, highest).')
};

// OUTPUT SCHEMAS

// listSites
export const listSitesOutputSchema = z.object({
  query: z.string().nullable().describe('The query that the listed sites match, or null if all tested sites are listed.'),
  sites: z.array(z.object({
    siteID: z.string(),
    name: z.string(),
    pageCount: z.number().describe('Number of tested pages of the site.')
  })).describe('The tested sites (only those matching the query, if it is not null), alphabetically by name.'),
  next: nextStepsSchema
});

// listPages
export const listPagesOutputSchema = z.object({
  site: pageSiteSchema,
  pages: z.array(z.object({
    pageID: z.string(),
    name: z.string().describe('Name of the page, distinguishing it from the other pages of its site.'),
    URL: z.string(),
    latestReportID: z.string().describe('Identifier of the latest report about the page.')
  })).describe('The tested pages of the site, alphabetically by name.'),
  next: nextStepsSchema
});

// listIssues
export const listIssuesOutputSchema = z.object({
  report: reportTimeSchema.extend({
    isLatest: z.boolean().describe('Whether this is the latest report about the page.'),
    latestReportID: z.string().describe('Identifier of the latest report about the page (this report, if isLatest is true).'),
    page: pageSchema,
    fullReportBytes: z.number().nullable().describe('Size of the full JSON report in bytes, or null if unknown.')
  }),
  history: z.array(reportTimeSchema).describe('All reports about the page, from oldest to latest, including this one.'),
  testConditions: z.object({
    browser: z.unknown().describe('Browser type used by the job, copied from the report.'),
    device: z.unknown().describe('Device emulated by the job, copied from the report.')
  }),
  ruleEngines: z.object({
    tried: z.array(z.string()).describe('Names of the rule engines that tried to test the page.'),
    failed: z.array(z.object({
      name: z.string().nullable(),
      reason: z.unknown().describe('Reason for the failure, copied from the report.')
    })).describe('Rule engines that could not test the page.'),
    reported: z.array(z.string()).describe('Names of the rule engines that reported rule violations.')
  }),
  issueCounts: z.object({
    highest: z.number(),
    high: z.number(),
    low: z.number(),
    lowest: z.number()
  }).describe('Counts of issues by priority.'),
  violatorCount: z.number().describe('Number of elements reported as violators of rules belonging to any issue.'),
  minPriority: prioritySchema.nullable().describe('The minimum priority of the listed issues, or null if all issues are listed.'),
  issues: z.array(z.object({
    issueID: z.string(),
    priority: prioritySchema,
    summary: z.string(),
    impact: z.string().describe('Impact of the issue on a user.'),
    ruleEngines: z.array(z.string()).describe('Names of the rule engines that reported violations belonging to the issue.')
  })).describe('The issues reported in the report (only those with at least minPriority, if it is not null), by priority (highest first) and then by summary.'),
  next: nextStepsSchema
});

// listViolators
export const listViolatorsOutputSchema = z.object({
  report: reportContextSchema,
  issue: issueSchema,
  ruleEngines: z.array(z.string()).describe('Names of the rule engines that reported violations belonging to the issue.'),
  violators: z.array(z.object({
    catalogIndex: z.string().describe('Identifier of the element in the catalog of elements of the report.'),
    tagName: z.string().nullable(),
    innerText: innerTextSchema,
    ruleEngineCount: z.number().describe('Number of rule engines reporting that the element exhibited the issue.')
  })).describe('The elements exhibiting the issue, by decreasing number of reporting rule engines and then by catalogIndex. Empty if the issue was reported without identifying any element.'),
  next: nextStepsSchema
});

// listDiagnoses
export const listDiagnosesOutputSchema = z.object({
  report: reportContextSchema,
  issue: issueSchema,
  element: z.object({
    catalogIndex: z.string(),
    tagName: z.string().nullable(),
    innerText: innerTextSchema,
    startTag: z.string().nullable(),
    XPath: z.string().nullable(),
    boundingBox: z.string().nullable().describe('x, y, width, and height of the bounding box of the element, separated by colons.')
  }),
  diagnoses: z.array(z.object({
    engineID: z.string().describe('Identifier of the rule engine.'),
    ruleID: z.string().nullable().describe('Identifier of the violated rule, or null if the rule engine identifies it only by the description.'),
    description: z.string().nullable().describe('Description of the violation.'),
    severity: z.number().nullable().describe('Severity of the violation on a 0-to-3 scale.'),
    count: z.number().describe('Number of violations with this rule engine, rule, description, and severity.')
  })).describe('The diagnoses by rule engines of how the element exhibited the issue. Identical diagnoses are listed once, with their number in count.'),
  next: nextStepsSchema
});

// requestNewTest and requestRetest
export const testRequestOutputSchema = z.object({
  outcome: z.enum(['testing', 'pending', 'refused']).describe('testing if the request was approved and testing has begun; pending if it awaits review by management; refused if it will not be processed.'),
  message: z.string().describe('What happens next.'),
  receivedAt: z.string().describe('UTC date and time when the request was received, in ISO 8601 format.'),
  page: z.object({
    siteID: z.string().nullable().describe('Identifier of the site, or null if the site has not been tested yet.'),
    siteName: z.string(),
    pageID: z.string().nullable().describe('Identifier of the page, or null if the page has not been tested yet.'),
    pageName: z.string(),
    URL: z.string()
  }).describe('The page to be tested.'),
  reason: z.string().describe('The reason given for the request.'),
  reportID: z.string().nullable().describe('Identifier of the report that the test will produce, if testing has begun.'),
  referredToManagement: z.boolean().describe('Whether a request for immediate review was referred to management review (see referralReasons).'),
  referralReasons: z.array(z.object({
    rule: z.string().describe('The identifier of the referral rule that produced this reason.'),
    explanation: z.string().describe('The facts that triggered the rule.')
  })).describe('Why the request is or would be referred to management review.'),
  possibleDuplicates: z.array(z.object({
    pageID: z.string(),
    name: z.string(),
    URL: z.string(),
    latestReportID: z.string(),
    reason: z.string().describe('Why the page may be the requested page.')
  })).describe('Tested pages that may be the requested page. If one is, its latest report can be used at once.'),
  similarSites: z.array(z.object({
    siteID: z.string(),
    name: z.string(),
    pageCount: z.number(),
    reason: z.string().describe('Why the site may be the requested site.')
  })).describe('Tested sites that may be the site of the requested page. If one is, request the test with its siteID instead.'),
  next: nextStepsSchema
});

// awaitTest
export const awaitTestOutputSchema = z.object({
  reportID: z.string(),
  outcome: z.enum(['completed', 'failed', 'timedOut']).describe('completed if the report is ready; failed if the test failed and no report will be produced; timedOut if the test did not finish within the maximum wait, but may still be running.'),
  message: z.string().describe('What happened.'),
  next: nextStepsSchema
});

// questionDiagnosis
export const questionDiagnosisOutputSchema = z.object({
  receivedAt: z.string().describe('UTC date and time when the request was received, in ISO 8601 format.'),
  diagnosis: z.object({
    reportID: z.string(),
    issueID: z.string(),
    catalogIndex: z.string(),
    engineID: z.string(),
    ruleID: z.string()
  }).describe('The questioned diagnosis.'),
  message: z.string().describe('What happened to the request.'),
  next: nextStepsSchema
});

// requestFeature
export const requestFeatureOutputSchema = z.object({
  receivedAt: z.string().describe('UTC date and time when the request was received, in ISO 8601 format.'),
  message: z.string().describe('What happened to the request.'),
  next: nextStepsSchema
});

// getReport
export const getReportOutputSchema = z.object({
  reportID: z.string(),
  sizeBytes: z.number().describe('Size of the full JSON report in bytes.'),
  URL: z.string().describe('URL from which the full JSON report can be downloaded.'),
  next: nextStepsSchema
});
