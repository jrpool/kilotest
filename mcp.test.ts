/*
  mcp.test.ts
  Tests for mcp.js, covering tool registration and handler behavior.
*/

// IMPORTS

import {test, after} from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {mcpPath, createMCPServer, handleMCP} from './mcp.ts';
import {metricsPath} from './util.ts';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {InMemoryTransport} from '@modelcontextprotocol/sdk/inMemory.js';

// CONSTANTS

// Set DB_DIR to the fixture database for all tests.
process.env.DB_DIR = (await import('./test/dbFixture.ts')).fixtureDBDir;
// Store feature requests and disagreements in a temporary directory, so that the tests neither write into the real data directory nor depend on what earlier runs stored there (an identical request is refused as a duplicate).
const requestsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kilotest-mcp-requests-'));
process.env.FEATURE_REQUESTS_PATH = path.join(requestsDir, 'featureRequests.json');
process.env.DISAGREEMENTS_PATH = path.join(requestsDir, 'disagreements.json');
after(() => {
  fs.rmSync(requestsDir, {recursive: true, force: true});
});

// FUNCTIONS

// Returns the current count for an MCP tool in the metrics file, or 0 if the file or the
// tool's entry is absent (the file does not exist until the first metric is recorded).
const getToolCallCount = (toolName: string): number => {
  if (!fs.existsSync(metricsPath())) {
    return 0;
  }
  const metrics = JSON.parse(fs.readFileSync(metricsPath(), 'utf8'));
  return metrics.mcpToolCalls[toolName] ?? 0;
};

// TESTS

test('mcpPath is /mcp', () => {
  assert.equal(mcpPath, '/mcp');
});

test('createMCPServer registers all 12 tools', () => {
  const server = createMCPServer();
  const toolNames = Object.keys((server as any)._registeredTools);
  assert.equal(toolNames.length, 12);
  assert.deepEqual(toolNames, [
    'getOverview',
    'listSites',
    'listPages',
    'listIssues',
    'listViolators',
    'listDiagnoses',
    'questionDiagnosis',
    'getReport',
    'requestNewTest',
    'requestRetest',
    'requestFeature',
    'awaitTest'
  ]);
});

test('each tool has a description and a handler function', () => {
  const server = createMCPServer();
  const tools = (server as any)._registeredTools;
  for (const [name, tool] of Object.entries(tools) as [string, any][]) {
    assert.ok(tool.description, `${name} has a description`);
    assert.equal(typeof tool.handler, 'function', `${name} has a handler function`);
  }
  // Only getOverview carries a one-line domain summary in its own description; the
  // other tools rely on the server instructions for that context, so their descriptions stay
  // focused on what each tool does, when to use it, and what it returns.
  assert.ok(tools.getOverview.description.includes('front-end quality'));
});

test('getOverview handler returns overview text and records a metric', async () => {
  const server = createMCPServer();
  const countBefore = getToolCallCount('getOverview');
  const result = await (server as any)._registeredTools.getOverview.handler({});
  assert.ok(result.content);
  assert.equal(result.content[0].type, 'text');
  assert.ok(result.content[0].text.includes('front-end quality'));
  assert.equal(getToolCallCount('getOverview'), countBefore + 1);
});

test('client receives instructions, server description, and the overview resource', async () => {
  const server = createMCPServer();
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  const client = new Client({name: 'test-client', version: '1.0.0'});
  await client.connect(clientTransport);
  assert.ok(client.getInstructions()?.includes('front-end quality'));
  assert.ok(client.getServerVersion()?.description?.includes('front-end quality'));
  const resources = await client.listResources();
  assert.deepEqual(resources.resources.map((r: any) => r.uri), ['docs://kilotest/overview']);
  const read = await client.readResource({uri: 'docs://kilotest/overview'});
  assert.equal(read.contents[0]?.mimeType, 'text/plain');
  assert.ok((read.contents[0] as any).text.includes('front-end quality'));
  await client.close();
  await server.close();
});

test('listSites handler returns content and structuredContent', async () => {
  const server = createMCPServer();
  const countBefore = getToolCallCount('listSites');
  const result = await (server as any)._registeredTools.listSites.handler({});
  assert.ok(result.content[0].text.startsWith('# Tested sites: '));
  assert.equal(result.structuredContent.sites[0].siteID, 's-fixtur');
  assert.equal(getToolCallCount('listSites'), countBefore + 1);
});

test('listSites handler lists only the sites matching a query', async () => {
  const server = createMCPServer();
  const byHost = await (server as any)._registeredTools.listSites.handler({query: 'https://www.example.com/x'});
  assert.deepEqual(byHost.structuredContent.sites.map((site: any) => site.siteID), ['s-fixtur']);
  const none = await (server as any)._registeredTools.listSites.handler({query: 'Unknown Org'});
  assert.deepEqual(none.structuredContent.sites, []);
});

test('listIssues handler lists only the issues with at least a minimum priority', async () => {
  const server = createMCPServer();
  const result = await (server as any)._registeredTools.listIssues.handler({reportID: '260101T0000-mix', minPriority: 'highest'});
  assert.deepEqual(result.structuredContent.issues.map((issue: any) => issue.issueID), ['linkNoText']);
});

test('listPages handler returns content and structuredContent', async () => {
  const server = createMCPServer();
  const countBefore = getToolCallCount('listPages');
  const result = await (server as any)._registeredTools.listPages.handler({siteID: 's-fixtur'});
  assert.equal(result.structuredContent.site.name, 'Fixture Site');
  assert.ok(result.content[0].text.startsWith('# Tested pages of site Fixture Site'));
  assert.equal(getToolCallCount('listPages'), countBefore + 1);
});

test('listIssues handler returns content and structuredContent for a valid report', async () => {
  const server = createMCPServer();
  const countBefore = getToolCallCount('listIssues');
  const result = await (server as any)._registeredTools.listIssues.handler({
    reportID: '260101T0000-mix'
  });
  assert.equal(result.content[0].type, 'text');
  assert.ok(result.content[0].text.startsWith('# Report 260101T0000-mix'));
  assert.equal(result.structuredContent.report.reportID, '260101T0000-mix');
  assert.equal(result.isError, undefined);
  assert.equal(getToolCallCount('listIssues'), countBefore + 1);
});

test('listViolators handler returns content and structuredContent for a valid issue', async () => {
  const server = createMCPServer();
  const countBefore = getToolCallCount('listViolators');
  const result = await (server as any)._registeredTools.listViolators.handler({
    issueID: 'linkNoText',
    reportID: '260101T0000-mix'
  });
  assert.ok(result.content[0].text.startsWith('# Elements exhibiting issue linkNoText in report 260101T0000-mix'));
  assert.equal(result.structuredContent.violators[0].catalogIndex, '0');
  assert.equal(getToolCallCount('listViolators'), countBefore + 1);
});

test('listDiagnoses handler returns content and structuredContent for a valid diagnosis', async () => {
  const server = createMCPServer();
  const countBefore = getToolCallCount('listDiagnoses');
  const result = await (server as any)._registeredTools.listDiagnoses.handler({
    catalogIndex: '0',
    issueID: 'linkNoText',
    reportID: '260101T0000-mix'
  });
  assert.ok(result.content[0].text.startsWith('# Diagnoses of how element 0 exhibited issue linkNoText'));
  assert.equal(result.structuredContent.element.catalogIndex, '0');
  assert.equal(getToolCallCount('listDiagnoses'), countBefore + 1);
});

test('getReport handler returns the size of a report and a link to it, not the report itself', async () => {
  const server = createMCPServer();
  const countBefore = getToolCallCount('getReport');
  const result = await (server as any)._registeredTools.getReport.handler({
    reportID: '260101T0000-mix'
  });
  const reportSize = fs.statSync(path.join(process.env.DB_DIR!, 'reports', '260101T0000-mix.json')).size;
  assert.ok(result.content[0].text.startsWith('# Full report 260101T0000-mix'));
  assert.equal(result.structuredContent.sizeBytes, reportSize);
  assert.equal(result.structuredContent.URL, 'https://kilotest.example.com/fullReport.json/260101T0000-mix');
  assert.deepEqual(result.content[1], {
    type: 'resource_link',
    uri: 'https://kilotest.example.com/fullReport.json/260101T0000-mix',
    name: '260101T0000-mix.json',
    mimeType: 'application/json',
    size: reportSize,
    description: 'Full JSON report 260101T0000-mix'
  });
  assert.equal(getToolCallCount('getReport'), countBefore + 1);
});

test('getReport handler returns an error for a nonexistent report', async () => {
  const server = createMCPServer();
  const result = await (server as any)._registeredTools.getReport.handler({
    reportID: '990101T0000-xxx'
  });
  assert.equal(result.isError, true);
  assert.match(result.content[0].text, /^Report 990101T0000-xxx is missing/);
});

test('requestNewTest handler returns content and structuredContent', async () => {
  const server = createMCPServer();
  const countBefore = getToolCallCount('requestNewTest');
  const result = await (server as any)._registeredTools.requestNewTest.handler({
    siteName: 'MCP Test Org',
    pageName: 'home',
    URL: 'https://example.com/test',
    reason: 'Because accessibility matters',
    reviewImmediately: false
  });
  assert.ok(result.content);
  assert.equal(result.content[0].type, 'text');
  assert.ok(result.structuredContent);
  assert.equal(getToolCallCount('requestNewTest'), countBefore + 1);
});

test('requestNewTest handler accepts a siteID', async () => {
  const server = createMCPServer();
  const countBefore = getToolCallCount('requestNewTest');
  const result = await (server as any)._registeredTools.requestNewTest.handler({
    siteID: 's-fixtur',
    pageName: 'MCP Page',
    URL: 'https://example.com/mcp-page',
    reason: 'Because accessibility matters',
    reviewImmediately: false
  });
  assert.ok(result.content[0].text.startsWith('# Request for a test of a new page: awaiting review by management'));
  assert.equal(result.structuredContent.outcome, 'pending');
  assert.equal(result.structuredContent.page.siteID, 's-fixtur');
  assert.deepEqual(result.structuredContent.next[0], {
    tool: 'listPages',
    arguments: {siteID: 's-fixtur'},
    needs: [],
    purpose: 'learn later (typically after 1 hour to 1 day) whether the page has been tested'
  });
  assert.equal(getToolCallCount('requestNewTest'), countBefore + 1);
});

test('requestRetest handler returns content and structuredContent for a valid report', async () => {
  const server = createMCPServer();
  const countBefore = getToolCallCount('requestRetest');
  const result = await (server as any)._registeredTools.requestRetest.handler({
    reportID: '260101T0000-mix',
    reason: 'Because the report is obsolete',
    reviewImmediately: false
  });
  assert.ok(result.content);
  assert.equal(result.content[0].type, 'text');
  assert.ok(result.structuredContent);
  assert.equal(getToolCallCount('requestRetest'), countBefore + 1);
});

test('requestFeature handler returns content and structuredContent', async () => {
  const server = createMCPServer();
  const countBefore = getToolCallCount('requestFeature');
  const result = await (server as any)._registeredTools.requestFeature.handler({
    feature: 'A new feature idea worth considering'
  });
  assert.ok(result.content[0].text.startsWith('# Feature request'));
  assert.equal(result.structuredContent.message, 'received and logged; manager notified');
  assert.equal(getToolCallCount('requestFeature'), countBefore + 1);
});

test('questionDiagnosis handler returns content and structuredContent', async () => {
  const server = createMCPServer();
  const countBefore = getToolCallCount('questionDiagnosis');
  const result = await (server as any)._registeredTools.questionDiagnosis.handler({
    issueID: 'linkNoText',
    reportID: '260101T0000-mix',
    catalogIndex: '0',
    engineID: 'axe',
    ruleID: 'r11',
    reason: 'The element does have an accessible name'
  });
  assert.ok(result.content[0].text.startsWith('# Questioned diagnosis'));
  assert.deepEqual(result.structuredContent.diagnosis, {
    reportID: '260101T0000-mix',
    issueID: 'linkNoText',
    catalogIndex: '0',
    engineID: 'axe',
    ruleID: 'r11'
  });
  assert.equal(getToolCallCount('questionDiagnosis'), countBefore + 1);
});

test('requestNewTest handler with reviewImmediately enqueues a job and returns its reportID', async () => {
  const {jobsPath} = await import('./util.ts');
  const server = createMCPServer();
  const countBefore = getToolCallCount('requestNewTest');
  const logged: string[] = [];
  const originalLog = console.log;
  console.log = (...args) => logged.push(args.join(' '));
  let result;
  try {
    result = await (server as any)._registeredTools.requestNewTest.handler({
      siteName: 'MCP Ordered Org',
      pageName: 'home',
      URL: 'https://example.com/mcp-ordered',
      reason: 'Because accessibility matters here',
      reviewImmediately: true
    });
  }
  finally {
    console.log = originalLog;
  }
  // The manager alert names the MCP server as the interface.
  assert.ok(logged.some(line => line.startsWith('WARNING (Kilotest: MCP request for a new test approved immediately)')));
  assert.ok(result.content);
  assert.equal(result.content[0].type, 'text');
  assert.ok(result.structuredContent);
  assert.equal(getToolCallCount('requestNewTest'), countBefore + 1);
  assert.equal(result.structuredContent.outcome, 'testing');
  const reportIdentifier = result.structuredContent.reportID;
  assert.ok(reportIdentifier);
  assert.deepEqual(result.structuredContent.next.map((step: any) => step.tool), ['awaitTest', 'listIssues']);
  const queuedPath = `${jobsPath()}/queue/${reportIdentifier}.json`;
  fs.unlinkSync(queuedPath);
});

test('requestRetest handler with reviewImmediately enqueues a job and returns its reportID', async () => {
  const {jobsPath} = await import('./util.ts');
  const server = createMCPServer();
  const countBefore = getToolCallCount('requestRetest');
  // 260202T0000-new is the latest report of "Mixed Outcomes" (260101T0000-mix is an
  // earlier, superseded report of the same page), so the immediate review accepts it.
  const result = await (server as any)._registeredTools.requestRetest.handler({
    reportID: '260202T0000-new',
    reason: 'Because the report is obsolete',
    reviewImmediately: true
  });
  assert.ok(result.content);
  assert.equal(result.content[0].type, 'text');
  assert.ok(result.structuredContent);
  assert.equal(getToolCallCount('requestRetest'), countBefore + 1);
  assert.equal(result.structuredContent.outcome, 'testing');
  const reportIdentifier = result.structuredContent.reportID;
  assert.ok(reportIdentifier);
  assert.deepEqual(result.structuredContent.next.map((step: any) => step.tool), ['awaitTest', 'listIssues']);
  const queuedPath = `${jobsPath()}/queue/${reportIdentifier}.json`;
  fs.unlinkSync(queuedPath);
});

test('awaitTest handler returns content and structuredContent for an already-completed report', async () => {
  const server = createMCPServer();
  const countBefore = getToolCallCount('awaitTest');
  const result = await (server as any)._registeredTools.awaitTest.handler({
    reportID: '260101T0000-mix'
  });
  assert.ok(result.content);
  assert.equal(result.content[0].type, 'text');
  assert.ok(result.structuredContent);
  assert.equal(result.structuredContent.outcome, 'completed');
  assert.ok(result.content[0].text.startsWith('# Wait for report 260101T0000-mix: completed'));
  assert.equal(getToolCallCount('awaitTest'), countBefore + 1);
});

test('listIssues handler returns an error for a nonexistent report', async () => {
  const server = createMCPServer();
  const result = await (server as any)._registeredTools.listIssues.handler({
    reportID: '990101T0000-xxx'
  });
  assert.equal(result.isError, true);
  assert.equal(result.structuredContent, undefined);
  assert.match(result.content[0].text, /^Report 990101T0000-xxx is missing/);
});

test('listViolators handler returns an error for an unknown issue', async () => {
  const server = createMCPServer();
  const result = await (server as any)._registeredTools.listViolators.handler({
    issueID: 'nonexistentIssue',
    reportID: '260101T0000-mix'
  });
  assert.equal(result.isError, true);
  assert.match(result.content[0].text, /^Issue nonexistentIssue is unknown/);
});

// INTEGRATION TESTS FOR handleMCP

// Helper: sends a single MCP JSON-RPC request to a local server and returns the parsed SSE response.
const sendMCPRequest = (port: number, method: string, params: any, id: any): Promise<any> => new Promise((resolve, reject) => {
  const body = JSON.stringify({jsonrpc: '2.0', method, params, id});
  const req = http.request({
    port,
    method: 'POST',
    path: '/mcp',
    headers: {
      'content-type': 'application/json',
      'accept': 'application/json, text/event-stream',
      'content-length': Buffer.byteLength(body)
    }
  }, res => {
    let data = '';
    res.on('data', chunk => {
      data += chunk;
    });
    res.on('end', () => {
      resolve({statusCode: res.statusCode, headers: res.headers, body: data});
    });
  });
  req.on('error', reject);
  req.write(body);
  req.end();
});

// Helper: parses the JSON-RPC result from an SSE response body.
const parseSSEResult = (body: string) => {
  const jsonLine = body.split('\n').find(line => line.startsWith('data: '));
  if (!jsonLine) {
    throw new Error('No data line in SSE response');
  }
  return JSON.parse(jsonLine.slice(6));
};

// Helper: starts a local HTTP server with handleMCP and returns it.
const startMCPServer = (): Promise<any> => new Promise(resolve => {
  const server = http.createServer((req, res) => handleMCP(req, res));
  server.listen(0, () => resolve(server));
});

// Helper: closes a server with a timeout fallback.
const closeMCPServer = (server: any) => new Promise<void>(resolve => {
  if (!server) {
    resolve();
    return;
  }
  server.closeAllConnections?.();
  const timer = setTimeout(() => {
    server.closeAllConnections?.();
    resolve();
  }, 1000);
  server.close(() => {
    clearTimeout(timer);
    resolve();
  });
});

test('handleMCP responds to initialize with server info', async () => {
  const server = await startMCPServer();
  try {
    const port = server.address().port;
    const res = await sendMCPRequest(port, 'initialize', {
      protocolVersion: '2025-06-18',
      capabilities: {},
      clientInfo: {name: 'test', version: '1.0'}
    }, 1);
    assert.equal(res.statusCode, 200);
    const result = parseSSEResult(res.body);
    assert.equal(result.result.serverInfo.name, 'Kilotest');
    assert.ok(result.result.serverInfo.description.includes('front-end quality'));
    assert.ok(result.result.instructions.includes('front-end quality'));
    assert.equal(result.result.protocolVersion, '2025-06-18');
  }
  finally {
    await closeMCPServer(server);
  }
});

test('handleMCP lists all 12 tools via tools/list', async () => {
  const server = await startMCPServer();
  try {
    const port = server.address().port;
    const res = await sendMCPRequest(port, 'tools/list', {}, 2);
    assert.equal(res.statusCode, 200);
    const result = parseSSEResult(res.body);
    const toolNames = result.result.tools.map((t: any) => t.name);
    assert.equal(toolNames.length, 12);
    assert.deepEqual(toolNames, [
      'getOverview',
      'listSites',
      'listPages',
      'listIssues',
      'listViolators',
      'listDiagnoses',
      'questionDiagnosis',
      'getReport',
      'requestNewTest',
        'requestRetest',
      'requestFeature',
      'awaitTest'
    ]);
  }
  finally {
    await closeMCPServer(server);
  }
});

test('handleMCP executes listPages tool via tools/call', async () => {
  const server = await startMCPServer();
  try {
    const port = server.address().port;
    const res = await sendMCPRequest(port, 'tools/call', {
      name: 'listPages',
      arguments: {siteID: 's-fixtur'}
    }, 3);
    assert.equal(res.statusCode, 200);
    const result = parseSSEResult(res.body);
    assert.ok(result.result.content);
    assert.equal(result.result.content[0].type, 'text');
  }
  finally {
    await closeMCPServer(server);
  }
});

test('handleMCP rejects a GET request with a 405 JSON-RPC error', async () => {
  const server = await startMCPServer();
  try {
    const port = server.address().port;
    const res = await new Promise<any>((resolve, reject) => {
      const req = http.request({
        port,
        method: 'GET',
        path: '/mcp',
        headers: {accept: 'application/json, text/event-stream'}
      }, response => {
        let data = '';
        response.on('data', chunk => {
          data += chunk;
        });
        response.on('end', () => resolve({statusCode: response.statusCode, body: data}));
      });
      req.on('error', reject);
      req.end();
    });
    assert.equal(res.statusCode, 405);
    const message = JSON.parse(res.body);
    assert.equal(message.error.code, -32000);
  }
  finally {
    await closeMCPServer(server);
  }
});

// LEGACY-CONTRACT GUIDANCE TESTS

// Helper: sends a tools/call request and returns its parsed JSON-RPC response, whether JSON or SSE.
const callTool = async (port: number, name: string, args: any) => {
  const res = await sendMCPRequest(port, 'tools/call', {name, arguments: args}, 9);
  assert.equal(res.statusCode, 200);
  return res.headers['content-type'].startsWith('application/json') ? JSON.parse(res.body) : parseSSEResult(res.body);
};

test('handleMCP answers legacy tool calls with guidance', async () => {
  const server = await startMCPServer();
  try {
    const port = server.address().port;
    const orderNew = await callTool(port, 'orderNewTest', {description: 'x', URL: 'https://example.com', reason: 'r'});
    assert.equal(orderNew.id, 9);
    assert.equal(orderNew.result.isError, true);
    assert.ok(orderNew.result.content[0].text.includes('requestNewTest'));
    assert.ok(orderNew.result.content[0].text.includes('listSites'));
    const orderRetest = await callTool(port, 'orderRetest', {reportID: '260101T0000-mix', reason: 'r'});
    assert.equal(orderRetest.result.isError, true);
    assert.ok(orderRetest.result.content[0].text.includes('requestRetest'));
    const overview = await callTool(port, 'getKilotestOverview', {});
    assert.equal(overview.result.isError, false);
    assert.ok(overview.result.content[0].text.includes('listSites'));
    const listPages = await callTool(port, 'listPages', {});
    assert.equal(listPages.result.isError, true);
    assert.ok(listPages.result.content[0].text.includes('siteID'));
    const requestNew = await callTool(port, 'requestNewTest', {description: 'x', URL: 'https://example.com', reason: 'r'});
    assert.equal(requestNew.result.isError, true);
    assert.ok(requestNew.result.content[0].text.includes('pageName'));
    assert.ok(getToolCallCount('legacy:orderNewTest') >= 1);
  }
  finally {
    await closeMCPServer(server);
  }
});

test('handleMCP passes current-contract calls through and still lists 12 tools', async () => {
  const server = await startMCPServer();
  try {
    const port = server.address().port;
    const sites = await callTool(port, 'listSites', {});
    assert.ok(!sites.result.isError);
    const list = parseSSEResult((await sendMCPRequest(port, 'tools/list', {}, 3)).body);
    assert.equal(list.result.tools.length, 12);
  }
  finally {
    await closeMCPServer(server);
  }
});

test('handleMCP rejects a malformed body with a parse error', async () => {
  const server = await startMCPServer();
  try {
    const port = server.address().port;
    const res = await new Promise<any>((resolve, reject) => {
      const req = http.request({port, method: 'POST', path: '/mcp', headers: {'content-type': 'application/json', accept: 'application/json, text/event-stream'}}, r => {
        let data = '';
        r.on('data', c => {
          data += c;
        });
        r.on('end', () => resolve({statusCode: r.statusCode, body: data}));
      });
      req.on('error', reject);
      req.end('{not json');
    });
    assert.equal(res.statusCode, 400);
    assert.equal(JSON.parse(res.body).error.code, -32700);
  }
  finally {
    await closeMCPServer(server);
  }
});

test('no legacyMCPCalls entry is past its retireAfter date', async () => {
  const {legacyMCPCalls} = await import('./mcp.ts');
  const today = new Date().toISOString().slice(0, 10);
  const expired = Object.keys(legacyMCPCalls).filter(name => legacyMCPCalls[name]!.retireAfter < today);
  assert.deepEqual(
    expired,
    [],
    `Expired legacyMCPCalls entries in mcp.ts: ${expired.join(', ')}. Remove each expired entry and its assertions in mcp.test.ts (and, once none remain, the whole legacy-contract section), or extend its retireAfter date if retirement must be postponed.`
  );
});

test('handleMCP handles the edge cases of legacy and content-type checking', async () => {
  const server = await startMCPServer();
  try {
    const port = server.address().port;
    // A requestNewTest call with a current-contract parameter is passed through, not answered with legacy guidance.
    const current = await callTool(port, 'requestNewTest', {pageName: 'home'});
    assert.ok(!JSON.stringify(current).includes('have changed'));
    // A legacy call without arguments is still answered with guidance.
    const noArgs = await sendMCPRequest(port, 'tools/call', {name: 'orderRetest'}, 9);
    assert.ok(JSON.parse(noArgs.body).result.content[0].text.includes('requestRetest'));
    // A legacy call without an id is answered with a null id.
    const noID = await sendMCPRequest(port, 'tools/call', {name: 'orderRetest', arguments: {}}, undefined);
    assert.equal(JSON.parse(noID.body).id, null);
    // A POST without a content-type header is rejected with 415.
    const noType = await new Promise<any>((resolve, reject) => {
      const req = http.request({port, method: 'POST', path: '/mcp', headers: {accept: 'application/json, text/event-stream'}}, r => {
        let data = '';
        r.on('data', c => {
          data += c;
        });
        r.on('end', () => resolve({statusCode: r.statusCode, body: data}));
      });
      req.on('error', reject);
      req.end('{}');
    });
    assert.equal(noType.statusCode, 415);
    assert.equal(JSON.parse(noType.body).error.code, -32000);
  }
  finally {
    await closeMCPServer(server);
  }
});
