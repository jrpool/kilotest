/*
  jobTimeLimit.test.ts
  Tests of the time limit on claimed jobs: the recording of claim times, the failing of jobs that exceed the limit, the receipt of late reports of such jobs, and the omission of late reports from requeueing.
*/

// ENVIRONMENT

import path from 'node:path';
import {fixtureDBDir} from './test/dbFixture.ts';

process.env.DB_DIR = fixtureDBDir;
process.env.AUTH_CODE = 'test-auth-code';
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
import {answer as requeueAnswer} from './web/requeueJobsForm/index.ts';

// CONSTANTS

const port = 3995;
const jobsDir = path.join(fixtureDBDir, 'jobs');
const jobID = '990103T0000-lat';
const target = {what: 'Late Test', url: 'https://example.com/late'};
const auth = (worker: 1 | 2) => `Basic ${Buffer.from(`worker${worker}:secret${worker}`).toString('base64')}`;
// An ISO time stamp 11 minutes ago, beyond the default limit of 10 minutes.
const overdueTime = () => new Date(Date.now() - 11 * 60 * 1000).toISOString();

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
// Returns the path of a job file.
const jobPath = (category: string, id = jobID) => path.join(jobsDir, category, `${id}.json`);
// Returns the content of a job file.
const readJob = async (category: string, id = jobID) => JSON.parse(await fs.readFile(jobPath(category, id), 'utf8'));
// Returns the content of a job file once it has been completely written, since Kilotest responds to a job request before it writes the claimed job.
const readWrittenJob = async (category: string, id = jobID) => {
  const deadline = Date.now() + 1000;
  for (;;) {
    try {
      return await readJob(category, id);
    }
    catch (error) {
      if (Date.now() > deadline) {
        throw error;
      }
      await new Promise(resolve => setTimeout(resolve, 10));
    }
  }
};
// Returns whether a file exists.
const exists = (filePath: string) => fs.access(filePath).then(() => true).catch(() => false);
// Returns a job.
const makeJob = (extra: Record<string, unknown> = {}) => ({
  id: jobID,
  browserID: 'chromium',
  target,
  sources: {pageID: 'p-late', worker: 'Worker Two'},
  ...extra
});
// Writes a job that failed by exceeding the time limit, assigned to Worker Two.
const writeOverdueFailedJob = () => fs.writeFile(
  jobPath('failed'), JSON.stringify(makeJob({claimTime: overdueTime(), failure: 'timeLimit'}))
);
// Returns a report of the job.
const makeReport = (jobData: Record<string, unknown> = {}) => ({
  id: jobID,
  target,
  acts: [{type: 'test', which: 'axe', result: {standardResult: {instances: []}}}],
  catalog: {},
  jobData: {endTime: '99-01-03T00:20', ...jobData}
});

// SETUP AND TEARDOWN

let server: http.Server;

before(async () => {
  server = http.createServer(requestHandler);
  await new Promise<void>(resolve => server.listen(port, () => resolve()));
});

beforeEach(async () => {
  delete process.env.JOB_TIME_LIMIT_MINUTES;
  for (const category of ['queue', 'claimed', 'failed']) {
    await fs.rm(path.join(jobsDir, category), {recursive: true, force: true});
    await fs.mkdir(path.join(jobsDir, category), {recursive: true});
  }
});

after(async () => {
  await new Promise<void>(resolve => server.close(() => resolve()));
});

// TESTS: claiming and failing

test('assigning a job records its claim time in the claimed job, not in the job sent to the worker', async () => {
  await fs.writeFile(jobPath('queue'), JSON.stringify({...makeJob(), sources: {pageID: 'p-late'}}));
  const before = Date.now();
  const res = await post('/worker/job', {}, auth(1));
  assert.equal(res.body.id, jobID);
  assert.equal(res.body.claimTime, undefined);
  const claimed = await readWrittenJob('claimed');
  assert.equal(claimed.sources.worker, 'Worker One');
  assert.ok(Date.parse(claimed.claimTime) >= before - 1000);
});

test('a job request fails claimed jobs that have exceeded the time limit, and then assigns a queued job', async () => {
  await fs.writeFile(jobPath('claimed'), JSON.stringify(makeJob({claimTime: overdueTime()})));
  const queuedID = '990103T0001-nxt';
  await fs.writeFile(jobPath('queue', queuedID), JSON.stringify({...makeJob(), id: queuedID, sources: {pageID: 'p-late'}}));
  // A claimed job within the time limit is left alone.
  const recentID = '990103T0002-rec';
  await fs.writeFile(jobPath('claimed', recentID), JSON.stringify({...makeJob(), id: recentID, claimTime: new Date().toISOString()}));
  const res = await post('/worker/job', {}, auth(1));
  assert.equal(res.body.id, queuedID);
  assert.equal(await exists(jobPath('claimed')), false);
  const failed = await readJob('failed');
  assert.equal(failed.failure, 'timeLimit');
  assert.equal(await exists(jobPath('claimed', recentID)), true);
});

test('a claimed job without a claim time is timed from the modification time of its file', async () => {
  await fs.writeFile(jobPath('claimed'), JSON.stringify(makeJob()));
  const old = new Date(Date.now() - 11 * 60 * 1000);
  await fs.utimes(jobPath('claimed'), old, old);
  await post('/worker/job', {}, auth(1));
  assert.equal((await readJob('failed')).failure, 'timeLimit');
});

test('a time limit of 0 means no limit', async () => {
  process.env.JOB_TIME_LIMIT_MINUTES = '0';
  await fs.writeFile(jobPath('claimed'), JSON.stringify(makeJob({claimTime: overdueTime()})));
  await post('/worker/job', {}, auth(1));
  assert.equal(await exists(jobPath('claimed')), true);
  assert.equal(await exists(jobPath('failed')), false);
});

// TESTS: late reports

test('a usable late report from the assigned worker replaces its failed job', async () => {
  await writeOverdueFailedJob();
  const res = await post('/worker/report', {report: makeReport()}, auth(2));
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.status, 'ok');
  const replaced = await readJob('failed');
  assert.equal(replaced.jobData.endTime, '99-01-03T00:20');
  assert.deepEqual(replaced.sources, {pageID: 'p-late', worker: 'Worker Two'});
  assert.equal(await exists(path.join(fixtureDBDir, 'reports', `${jobID}.json`)), false);
  // A second submission is not received, since the failed job has already been replaced.
  const again = await post('/worker/report', {report: makeReport()}, auth(2));
  assert.equal(again.statusCode, 400);
});

test('a late report from another worker is not received', async () => {
  await writeOverdueFailedJob();
  const res = await post('/worker/report', {report: makeReport()}, auth(1));
  assert.equal(res.statusCode, 400);
  assert.equal((await readJob('failed')).failure, 'timeLimit');
});

test('a report of a job that failed for another reason is not received', async () => {
  await fs.writeFile(jobPath('failed'), JSON.stringify(makeJob()));
  const res = await post('/worker/report', {report: makeReport()}, auth(2));
  assert.equal(res.statusCode, 400);
  assert.equal((await readJob('failed')).jobData, undefined);
});

test('an unusable late report is discarded and leaves its failed job', async () => {
  // A report of an aborted job.
  await writeOverdueFailedJob();
  let res = await post('/worker/report', {report: makeReport({aborted: true})}, auth(2));
  assert.equal(res.statusCode, 400);
  assert.equal((await readJob('failed')).jobData, undefined);
  // A report that does not conform to the schema.
  res = await post('/worker/report', {report: {...makeReport(), jobData: {}}}, auth(2));
  assert.equal(res.statusCode, 400);
  assert.equal((await readJob('failed')).jobData, undefined);
  // A report on a disallowed target.
  process.env.ALLOW_INTERNAL_TARGETS = 'false';
  try {
    res = await post('/worker/report', {report: {...makeReport(), target: {what: 'Local', url: 'https://127.0.0.1/'}}}, auth(2));
  }
  finally {
    process.env.ALLOW_INTERNAL_TARGETS = 'true';
  }
  assert.equal(res.statusCode, 400);
  assert.equal((await readJob('failed')).jobData, undefined);
});

// TESTS: requeueing

test('the requeue form omits late reports and requeues failed jobs without their claim times and failure reasons', async () => {
  await writeOverdueFailedJob();
  const lateID = '990103T0003-rpt';
  await fs.writeFile(jobPath('failed', lateID), JSON.stringify({...makeReport(), id: lateID, sources: {}}));
  const shown: any = await requeueAnswer(null, '', 'GET');
  assert.match(shown.answerPage, new RegExp(jobID));
  assert.doesNotMatch(shown.answerPage, new RegExp(lateID));
  await requeueAnswer(null, `authCode=test-auth-code&job=${jobID}`, 'POST');
  const requeued = await readJob('queue');
  assert.equal(requeued.claimTime, undefined);
  assert.equal(requeued.failure, undefined);
  assert.equal(requeued.sources.worker, undefined);
  assert.equal(await exists(jobPath('failed', lateID)), true);
});
