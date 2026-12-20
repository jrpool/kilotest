/*
  shardReceipt.test.ts
  Tests of the receipt of report shards from Testaro workers and their merger into the reports of their jobs (see docs/decisions/016-sharding.md).
*/

// ENVIRONMENT

import path from 'node:path';
import {fixtureDBDir} from './test/dbFixture.ts';

process.env.DB_DIR = fixtureDBDir;
process.env.TESTARO_WORKERS = JSON.stringify({
  worker1: {secret: 'secret1', name: 'Worker One'},
  worker2: {secret: 'secret2', name: 'Worker Two'}
});
process.env.ALLOW_INTERNAL_TARGETS = 'true';
for (const key of ['MANAGER_EMAIL', 'ALERT_API_HOST', 'ALERT_API_PATH', 'ALERT_API_KEY', 'ALERT_FROM']) {
  process.env[key] = '';
}

// IMPORTS

import {test, before, beforeEach, after} from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs/promises';
import {requestHandler} from './index.ts';
import {awaitJob, getJSON} from './util.ts';

// CONSTANTS

const port = 3994;
const jobID = '261220T2310-mrg';
const target = {what: 'Merge Test', url: 'https://example.com/merge'};
const jobsDir = path.join(fixtureDBDir, 'jobs');
const reportShardsDir = path.join(fixtureDBDir, 'reportShards');
const unusableDir = path.join(fixtureDBDir, 'unusableReports');
const reportPath = path.join(fixtureDBDir, 'reports', `${jobID}.json`);

// FUNCTIONS

// Submits a report as a worker and returns the status code and parsed body of the response.
const submit = (worker: 1 | 2, report: unknown): Promise<{statusCode: number; body: any}> => new Promise((resolve, reject) => {
  const data = JSON.stringify({report});
  const req = http.request({
    method: 'POST',
    host: 'localhost',
    port,
    path: '/worker/report',
    headers: {
      'content-type': 'application/json',
      'content-length': Buffer.byteLength(data),
      authorization: `Basic ${Buffer.from(`worker${worker}:secret${worker}`).toString('base64')}`
    }
  }, response => {
    const chunks: Buffer[] = [];
    response.on('data', chunk => chunks.push(chunk));
    response.on('end', () => resolve({statusCode: response.statusCode ?? 0, body: JSON.parse(Buffer.concat(chunks).toString())}));
  });
  req.on('error', reject);
  req.end(data);
});
// Writes the claimed job of shard m of 2, assigned to worker m.
const claimShard = async (m: 1 | 2) => {
  await fs.writeFile(path.join(jobsDir, 'claimed', `${jobID}-${m}of2.json`), getJSON({
    id: `${jobID}-${m}of2`,
    browserID: 'chromium',
    target,
    sources: {pageID: 'p-mixedout', worker: `Worker ${m === 1 ? 'One' : 'Two'}`, assignmentTime: `2026-12-20T23:1${m}:00Z`}
  }));
};
// Returns the report of shard m of 2. Both cite catalog index 1, at which they have different elements.
const shardReport = (m: 1 | 2) => ({
  id: `${jobID}-${m}of2`,
  target,
  acts: [{
    type: 'test',
    which: m === 1 ? 'testaro' : 'wave',
    result: {standardResult: {instances: [{ruleID: 'r1', what: 'w', ordinalSeverity: 3, catalogIndex: '1'}]}}
  }],
  catalog: {'1': m === 1 ? {tagName: 'P', pathID: '/html/body/p[1]'} : {tagName: 'DIV', pathID: '/html/body/div[1]'}},
  checkpoints: [{index: 0, elementCount: 5, testActs: [0]}],
  jobData: {endTime: `26-12-20T23:2${m}`, elapsedSeconds: 10 * m, catalogData: {elementCount: 5}, toolTimes: {}, preventions: {}}
});
// Returns the names of the files in a directory.
const list = async (dirPath: string) => (await fs.readdir(dirPath).catch(() => [] as string[])).sort();

// SETUP AND TEARDOWN

let server: http.Server;

before(async () => {
  server = http.createServer(requestHandler);
  await new Promise<void>(resolve => server.listen(port, () => resolve()));
});

beforeEach(async () => {
  for (const dirPath of [path.join(jobsDir, 'claimed'), reportShardsDir, unusableDir]) {
    await fs.rm(dirPath, {recursive: true, force: true});
    await fs.mkdir(dirPath, {recursive: true});
  }
  await fs.rm(reportPath, {force: true});
});

after(async () => {
  await new Promise<void>(resolve => server.close(() => resolve()));
});

// TESTS

for (const order of [[1, 2], [2, 1]] as const) {
  test(`report shards received in the order ${order.join(', ')} are held and then merged`, async () => {
    await claimShard(1);
    await claimShard(2);
    const [firstM, secondM] = order;
    const first = await submit(firstM, shardReport(firstM));
    assert.deepEqual([first.statusCode, first.body.status], [200, 'ok']);
    assert.deepEqual(await list(reportShardsDir), [`${jobID}-${firstM}of2.json`]);
    assert.deepEqual(await list(path.join(jobsDir, 'claimed')), [`${jobID}-${secondM}of2.json`]);
    const second = await submit(secondM, shardReport(secondM));
    assert.deepEqual([second.statusCode, second.body.status], [200, 'ok']);
    assert.deepEqual(await list(reportShardsDir), []);
    assert.deepEqual(await list(path.join(jobsDir, 'claimed')), []);
    const report = JSON.parse(await fs.readFile(reportPath, 'utf8'));
    assert.equal(report.id, jobID);
    assert.deepEqual(report.acts.map((act: {which: string}) => act.which), ['testaro', 'wave']);
    // The second shard is the base, so its element keeps index 1 and the first shard's is reassigned.
    assert.equal(report.catalog['1'].pathID, '/html/body/div[1]');
    const testaroIndex = report.acts[0].result.standardResult.instances[0].catalogIndex;
    assert.equal(report.catalog[testaroIndex].pathID, '/html/body/p[1]');
    assert.equal(report.sources.worker, 'Worker One&Worker Two');
    assert.equal(report.sources.assignmentTime, '2026-12-20T23:11:00Z');
    assert.equal(report.jobData.endTime, '26-12-20T23:22');
    assert.equal(await awaitJob(jobID), 'completed');
  });
}

test('a merged report that is not usable is saved for diagnosis', async () => {
  await claimShard(2);
  // A held report shard that was altered after its receipt.
  await fs.writeFile(path.join(reportShardsDir, `${jobID}-1of2.json`), getJSON({
    ...shardReport(1), acts: [{type: 'test', which: 'noSuchEngine'}]
  }));
  const res = await submit(2, shardReport(2));
  assert.deepEqual([res.statusCode, res.body.status], [200, 'ok']);
  assert.deepEqual(await list(reportShardsDir), []);
  assert.deepEqual(await list(unusableDir), [`${jobID}.json`]);
  assert.equal(await fs.access(reportPath).then(() => true).catch(() => false), false);
  assert.equal(await awaitJob(jobID), 'failed');
});

test('an unusable report shard is saved for diagnosis and its job shard fails', async () => {
  await claimShard(1);
  const res = await submit(1, {...shardReport(1), jobData: {aborted: true, abortMessage: 'Test', endTime: '26-12-20T23:21'}});
  assert.equal(res.statusCode, 400);
  assert.deepEqual(await list(unusableDir), [`${jobID}-1of2.json`]);
  assert.ok((await list(path.join(jobsDir, 'failed'))).includes(`${jobID}-1of2.json`));
  assert.deepEqual(await list(reportShardsDir), []);
  await fs.rm(path.join(jobsDir, 'failed', `${jobID}-1of2.json`));
});
