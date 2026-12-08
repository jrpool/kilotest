/*
  mcpViews.test.ts
  Tests for mcpViews.ts. Views are pure functions of REST responses, so most tests convert responses obtained from the REST responders on the fixture corpus, and edge cases are produced by altering copies of such responses.
*/

// IMPORTS

import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import * as listIssuesAPI from './api/listIssues.ts';
import {listIssuesOutputSchema} from './mcpSchemas.ts';
import {
  getListIssuesView,
  getMissingReportMessage,
  getNextStepsText,
  getTable
} from './mcpViews.ts';
import type {ListIssuesContent} from './mcpViews.ts';

// SETUP AND TEARDOWN

const savedDBDir = process.env.DB_DIR;
before(async () => {
  process.env.DB_DIR = (await import('./test/dbFixture.ts')).fixtureDBDir;
});
after(() => {
  if (savedDBDir !== undefined) {
    process.env.DB_DIR = savedDBDir;
  }
  else {
    delete process.env.DB_DIR;
  }
});

// FUNCTIONS

// Returns the structured content and text of a view that is expected not to be an error.
const getContent = <T>(view: {structured: T; text: string} | {error: string}): {structured: T; text: string} => {
  assert.ok(!('error' in view), 'the view is an error');
  return view;
};

// TESTS: TEXT RENDERING

test('getTable renders a Markdown table, keeping each row on one line and its columns intact', () => {
  const table = getTable(['a', 'b'], [['x | y', 'line 1\n  line 2'], [3, null]]);
  assert.equal(table, [
    '| a | b |',
    '|---|---|',
    '| x \\| y | line 1 line 2 |',
    '| 3 |  |'
  ].join('\n'));
});

test('getNextStepsText lists each suggested call with its known and needed arguments', () => {
  const text = getNextStepsText([
    {tool: 'listViolators', arguments: {reportID: 'r1'}, needs: ['issueID'], purpose: 'list violators'},
    {tool: 'getReport', arguments: {reportID: 'r1'}, needs: [], purpose: 'get the report'}
  ]);
  assert.equal(text, [
    '- listViolators with reportID "r1", issueID (yours to supply): list violators',
    '- getReport with reportID "r1": get the report'
  ].join('\n'));
});

// TESTS: listIssues

test('getListIssuesView gives structured content conforming to the output schema, without extra keys', async () => {
  const view = getContent(getListIssuesView(await listIssuesAPI.response(['260202T0000-new']), '260202T0000-new'));
  assert.deepEqual(listIssuesOutputSchema.parse(view.structured), view.structured);
});

test('getListIssuesView names identifiers after the parameters they feed', async () => {
  const {structured} = getContent(getListIssuesView(await listIssuesAPI.response(['260101T0000-mix']), '260101T0000-mix'));
  assert.equal(structured.report.reportID, '260101T0000-mix');
  assert.match(structured.report.page.pageID, /^p-/);
  assert.equal(structured.report.page.sites[0]?.siteID, 's-fixtur');
  assert.deepEqual(structured.issues.map(issue => issue.issueID), ['linkNoText', 'allCaps']);
  assert.ok(structured.history.every(entry => entry.reportID));
});

test('getListIssuesView suggests a retest of the latest report', async () => {
  const {structured, text} = getContent(getListIssuesView(await listIssuesAPI.response(['260202T0000-new']), '260202T0000-new'));
  assert.equal(structured.report.isLatest, true);
  assert.equal(structured.report.latestReportID, '260202T0000-new');
  assert.deepEqual(structured.next.map(step => step.tool), ['listViolators', 'requestRetest', 'getReport']);
  assert.match(text, /the latest of \d+ reports about the page/);
});

test('getListIssuesView points from a superseded report to the latest one', async () => {
  const {structured, text} = getContent(getListIssuesView(await listIssuesAPI.response(['260101T0000-mix']), '260101T0000-mix'));
  assert.equal(structured.report.isLatest, false);
  const latestReportID = structured.report.latestReportID;
  assert.notEqual(latestReportID, '260101T0000-mix');
  assert.deepEqual(structured.next[1], {
    tool: 'listIssues',
    arguments: {reportID: latestReportID},
    needs: [],
    purpose: 'get the latest report about the page'
  });
  assert.ok(text.includes(`the latest report about the page is ${latestReportID}`));
});

test('getListIssuesView renders the facts, the issues, the history, and the next steps as text', async () => {
  const {structured, text} = getContent(getListIssuesView(await listIssuesAPI.response(['260101T0000-mix']), '260101T0000-mix'));
  assert.ok(text.startsWith('# Report 260101T0000-mix\n'));
  assert.ok(text.includes(`Page: ${structured.report.page.name} (pageID ${structured.report.page.pageID})`));
  assert.ok(text.includes('Site: Fixture Site (siteID s-fixtur)'));
  assert.ok(text.includes('| linkNoText | highest |'));
  assert.ok(text.includes('## All reports about the page, oldest first'));
  assert.ok(text.includes('- listViolators with reportID "260101T0000-mix", issueID (yours to supply)'));
  assert.ok(text.indexOf('linkNoText') < text.indexOf('allCaps'), 'issues are not in priority order');
});

test('getListIssuesView reports rule engines that could not test the page, with their reasons', async () => {
  const {structured, text} = getContent(getListIssuesView(await listIssuesAPI.response(['260101T0006-prv']), '260101T0006-prv'));
  assert.ok(structured.ruleEngines.failed.length > 0);
  const [failure] = structured.ruleEngines.failed;
  assert.ok(text.includes(`Rule engines that could not test the page: ${failure?.name}`));
});

test('getListIssuesView renders unusual values in the text', async () => {
  const response = structuredClone(await listIssuesAPI.response(['260101T0000-mix']));
  const content = response['response content'] as any;
  content['basics about the report']['days since the report was completed'] = null;
  content['how to get the full report in JSON'] = null;
  content['details about the report']['test results']['rule engines that could not test the page'] = [
    {name: null, 'reason for failure': {code: 7}}
  ];
  content['details about the report']['test results']['names of rule engines that reported rule violations'] = [];
  content['details about the report']['test results']['rule engines that tried to test the page'][0].name = null;
  const {structured, text} = getContent(getListIssuesView(response, '260101T0000-mix'));
  assert.equal(structured.report.fullReportBytes, null);
  assert.ok(text.includes('(? days ago)'));
  assert.ok(text.includes('Full JSON report: unknown'));
  assert.ok(text.includes('Rule engines that could not test the page: unknown ({"code":7})'));
  assert.ok(text.includes('Rule engines that reported violations: none'));
});

test('getListIssuesView gives the report itself as the latest when the history is empty', async () => {
  const response = structuredClone(await listIssuesAPI.response(['260202T0000-new']));
  response['response content']['history of reports about the page'] = [];
  const {structured}: {structured: ListIssuesContent} = getContent(getListIssuesView(response, '260202T0000-new'));
  assert.equal(structured.report.latestReportID, '260202T0000-new');
});

test('getListIssuesView reports a missing report as an error naming the tools that give report identifiers', async () => {
  const view = getListIssuesView(await listIssuesAPI.response(['990101T0000-xxx']), '990101T0000-xxx');
  assert.deepEqual(view, {error: getMissingReportMessage('990101T0000-xxx')});
  assert.match(getMissingReportMessage('990101T0000-xxx'), /^Report 990101T0000-xxx is missing.*listPages.*listIssues/);
});

test('getListIssuesView reports an error if a usable report lacks details', async () => {
  const response = structuredClone(await listIssuesAPI.response(['260202T0000-new']));
  response['response content']['details about the report'] = null;
  assert.ok('error' in getListIssuesView(response, '260202T0000-new'));
});
