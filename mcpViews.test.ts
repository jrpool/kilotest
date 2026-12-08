/*
  mcpViews.test.ts
  Tests for mcpViews.ts. Views are pure functions of REST responses, so most tests convert responses obtained from the REST responders on the fixture corpus, and edge cases are produced by altering copies of such responses.
*/

// IMPORTS

import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import * as listSitesAPI from './api/listSites.ts';
import * as listPagesAPI from './api/listPages.ts';
import * as listIssuesAPI from './api/listIssues.ts';
import * as listViolatorsAPI from './api/listViolators.ts';
import * as listDiagnosesAPI from './api/listDiagnoses.ts';
import {
  listDiagnosesOutputSchema,
  listIssuesOutputSchema,
  listPagesOutputSchema,
  listSitesOutputSchema,
  listViolatorsOutputSchema
} from './mcpSchemas.ts';
import {
  getInnerText,
  getListDiagnosesView,
  getListIssuesView,
  getListPagesView,
  getListSitesView,
  getListViolatorsView,
  getMissingElementMessage,
  getMissingReportMessage,
  getMissingSiteMessage,
  getNextStepsText,
  getNonviolatorMessage,
  getTable,
  getUnknownIssueMessage,
  getUnreportedIssueMessage,
  innerTextLimit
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

test('getInnerText truncates long inner texts and passes short ones and nonstrings through', () => {
  const long = 'x'.repeat(innerTextLimit + 1);
  const truncated = getInnerText(long);
  assert.equal(truncated?.length, innerTextLimit);
  assert.ok(truncated?.endsWith('…'));
  assert.equal(getInnerText('short'), 'short');
  assert.equal(getInnerText('x'.repeat(innerTextLimit)), 'x'.repeat(innerTextLimit));
  assert.equal(getInnerText(42), null);
});

// TESTS: listSites

test('getListSitesView lists the sites with their siteIDs and conforms to the output schema', async () => {
  const {structured, text} = getContent(getListSitesView(await listSitesAPI.response()));
  assert.deepEqual(listSitesOutputSchema.parse(structured), structured);
  assert.deepEqual(structured.sites, [{siteID: 's-fixtur', name: 'Fixture Site', pageCount: 7}]);
  assert.deepEqual(structured.next.map(step => step.tool), ['listPages', 'requestNewTest']);
  assert.ok(text.includes('| s-fixtur | Fixture Site | 7 |'));
  assert.ok(text.includes('- listPages with siteID (yours to supply)'));
});

// TESTS: listPages

test('getListPagesView lists the pages of a site with their latest reportIDs and conforms to the output schema', async () => {
  const {structured, text} = getContent(getListPagesView(await listPagesAPI.response(['s-fixtur']), 's-fixtur'));
  assert.deepEqual(listPagesOutputSchema.parse(structured), structured);
  assert.deepEqual(structured.site, {siteID: 's-fixtur', name: 'Fixture Site'});
  const mixed = structured.pages.find(page => page.pageID === 'p-mixedout');
  assert.deepEqual(mixed, {pageID: 'p-mixedout', name: 'Mixed Outcomes', URL: 'https://example.com/mixed', latestReportID: '260202T0000-new'});
  assert.deepEqual(structured.next[1]?.arguments, {siteID: 's-fixtur'});
  assert.ok(text.includes('| p-mixedout | Mixed Outcomes | https://example.com/mixed | 260202T0000-new |'));
});

test('getListPagesView reports a nonexistent site as an error naming listSites', async () => {
  const view = getListPagesView(await listPagesAPI.response(['s-zzzzzz']), 's-zzzzzz');
  assert.deepEqual(view, {error: getMissingSiteMessage('s-zzzzzz')});
  assert.match(getMissingSiteMessage('s-zzzzzz'), /^Site s-zzzzzz does not exist.*listSites/);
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

// TESTS: listViolators

test('getListViolatorsView lists the elements exhibiting an issue and conforms to the output schema', async () => {
  const {structured, text} = getContent(getListViolatorsView(await listViolatorsAPI.response(['linkNoText', '260101T0000-mix']), 'linkNoText', '260101T0000-mix'));
  assert.deepEqual(listViolatorsOutputSchema.parse(structured), structured);
  assert.equal(structured.report.reportID, '260101T0000-mix');
  assert.equal(structured.report.isLatest, false);
  assert.deepEqual(structured.issue.wcag, {layer: 'success criterion', id: '2.4.4'});
  assert.deepEqual(structured.ruleEngines, ['Alfa', 'Axe']);
  assert.deepEqual(structured.violators[0], {catalogIndex: '0', tagName: 'A', innerText: 'About Us', ruleEngineCount: 2});
  assert.deepEqual(structured.next, [{
    tool: 'listDiagnoses',
    arguments: {reportID: '260101T0000-mix', issueID: 'linkNoText'},
    needs: ['catalogIndex'],
    purpose: 'list the diagnoses of how one of these elements exhibited the issue'
  }]);
  assert.ok(text.includes('Issue: linkNoText (link not named), priority highest, related to WCAG success criterion 2.4.4'));
  assert.ok(text.includes('superseded by a later report about the page'));
  assert.ok(text.includes('| 0 | A | About Us | 2 |'));
});

test('getListViolatorsView explains an issue reported without identifying elements', async () => {
  const response = structuredClone(await listViolatorsAPI.response(['linkNoText', '260202T0000-new']));
  response['response content']['basics about all elements exhibiting the issue'] = [];
  const {structured, text} = getContent(getListViolatorsView(response, 'linkNoText', '260202T0000-new'));
  assert.deepEqual(structured.violators, []);
  assert.equal(structured.report.isLatest, true);
  assert.ok(text.includes('none identified'));
  assert.ok(text.includes('the latest report about the page'));
});

test('getListViolatorsView reports a missing report, an unknown issue, and an unreported issue as errors', async () => {
  assert.deepEqual(
    getListViolatorsView(await listViolatorsAPI.response(['linkNoText', '990101T0000-xxx']), 'linkNoText', '990101T0000-xxx'),
    {error: getMissingReportMessage('990101T0000-xxx')}
  );
  assert.deepEqual(
    getListViolatorsView(await listViolatorsAPI.response(['nonexistentIssue', '260101T0000-mix']), 'nonexistentIssue', '260101T0000-mix'),
    {error: getUnknownIssueMessage('nonexistentIssue')}
  );
  assert.deepEqual(
    getListViolatorsView(await listViolatorsAPI.response(['allCaps', '260202T0000-new']), 'allCaps', '260202T0000-new'),
    {error: getUnreportedIssueMessage('allCaps', '260202T0000-new')}
  );
  assert.match(getUnknownIssueMessage('x'), /listIssues/);
  assert.match(getUnreportedIssueMessage('x', 'r'), /listIssues/);
});

test('getListViolatorsView reports an error if the REST responder could not examine the report', async () => {
  const response = structuredClone(await listViolatorsAPI.response(['linkNoText', '260101T0000-mix']));
  response['response content']['details about the issue'] = null;
  assert.deepEqual(getListViolatorsView(response, 'linkNoText', '260101T0000-mix'), {error: getMissingReportMessage('260101T0000-mix')});
});

test('getListViolatorsView normalizes facts of unexpected types', async () => {
  const response = structuredClone(await listViolatorsAPI.response(['linkNoText', '260101T0000-mix']));
  const content = response['response content'] as any;
  content['basics about all elements exhibiting the issue'][0] = {
    ...content['basics about all elements exhibiting the issue'][0],
    identifier: 5,
    'tag name': null,
    'inner text': 7
  };
  content['details about the issue']['rule engines reporting violations belonging to the issue'][0].name = null;
  content['basics about the report']['days since the report was completed'] = null;
  const {structured, text} = getContent(getListViolatorsView(response, 'linkNoText', '260101T0000-mix'));
  assert.deepEqual(structured.violators[0], {catalogIndex: '5', tagName: null, innerText: null, ruleEngineCount: 2});
  assert.equal(structured.ruleEngines[0], 'alfa');
  assert.ok(text.includes('(? days ago)'));
});

// TESTS: listDiagnoses

test('getListDiagnosesView describes the element and its diagnoses and conforms to the output schema', async () => {
  const {structured, text} = getContent(getListDiagnosesView(await listDiagnosesAPI.response(['linkNoText', '260101T0000-mix', '0']), 'linkNoText', '260101T0000-mix', '0'));
  assert.deepEqual(listDiagnosesOutputSchema.parse(structured), structured);
  assert.deepEqual(structured.element, {
    catalogIndex: '0',
    tagName: 'A',
    innerText: 'About Us',
    startTag: '<a>',
    XPath: '/html/body/a[1]',
    boundingBox: '10:20:80:30'
  });
  assert.ok(structured.diagnoses.some(diagnosis => diagnosis.engineID === 'axe' && diagnosis.ruleID === 'r11'));
  assert.deepEqual(structured.next[0]?.arguments, {reportID: '260101T0000-mix', issueID: 'linkNoText', catalogIndex: '0'});
  assert.deepEqual(structured.next[0]?.needs, ['engineID', 'ruleID', 'reason']);
  assert.ok(text.includes('Element: catalogIndex 0, tag A, XPath /html/body/a[1], bounding box (x:y:width:height) 10:20:80:30'));
  assert.ok(text.includes('| axe | r11 | The link does not have an accessible name | 2 | 1 |'));
});

test('getListDiagnosesView lists identical diagnoses once with their total count, by decreasing count', async () => {
  const response = structuredClone(await listDiagnosesAPI.response(['linkNoText', '260101T0000-mix', '0']));
  const content = response['response content'] as any;
  const [model] = content['diagnoses of how the element exhibited the issue'];
  const parseError = {...model, 'identifier of the violated rule': null, 'description of the violation': 'CSS: Parse Error.', 'count of violations of the rule by the element': 1};
  const other = {...model, 'identifier of the violated rule': null, 'description of the violation': 'CSS: other.', 'count of violations of the rule by the element': 2};
  content['diagnoses of how the element exhibited the issue'] = [other, parseError, parseError, parseError];
  const {structured, text} = getContent(getListDiagnosesView(response, 'linkNoText', '260101T0000-mix', '0'));
  assert.deepEqual(structured.diagnoses.map(diagnosis => [diagnosis.description, diagnosis.ruleID, diagnosis.count]), [
    ['CSS: Parse Error.', null, 3],
    ['CSS: other.', null, 2]
  ]);
  assert.ok(text.includes('Diagnoses: 2 distinct, of 5 violations'));
});

test('getListDiagnosesView normalizes facts of unexpected types', async () => {
  const response = structuredClone(await listDiagnosesAPI.response(['linkNoText', '260101T0000-mix', '0']));
  const content = response['response content'] as any;
  content['basics about the element']['tag name'] = null;
  content['basics about the element']['inner text'] = null;
  content['details about the element'] = {'start tag': null, XPath: null, 'x, y, width, and height of bounding box': null};
  content['diagnoses of how the element exhibited the issue'][0]['severity of the violation on a 0-to-3 scale'] = 'severe';
  const {structured, text} = getContent(getListDiagnosesView(response, 'linkNoText', '260101T0000-mix', '0'));
  assert.equal(structured.diagnoses[0]?.severity, null);
  assert.ok(text.includes('Element: catalogIndex 0, tag unknown, XPath unknown, bounding box (x:y:width:height) unknown'));
  assert.ok(text.includes('Start tag: unknown'));
  assert.ok(text.includes('Inner text: unknown'));
});

test('getListDiagnosesView reports missing reports, issues, elements, and nonviolators as errors', async () => {
  const cases: [string, string, string, string][] = [
    ['linkNoText', '990101T0000-xxx', '0', getMissingReportMessage('990101T0000-xxx')],
    ['nonexistentIssue', '260101T0000-mix', '0', getUnknownIssueMessage('nonexistentIssue')],
    ['linkNoText', '260101T0000-mix', '9999', getMissingElementMessage('9999', '260101T0000-mix')],
    ['allCaps', '260101T0000-mix', '0', getNonviolatorMessage('0', 'allCaps', '260101T0000-mix')]
  ];
  for (const [issueID, reportID, catalogIndex, message] of cases) {
    const view = getListDiagnosesView(await listDiagnosesAPI.response([issueID, reportID, catalogIndex]), issueID, reportID, catalogIndex);
    assert.deepEqual(view, {error: message}, `${issueID}/${reportID}/${catalogIndex}`);
  }
  assert.match(getMissingElementMessage('9', 'r'), /listViolators/);
  assert.match(getNonviolatorMessage('9', 'i', 'r'), /listViolators/);
});

test('getListDiagnosesView reports an error if the REST response lacks element details or diagnoses', async () => {
  const noDetails = structuredClone(await listDiagnosesAPI.response(['linkNoText', '260101T0000-mix', '0']));
  noDetails['response content']['details about the element'] = null;
  assert.deepEqual(getListDiagnosesView(noDetails, 'linkNoText', '260101T0000-mix', '0'), {error: getMissingElementMessage('0', '260101T0000-mix')});
  const noBasics = structuredClone(await listDiagnosesAPI.response(['linkNoText', '260101T0000-mix', '0']));
  noBasics['response content']['basics about the element'] = null;
  assert.deepEqual(getListDiagnosesView(noBasics, 'linkNoText', '260101T0000-mix', '0'), {error: getMissingElementMessage('0', '260101T0000-mix')});
  const noDiagnoses = structuredClone(await listDiagnosesAPI.response(['linkNoText', '260101T0000-mix', '0']));
  noDiagnoses['response content']['diagnoses of how the element exhibited the issue'] = null;
  assert.deepEqual(getListDiagnosesView(noDiagnoses, 'linkNoText', '260101T0000-mix', '0'), {error: getNonviolatorMessage('0', 'linkNoText', '260101T0000-mix')});
  const errorDiagnoses = structuredClone(await listDiagnosesAPI.response(['linkNoText', '260101T0000-mix', '0']));
  errorDiagnoses['response content']['diagnoses of how the element exhibited the issue'] = {error: 'x'};
  assert.deepEqual(getListDiagnosesView(errorDiagnoses, 'linkNoText', '260101T0000-mix', '0'), {error: getNonviolatorMessage('0', 'linkNoText', '260101T0000-mix')});
});
