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

// TOOL SCHEMAS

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
