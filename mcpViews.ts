/*
  mcpViews.ts
  Converts the responses of the REST API into the results of the Kilotest MCP tools.

  Each MCP tool obtains its findings from the REST responder of the same name (in api/), whose response is designed for REST clients: long natural-language keys, REST and web URLs, and a repeated description of the whole tool collection. A view converts such a response into what a model needs (see docs/decisions/015-mcp-views.md):

  - structured content, conforming to the tool’s output schema in mcpSchemas.ts, and
  - a text rendering of the same content, with tables in Markdown, which a model can read line by line.

  The text is rendered from the structured content, never directly from the REST response, so the two cannot disagree. A view of a REST response reporting an error is an error message instead, which mcp.ts returns as a tool error.
*/

// IMPORTS

import type {z} from 'zod';
import type * as listIssuesAPI from './api/listIssues.ts';
import type {listIssuesOutputSchema, nextStepSchema} from './mcpSchemas.ts';

// TYPES

// The view of the result of a tool: structured content and its text rendering, or an error message.
export type ToolView<T> = {structured: T; text: string} | {error: string};
// A suggested next tool call.
type NextStep = z.infer<typeof nextStepSchema>;
// A value in a cell of a text table.
type Cell = string | number | null;
// REST responses converted by views, as returned by their responders.
type ListIssuesResponse = Awaited<ReturnType<typeof listIssuesAPI.response>>;
// Structured contents of MCP tool results.
export type ListIssuesContent = z.infer<typeof listIssuesOutputSchema>;

// TEXT-RENDERING FUNCTIONS

// Returns the text of a table cell, with line breaks replaced by spaces and vertical bars escaped, so that each table row stays on one line and keeps its columns.
const getCellText = (value: Cell): string => String(value ?? '')
.replace(/\s*[\r\n]+\s*/g, ' ')
.replace(/\|/g, '\\|');
// Returns a Markdown table with the given column headings and rows.
export const getTable = (headings: string[], rows: Cell[][]): string => [
  `| ${headings.join(' | ')} |`,
  `|${headings.map(() => '---').join('|')}|`,
  ...rows.map(row => `| ${row.map(getCellText).join(' | ')} |`)
].join('\n');
// Returns a list of suggested next tool calls, one per line.
export const getNextStepsText = (next: NextStep[]): string => next
.map(({tool, arguments: args, needs, purpose}) => {
  const knownArgs = Object.entries(args).map(([name, value]) => `${name} "${value}"`);
  const allArgs = knownArgs.concat(needs.map(name => `${name} (yours to supply)`));
  return `- ${tool} with ${allArgs.join(', ')}: ${purpose}`;
})
.join('\n');

// ERROR MESSAGES

// Returns the message reporting that a report is unavailable.
export const getMissingReportMessage = (reportID: string): string => `Report ${reportID} is missing or unusable. Report identifiers cannot be guessed: get the identifier of the latest report about a page from listPages, or of an earlier report from the report history in a listIssues result.`;

// VIEWS

// listIssues: returns the structured content about a report and the issues reported in it.
const getListIssuesContent = (
  basics: Exclude<ListIssuesResponse['response content']['basics about the report'], {error: string}>,
  content: ListIssuesResponse['response content'],
  details: NonNullable<ListIssuesResponse['response content']['details about the report']>,
  history: NonNullable<ListIssuesResponse['response content']['history of reports about the page']>,
  issues: NonNullable<ListIssuesResponse['response content']['basics about all issues reported in the report']>
): ListIssuesContent => {
  const reportID = basics.identifier;
  const page = basics['tested web page'];
  const isLatest = !basics['whether a later report about the same page exists'];
  const latestReportID = history[history.length - 1]?.identifier ?? reportID;
  const testResults = details['test results'];
  const fullReportBytes = content['how to get the full report in JSON']?.['size of the report in bytes'] ?? null;
  // Get the suggested next tool calls.
  const next: NextStep[] = [{
    tool: 'listViolators',
    arguments: {reportID},
    needs: ['issueID'],
    purpose: 'list the elements exhibiting one of the issues in this report'
  }];
  if (isLatest) {
    next.push({
      tool: 'requestRetest',
      arguments: {reportID},
      needs: ['reason'],
      purpose: 'request a new test of the page, if this report may be outdated'
    });
  }
  else {
    next.push({
      tool: 'listIssues',
      arguments: {reportID: latestReportID},
      needs: [],
      purpose: 'get the latest report about the page'
    });
  }
  next.push({
    tool: 'getReport',
    arguments: {reportID},
    needs: [],
    purpose: 'get the full JSON report, only to pass it to code for analysis, because it is usually too large to read'
  });
  return {
    report: {
      reportID,
      completedAt: basics['completion date and time'],
      daysAgo: basics['days since the report was completed'],
      isLatest,
      latestReportID,
      page: {
        pageID: page.identifier,
        name: page.name,
        URL: page.URL,
        sites: page.sites.map(site => ({siteID: site.identifier, name: site.name}))
      },
      fullReportBytes
    },
    history: history.map(entry => ({
      reportID: entry.identifier,
      completedAt: entry['completion date and time'],
      daysAgo: entry['days since the report was completed']
    })),
    testConditions: {
      browser: details['job definition']['browser type used by the job'],
      device: details['job definition']['device emulated by the job']
    },
    ruleEngines: {
      tried: testResults['rule engines that tried to test the page'].map(engine => engine.name ?? engine.identifier),
      failed: testResults['rule engines that could not test the page'].map(engine => ({
        name: engine.name,
        reason: engine['reason for failure']
      })),
      reported: testResults['names of rule engines that reported rule violations'].filter(name => name !== null)
    },
    issueCounts: testResults['counts of issues by priority'],
    violatorCount: testResults['number of elements reported as violators'],
    issues: issues.map(issue => ({
      issueID: issue.identifier,
      priority: issue.priority,
      summary: issue.summary,
      impact: issue['impact on a user'],
      ruleEngines: issue['rule engines with any violations belonging to the issue'].filter(name => name !== null)
    })),
    next
  };
};
// listIssues: returns the text rendering of the structured content.
export const getListIssuesText = (content: ListIssuesContent): string => {
  const {report, history, ruleEngines, issueCounts, violatorCount, issues, next} = content;
  const {page} = report;
  const sitesText = page.sites.map(site => `${site.name} (siteID ${site.siteID})`).join(', ');
  const latestText = report.isLatest
    ? `the latest of ${history.length} reports about the page`
    : `superseded by a later report; the latest report about the page is ${report.latestReportID}`;
  const failedText = ruleEngines.failed.length
    ? ruleEngines.failed
    .map(engine => `${engine.name ?? 'unknown'} (${typeof engine.reason === 'string' ? engine.reason : JSON.stringify(engine.reason)})`)
    .join('; ')
    : 'none';
  const sizeText = report.fullReportBytes === null ? 'unknown' : `${report.fullReportBytes} bytes`;
  return [
    `# Report ${report.reportID}`,
    '',
    `Page: ${page.name} (pageID ${page.pageID}), ${page.URL}`,
    `Site: ${sitesText}`,
    `Completed: ${report.completedAt} (${report.daysAgo ?? '?'} days ago), ${latestText}`,
    `Rule engines that tried to test the page: ${ruleEngines.tried.join(', ')}`,
    `Rule engines that could not test the page: ${failedText}`,
    `Rule engines that reported violations: ${ruleEngines.reported.join(', ') || 'none'}`,
    `Issues: ${issues.length} (highest ${issueCounts.highest}, high ${issueCounts.high}, low ${issueCounts.low}, lowest ${issueCounts.lowest}), exhibited by ${violatorCount} elements`,
    `Full JSON report: ${sizeText}`,
    '',
    '## Issues, by priority',
    '',
    getTable(
      ['issueID', 'priority', 'summary', 'impact on a user', 'rule engines'],
      issues.map(issue => [issue.issueID, issue.priority, issue.summary, issue.impact, issue.ruleEngines.join(', ')])
    ),
    '',
    '## All reports about the page, oldest first',
    '',
    getTable(
      ['reportID', 'completed', 'days ago'],
      history.map(entry => [entry.reportID, entry.completedAt, entry.daysAgo])
    ),
    '',
    '## Next steps',
    '',
    getNextStepsText(next)
  ].join('\n');
};
// listIssues: returns the view of a REST response about a report.
export const getListIssuesView = (
  response: ListIssuesResponse, reportID: string
): ToolView<ListIssuesContent> => {
  const content = response['response content'];
  const basics = content['basics about the report'];
  const details = content['details about the report'];
  const history = content['history of reports about the page'];
  const issues = content['basics about all issues reported in the report'];
  // If the report is unavailable:
  if ('error' in basics || !details || !history || !issues) {
    // Return an error message.
    return {error: getMissingReportMessage(reportID)};
  }
  // Otherwise, return the structured content and its text rendering.
  const structured = getListIssuesContent(basics, content, details, history, issues);
  return {structured, text: getListIssuesText(structured)};
};
