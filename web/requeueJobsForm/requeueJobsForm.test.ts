/*
  requeueJobsForm.test.ts
  Unit tests for web/requeueJobsForm/index.ts.
*/

// IMPORTS

import {test, before, beforeEach, after, afterEach} from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'fs/promises';
import {parse} from 'node-html-parser';
import {answer} from './index.ts';
import {fixtureDBDir} from '../../test/dbFixture.ts';

// SETUP AND TEARDOWN

const savedAuthCode = process.env.AUTH_CODE;
const savedDBDir = process.env.DB_DIR;

const failedDir = path.join(fixtureDBDir, 'jobs', 'failed');
const queueDir = path.join(fixtureDBDir, 'jobs', 'queue');

const failedJob = {
  id: '260101T0000-mix',
  browserID: 'chromium',
  target: {what: 'Test Page', url: 'https://example.com/test'},
  sources: {
    worker: 'Worker One',
    siteName: 'Fixture Site',
    pageName: 'Test Page'
  }
};

const writeFailedJob = async (id: string, job: unknown) => {
  await fs.mkdir(failedDir, {recursive: true});
  await fs.writeFile(path.join(failedDir, `${id}.json`), JSON.stringify(job));
};

before(() => {
  process.env.AUTH_CODE = 'test-auth-code';
  process.env.DB_DIR = fixtureDBDir;
});

beforeEach(async () => {
  // Start each test with an empty failed-jobs directory and no queued files.
  for (const dir of [failedDir, queueDir]) {
    await fs.mkdir(dir, {recursive: true});
    const files = await fs.readdir(dir);
    for (const file of files) {
      await fs.unlink(path.join(dir, file)).catch(() => {});
    }
  }
});

after(async () => {
  if (savedAuthCode !== undefined) {
    process.env.AUTH_CODE = savedAuthCode;
  }
  if (savedDBDir !== undefined) {
    process.env.DB_DIR = savedDBDir;
  }
});

afterEach(async () => {
  // Remove any jobs the tests created.
  for (const dir of [failedDir, queueDir]) {
    const files = await fs.readdir(dir).catch(() => [] as string[]);
    for (const file of files) {
      await fs.unlink(path.join(dir, file)).catch(() => {});
    }
  }
});

// TESTS

test('requeueJobsForm displays the failed jobs on a GET request', async () => {
  await writeFailedJob('260101T0000-mix', failedJob);
  // A non-JSON file in the directory is not a job and is ignored.
  await fs.writeFile(path.join(failedDir, 'notes.txt'), 'not a job');
  const result: any = await answer(null, '', 'GET');
  assert.equal(result.status, 'ok');
  const html = parse(result.answerPage);
  assert.ok(html.querySelector('title'));
  const checkbox = html.querySelector('input[name="job"][value="260101T0000-mix"]');
  assert.ok(checkbox);
  const label = checkbox.parentNode?.text ?? '';
  assert.ok(label.includes('Fixture Site Test Page'));
  assert.ok(label.includes('https://example.com/test'));
  assert.ok(label.includes('Worker One'));
  assert.ok(label.includes('chromium'));
});

test('requeueJobsForm shows the empty message when no jobs are failed', async () => {
  const result: any = await answer(null, '', 'GET');
  assert.equal(result.status, 'ok');
  assert.ok(result.answerPage.includes('There are no failed jobs to requeue.'));
  assert.ok(result.answerPage.includes('disabled'));
});

test('requeueJobsForm falls back to the job description when a failed job has no names or worker', async () => {
  await writeFailedJob('260101T0000-mix', {
    id: '260101T0000-mix',
    target: {what: 'Test Page', url: 'https://example.com/test'}
  });
  const result: any = await answer(null, '', 'GET');
  assert.equal(result.status, 'ok');
  const label = parse(result.answerPage).querySelector('input[name="job"]')?.parentNode?.text ?? '';
  assert.ok(label.includes('“Test Page”'));
  assert.ok(!label.includes('worker'));
  assert.ok(!label.includes('browser'));
});

test('requeueJobsForm ignores a job query string on a GET request', async () => {
  await writeFailedJob('260101T0000-mix', failedJob);
  const result: any = await answer(null, 'authCode=test-auth-code&job=260101T0000-mix', 'GET');
  assert.equal(result.status, 'ok');
  // The job should NOT have been requeued by a mere GET request.
  await fs.access(path.join(failedDir, '260101T0000-mix.json'));
  const queued = await fs.readdir(queueDir);
  assert.equal(queued.length, 0);
});

test('requeueJobsForm ignores a POST request naming no jobs', async () => {
  await writeFailedJob('260101T0000-mix', failedJob);
  const result: any = await answer(null, 'authCode=test-auth-code', 'POST');
  assert.equal(result.status, 'ok');
  // The job should still be failed, not requeued.
  await fs.access(path.join(failedDir, '260101T0000-mix.json'));
  const queued = await fs.readdir(queueDir);
  assert.equal(queued.length, 0);
});

test('requeueJobsForm returns an error for an invalid auth code on a POST request', async () => {
  await writeFailedJob('260101T0000-mix', failedJob);
  const result: any = await answer(null, 'authCode=wrong&job=260101T0000-mix', 'POST');
  assert.equal(result.status, 'error');
  assert.equal(result.message, 'Invalid request');
});

test('requeueJobsForm requeues nothing and says why when a submitted job is not failed', async () => {
  await writeFailedJob('260101T0000-mix', failedJob);
  const result: any = await answer(
    null, 'authCode=test-auth-code&job=260101T0000-mix&job=999999T9999-nope', 'POST'
  );
  assert.equal(result.status, 'ok');
  const alert = parse(result.answerPage).querySelector('p.error[role="alert"]')?.text ?? '';
  assert.match(alert, /^Nothing was requeued, because job 999999T9999-nope is not in the failed-jobs directory\./);
  // Neither job should have been requeued.
  await fs.access(path.join(failedDir, '260101T0000-mix.json'));
  const queued = await fs.readdir(queueDir);
  assert.equal(queued.length, 0);
});

test('requeueJobsForm requeues a failed job without its assignee on a valid POST request', async () => {
  await writeFailedJob('260101T0000-mix', failedJob);
  const result: any = await answer(null, 'authCode=test-auth-code&job=260101T0000-mix', 'POST');
  assert.equal(result.status, 'ok');
  const status = parse(result.answerPage).querySelector('p[role="status"]')?.text ?? '';
  assert.equal(status, 'Requeued 1 job: 260101T0000-mix.');
  // The job should have been moved from failed to queue, with the assignment
  // properties removed.
  const requeued = JSON.parse(await fs.readFile(path.join(queueDir, '260101T0000-mix.json'), 'utf8'));
  assert.equal(requeued.sources.worker, undefined);
  assert.equal(requeued.sources.siteName, 'Fixture Site');
  const failed = await fs.access(path.join(failedDir, '260101T0000-mix.json')).then(() => true).catch(() => false);
  assert.equal(failed, false);
});

test('requeueJobsForm requeues several failed jobs on a valid POST request', async () => {
  await writeFailedJob('260101T0000-mix', failedJob);
  // A failed job may also have no sources at all.
  await writeFailedJob('260202T0000-new', {
    id: '260202T0000-new',
    target: {what: 'Test Page', url: 'https://example.com/test'}
  });
  const result: any = await answer(
    null, 'authCode=test-auth-code&job=260101T0000-mix&job=260202T0000-new', 'POST'
  );
  assert.equal(result.status, 'ok');
  const status = parse(result.answerPage).querySelector('p[role="status"]')?.text ?? '';
  assert.equal(status, 'Requeued 2 jobs: 260101T0000-mix, 260202T0000-new.');
  const queued = await fs.readdir(queueDir);
  assert.equal(queued.length, 2);
});

test('requeueJobsForm returns an error when the failed-jobs directory cannot be read', async (t) => {
  t.mock.method(fs, 'readdir', async (dirPath: any) => {
    if (String(dirPath).endsWith('failed')) {
      throw new Error('simulated read failure');
    }
    return [];
  });
  const result: any = await answer(null, '', 'GET');
  assert.equal(result.status, 'error');
  assert.match(result.message, /failed-jobs directory cannot be read/);
});

test('requeueJobsForm returns an error when a failed job file is corrupt', async () => {
  await fs.mkdir(failedDir, {recursive: true});
  await fs.writeFile(path.join(failedDir, '260101T0000-mix.json'), 'not valid json');
  const result: any = await answer(null, '', 'GET');
  assert.equal(result.status, 'error');
  assert.match(result.message, /Failed job 260101T0000-mix cannot be used/);
});

test('requeueJobsForm returns an error when the move to the queue fails', async (t) => {
  await writeFailedJob('260101T0000-mix', failedJob);
  // A job is written by moving a completely written temporary file into the queue.
  const originalRename = fs.rename;
  t.mock.method(fs, 'rename', async (fromPath: any, toPath: any) => {
    if (String(toPath).includes('queue')) {
      throw new Error('simulated write failure');
    }
    return (originalRename as any)(fromPath, toPath);
  });
  const result: any = await answer(null, 'authCode=test-auth-code&job=260101T0000-mix', 'POST');
  assert.equal(result.status, 'error');
  assert.match(result.message, /Requeueing failed jobs failed/);
  // The failed job should still be there.
  await fs.access(path.join(failedDir, '260101T0000-mix.json'));
});
