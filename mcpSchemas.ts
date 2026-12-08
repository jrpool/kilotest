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

// TOOL SCHEMAS

// listSites
export const listSitesOutputSchema = z.object({
  sites: z.array(z.object({
    siteID: z.string(),
    name: z.string(),
    pageCount: z.number().describe('Number of tested pages of the site.')
  })).describe('The tested sites, alphabetically by name.'),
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
  issues: z.array(z.object({
    issueID: z.string(),
    priority: prioritySchema,
    summary: z.string(),
    impact: z.string().describe('Impact of the issue on a user.'),
    ruleEngines: z.array(z.string()).describe('Names of the rule engines that reported violations belonging to the issue.')
  })).describe('The issues reported in the report, by priority (highest first) and then by summary.'),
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
