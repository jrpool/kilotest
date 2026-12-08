/*
  measure-mcp.ts
  Measures how large the results of the Kilotest MCP tools are, as seen by an MCP client, so that changes to the MCP interface can be judged by their effect on what a model must read (see GitHub issue #259).

  The script runs the MCP server in process, connects a client to it, and calls the read tools for every tested page in the data directory: listSites once; listPages for each site; listIssues and getReport for the latest report about each page; listViolators for every issue in that report; and listDiagnoses for the first violator of every issue. The identifiers it needs are taken from the REST responders rather than from the MCP results, because the REST responses keep a stable shape while the MCP results are being redesigned.

  For each tool it reports the number of calls and the median and maximum sizes, in bytes, of the text content and of the structured content of the results, with a token estimate (bytes ÷ 4, a common rough approximation for English and JSON).

  Usage:
    node scripts/measure-mcp.ts [--out file.json] [--compare baseline.json]

  Environment variables are read from .env, as by index.ts; THIS_KILOTEST_HOST must be set, because every result contains URLs. The data directory is DB_DIR if set, or else db. With --out, the measurements are also saved as JSON. With --compare, the maximum sizes are compared with those in a file previously saved with --out.
*/

// IMPORTS

import fs from 'node:fs';
import dotenv from 'dotenv';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {InMemoryTransport} from '@modelcontextprotocol/sdk/inMemory.js';
import {createMCPServer} from '../mcp.ts';
import {getRegistry} from '../registry.ts';
import {getLatestReportIDs} from '../api/util.ts';
import * as listIssuesAPI from '../api/listIssues.ts';
import * as listViolatorsAPI from '../api/listViolators.ts';

// TYPES

// The sizes, in bytes, of the text content and the structured content of one tool result.
type ResultSize = {text: number; structured: number; isError: boolean};
// Summary statistics about the results of one tool.
type ToolSummary = {
  calls: number;
  errors: number;
  medianText: number;
  maxText: number;
  medianStructured: number;
  maxStructured: number;
};

// CONSTANTS

// Returns the value of a command-line option, or undefined if the option is absent.
const getOption = (name: string): string | undefined => {
  const index = process.argv.indexOf(name);
  return index > -1 ? process.argv[index + 1] : undefined;
};
const outPath = getOption('--out');
const comparePath = getOption('--compare');
// Sizes of the results of each tool, by tool name.
const sizes: Record<string, ResultSize[]> = {};

// FUNCTIONS

// Returns the median of a nonempty array of numbers.
const getMedian = (values: number[]): number => {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle]! : Math.round((sorted[middle - 1]! + sorted[middle]!) / 2);
};
// Returns an estimated count of tokens in a number of bytes.
const getTokenEstimate = (bytes: number): number => Math.round(bytes / 4);
// Calls a tool and records the sizes of its result.
const measure = async (client: Client, name: string, args: Record<string, unknown>): Promise<void> => {
  const result = await client.callTool({name, arguments: args});
  const content = (result.content ?? []) as {type: string; text?: string}[];
  const text = content
  .filter(item => item.type === 'text')
  .reduce((total, item) => total + Buffer.byteLength(item.text ?? ''), 0);
  const structured = result.structuredContent
    ? Buffer.byteLength(JSON.stringify(result.structuredContent))
    : 0;
  (sizes[name] ??= []).push({text, structured, isError: result.isError === true});
};
// Returns summary statistics about the recorded results of every tool.
const getSummaries = (): Record<string, ToolSummary> => Object.fromEntries(
  Object.entries(sizes).map(([name, results]) => [name, {
    calls: results.length,
    errors: results.filter(result => result.isError).length,
    medianText: getMedian(results.map(result => result.text)),
    maxText: Math.max(...results.map(result => result.text)),
    medianStructured: getMedian(results.map(result => result.structured)),
    maxStructured: Math.max(...results.map(result => result.structured))
  }])
);
// Returns a number of bytes formatted with its token estimate.
const formatSize = (bytes: number): string => `${bytes} (≈${getTokenEstimate(bytes)} tok)`;

// OPERATION

dotenv.config({quiet: true});
const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
await createMCPServer().connect(serverTransport);
const client = new Client({name: 'measure-mcp', version: '1.0.0'});
await client.connect(clientTransport);
const registry = await getRegistry();
const latestReportIDs = await getLatestReportIDs();
await measure(client, 'listSites', {});
for (const siteID of Object.keys(registry.sites)) {
  await measure(client, 'listPages', {siteID});
}
for (const reportID of latestReportIDs.values()) {
  await measure(client, 'listIssues', {reportID});
  await measure(client, 'getReport', {reportID});
  const issuesBody = await listIssuesAPI.response([reportID]);
  const issues = issuesBody['response content']['basics about all issues reported in the report'] ?? [];
  for (const {identifier: issueID} of issues) {
    await measure(client, 'listViolators', {issueID, reportID});
    const violatorsBody = await listViolatorsAPI.response([issueID, reportID]);
    const violators = violatorsBody['response content']['basics about all elements exhibiting the issue'] ?? [];
    const firstViolator = violators[0];
    if (firstViolator) {
      await measure(client, 'listDiagnoses', {issueID, reportID, catalogIndex: String(firstViolator.identifier)});
    }
  }
}
await client.close();
const summaries = getSummaries();
console.log(`Measured ${latestReportIDs.size} latest reports in ${Object.keys(registry.sites).length} sites.\n`);
console.log('tool | calls | errors | median text | max text | median structured | max structured');
for (const [name, summary] of Object.entries(summaries)) {
  console.log([
    name,
    summary.calls,
    summary.errors,
    formatSize(summary.medianText),
    formatSize(summary.maxText),
    formatSize(summary.medianStructured),
    formatSize(summary.maxStructured)
  ].join(' | '));
}
if (comparePath) {
  const baseline = JSON.parse(fs.readFileSync(comparePath, 'utf8')) as Record<string, ToolSummary>;
  console.log(`\nChange in maximum sizes since ${comparePath}:\n`);
  console.log('tool | max text: before → after | max structured: before → after');
  for (const [name, summary] of Object.entries(summaries)) {
    const before = baseline[name];
    if (before) {
      console.log(`${name} | ${before.maxText} → ${summary.maxText} | ${before.maxStructured} → ${summary.maxStructured}`);
    }
  }
}
if (outPath) {
  fs.writeFileSync(outPath, `${JSON.stringify(summaries, null, 2)}\n`);
  console.log(`\nSaved the measurements in ${outPath}.`);
}
