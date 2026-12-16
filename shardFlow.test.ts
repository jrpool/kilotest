/*
  shardFlow.test.ts
  Tests of sharded jobs across Kilotest: their creation, their listing and awaiting, and the holding, merging, and failing of their shards when Testaro workers submit shard reports.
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
import {createJob, removeOrphans} from './testRequests.ts';
import {changeRegistry, getRegistry} from './registry.ts';
import {requeueFailedJob} from './worker/index.ts';
import {awaitJob, getJobsData} from './util.ts';
import {getLogicalJobID, getShardJobs, getShardSource, parseShardID, shardsEnabled} from './shard.ts';
import type {RegisteredPage} from './registry.ts';

// CONSTANTS

const port = 3996;
const jobsDir = path.join(fixtureDBDir, 'jobs');
const jobID = '990102T0000-shd';
const target = {what: 'Shard Test', url: 'https://example.com/shard'};
const auth = (worker: 1 | 2) => `Basic ${Buffer.from(`worker${worker}:secret${worker}`).toString('base64')}`;
const workerName = (worker: 1 | 2) => worker === 1 ? 'Worker One' : 'Worker Two';

// HELPERS

// Submits a POST request to the server and returns its status code and parsed body.
const post = (requestPath: string, body: unknown, authorization: string): Promise<{statusCode: number; body: any}> => new Promise((resolve, reject) => {
  const data = JSON.stringify(body);
  const req = http.request({
    method: 'POST',
    host: 'localhost',
    port,
    path: requestPath,
    headers: {'content-type': 'application/json', 'content-length': Buffer.byteLength(data), authorization}
  }, response => {
    const chunks: Buffer[] = [];
    response.on('data', chunk => chunks.push(chunk));
    response.on('end', () => {
      const text = Buffer.concat(chunks).toString();
      let parsed: unknown = text;
      try {
        parsed = JSON.parse(text);
      }
      catch {
        // Leave a non-JSON body as text.
      }
      resolve({statusCode: response.statusCode ?? 0, body: parsed});
    });
  });
  req.on('error', reject);
  req.end(data);
});
// Returns the names of the files in a job directory.
const listJobs = async (category: string): Promise<string[]> => (
  await fs.readdir(path.join(jobsDir, category)).catch(() => [] as string[])
).sort();
// Returns whether a file exists.
const exists = (filePath: string) => fs.access(filePath).then(() => true).catch(() => false);
// Returns the content of the failed-jobs file of a shard of the test job.
const readFailed = async (index: number) => JSON.parse(await fs.readFile(path.join(jobsDir, 'failed', `${jobID}-${index}.json`), 'utf8'));
// Returns the shard source of a shard of the test job.
const shardSource = (index: number) => ({jobID, index, count: 2});
// Writes a claimed shard job assigned to a worker.
const claimShard = async (index: number, worker: 1 | 2) => {
  await fs.writeFile(path.join(jobsDir, 'claimed', `${jobID}-${index}.json`), JSON.stringify({
    id: `${jobID}-${index}`,
    browserID: 'chromium',
    target,
    sources: {pageID: 'p-shard', worker: workerName(worker), shard: shardSource(index)}
  }));
};
// Writes a queued shard job.
const queueShard = async (index: number) => {
  await fs.writeFile(path.join(jobsDir, 'queue', `${jobID}-${index}.json`), JSON.stringify({
    id: `${jobID}-${index}`,
    browserID: 'chromium',
    target,
    sources: {pageID: 'p-shard', shard: shardSource(index)}
  }));
};
// Returns a report of a shard. Shard 1 has axe, and shard 2 has testaro; both cite catalog index 1, at which they have different elements, so the merger moves the element of shard 2.
const shardReport = (index: number, jobData: Record<string, unknown> = {}) => ({
  id: `${jobID}-${index}`,
  target,
  creationTimeStamp: '990102T0000',
  executionTimeStamp: '990102T0000',
  acts: [{
    type: 'test',
    which: index === 1 ? 'axe' : 'testaro',
    result: {standardResult: {instances: [{ruleID: 'r1', what: 'w', ordinalSeverity: 3, catalogIndex: '1'}]}}
  }],
  catalog: {'1': index === 1 ? {tagName: 'P', pathID: '/html/body/p[1]'} : {tagName: 'DIV', pathID: '/html/body/div[1]'}},
  checkpoints: [{index: 0, elementCount: 5, testActs: [0]}],
  jobData: {endTime: `99-01-02T00:0${index}`, elapsedSeconds: 10 * index, catalogData: {elementCount: 5}, ...jobData}
});
// The page from which jobs are created.
const page = {
  siteID: 's-shard', pageID: 'p-shard', siteName: 'Shard', pageName: 'home', url: target.url
} as RegisteredPage;

// SETUP AND TEARDOWN

let server: http.Server;

before(async () => {
  server = http.createServer(requestHandler);
  await new Promise<void>(resolve => server.listen(port, () => resolve()));
});

beforeEach(async () => {
  delete process.env.SHARD_JOBS;
  for (const category of ['queue', 'claimed', 'held', 'failed', 'shardReports']) {
    await fs.rm(path.join(jobsDir, category), {recursive: true, force: true});
    await fs.mkdir(path.join(jobsDir, category), {recursive: true});
  }
  await fs.rm(path.join(fixtureDBDir, 'reports', `${jobID}.json`), {force: true});
});

after(async () => {
  await new Promise<void>(resolve => server.close(() => resolve()));
});

// TESTS: shard identification and division

test('shard IDs are parsed, and only IDs of shards of report-like job IDs are shard IDs', () => {
  assert.deepEqual(parseShardID(`${jobID}-2`), {jobID, index: 2});
  assert.equal(parseShardID(jobID), null);
  assert.equal(parseShardID('abc-1'), null);
  assert.equal(getLogicalJobID(`${jobID}-1`), jobID);
  assert.equal(getLogicalJobID(jobID), jobID);
  assert.deepEqual(getShardSource({sources: {shard: shardSource(1)}}), shardSource(1));
  assert.equal(getShardSource({sources: {shard: {jobID}}}), null);
  assert.equal(getShardSource({}), null);
});

test('getShardJobs divides a job into a shard without and a shard with the testaro act, and refuses other jobs', () => {
  const job = {
    id: jobID,
    acts: [{type: 'test', which: 'axe'}, {type: 'test', which: 'testaro'}, {type: 'test', which: 'wave'}],
    sources: {pageID: 'p-shard'}
  };
  const shards = getShardJobs(job);
  assert.deepEqual(shards.map(shard => shard.id), [`${jobID}-1`, `${jobID}-2`]);
  assert.deepEqual(shards.map(shard => shard.acts.map(act => act.which)), [['axe', 'wave'], ['testaro']]);
  assert.deepEqual(shards.map(shard => shard.sources), [
    {pageID: 'p-shard', shard: shardSource(1)}, {pageID: 'p-shard', shard: shardSource(2)}
  ]);
  // The job is not changed.
  assert.equal(job.acts.length, 3);
  assert.deepEqual(getShardJobs({...job, acts: [{type: 'test', which: 'axe'}]}), []);
  assert.deepEqual(getShardJobs({...job, acts: [{type: 'launch'}, {type: 'test', which: 'testaro'}, {type: 'test', which: 'axe'}]}), []);
});

test('createJob queues the job whole unless SHARD_JOBS is true, and then queues its shards', async () => {
  assert.equal(shardsEnabled(), false);
  const wholeID = await createJob(page, 'test');
  assert.deepEqual(await listJobs('queue'), [`${wholeID}.json`]);
  await fs.rm(path.join(jobsDir, 'queue', `${wholeID}.json`));
  process.env.SHARD_JOBS = 'true';
  const shardedID = await createJob(page, 'test');
  assert.deepEqual(await listJobs('queue'), [`${shardedID}-1.json`, `${shardedID}-2.json`]);
  const shard2 = JSON.parse(await fs.readFile(path.join(jobsDir, 'queue', `${shardedID}-2.json`), 'utf8'));
  assert.deepEqual(shard2.acts.map((act: {which: string}) => act.which), ['testaro']);
  assert.deepEqual(shard2.sources.shard, {jobID: shardedID, index: 2, count: 2});
});

// TESTS: listing and awaiting

test('getJobsData counts a sharded job once, as claimed if any shard is claimed or held', async () => {
  await queueShard(1);
  await queueShard(2);
  assert.equal((await getJobsData('queue')).length, 1);
  assert.equal((await getJobsData('claimed')).length, 0);
  await fs.rename(path.join(jobsDir, 'queue', `${jobID}-2.json`), path.join(jobsDir, 'held', `${jobID}-2.json`));
  await fs.rename(path.join(jobsDir, 'queue', `${jobID}-1.json`), path.join(jobsDir, 'claimed', `${jobID}-1.json`));
  assert.equal((await getJobsData('queue')).length, 0);
  assert.deepEqual(await getJobsData('claimed'), [{pageID: 'p-shard', url: target.url}]);
});

test('awaitJob treats a sharded job as pending while any shard is pending, and as failed when any shard has failed', async () => {
  process.env.AWAIT_JOB_TIMEOUT_MS = '1';
  process.env.AWAIT_JOB_POLL_MS = '1';
  try {
    await queueShard(1);
    await claimShard(2, 2);
    assert.equal(await awaitJob(jobID), 'timedOut');
    await fs.rename(path.join(jobsDir, 'queue', `${jobID}-1.json`), path.join(jobsDir, 'failed', `${jobID}-1.json`));
    assert.equal(await awaitJob(jobID), 'failed');
  }
  finally {
    delete process.env.AWAIT_JOB_TIMEOUT_MS;
    delete process.env.AWAIT_JOB_POLL_MS;
  }
});

// TESTS: shard reports

test('shard reports are held until all arrive, then merged into the report of the job', async () => {
  await claimShard(1, 1);
  await claimShard(2, 2);
  // Shard 2 finishes first and is held.
  const first = await post('/worker/report', {report: shardReport(2)}, auth(2));
  assert.equal(first.statusCode, 200);
  assert.equal(first.body.status, 'ok');
  assert.deepEqual(await listJobs('held'), [`${jobID}-2.json`]);
  assert.deepEqual(await listJobs('shardReports'), [`${jobID}-2.json`]);
  assert.deepEqual(await listJobs('claimed'), [`${jobID}-1.json`]);
  assert.equal(await exists(path.join(fixtureDBDir, 'reports', `${jobID}.json`)), false);
  // Shard 1 finishes, and the shard reports are merged.
  const second = await post('/worker/report', {report: shardReport(1)}, auth(1));
  assert.equal(second.statusCode, 200);
  assert.equal(second.body.status, 'ok');
  for (const category of ['claimed', 'held', 'shardReports', 'failed']) {
    assert.deepEqual(await listJobs(category), [], `${category} is empty`);
  }
  const report = JSON.parse(await fs.readFile(path.join(fixtureDBDir, 'reports', `${jobID}.json`), 'utf8'));
  assert.equal(report.id, jobID);
  assert.deepEqual(report.acts.map((act: {which: string}) => act.which), ['axe', 'testaro']);
  // The testaro instance cites the moved element.
  const testaroIndex = report.acts[1].result.standardResult.instances[0].catalogIndex;
  assert.notEqual(testaroIndex, '1');
  assert.equal(report.catalog[testaroIndex].pathID, '/html/body/div[1]');
  assert.equal(report.catalog['1'].pathID, '/html/body/p[1]');
  // The sources are those of the job, without the shard identification, with the workers of both shards.
  assert.equal(report.sources.shard, undefined);
  assert.equal(report.sources.pageID, 'p-shard');
  assert.equal(report.sources.worker, 'Worker One, Worker Two');
  assert.equal(report.jobData.endTime, '99-01-02T00:02');
  assert.deepEqual(report.jobData.shardMerge.shards.map((shard: {id: string}) => shard.id), [`${jobID}-1`, `${jobID}-2`]);
  assert.equal(await awaitJob(jobID), 'completed');
});

test('the failure of a shard parks the held reports of its job and leaves its queued shards', async () => {
  await claimShard(1, 1);
  await claimShard(2, 2);
  await queueShard(3);
  // Shard 2 is held.
  await post('/worker/report', {report: shardReport(2)}, auth(2));
  // Shard 1 is aborted.
  const res = await post('/worker/report', {report: shardReport(1, {aborted: true, abortMessage: 'Test abort'})}, auth(1));
  assert.equal(res.statusCode, 400);
  assert.deepEqual(await listJobs('failed'), [`${jobID}-1.json`, `${jobID}-2.json`]);
  // The failed shard is a job, and the report of the held shard is parked in its place.
  assert.equal((await readFailed(1)).jobData, undefined);
  assert.equal((await readFailed(2)).id, `${jobID}-2`);
  assert.ok((await readFailed(2)).jobData);
  assert.deepEqual(await listJobs('queue'), [`${jobID}-3.json`]);
  for (const category of ['claimed', 'held', 'shardReports']) {
    assert.deepEqual(await listJobs(category), [], `${category} is empty`);
  }
  assert.equal(await awaitJob(jobID), 'failed');
});

test('a shard report of a job with a failed shard is parked', async () => {
  await claimShard(2, 2);
  await fs.writeFile(path.join(jobsDir, 'failed', `${jobID}-1.json`), JSON.stringify({id: `${jobID}-1`, target, sources: {pageID: 'p-shard'}}));
  const res = await post('/worker/report', {report: shardReport(2)}, auth(2));
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.status, 'ok');
  assert.deepEqual(await listJobs('failed'), [`${jobID}-1.json`, `${jobID}-2.json`]);
  assert.ok((await readFailed(2)).jobData);
  for (const category of ['claimed', 'held', 'shardReports']) {
    assert.deepEqual(await listJobs(category), [], `${category} is empty`);
  }
});

test('requeueing a failed shard restores the parked reports of its job, which are merged when the shard is completed', async () => {
  await fs.writeFile(path.join(jobsDir, 'failed', `${jobID}-1.json`), JSON.stringify({
    id: `${jobID}-1`,
    browserID: 'chromium',
    target,
    sources: {pageID: 'p-shard', worker: 'Worker One', shard: shardSource(1)},
    claimTime: '2099-01-01T00:00:00.000Z',
    failure: 'timeLimit'
  }));
  await fs.writeFile(path.join(jobsDir, 'failed', `${jobID}-2.json`), JSON.stringify({
    ...shardReport(2), sources: {pageID: 'p-shard', worker: 'Worker Two', shard: shardSource(2)}
  }));
  await requeueFailedJob(`${jobID}-1`);
  assert.deepEqual(await listJobs('failed'), []);
  assert.deepEqual(await listJobs('held'), [`${jobID}-2.json`]);
  assert.deepEqual(await listJobs('shardReports'), [`${jobID}-2.json`]);
  const requeued = JSON.parse(await fs.readFile(path.join(jobsDir, 'queue', `${jobID}-1.json`), 'utf8'));
  assert.deepEqual(requeued.sources, {pageID: 'p-shard', shard: shardSource(1)});
  assert.equal(requeued.claimTime, undefined);
  assert.equal(requeued.failure, undefined);
  // While the requeued shard is pending, the job is listed once, as claimed, and is pending.
  assert.equal((await getJobsData('claimed')).length, 1);
  // The requeued shard is performed, and the reports are merged.
  await fs.rm(path.join(jobsDir, 'queue', `${jobID}-1.json`));
  await claimShard(1, 1);
  const res = await post('/worker/report', {report: shardReport(1)}, auth(1));
  assert.equal(res.body.status, 'ok');
  const report = JSON.parse(await fs.readFile(path.join(fixtureDBDir, 'reports', `${jobID}.json`), 'utf8'));
  assert.deepEqual(report.acts.map((act: {which: string}) => act.which), ['axe', 'testaro']);
  assert.equal(report.sources.worker, 'Worker One, Worker Two');
  for (const category of ['queue', 'claimed', 'held', 'shardReports', 'failed']) {
    assert.deepEqual(await listJobs(category), [], `${category} is empty`);
  }
});

test('a page with a report in the failed-jobs directory is not an orphan', async () => {
  await changeRegistry(registry => {
    registry.sites['s-shard'] = 'Shard';
    registry.pages['p-shard'] = {sites: ['s-shard'], name: 'home', url: target.url};
    return {write: true, result: null};
  });
  // A failed job does not keep its page in use, but a parked report does.
  await fs.writeFile(path.join(jobsDir, 'failed', `${jobID}-1.json`), JSON.stringify({id: `${jobID}-1`, target, sources: {pageID: 'p-shard'}}));
  await fs.writeFile(path.join(jobsDir, 'failed', `${jobID}-2.json`), JSON.stringify({...shardReport(2), sources: {pageID: 'p-shard'}}));
  assert.deepEqual(await removeOrphans(), {pages: [], sites: []});
  await fs.rm(path.join(jobsDir, 'failed', `${jobID}-2.json`));
  assert.deepEqual((await removeOrphans()).pages.length, 1);
  assert.equal((await getRegistry()).pages['p-shard'], undefined);
});

test('shard reports that cannot be merged fail their job', async () => {
  await claimShard(1, 1);
  await claimShard(2, 2);
  // A shard with more than 1 checkpoint cannot be merged.
  const unmergeable = {...shardReport(2), checkpoints: [{index: 0}, {index: 1}]};
  await post('/worker/report', {report: unmergeable}, auth(2));
  const res = await post('/worker/report', {report: shardReport(1)}, auth(1));
  // The shard report itself was received, so its receipt is acknowledged.
  assert.equal(res.statusCode, 200);
  assert.deepEqual(await listJobs('failed'), [`${jobID}-1.json`, `${jobID}-2.json`]);
  for (const category of ['claimed', 'held', 'shardReports']) {
    assert.deepEqual(await listJobs(category), [], `${category} is empty`);
  }
  assert.equal(await exists(path.join(fixtureDBDir, 'reports', `${jobID}.json`)), false);
  assert.equal(await awaitJob(jobID), 'failed');
});
