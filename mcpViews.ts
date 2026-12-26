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
import type * as listSitesAPI from './api/listSites.ts';
import type * as listPagesAPI from './api/listPages.ts';
import type * as listIssuesAPI from './api/listIssues.ts';
import type * as listViolatorsAPI from './api/listViolators.ts';
import type * as listDiagnosesAPI from './api/listDiagnoses.ts';
import type * as requestNewTestAPI from './api/requestNewTest.ts';
import type * as requestRetestAPI from './api/requestRetest.ts';
import type * as awaitTestAPI from './api/awaitTest.ts';
import type * as questionDiagnosisAPI from './api/questionDiagnosis.ts';
import type * as requestFeatureAPI from './api/requestFeature.ts';
import type {
  awaitTestOutputSchema,
  getReportOutputSchema,
  listDiagnosesOutputSchema,
  listIssuesOutputSchema,
  listPagesOutputSchema,
  listSitesOutputSchema,
  listViolatorsOutputSchema,
  nextStepSchema,
  questionDiagnosisOutputSchema,
  requestFeatureOutputSchema,
  testRequestOutputSchema
} from './mcpSchemas.ts';

// TYPES

// A link to a resource that a tool result offers for download, instead of including it.
export type ResourceLink = {
  uri: string;
  name: string;
  mimeType: string;
  size: number;
  description: string;
};
// The view of the result of a tool: structured content, its text rendering, and any links to resources, or an error message.
export type ToolView<T> = {structured: T; text: string; links?: ResourceLink[]} | {error: string};
// A suggested next tool call.
type NextStep = z.infer<typeof nextStepSchema>;
// A value in a cell of a text table.
type Cell = string | number | null;
// REST responses converted by views, as returned by their responders.
type ListSitesResponse = Awaited<ReturnType<typeof listSitesAPI.response>>;
type ListPagesResponse = Awaited<ReturnType<typeof listPagesAPI.response>>;
type ListIssuesResponse = Awaited<ReturnType<typeof listIssuesAPI.response>>;
type ListViolatorsResponse = Awaited<ReturnType<typeof listViolatorsAPI.response>>;
type ListDiagnosesResponse = Awaited<ReturnType<typeof listDiagnosesAPI.response>>;
type TestRequestResponse = Awaited<ReturnType<typeof requestNewTestAPI.response>> | Awaited<ReturnType<typeof requestRetestAPI.response>>;
type AwaitTestResponse = Awaited<ReturnType<typeof awaitTestAPI.response>>;
type QuestionDiagnosisResponse = Awaited<ReturnType<typeof questionDiagnosisAPI.response>>;
type RequestFeatureResponse = Awaited<ReturnType<typeof requestFeatureAPI.response>>;
// Parts of REST responses shared by several responses.
type ReportBasics = Exclude<ListIssuesResponse['response content']['basics about the report'], {error: string}>;
type TestedPage = ReportBasics['tested web page'];
type IssueBasics = Exclude<ListViolatorsResponse['response content']['basics about the issue'], {error: string}>;
// Structured contents of MCP tool results.
export type ListSitesContent = z.infer<typeof listSitesOutputSchema>;
export type ListPagesContent = z.infer<typeof listPagesOutputSchema>;
export type ListIssuesContent = z.infer<typeof listIssuesOutputSchema>;
export type ListViolatorsContent = z.infer<typeof listViolatorsOutputSchema>;
export type ListDiagnosesContent = z.infer<typeof listDiagnosesOutputSchema>;
export type TestRequestContent = z.infer<typeof testRequestOutputSchema>;
export type AwaitTestContent = z.infer<typeof awaitTestOutputSchema>;
export type QuestionDiagnosisContent = z.infer<typeof questionDiagnosisOutputSchema>;
export type RequestFeatureContent = z.infer<typeof requestFeatureOutputSchema>;
export type GetReportContent = z.infer<typeof getReportOutputSchema>;
// Parts of structured contents shared by several contents.
type Page = ListIssuesContent['report']['page'];
type ReportContext = ListViolatorsContent['report'];
type Issue = ListViolatorsContent['issue'];
type Diagnosis = ListDiagnosesContent['diagnoses'][number];
type Priority = Issue['priority'];

// CONSTANTS

// The priorities of issues, from lowest to highest.
const priorities: Priority[] = ['lowest', 'low', 'high', 'highest'];
// The maximum length of the inner text of an element in a result. Inner texts can be long (the inner text of a body element is the text of the whole page), but a model needs only enough to recognize the element.
export const innerTextLimit = 200;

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
// Returns a message as a sentence, beginning with a capital letter and ending with a period. The REST API’s error messages are lower-case phrases, such as “request invalid: the reportID is malformed”.
export const getSentence = (message: string): string => {
  const capitalized = `${message.charAt(0).toUpperCase()}${message.slice(1)}`;
  return /[.!?]$/.test(capitalized) ? capitalized : `${capitalized}.`;
};
// Returns a list of suggested next tool calls, one per line.
export const getNextStepsText = (next: NextStep[]): string => next
.map(({tool, arguments: args, needs, purpose}) => {
  const knownArgs = Object.entries(args).map(([name, value]) => `${name} "${value}"`);
  const allArgs = knownArgs.concat(needs.map(name => `${name} (yours to supply)`));
  return `- ${tool} with ${allArgs.join(', ')}: ${purpose}`;
})
.join('\n');

// Returns the lines of the section of a text rendering that lists the suggested next tool calls, or no lines if there are none.
const getNextStepsLines = (next: NextStep[]): string[] => next.length
  ? ['', '## Next steps', '', getNextStepsText(next)]
  : [];
// Returns the lines describing the report and page that a result is about.
const getReportContextLines = (report: ReportContext): string[] => [
  `Page: ${report.page.name} (pageID ${report.page.pageID}), ${report.page.URL}`,
  `Report: ${report.reportID}, completed ${report.completedAt} (${report.daysAgo ?? '?'} days ago), ${report.isLatest ? 'the latest report about the page' : 'superseded by a later report about the page'}`
];
// Returns the line describing the issue that a result is about.
const getIssueLine = (issue: Issue): string => `Issue: ${issue.issueID} (${issue.summary}), priority ${issue.priority}, related to WCAG ${issue.wcag.layer} ${issue.wcag.id}; impact on a user: ${issue.impact}`;

// ERROR MESSAGES

// Returns the message reporting that a site does not exist.
export const getMissingSiteMessage = (siteID: string): string => `Site ${siteID} does not exist. Site identifiers cannot be guessed: get them from listSites.`;
// Returns the message reporting that a report is unavailable.
export const getMissingReportMessage = (reportID: string): string => `Report ${reportID} is missing or unusable. Report identifiers cannot be guessed: get the identifier of the latest report about a page from listPages, or of an earlier report from the report history in a listIssues result.`;
// Returns the message reporting that an issue is unknown.
export const getUnknownIssueMessage = (issueID: string): string => `Issue ${issueID} is unknown. Issue identifiers cannot be guessed: get the identifiers of the issues reported in a report from listIssues.`;
// Returns the message reporting that a report reports no violation belonging to an issue.
export const getUnreportedIssueMessage = (issueID: string, reportID: string): string => `Report ${reportID} reports no violation belonging to issue ${issueID}. Get the identifiers of the issues that it reports from listIssues.`;
// Returns the message reporting that a report describes no element with a catalog index. This can happen even if listViolators listed the element, because a rule engine can report a violation by an element that the report’s catalog of elements omits; listViolators then lists the element without a tag name or inner text.
export const getMissingElementMessage = (catalogIndex: string, reportID: string): string => `Report ${reportID} contains no description of an element with catalogIndex ${catalogIndex}, so no diagnoses of it are available. If you did not get this catalogIndex from listViolators, get the catalogIndex values of the elements exhibiting an issue from there.`;
// Returns the message reporting that an element does not exhibit an issue.
export const getNonviolatorMessage = (catalogIndex: string, issueID: string, reportID: string): string => `According to report ${reportID}, the element with catalogIndex ${catalogIndex} does not exhibit issue ${issueID}. Get the catalogIndex values of the elements exhibiting the issue from listViolators.`;

// CONVERSION FUNCTIONS

// Returns a value if it is a string, or otherwise null. Some values that REST responses copy from reports have no guaranteed type.
const getStringOrNull = (value: unknown): string | null => typeof value === 'string' ? value : null;
// Returns a value if it is a number, or otherwise null.
const getNumberOrNull = (value: unknown): number | null => typeof value === 'number' ? value : null;
// Returns the inner text of an element, truncated to innerTextLimit characters.
export const getInnerText = (value: unknown): string | null => {
  const text = getStringOrNull(value);
  return text !== null && text.length > innerTextLimit ? `${text.slice(0, innerTextLimit - 1)}…` : text;
};
// Returns a tested page.
const getPage = (page: TestedPage): Page => ({
  pageID: page.identifier,
  name: page.name,
  URL: page.URL,
  sites: page.sites.map(site => ({siteID: site.identifier, name: site.name}))
});
// Returns the report and page that a result is about.
const getReportContext = (basics: ReportBasics): ReportContext => ({
  reportID: basics.identifier,
  completedAt: basics['completion date and time'],
  daysAgo: basics['days since the report was completed'],
  isLatest: !basics['whether a later report about the same page exists'],
  page: getPage(basics['tested web page'])
});
// Returns an issue.
const getIssue = (basics: IssueBasics): Issue => ({
  issueID: basics.identifier,
  priority: basics.priority,
  summary: basics.summary,
  impact: basics['impact on a user'],
  wcag: {
    layer: basics['related WCAG standard'].layer,
    id: basics['related WCAG standard'].identifier
  }
});

// VIEWS

// listSites: returns the text rendering of the structured content.
export const getListSitesText = (content: ListSitesContent): string => [
  content.query === null
    ? `# Tested sites: ${content.sites.length}`
    : `# Tested sites matching “${content.query}”: ${content.sites.length}`,
  '',
  content.sites.length
    ? getTable(
      ['siteID', 'name', 'tested pages'],
      content.sites.map(site => [site.siteID, site.name, site.pageCount])
    )
    : 'No tested site matches the query, so the site has probably not been tested.',
  ...getNextStepsLines(content.next)
].join('\n');
// listSites: returns the view of a REST response about the tested sites, listing only the sites matching a query, if one is given with the identifiers of the matching sites.
export const getListSitesView = (
  response: ListSitesResponse, filter?: {query: string; siteIDs: Set<string>}
): ToolView<ListSitesContent> => {
  const sites = response['response content']['basics about all tested sites']
  .filter(site => !filter || filter.siteIDs.has(site.identifier))
  .map(site => ({
    siteID: site.identifier,
    name: site.name,
    pageCount: site['count of tested pages']
  }));
  const requestStep: NextStep = {
    tool: 'requestNewTest',
    arguments: {},
    needs: ['siteName', 'pageName', 'URL', 'reason'],
    purpose: 'request a test of a page of a site not in this list'
  };
  const structured: ListSitesContent = {
    query: filter?.query ?? null,
    sites,
    // Suggest listing the pages of a listed site or, if no site matched a query, listing all sites, in case the site is registered under a name that the query does not match.
    next: sites.length
      ? [{tool: 'listPages', arguments: {}, needs: ['siteID'], purpose: 'list the tested pages of one of these sites'}, requestStep]
      : [requestStep, {tool: 'listSites', arguments: {}, needs: [], purpose: 'list all tested sites, in case the site is registered under a name that the query does not match'}]
  };
  return {structured, text: getListSitesText(structured)};
};

// listPages: returns the text rendering of the structured content.
export const getListPagesText = (content: ListPagesContent): string => [
  `# Tested pages of site ${content.site.name} (siteID ${content.site.siteID}): ${content.pages.length}`,
  '',
  getTable(
    ['pageID', 'name', 'URL', 'latestReportID'],
    content.pages.map(page => [page.pageID, page.name, page.URL, page.latestReportID])
  ),
  ...getNextStepsLines(content.next)
].join('\n');
// listPages: returns the view of a REST response about the tested pages of a site.
export const getListPagesView = (response: ListPagesResponse, siteID: string): ToolView<ListPagesContent> => {
  const content = response['response content'];
  const site = content['basics about the site'];
  const pages = content['basics about all tested pages of the site'];
  // If the site does not exist:
  if ('error' in site || !pages) {
    // Return an error message.
    return {error: getMissingSiteMessage(siteID)};
  }
  // Otherwise, return the structured content and its text rendering.
  const structured: ListPagesContent = {
    site: {siteID: site.identifier, name: site.name},
    pages: pages.map(page => ({
      pageID: page.identifier,
      name: page.name,
      URL: page.URL,
      latestReportID: page['identifier of the latest report']
    })),
    next: [
      {
        tool: 'listIssues',
        arguments: {},
        needs: ['reportID'],
        purpose: 'list the issues in the latest report about one of these pages (its latestReportID)'
      },
      {
        tool: 'requestNewTest',
        arguments: {siteID: site.identifier},
        needs: ['pageName', 'URL', 'reason'],
        purpose: 'request a test of a page of this site not in this list'
      }
    ]
  };
  return {structured, text: getListPagesText(structured)};
};

// listIssues: returns the structured content about a report and the issues reported in it.
const getListIssuesContent = (
  basics: ReportBasics,
  content: ListIssuesResponse['response content'],
  details: NonNullable<ListIssuesResponse['response content']['details about the report']>,
  history: NonNullable<ListIssuesResponse['response content']['history of reports about the page']>,
  issues: NonNullable<ListIssuesResponse['response content']['basics about all issues reported in the report']>,
  minPriority: Priority | null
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
    purpose: 'get a link to download the full JSON report, for analysis by code'
  });
  return {
    report: {
      reportID,
      completedAt: basics['completion date and time'],
      daysAgo: basics['days since the report was completed'],
      isLatest,
      latestReportID,
      page: getPage(page),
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
    minPriority,
    issues: issues
    .filter(issue => !minPriority || priorities.indexOf(issue.priority) >= priorities.indexOf(minPriority))
    .map(issue => ({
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
  const {report, history, ruleEngines, issueCounts, violatorCount, minPriority, issues, next} = content;
  const {page} = report;
  const issueTotal = issueCounts.highest + issueCounts.high + issueCounts.low + issueCounts.lowest;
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
    `Issues: ${issueTotal} (highest ${issueCounts.highest}, high ${issueCounts.high}, low ${issueCounts.low}, lowest ${issueCounts.lowest}), exhibited by ${violatorCount} elements`,
    ...(minPriority ? [`Issues listed: ${issues.length}, those with priority ${minPriority} or higher`] : []),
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
    ...getNextStepsLines(next)
  ].join('\n');
};
// listIssues: returns the view of a REST response about a report, listing only the issues with at least a minimum priority, if one is given.
export const getListIssuesView = (
  response: ListIssuesResponse, reportID: string, minPriority?: Priority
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
  const structured = getListIssuesContent(basics, content, details, history, issues, minPriority ?? null);
  return {structured, text: getListIssuesText(structured)};
};

// listViolators: returns the text rendering of the structured content.
export const getListViolatorsText = (content: ListViolatorsContent): string => {
  const {report, issue, ruleEngines, violators, next} = content;
  const countText = violators.length
    ? `Elements exhibiting the issue: ${violators.length}`
    : 'Elements exhibiting the issue: none identified (the rule engines reported the issue without identifying any element)';
  return [
    `# Elements exhibiting issue ${issue.issueID} in report ${report.reportID}`,
    '',
    getIssueLine(issue),
    ...getReportContextLines(report),
    `Rule engines that reported the issue: ${ruleEngines.join(', ')}`,
    countText,
    '',
    getTable(
      ['catalogIndex', 'tag', 'inner text', 'reporting rule engines'],
      violators.map(violator => [violator.catalogIndex, violator.tagName, violator.innerText, violator.ruleEngineCount])
    ),
    ...getNextStepsLines(next)
  ].join('\n');
};
// listViolators: returns the view of a REST response about the elements exhibiting an issue in a report.
export const getListViolatorsView = (
  response: ListViolatorsResponse, issueID: string, reportID: string
): ToolView<ListViolatorsContent> => {
  const content = response['response content'];
  const reportBasics = content['basics about the report'];
  const issueBasics = content['basics about the issue'];
  const details = content['details about the issue'];
  const violators = content['basics about all elements exhibiting the issue'];
  // If the report is unavailable:
  if ('error' in reportBasics) {
    // Return an error message.
    return {error: getMissingReportMessage(reportID)};
  }
  // Otherwise, if the issue is unknown:
  if ('error' in issueBasics) {
    // Return an error message.
    return {error: getUnknownIssueMessage(issueID)};
  }
  // Otherwise, if the REST responder could not examine the report:
  if (!details || !violators) {
    // Return an error message.
    return {error: getMissingReportMessage(reportID)};
  }
  const ruleEngines = details['rule engines reporting violations belonging to the issue'];
  // Otherwise, if the report reports no violation belonging to the issue:
  if (!ruleEngines.length) {
    // Return an error message.
    return {error: getUnreportedIssueMessage(issueID, reportID)};
  }
  // Otherwise, return the structured content and its text rendering.
  const structured: ListViolatorsContent = {
    report: getReportContext(reportBasics),
    issue: getIssue(issueBasics),
    ruleEngines: ruleEngines.map(engine => engine.name ?? engine.identifier),
    violators: violators.map(violator => ({
      catalogIndex: String(violator.identifier),
      tagName: getStringOrNull(violator['tag name']),
      innerText: getInnerText(violator['inner text']),
      ruleEngineCount: violator['count of rule engines reporting that the element exhibited the issue']
    })),
    next: [{
      tool: 'listDiagnoses',
      arguments: {reportID, issueID},
      needs: ['catalogIndex'],
      purpose: 'list the diagnoses of how one of these elements exhibited the issue'
    }]
  };
  return {structured, text: getListViolatorsText(structured)};
};

// listDiagnoses: returns the diagnoses in a REST response, listing identical diagnoses once with the sum of their counts, by decreasing count. A rule engine can report the same violation by an element many times (for example, a CSS parse error, attributed to the html element, once per error), and a model needs to read it only once.
const getGroupedDiagnoses = (
  diagnoses: Exclude<NonNullable<ListDiagnosesResponse['response content']['diagnoses of how the element exhibited the issue']>, {error: string}>
): Diagnosis[] => {
  const groups = new Map<string, Diagnosis>();
  diagnoses.forEach(restDiagnosis => {
    const diagnosis: Diagnosis = {
      engineID: String(restDiagnosis['identifier of the rule engine']),
      ruleID: getStringOrNull(restDiagnosis['identifier of the violated rule']),
      description: getStringOrNull(restDiagnosis['description of the violation']),
      severity: getNumberOrNull(restDiagnosis['severity of the violation on a 0-to-3 scale']),
      count: restDiagnosis['count of violations of the rule by the element']
    };
    const key = JSON.stringify([diagnosis.engineID, diagnosis.ruleID, diagnosis.description, diagnosis.severity]);
    const group = groups.get(key);
    // If an identical diagnosis is already listed:
    if (group) {
      // Add the count of this one to it.
      group.count += diagnosis.count;
    }
    // Otherwise, list this one.
    else {
      groups.set(key, diagnosis);
    }
  });
  return [...groups.values()].sort((a, b) => b.count - a.count);
};
// listDiagnoses: returns the text rendering of the structured content.
export const getListDiagnosesText = (content: ListDiagnosesContent): string => {
  const {report, issue, element, diagnoses, next} = content;
  const violationCount = diagnoses.reduce((total, diagnosis) => total + diagnosis.count, 0);
  return [
    `# Diagnoses of how element ${element.catalogIndex} exhibited issue ${issue.issueID} in report ${report.reportID}`,
    '',
    getIssueLine(issue),
    ...getReportContextLines(report),
    `Element: catalogIndex ${element.catalogIndex}, tag ${element.tagName ?? 'unknown'}, XPath ${element.XPath ?? 'unknown'}, bounding box (x:y:width:height) ${element.boundingBox ?? 'unknown'}`,
    `Start tag: ${element.startTag ?? 'unknown'}`,
    `Inner text: ${element.innerText ?? 'unknown'}`,
    `Diagnoses: ${diagnoses.length} distinct, of ${violationCount} violations`,
    '',
    getTable(
      ['engineID', 'ruleID', 'description', 'severity (0 to 3)', 'count'],
      diagnoses.map(diagnosis => [diagnosis.engineID, diagnosis.ruleID, diagnosis.description, diagnosis.severity, diagnosis.count])
    ),
    ...getNextStepsLines(next)
  ].join('\n');
};
// listDiagnoses: returns the view of a REST response about how an element exhibited an issue in a report.
export const getListDiagnosesView = (
  response: ListDiagnosesResponse, issueID: string, reportID: string, catalogIndex: string
): ToolView<ListDiagnosesContent> => {
  const content = response['response content'];
  const reportBasics = content['basics about the report'];
  const issueBasics = content['basics about the issue'];
  const elementBasics = content['basics about the element'];
  const elementDetails = content['details about the element'];
  const diagnoses = content['diagnoses of how the element exhibited the issue'];
  // If the report is unavailable:
  if ('error' in reportBasics) {
    // Return an error message.
    return {error: getMissingReportMessage(reportID)};
  }
  // Otherwise, if the issue is unknown:
  if ('error' in issueBasics) {
    // Return an error message.
    return {error: getUnknownIssueMessage(issueID)};
  }
  // Otherwise, if the report describes no such element:
  if (!elementBasics || 'error' in elementBasics || !elementDetails) {
    // Return an error message.
    return {error: getMissingElementMessage(catalogIndex, reportID)};
  }
  // Otherwise, if the element does not exhibit the issue:
  if (!diagnoses || 'error' in diagnoses || !diagnoses.length) {
    // Return an error message.
    return {error: getNonviolatorMessage(catalogIndex, issueID, reportID)};
  }
  // Otherwise, return the structured content and its text rendering.
  const structured: ListDiagnosesContent = {
    report: getReportContext(reportBasics),
    issue: getIssue(issueBasics),
    element: {
      catalogIndex,
      tagName: getStringOrNull(elementBasics['tag name']),
      innerText: getInnerText(elementBasics['inner text']),
      startTag: getStringOrNull(elementDetails['start tag']),
      XPath: getStringOrNull(elementDetails.XPath),
      boundingBox: getStringOrNull(elementDetails['x, y, width, and height of bounding box'])
    },
    diagnoses: getGroupedDiagnoses(diagnoses),
    next: [{
      tool: 'questionDiagnosis',
      arguments: {reportID, issueID, catalogIndex},
      needs: ['engineID', 'ruleID', 'reason'],
      purpose: 'question one of these diagnoses, giving its engineID and its ruleID (or, if its ruleID is null, its description)'
    }]
  };
  return {structured, text: getListDiagnosesText(structured)};
};

// requestNewTest and requestRetest: returns the structured content about a test request.
const getTestRequestContent = (
  details: Exclude<TestRequestResponse['response content']['details about your request'], {error: string}>,
  disposition: NonNullable<TestRequestResponse['response content']['disposition of your request']>,
  pendingStep: NextStep
): TestRequestContent => {
  const requestedPage = 'page to be tested' in details ? details['page to be tested'] : details['page to be retested'];
  const reason = 'reason why the page should be tested' in details
    ? details['reason why the page should be tested']
    : details['reason why the page should be retested'];
  const reportID = disposition['report identifier'] ?? null;
  const referral = disposition['whether your request was referred to management review'];
  // Get the outcome. Only an approved request has a report identifier, and only a pending request says whether it was referred to management review.
  const outcome = reportID ? 'testing' : referral === undefined ? 'refused' : 'pending';
  const possibleDuplicates = (disposition['possible duplicates'] ?? []).map(page => ({
    pageID: page.identifier,
    name: page.name,
    URL: page.URL,
    latestReportID: page['identifier of the latest report'],
    reason: page['reason for suspicion']
  }));
  const similarSites = (disposition['similar sites'] ?? []).map(site => ({
    siteID: site.identifier,
    name: site.name,
    pageCount: site['count of tested pages'],
    reason: site['reason for suspicion']
  }));
  // Get the suggested next tool calls.
  const next: NextStep[] = [];
  if (reportID) {
    next.push(
      {
        tool: 'awaitTest',
        arguments: {reportID},
        needs: [],
        purpose: 'wait until the test is finished (typically 2 to 4 minutes)'
      },
      {
        tool: 'listIssues',
        arguments: {reportID},
        needs: [],
        purpose: 'get the results, once the test is finished'
      }
    );
  }
  if (outcome === 'pending') {
    next.push(pendingStep);
  }
  if (possibleDuplicates.length) {
    next.push({
      tool: 'listIssues',
      arguments: {},
      needs: ['reportID'],
      purpose: 'get the results about one of the possible duplicates (its latestReportID) now'
    });
  }
  if (similarSites.length) {
    next.push({
      tool: 'requestNewTest',
      arguments: {pageName: requestedPage['page name'], URL: requestedPage.URL, reason},
      needs: ['siteID'],
      purpose: 'request the test instead as a page of one of the similar sites (its siteID)'
    });
  }
  return {
    outcome,
    message: disposition['what happens next'],
    receivedAt: details['date and time received'],
    page: {
      siteID: requestedPage['site identifier'],
      siteName: requestedPage['site name'],
      pageID: requestedPage['page identifier'],
      pageName: requestedPage['page name'],
      URL: requestedPage.URL
    },
    reason,
    reportID,
    referredToManagement: referral ?? false,
    referralReasons: disposition['referral reasons'] ?? [],
    possibleDuplicates,
    similarSites,
    next
  };
};
// requestNewTest and requestRetest: returns the text rendering of the structured content.
export const getTestRequestText = (content: TestRequestContent, title: string): string => {
  const {page, referralReasons, possibleDuplicates, similarSites} = content;
  const outcomeTexts = {
    testing: 'approved; testing has begun',
    pending: 'awaiting review by management',
    refused: 'refused'
  };
  return [
    `# ${title}: ${outcomeTexts[content.outcome]}`,
    '',
    content.message,
    '',
    `Page: ${page.pageName} (${page.pageID ? `pageID ${page.pageID}` : 'not yet tested'}), ${page.URL}`,
    `Site: ${page.siteName} (${page.siteID ? `siteID ${page.siteID}` : 'not yet tested'})`,
    `Reason: ${content.reason}`,
    `Received: ${content.receivedAt}`,
    ...(content.reportID ? [`Report to be produced: ${content.reportID}`] : []),
    ...(referralReasons.length ? [
      '',
      '## Referral reasons: why the request is or would be referred to management review',
      '',
      ...referralReasons.map(reason => `- ${reason.explanation} (${reason.rule})`)
    ] : []),
    ...(possibleDuplicates.length ? [
      '',
      '## Possible duplicates: tested pages that may be the requested page',
      '',
      getTable(
        ['pageID', 'name', 'URL', 'latestReportID', 'reason for suspicion'],
        possibleDuplicates.map(duplicate => [duplicate.pageID, duplicate.name, duplicate.URL, duplicate.latestReportID, duplicate.reason])
      )
    ] : []),
    ...(similarSites.length ? [
      '',
      '## Similar sites: tested sites that may be the site of the requested page',
      '',
      getTable(
        ['siteID', 'name', 'tested pages', 'reason for suspicion'],
        similarSites.map(site => [site.siteID, site.name, site.pageCount, site.reason])
      )
    ] : []),
    ...getNextStepsLines(content.next)
  ].join('\n');
};
// requestNewTest and requestRetest: returns the view of a REST response about a test request. errorHint is appended to the message about an invalid request; pendingStep is the suggested way to check later on a pending request.
const getTestRequestView = (
  response: TestRequestResponse,
  title: string,
  errorHint: string,
  pendingStep: NextStep
): ToolView<TestRequestContent> => {
  const content = response['response content'];
  const details = content['details about your request'];
  const disposition = content['disposition of your request'];
  // If the request is invalid:
  if ('error' in details) {
    // Return an error message.
    return {error: `${getSentence(details.error)} ${errorHint}`};
  }
  // Otherwise, if the request was not disposed of:
  if (!disposition) {
    // Return an error message.
    return {error: `Your request could not be processed. ${errorHint}`};
  }
  // Otherwise, return the structured content and its text rendering.
  const structured = getTestRequestContent(details, disposition, pendingStep);
  return {structured, text: getTestRequestText(structured, title)};
};
// requestNewTest: returns the view of a REST response about a request for a test of a new page.
export const getRequestNewTestView = (
  response: Awaited<ReturnType<typeof requestNewTestAPI.response>>, siteID?: string
): ToolView<TestRequestContent> => getTestRequestView(
  response,
  'Request for a test of a new page',
  'Give a siteID from listSites for a tested site, or else a siteName for a new site.',
  siteID ? {
    tool: 'listPages',
    arguments: {siteID},
    needs: [],
    purpose: 'learn later (typically after 1 hour to 1 day) whether the page has been tested'
  } : {
    tool: 'listSites',
    arguments: {},
    needs: [],
    purpose: 'learn later (typically after 1 hour to 1 day) whether the site has been tested, and then call listPages with its siteID'
  }
);
// requestRetest: returns the view of a REST response about a request for a retest of a page.
export const getRequestRetestView = (
  response: Awaited<ReturnType<typeof requestRetestAPI.response>>, reportID: string
): ToolView<TestRequestContent> => getTestRequestView(
  response,
  'Request for a retest',
  'Give the reportID of the latest report about the page, from listPages or listIssues.',
  {
    tool: 'listIssues',
    arguments: {reportID},
    needs: [],
    purpose: 'learn later (typically after 1 hour to 1 day), from the history of reports about the page, whether a later report is available'
  }
);

// awaitTest: returns the text rendering of the structured content.
export const getAwaitTestText = (content: AwaitTestContent): string => [
  `# Wait for report ${content.reportID}: ${content.outcome}`,
  '',
  content.message,
  ...getNextStepsLines(content.next)
].join('\n');
// awaitTest: returns the view of a REST response about a wait for a test.
export const getAwaitTestView = (response: AwaitTestResponse, reportID: string): ToolView<AwaitTestContent> => {
  const content = response['response content'];
  const details = content['details about your wait'];
  const disposition = content['disposition of your wait'];
  const errorHint = 'Give the reportID returned by requestNewTest or requestRetest with reviewImmediately set to true.';
  // If the wait is invalid:
  if ('error' in details) {
    // Return an error message.
    return {error: `${getSentence(details.error)} ${errorHint}`};
  }
  // Otherwise, if the wait has no outcome:
  if (!disposition) {
    // Return an error message.
    return {error: `The wait could not be performed. ${errorHint}`};
  }
  // Otherwise, return the structured content and its text rendering.
  const {outcome} = disposition;
  const getResultsStep: NextStep = {
    tool: 'listIssues',
    arguments: {reportID},
    needs: [],
    purpose: outcome === 'completed' ? 'get the results' : 'check later (after a few minutes) whether the report is ready'
  };
  const structured: AwaitTestContent = {
    reportID,
    outcome,
    message: disposition['what happened'],
    next: outcome === 'completed'
      ? [getResultsStep]
      : outcome === 'timedOut'
        ? [{tool: 'awaitTest', arguments: {reportID}, needs: [], purpose: 'wait again'}, getResultsStep]
        : []
  };
  return {structured, text: getAwaitTestText(structured)};
};

// questionDiagnosis: returns the text rendering of the structured content.
export const getQuestionDiagnosisText = (content: QuestionDiagnosisContent): string => {
  const {diagnosis} = content;
  return [
    '# Questioned diagnosis',
    '',
    `Diagnosis: issueID ${diagnosis.issueID}, engineID ${diagnosis.engineID}, ruleID ${diagnosis.ruleID}, of the element with catalogIndex ${diagnosis.catalogIndex} in report ${diagnosis.reportID}`,
    `Received: ${content.receivedAt}`,
    `Disposition: ${content.message}`
  ].join('\n');
};
// questionDiagnosis: returns the view of a REST response about a questioned diagnosis.
export const getQuestionDiagnosisView = (
  response: QuestionDiagnosisResponse, reportID: string, catalogIndex: string
): ToolView<QuestionDiagnosisContent> => {
  const details = response['response content']['details about your request'];
  // If the request is invalid:
  if ('error' in details) {
    // Return an error message.
    return {error: `${getSentence(details.error)} Give the reportID, issueID, catalogIndex, engineID, and ruleID of a diagnosis from listDiagnoses.`};
  }
  // Otherwise, return the structured content and its text rendering.
  const diagnosis = details['diagnosis you question'];
  const structured: QuestionDiagnosisContent = {
    receivedAt: details['date and time received'],
    diagnosis: {
      reportID,
      issueID: diagnosis['issue identifier'],
      catalogIndex,
      engineID: diagnosis['identifier of the rule engine'],
      ruleID: diagnosis['identifier of the violated rule']
    },
    message: details.disposition,
    next: []
  };
  return {structured, text: getQuestionDiagnosisText(structured)};
};

// requestFeature: returns the text rendering of the structured content.
export const getRequestFeatureText = (content: RequestFeatureContent): string => [
  '# Feature request',
  '',
  `Received: ${content.receivedAt}`,
  `Disposition: ${content.message}`
].join('\n');
// requestFeature: returns the view of a REST response about a feature request.
export const getRequestFeatureView = (response: RequestFeatureResponse): ToolView<RequestFeatureContent> => {
  const details = response['response content']['details about your request'];
  // If the request is invalid:
  if ('error' in details) {
    // Return an error message.
    return {error: getSentence(details.error)};
  }
  // Otherwise, return the structured content and its text rendering.
  const structured: RequestFeatureContent = {
    receivedAt: details['date and time received'],
    message: details.disposition,
    next: []
  };
  return {structured, text: getRequestFeatureText(structured)};
};

// getReport: returns the text rendering of the structured content.
export const getGetReportText = (content: GetReportContent): string => [
  `# Full report ${content.reportID}`,
  '',
  `Size: ${content.sizeBytes} bytes`,
  `Download URL: ${content.URL}`,
  '',
  'The report is offered as a link rather than included, because a full report is usually too large for a model to read. To read results, use the suggested next call.',
  ...getNextStepsLines(content.next)
].join('\n');
// getReport: returns the view of a report, given its size in bytes (null if it does not exist) and the base URL of this Kilotest host. Unlike the other views, this one does not convert a REST response, because the REST response contains the whole report, which this result deliberately omits.
export const getGetReportView = (
  reportID: string, sizeBytes: number | null, thisHost: string
): ToolView<GetReportContent> => {
  // If the report does not exist:
  if (sizeBytes === null) {
    // Return an error message.
    return {error: getMissingReportMessage(reportID)};
  }
  // Otherwise, return the structured content, its text rendering, and a link to the report.
  const URL = `${thisHost}/fullReport.json/${reportID}`;
  const structured: GetReportContent = {
    reportID,
    sizeBytes,
    URL,
    next: [{
      tool: 'listIssues',
      arguments: {reportID},
      needs: [],
      purpose: 'read the results of the report, summarized by issue'
    }]
  };
  return {
    structured,
    text: getGetReportText(structured),
    links: [{
      uri: URL,
      name: `${reportID}.json`,
      mimeType: 'application/json',
      size: sizeBytes,
      description: `Full JSON report ${reportID}`
    }]
  };
};
