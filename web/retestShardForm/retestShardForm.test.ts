/*
  retestShardForm.test.ts
  Unit tests for web/retestShardForm/index.ts.
*/

// IMPORTS

import {test, before, beforeEach, after} from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs/promises';
import {parse} from 'node-html-parser';
import {answer} from './index.ts';
import {fixtureDBDir} from '../../test/dbFixture.ts';

// CONSTANTS

const savedAuthCode = process.env.AUTH_CODE;
const savedDBDir = process.env.DB_DIR;
const jobID = '261220T2320-rtx';
const dirs = {
  queue: path.join(fixtureDBDir, 'jobs', 'queue'),
  claimed: path.join(fixtureDBDir, 'jobs', 'claimed'),
  failed: path.join(fixtureDBDir, 'jobs', 'failed'),
  reportShards: path.join(fixtureDBDir, 'reportShards'),
  unusableReports: path.join(fixtureDBDir, 'unusableReports')
};
const target = {what: 'Fixture Site Mixed Outcomes', url: 'https://example.com/mixed'};
const sources = {
  pageID: 'p-mixedout',
  reason: 'because accessibility matters here',
  requestTime: '2026-12-20T23:00:00Z',
  reviewImmediately: true,
  approvedImmediately: true,
  interface: 'mcp',
  approvalTime: '2026-12-20T23:00:01Z'
};

// FUNCTIONS

// Writes a shard file of the test job, shard m of n, in a directory.
const writeShard = async (dir: keyof typeof dirs, m: number, n: number, content: unknown = {
  id: `${jobID}-${m}of${n}`, target, sources: {...sources, worker: 'Worker One'}, acts: []
}) => {
  await fs.writeFile(path.join(dirs[dir], `${jobID}-${m}of${n}.json`), typeof content === 'string' ? content : JSON.stringify(content));
};
// Returns the names of the files in a directory.
const list = async (dir: keyof typeof dirs) => (await fs.readdir(dirs[dir]).catch(() => [] as string[])).sort();

// SETUP AND TEARDOWN

before(() => {
  process.env.AUTH_CODE = 'test-auth-code';
  process.env.DB_DIR = fixtureDBDir;
});

beforeEach(async () => {
  for (const dir of Object.values(dirs)) {
    await fs.rm(dir, {recursive: true, force: true});
    await fs.mkdir(dir, {recursive: true});
  }
});

after(() => {
  process.env.AUTH_CODE = savedAuthCode;
  process.env.DB_DIR = savedDBDir;
});

// TESTS

test('retestShardForm says when no job is retestable', async () => {
  // A job with a report shard but no failed shard is not retestable.
  await writeShard('reportShards', 1, 2);
  // A file that is not a shard is ignored.
  await fs.writeFile(path.join(dirs.failed, 'notes.txt'), 'not a shard');
  const result: any = await answer(null, '', 'GET');
  assert.equal(result.status, 'ok');
  assert.ok(result.answerPage.includes('There are no sharded jobs to retest.'));
  assert.ok(result.answerPage.includes('disabled'));
});

test('retestShardForm lists a job with a report shard and a failed shard', async () => {
  await writeShard('reportShards', 2, 2);
  await writeShard('failed', 1, 2);
  const result: any = await answer(null, 'job=ignored', 'GET');
  const radio = parse(result.answerPage).querySelector(`input[name="job"][value="${jobID}"]`);
  assert.ok(radio);
  const label = radio.parentNode?.text ?? '';
  assert.ok(label.includes('“Fixture Site Mixed Outcomes”'));
  assert.ok(label.includes('reported shards 2 and failed shards 1 of 2'));
  // A GET request processes nothing.
  assert.deepEqual(await list('queue'), []);
});

test('retestShardForm refuses an invalid authorization code and reports a job that is not retestable', async () => {
  assert.deepEqual(await answer(null, `authCode=bad&job=${jobID}`, 'POST'), {status: 'error', message: 'Invalid request'});
  const result: any = await answer(null, `authCode=test-auth-code&job=${jobID}`, 'POST');
  assert.equal(result.status, 'ok');
  assert.ok(result.answerPage.includes('Nothing was retested'));
});

test('retestShardForm requeues the failed shards of a job, recording the intervention', async () => {
  await writeShard('reportShards', 3, 3);
  await writeShard('failed', 1, 3);
  await writeShard('failed', 2, 3);
  const result: any = await answer(null, `authCode=test-auth-code&job=${jobID}`, 'POST');
  assert.ok(result.answerPage.includes(`Requeued shards 1, 2 of job ${jobID}.`));
  assert.deepEqual(await list('queue'), [`${jobID}-1of3.json`, `${jobID}-2of3.json`]);
  assert.deepEqual(await list('failed'), []);
  assert.deepEqual(await list('reportShards'), [`${jobID}-3of3.json`]);
  const requeued = JSON.parse(await fs.readFile(path.join(dirs.queue, `${jobID}-1of3.json`), 'utf8'));
  assert.equal(requeued.sources.intervention.action, 'retestShards');
  assert.match(requeued.sources.intervention.time, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/);
  // The job is no longer listed.
  assert.ok(result.answerPage.includes('There are no sharded jobs to retest.'));
});

test('retestShardForm reports singular shards in its notice', async () => {
  await writeShard('reportShards', 2, 2);
  await writeShard('failed', 1, 2);
  const result: any = await answer(null, `authCode=test-auth-code&job=${jobID}`, 'POST');
  assert.ok(result.answerPage.includes(`Requeued shard 1 of job ${jobID}.`));
});

test('retestShardForm retests a whole job as a new job and discards the old shards', async () => {
  await writeShard('reportShards', 1, 3);
  await writeShard('failed', 2, 3);
  await writeShard('claimed', 3, 3);
  const result: any = await answer(null, `authCode=test-auth-code&job=${jobID}&wholeJob=on`, 'POST');
  const newJobID = /Created job (\S+) to retest/.exec(result.answerPage)?.[1] ?? '';
  assert.match(newJobID, /^\d{6}T\d{4}-[a-z0-9]{3}$/);
  // The new job is queued whole, to be sharded, if at all, when it is assigned.
  assert.deepEqual(await list('queue'), [`${newJobID}.json`]);
  const newJob = JSON.parse(await fs.readFile(path.join(dirs.queue, `${newJobID}.json`), 'utf8'));
  assert.equal(newJob.sources.pageID, 'p-mixedout');
  assert.equal(newJob.sources.requestTime, '2026-12-20T23:00:00Z');
  assert.equal(newJob.sources.approvalTime, '2026-12-20T23:00:01Z');
  assert.equal(newJob.sources.interface, 'mcp');
  // The retest preserves the original approval's provenance rather than stamping the intervention as immediate.
  assert.equal(newJob.sources.approvedImmediately, true);
  assert.equal(newJob.sources.intervention.action, 'retestJob');
  assert.equal(newJob.sources.intervention.jobID, jobID);
  assert.deepEqual(await list('reportShards'), []);
  assert.deepEqual(await list('unusableReports'), [`${jobID}-1of3.json`]);
  assert.deepEqual(await list('claimed'), []);
  assert.deepEqual(await list('failed'), [`${jobID}-2of3.json`, `${jobID}-3of3.json`]);
});

test('retestShardForm records no immediate-approval flag when the original job has none', async () => {
  const sourcesWithout = {...sources, approvedImmediately: undefined};
  await writeShard('reportShards', 1, 2, {id: `${jobID}-1of2`, target, sources: sourcesWithout});
  await writeShard('failed', 2, 2);
  const result: any = await answer(null, `authCode=test-auth-code&job=${jobID}&wholeJob=on`, 'POST');
  const newJobID = /Created job (\S+) to retest/.exec(result.answerPage)?.[1] ?? '';
  const newJob = JSON.parse(await fs.readFile(path.join(dirs.queue, `${newJobID}.json`), 'utf8'));
  assert.equal(newJob.sources.approvedImmediately, null);
});

test('retestShardForm reports a failure to retest', async () => {
  // A job whose page is no longer registered cannot be retested whole.
  await writeShard('reportShards', 1, 2, {id: `${jobID}-1of2`, target, sources: {...sources, pageID: 'p-gone'}});
  await writeShard('failed', 2, 2);
  const whole: any = await answer(null, `authCode=test-auth-code&job=${jobID}&wholeJob=on`, 'POST');
  assert.equal(whole.status, 'error');
  assert.match(whole.message, /page p-gone is not registered/);
  // A failed shard that cannot be read cannot be requeued.
  await writeShard('failed', 2, 2, 'not JSON');
  const shards: any = await answer(null, `authCode=test-auth-code&job=${jobID}`, 'POST');
  assert.equal(shards.status, 'error');
  assert.match(shards.message, /Retesting job/);
});
