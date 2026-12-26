/*
  mcp.ts
  Handles MCP (Model Context Protocol) requests for Kilotest tools.
*/

// IMPORTS

import type {IncomingMessage, ServerResponse} from 'node:http';
import {McpServer} from '@modelcontextprotocol/sdk/server/mcp.js';
import {StreamableHTTPServerTransport} from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import * as listPagesAPI from './api/listPages.ts';
import * as listSitesAPI from './api/listSites.ts';
import * as listIssuesAPI from './api/listIssues.ts';
import * as listViolatorsAPI from './api/listViolators.ts';
import * as listDiagnosesAPI from './api/listDiagnoses.ts';
import * as requestNewTestAPI from './api/requestNewTest.ts';
import * as requestRetestAPI from './api/requestRetest.ts';
import * as requestFeatureAPI from './api/requestFeature.ts';
import * as awaitTestAPI from './api/awaitTest.ts';
import * as questionDiagnosisAPI from './api/questionDiagnosis.ts';
import {version} from './api/version.ts';
import {getReportStats, recordMetric} from './util.ts';
import {getThisHost} from './api/util.ts';
import {getMatchingSiteIDs, getRegistry} from './registry.ts';
import {collectionDescription, sharedContext} from './content.ts';
import {
  awaitTestOutputSchema,
  getReportOutputSchema,
  listDiagnosesOutputSchema,
  listIssuesOutputSchema,
  listPagesOutputSchema,
  listSitesOutputSchema,
  listViolatorsOutputSchema,
  mcpInputSchemas,
  questionDiagnosisOutputSchema,
  requestFeatureOutputSchema,
  testRequestOutputSchema
} from './mcpSchemas.ts';
import {
  getAwaitTestView,
  getGetReportView,
  getListDiagnosesView,
  getListIssuesView,
  getListPagesView,
  getListSitesView,
  getListViolatorsView,
  getQuestionDiagnosisView,
  getRequestFeatureView,
  getRequestNewTestView,
  getRequestRetestView
} from './mcpViews.ts';
import type {ToolView} from './mcpViews.ts';

import {
  getReportSchema,
  listIssuesSchema,
  listViolatorsSchema,
  listDiagnosesSchema,
  listPagesSchema,
  requestNewTestSchema,
  requestRetestSchema,
  requestFeatureSchema,
  awaitTestSchema,
  questionDiagnosisSchema
} from './api/schemas.ts';

// CONSTANTS

export {mcpPath} from './routeAuth.ts';
// The largest accepted request body, matching the MCP SDK transport’s own limit.
const maxBodyBytes = 4 * 1024 * 1024;

// Detailed overview of the Kilotest domain, data hierarchy, and tool workflow, returned by the getOverview tool and served as the docs://kilotest/overview resource.
const kilotestOverview = [
  sharedContext,
  'Typical workflow: Suppose a user wants information about the quality of a website or a particular website page. Call listSites, with a URL, host name, or distinctive part of the name of the site as its query, to learn whether the site has been tested. If it has, call listPages to learn which pages of the site have been tested. To get test results for any of those pages, drill down as far as needed to satisfy the user, calling listIssues, listViolators, and/or listDiagnoses. If the full JSON report is wanted for analysis by code, call getReport, which gives its size and a link from which to download it.',
  'Requesting more testing: If needed results have not been published, you can call requestNewTest or, for a page with published but outdated results, requestRetest. Request one representative page of each page type of a site, beginning with its home page; name a page by its purpose rather than by its URL or path, and distinctively enough not to constrain the names of pages that may be tested later; and request a retest only after the page has changed. For both tools, if you set the optional reviewImmediately parameter to true, then your request is immediately reviewed, and, if approved, you can optionally await test completion (typically in 2 to 4 minutes) by calling awaitTest. If reviewImmediately is false or omitted, review and, on approval, testing typically take an hour to a day. A request for immediate review that is contrary to these practices, or that reaches a limit on the service, is referred to management review, with the referral reasons stated. Also set the reason parameter to a justification to be considered by the reviewer.',
  'Contributing: You can help improve Kilotest by calling questionDiagnosis to question a diagnosis of a reported rule violation, and by calling requestFeature to request a new feature or a feature improvement.',
  'Exemplar pages: The “Kilotest exemplars” site contains self-documenting pages that exemplify defect types. They are tested like any other pages, so listPages applied to that site lists them and their reports can be compared with their intended contents, helping evaluate the rule engines themselves.',
  'Parameters: Each identifier in a tool result is named after the parameter that it feeds (siteID, pageID, reportID, issueID, catalogIndex, engineID, ruleID), so pass it unchanged. Never invent or guess an identifier: take each one from an earlier tool result. Each result also suggests the tools to call next, with the arguments already known. If a parameter is invalid, the tool returns an error naming the tool that gives valid values.',
  'Result format: Each result is given both as structured content and as text with Markdown tables. Lists are not paginated, but issues are listed by priority, highest first, and identical diagnoses are listed once with their count.',
  'More documentation is available at https://kilotest.com/llms.txt and https://kilotest.com/llms-full.txt.'
].join('\n\n');

// FUNCTIONS

// Returns the result of an MCP tool call from a view: the text rendering and any resource links as content, with the structured content, or else the error message as the content of a tool error.
export const getToolResult = <T extends Record<string, unknown>>(view: ToolView<T>) => 'error' in view
  ? {content: [{type: 'text' as const, text: view.error}], isError: true}
  : {
    content: [
      {type: 'text' as const, text: view.text},
      ...(view.links ?? []).map(link => ({type: 'resource_link' as const, ...link}))
    ],
    structuredContent: view.structured
  };
// Creates and returns an McpServer with Kilotest tools registered.
export const createMCPServer = (): McpServer => {
  const server = new McpServer({
    name: 'Kilotest',
    version,
    description: collectionDescription
  },
  {
    instructions: `${sharedContext} For guidance about using the Kilotest tools, call the getOverview tool.`
  });
  server.registerTool(
    'getOverview',
    {
      description: 'Gets an overview of Kilotest, explaining that it is a front-end quality testing service for the web and describing its tools and the structure of its test results. Call this before any other tool when the tools and workflow are unclear.',
      inputSchema: {},
      annotations: {
        title: 'Explain Kilotest and its tools',
        readOnlyHint: true,
        idempotentHint: true,
        destructiveHint: false,
        openWorldHint: false
      }
    },
    async () => {
      await recordMetric('mcpToolCalls', 'getOverview');
      return {content: [{type: 'text', text: kilotestOverview}]};
    }
  );
  server.registerTool(
    'listSites',
    {
      description: 'Lists all tested sites, or only those matching an optional query, alphabetically by name, each with its siteID, name, and count of tested pages. Call this tool first to learn whether a site has been tested; to find a site quickly, give its URL, its host name, or a distinctive part of its name as the query. If the site has been tested, call listPages with its siteID to learn which of its pages have been tested. If the site has not been tested and you want it tested, call requestNewTest.',
      inputSchema: {query: mcpInputSchemas.query},
      outputSchema: listSitesOutputSchema,
      annotations: {
        title: 'List tested sites',
        readOnlyHint: true,
        idempotentHint: true,
        destructiveHint: false,
        openWorldHint: false
      }
    },
    async ({query}) => {
      const response = await listSitesAPI.response();
      const filter = query ? {query, siteIDs: getMatchingSiteIDs(await getRegistry(), query)} : undefined;
      await recordMetric('mcpToolCalls', 'listSites');
      return getToolResult(getListSitesView(response, filter));
    }
  );
  server.registerTool(
    'listPages',
    {
      description: 'Lists the tested pages of one site, alphabetically by name, each with its pageID, name, URL, and the reportID of its latest report (latestReportID). Call this after listSites to learn which pages of a site have been tested. Requires a siteID from listSites. After this tool, if you want to know which issues were reported about a page, call listIssues with its latestReportID. If you want a different page of the site tested, call requestNewTest.',
      inputSchema: listPagesSchema,
      outputSchema: listPagesOutputSchema,
      annotations: {
        title: 'List the tested pages of a site',
        readOnlyHint: true,
        idempotentHint: true,
        destructiveHint: false,
        openWorldHint: false
      }
    },
    async ({siteID}) => {
      const response = await listPagesAPI.response([siteID]);
      await recordMetric('mcpToolCalls', 'listPages');
      return getToolResult(getListPagesView(response, siteID));
    }
  );
  server.registerTool(
    'listIssues',
    {
      description: 'Lists the issues reported in one report, or only those with at least an optional minPriority, each with its issueID, priority, summary, impact on a user, and reporting rule engines, sorted by priority (highest first) and then by summary. Also gives facts about the report and its page, and lists all the reports about the same page chronologically, each with its reportID. Call this tool after listPages to begin getting test results about a page (optionally continuing to drill down with listViolators and listDiagnoses), or to switch to an earlier or later report. Also call this tool after requestNewTest or requestRetest to learn whether the requested test results are available. Requires a reportID from listPages, the list of reports, requestNewTest, or requestRetest. After this tool, if you want to know which elements violated rules belonging to one of the issues, call listViolators. If you want to download the whole JSON report for analysis by code, call getReport. The result suggests next tool calls with the arguments already known.',
      inputSchema: {...listIssuesSchema, minPriority: mcpInputSchemas.minPriority},
      outputSchema: listIssuesOutputSchema,
      annotations: {
        title: 'List issues in a report',
        readOnlyHint: true,
        idempotentHint: true,
        destructiveHint: false,
        openWorldHint: false
      }
    },
    async ({reportID, minPriority}) => {
      const response = await listIssuesAPI.response([reportID]);
      await recordMetric('mcpToolCalls', 'listIssues');
      return getToolResult(getListIssuesView(response, reportID, minPriority));
    }
  );
  server.registerTool(
    'listViolators',
    {
      description: 'Lists the elements of one page that were reported as exhibiting one issue in one report, each with its catalogIndex, tag name, the beginning of its inner text, and the number of rule engines reporting it, sorted by decreasing number of reporting rule engines. Also describes the issue, the report, and the page. Call this tool after listIssues to continue drilling down. Requires an issueID and a reportID from listIssues. After this tool, if you want to know the diagnoses for one of the elements, call listDiagnoses with its catalogIndex.',
      inputSchema: listViolatorsSchema,
      outputSchema: listViolatorsOutputSchema,
      annotations: {
        title: 'List elements exhibiting an issue',
        readOnlyHint: true,
        idempotentHint: true,
        destructiveHint: false,
        openWorldHint: false
      }
    },
    async ({issueID, reportID}) => {
      const response = await listViolatorsAPI.response([issueID, reportID]);
      await recordMetric('mcpToolCalls', 'listViolators');
      return getToolResult(getListViolatorsView(response, issueID, reportID));
    }
  );
  server.registerTool(
    'listDiagnoses',
    {
      description: 'Lists the diagnoses by rule engines of how one element exhibited one issue in one report, each with its engineID, ruleID, description, severity, and count; identical diagnoses are listed once, with their number as count. Also describes the element (tag, start tag, XPath, bounding box, and the beginning of its inner text), the issue, the report, and the page. Call this after listViolators to continue drilling down. Requires a reportID and an issueID from listIssues and a catalogIndex from listViolators. After this tool, if you want to question a diagnosis, call questionDiagnosis.',
      inputSchema: listDiagnosesSchema,
      outputSchema: listDiagnosesOutputSchema,
      annotations: {
        title: 'List diagnoses of a violation',
        readOnlyHint: true,
        idempotentHint: true,
        destructiveHint: false,
        openWorldHint: false
      }
    },
    async ({issueID, reportID, catalogIndex}) => {
      const response = await listDiagnosesAPI.response([issueID, reportID, catalogIndex]);
      await recordMetric('mcpToolCalls', 'listDiagnoses');
      return getToolResult(getListDiagnosesView(response, issueID, reportID, catalogIndex));
    }
  );
  server.registerTool(
    'questionDiagnosis',
    {
      description: 'Records and submits to management a disagreement with or doubts about one diagnosis reported by the listDiagnoses tool. Call this tool to question a diagnosis or its issue classification. Requires a reportID, issueID, catalogIndex, engineID, and ruleID from listDiagnoses (if the ruleID there is null, give the description of the violation as ruleID), and a reason explaining your concern. If your objection is more general than a single diagnosis, call requestFeature instead.',
      inputSchema: questionDiagnosisSchema,
      outputSchema: questionDiagnosisOutputSchema,
      annotations: {
        title: 'Question a diagnosis',
        readOnlyHint: false,
        idempotentHint: false,
        destructiveHint: false,
        openWorldHint: false
      }
    },
    async ({issueID, reportID, catalogIndex, engineID, ruleID, reason}) => {
      const response = await questionDiagnosisAPI.response([issueID, reportID, catalogIndex, engineID, ruleID, reason]);
      await recordMetric('mcpToolCalls', 'questionDiagnosis');
      return getToolResult(getQuestionDiagnosisView(response, reportID, catalogIndex));
    }
  );
  server.registerTool(
    'getReport',
    {
      description: 'Gives the size of a full JSON report and a link from which to download it, for analysis by code. Does not return the report itself, because a report is typically 0.5 to 2 MB (roughly 150,000 to 600,000 tokens), more than most model contexts can hold; to read results, use listIssues, listViolators, and listDiagnoses instead. Requires a reportID from listPages or listIssues.',
      inputSchema: getReportSchema,
      outputSchema: getReportOutputSchema,
      annotations: {
        title: 'Get a link to a full report',
        readOnlyHint: true,
        idempotentHint: true,
        destructiveHint: false,
        openWorldHint: false
      }
    },
    async ({reportID}) => {
      const reportStats = await getReportStats(reportID);
      await recordMetric('mcpToolCalls', 'getReport');
      return getToolResult(getGetReportView(reportID, reportStats?.reportSize ?? null, String(getThisHost())));
    }
  );
  server.registerTool(
    'requestNewTest',
    {
      description: 'Requests that a not yet tested page be tested. Call this tool after listSites or listPages. Requires either a siteID from listSites if the site has been tested, or a siteName, namely the brand or organization name of the site, like the names shown by listSites, but distinct from the name of any tested site when lower-cased and stripped of punctuation and white space. Also requires a pageName describing the purpose of the page, such as home, about, contact, shop, blog, subscribe, sign up, or Benefactors Club; a URL; and a reason justifying the request. If the site has been tested, the pageName must be distinct from the names of all other tested pages of the site shown by listPages. Request one representative page of each page type of a site, beginning with its home page; name a page by its purpose rather than by its URL or path, and distinctively enough not to constrain the names of pages that may be tested later (for example, “junction box sources blog post” rather than “blog post”). Permits an optional boolean reviewImmediately parameter. If it is true, the result tells you whether the request was approved (giving the reportID of the report to be produced, which you can pass to awaitTest to wait, typically, 2 to 4 minutes), refused, or referred to management review (listing the referral reasons and any possible duplicates and similar sites, whose results you can use at once; requests contrary to the practices above are referred). If reviewImmediately is false or omitted, the request will be queued for management review (approval and test completion typically take an hour to a day). If the page has already been tested, call requestRetest instead.',
      inputSchema: requestNewTestSchema,
      outputSchema: testRequestOutputSchema,
      annotations: {
        title: 'Request testing of a new page',
        readOnlyHint: false,
        idempotentHint: false,
        destructiveHint: false,
        openWorldHint: true
      }
    },
    async ({siteID = '', siteName = '', pageName, URL, reason, reviewImmediately = false}) => {
      const response = await requestNewTestAPI.response([siteID, siteName, pageName, URL, reason, String(reviewImmediately === true)], 'MCP');
      await recordMetric('mcpToolCalls', 'requestNewTest');
      return getToolResult(getRequestNewTestView(response, siteID || undefined));
    }
  );
  server.registerTool(
    'requestRetest',
    {
      description: 'Requests that a page be tested again. Call this tool if you have reason to consider the latest report about the page outdated. Requires a reportID from listPages or listIssues and a reason justifying the request. Request a retest only after the page has changed; frequent retests are referred to management review. Permits an optional boolean reviewImmediately parameter. If it is true, the result tells you whether the request was approved (giving the reportID of the report to be produced, which you can pass to awaitTest to wait, typically, 2 to 4 minutes), refused, or referred to management review (listing the referral reasons and any possible duplicates and similar sites, whose results you can use at once). If reviewImmediately is false or omitted, the request will be queued for management review (approval and test completion typically take an hour to a day). If the page has not yet been tested, call requestNewTest instead.',
      inputSchema: requestRetestSchema,
      outputSchema: testRequestOutputSchema,
      annotations: {
        title: 'Request a retest',
        readOnlyHint: false,
        idempotentHint: false,
        destructiveHint: false,
        openWorldHint: true
      }
    },
    async ({reportID, reason, reviewImmediately = false}) => {
      const response = await requestRetestAPI.response([reportID, reason, String(reviewImmediately === true)], 'MCP');
      await recordMetric('mcpToolCalls', 'requestRetest');
      return getToolResult(getRequestRetestView(response, reportID));
    }
  );
  server.registerTool(
    'requestFeature',
    {
      description: 'Requests a new feature or an improvement to an existing one. Requires a feature parameter describing the requested feature or improvement. If you want to question a diagnosis, call questionDiagnosis instead.',
      inputSchema: requestFeatureSchema,
      outputSchema: requestFeatureOutputSchema,
      annotations: {
        title: 'Request a feature',
        readOnlyHint: false,
        idempotentHint: false,
        destructiveHint: false,
        openWorldHint: false
      }
    },
    async ({feature}) => {
      const response = await requestFeatureAPI.response([feature]);
      await recordMetric('mcpToolCalls', 'requestFeature');
      return getToolResult(getRequestFeatureView(response));
    }
  );
  server.registerTool(
    'awaitTest',
    {
      description: 'Blocks and waits for completion (or failure or 5-minute timeout) of a requested job. Call this tool if you requested a new test or retest with immediate review and you want to block the workflow until the test is complete. Requires a reportID from requestNewTest or requestRetest. If you choose not to wait or the wait times out, call listIssues with the reportID later to check whether the results are available.',
      inputSchema: awaitTestSchema,
      outputSchema: awaitTestOutputSchema,
      annotations: {
        title: 'Wait for a job requested with immediate review to finish',
        readOnlyHint: true,
        idempotentHint: false,
        destructiveHint: false,
        openWorldHint: false
      }
    },
    async ({reportID}) => {
      const response = await awaitTestAPI.response([reportID]);
      await recordMetric('mcpToolCalls', 'awaitTest');
      return getToolResult(getAwaitTestView(response, reportID));
    }
  );
  server.registerResource(
    'kilotest-overview',
    'docs://kilotest/overview',
    {
      title: 'Kilotest overview',
      description: `What Kilotest is and how its tools and results are organized. ${sharedContext}`,
      mimeType: 'text/plain'
    },
    async () => ({
      contents: [{uri: 'docs://kilotest/overview', mimeType: 'text/plain', text: kilotestOverview}]
    })
  );
  return server;
};
// LEGACY-CONTRACT GUIDANCE

// The ChatGPT app directory can advertise an older Kilotest tool contract than this server implements, until OpenAI rechecks the server. Calls made under that older contract are answered here with an explanatory tool error (or, for getKilotestOverview, with the overview itself), so that the calling model can switch to the current tools instead of failing on an unknown tool or an opaque input-validation error. These tools are not registered and therefore not listed by tools/list. Each entry of legacyMCPCalls has a retireAfter date, after which a test fails until the entry is removed or its date extended; remove this whole section when the last entry is removed.

const newTestGuidance = 'To test a page that has no report yet, call the requestNewTest tool with reviewImmediately set to true. That tool now identifies the page’s site: first call the listSites tool, and then give the site identifier as siteID if the site has been tested, or otherwise the site name as siteName. Give the page’s name as pageName (formerly description), along with URL and reason.';

// Tool calls made under the older contract, keyed by tool name. Each entry gives the date of the change that made such calls obsolete, the date after which its handling is to be retired, whether the call is still served (rather than answered with a tool error), and a function returning the reply text for a call that matches the older contract, or null for a call that does not (and is therefore passed through to the current tool).
export const legacyMCPCalls: Record<string, {
  changeDate: string;
  retireAfter: string;
  served: boolean;
  reply: (args: Record<string, unknown>) => string | null;
}> = {
  getKilotestOverview: {
    changeDate: '2026-11-07',
    retireAfter: '2027-02-07',
    served: true,
    reply: () => kilotestOverview
  },
  orderNewTest: {
    changeDate: '2026-11-07',
    retireAfter: '2027-02-07',
    served: false,
    reply: () => `The orderNewTest tool no longer exists. ${newTestGuidance}`
  },
  orderRetest: {
    changeDate: '2026-11-07',
    retireAfter: '2027-02-07',
    served: false,
    reply: () => 'The orderRetest tool no longer exists. To retest a page, call the requestRetest tool with the same reportID and reason, and with reviewImmediately set to true.'
  },
  listPages: {
    changeDate: '2026-11-08',
    retireAfter: '2027-02-08',
    served: false,
    reply: args => args.siteID
      ? null
      : 'The listPages tool now lists the tested pages of one site and requires a siteID. First call the listSites tool to get the identifier of the site, and then call listPages with it as siteID.'
  },
  requestNewTest: {
    changeDate: '2026-11-08',
    retireAfter: '2027-02-08',
    served: false,
    reply: args => args.pageName || args.siteID || args.siteName
      ? null
      : `The parameters of the requestNewTest tool have changed. ${newTestGuidance}`
  }
};
// Returns a JSON-RPC response to an MCP message if it is a tool call made under the older contract, or otherwise null.
const getLegacyResponse = (message: any): object | null => {
  if (
    !message
    || typeof message !== 'object'
    || Array.isArray(message)
    || message.method !== 'tools/call'
    || typeof message.params?.name !== 'string'
  ) {
    return null;
  }
  const legacyCall = Object.hasOwn(legacyMCPCalls, message.params.name)
    ? legacyMCPCalls[message.params.name]!
    : null;
  if (!legacyCall) {
    return null;
  }
  const args = message.params.arguments && typeof message.params.arguments === 'object'
    ? message.params.arguments
    : {};
  const text = legacyCall.reply(args);
  if (text === null) {
    return null;
  }
  return {jsonrpc: '2.0', id: message.id ?? null, result: {content: [{type: 'text', text}], isError: !legacyCall.served}};
};
// Returns the body of a request, parsed as JSON, or undefined if it is not valid JSON.
const getParsedBody = async (request: IncomingMessage): Promise<unknown> => {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > maxBodyBytes) {
      return undefined;
    }
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  }
  catch {
    return undefined;
  }
};

// Handles an MCP request.
export const handleMCP = async (request: IncomingMessage, response: ServerResponse): Promise<void> => {
  // If the request is not a POST request: reject it, because this stateless server has no sessions for GET-opened SSE streams or DELETE requests to act on, and leaving such streams open would leak resources.
  if (request.method !== 'POST') {
    response.writeHead(405, {allow: 'POST', 'content-type': 'application/json'});
    response.end(JSON.stringify({
      jsonrpc: '2.0',
      error: {code: -32000, message: 'Method Not Allowed: only POST requests are accepted'},
      id: null
    }));
    return;
  }
  // If the body is not declared to be JSON: reject it, as the SDK transport would if it read the body itself.
  if (!(request.headers['content-type'] ?? '').includes('application/json')) {
    response.writeHead(415, {'content-type': 'application/json'});
    response.end(JSON.stringify({
      jsonrpc: '2.0',
      error: {code: -32000, message: 'Unsupported Media Type: Content-Type must be application/json'},
      id: null
    }));
    return;
  }
  const parsedBody = await getParsedBody(request);
  // If the body is not valid JSON or is too large: reject it as a parse error.
  if (parsedBody === undefined) {
    response.writeHead(400, {'content-type': 'application/json'});
    response.end(JSON.stringify({
      jsonrpc: '2.0',
      error: {code: -32700, message: 'Parse error: the request body is not valid JSON or is too large'},
      id: null
    }));
    return;
  }
  // If the request is a tool call made under the older contract: answer it with guidance.
  const legacyResponse = getLegacyResponse(parsedBody);
  if (legacyResponse) {
    await recordMetric('mcpToolCalls', `legacy:${(parsedBody as any).params.name}`);
    response.writeHead(200, {'content-type': 'application/json'});
    response.end(JSON.stringify(legacyResponse));
    return;
  }
  const transport = new StreamableHTTPServerTransport({sessionIdGenerator: undefined});
  const server = createMCPServer();
  await server.connect(transport);
  await transport.handleRequest(request, response, parsedBody);
};
