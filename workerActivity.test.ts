/*
  workerActivity.test.ts
  Tests for workerActivity.ts.
*/

// IMPORTS

import {mock, test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  alertOnSilentWorkers,
  forgetJobRequests,
  getActiveWorkerCount,
  getBusyWorkerNames,
  getIdleActiveWorkerCount,
  recordJobRequest,
  startSilenceMonitor
} from './workerActivity.ts';

// CONSTANTS

const minuteMs = 60 * 1000;
const silenceSubject = 'WARNING (Kilotest: Testaro worker silent)';

// FUNCTIONS

// Runs a function and returns the silence alerts that it logs, since with the alert configuration blanked sendAlert logs a warning instead of sending an email.
const getSilenceAlerts = async (fn: () => Promise<void>): Promise<string[]> => {
  const logged: string[] = [];
  const originalLog = console.log;
  console.log = (line: string) => logged.push(line);
  try {
    await fn();
  }
  finally {
    console.log = originalLog;
  }
  return logged.filter(line => line.startsWith(silenceSubject));
};

// Runs an asynchronous function with DB_DIR pointing to a new data directory containing claimed jobs with the given workers (null for a job with no worker), and then removes the directory. Returns the path of the claimed-jobs directory to the function.
const withClaimedJobs = async (workers: (string | null)[], run: (claimedDir: string) => Promise<void>): Promise<void> => {
  const savedDBDir = process.env.DB_DIR;
  const dbDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kilotest-workers-'));
  const claimedDir = path.join(dbDir, 'jobs', 'claimed');
  fs.mkdirSync(claimedDir, {recursive: true});
  workers.forEach((worker, index) => {
    const id = `261221T1200-ab${index}`;
    fs.writeFileSync(path.join(claimedDir, `${id}.json`), JSON.stringify({id, sources: worker === null ? {} : {worker}}));
  });
  process.env.DB_DIR = dbDir;
  try {
    await run(claimedDir);
  }
  finally {
    if (savedDBDir === undefined) {
      delete process.env.DB_DIR;
    }
    else {
      process.env.DB_DIR = savedDBDir;
    }
    fs.rmSync(dbDir, {recursive: true, force: true});
  }
};

// TESTS

test('getActiveWorkerCount counts the workers that requested jobs within the last 10 minutes', () => {
  forgetJobRequests();
  const now = Date.now();
  assert.equal(getActiveWorkerCount(now), 0);
  recordJobRequest('Worker One', now - 11 * 60 * 1000);
  recordJobRequest('Worker Two', now - 9 * 60 * 1000);
  assert.equal(getActiveWorkerCount(now), 1);
  // A later request replaces a worker's earlier one.
  recordJobRequest('Worker One', now);
  recordJobRequest('Worker Two', now);
  assert.equal(getActiveWorkerCount(now), 2);
  assert.equal(getActiveWorkerCount(), 2);
  // After a restart no worker is active.
  forgetJobRequests();
  assert.equal(getActiveWorkerCount(now), 0);
});

test('getBusyWorkerNames names the workers to which claimed jobs are assigned', async () => {
  await withClaimedJobs(['Worker One', null, 'Worker One'], async () => {
    assert.deepEqual([...await getBusyWorkerNames()], ['Worker One']);
  });
});

test('getBusyWorkerNames skips a claimed job that disappears after the listing and propagates other read failures', async () => {
  await withClaimedJobs(['Worker One', 'Worker Two'], async claimedDir => {
    const readFile = fs.promises.readFile;
    // Make the first claimed job disappear when it is read.
    const vanishing = mock.method(fs.promises, 'readFile', async (filePath: string, options: BufferEncoding) => {
      if (filePath.endsWith('-ab0.json')) {
        fs.rmSync(filePath);
      }
      return readFile(filePath, options);
    });
    try {
      assert.deepEqual([...await getBusyWorkerNames()], ['Worker Two']);
    }
    finally {
      vanishing.mock.restore();
    }
    // Make the remaining claimed job unreadable for another reason.
    const failing = mock.method(fs.promises, 'readFile', async () => {
      throw Object.assign(new Error('Permission denied'), {code: 'EACCES'});
    });
    try {
      await assert.rejects(getBusyWorkerNames(), /not readable \(Permission denied\)/);
    }
    finally {
      failing.mock.restore();
    }
    assert.deepEqual(fs.readdirSync(claimedDir), ['261221T1200-ab1.json']);
  });
});

test('getIdleActiveWorkerCount counts the active workers that are performing no claimed jobs', async () => {
  forgetJobRequests();
  const now = Date.now();
  recordJobRequest('Worker One', now);
  recordJobRequest('Worker Two', now);
  recordJobRequest('Worker Three', now - 11 * minuteMs);
  try {
    await withClaimedJobs([], async () => {
      assert.equal(await getIdleActiveWorkerCount(now), 2);
      assert.equal(await getIdleActiveWorkerCount(), 2);
    });
    // An inactive worker with a claimed job does not reduce the count; an active one does.
    await withClaimedJobs(['Worker Three', 'Worker Two'], async () => {
      assert.equal(await getIdleActiveWorkerCount(now), 1);
    });
  }
  finally {
    forgetJobRequests();
  }
});

test('alertOnSilentWorkers alerts once about each worker silent for over 10 minutes until it requests a job again', async () => {
  const start = Date.now();
  forgetJobRequests(start);
  const workerNames = ['Worker One', 'Worker Two'];
  // Within 10 minutes of the start, no worker is silent.
  assert.deepEqual(await getSilenceAlerts(() => alertOnSilentWorkers(workerNames, start + 10 * minuteMs)), []);
  recordJobRequest('Worker One', start + 5 * minuteMs);
  // A worker that has not requested a job since the start is silent after 10 minutes.
  let alerts = await getSilenceAlerts(() => alertOnSilentWorkers(workerNames, start + 11 * minuteMs));
  assert.equal(alerts.length, 1);
  assert.ok(alerts[0]!.includes('Worker Two'));
  assert.ok(alerts[0]!.includes(`since Kilotest started at ${new Date(start).toISOString()}`));
  // A worker is not alerted about again while it stays silent, and the other becomes silent.
  alerts = await getSilenceAlerts(() => alertOnSilentWorkers(workerNames, start + 16 * minuteMs));
  assert.equal(alerts.length, 1);
  assert.ok(alerts[0]!.includes('Worker One'));
  assert.ok(alerts[0]!.includes(`since ${new Date(start + 5 * minuteMs).toISOString()}`));
  assert.deepEqual(await getSilenceAlerts(() => alertOnSilentWorkers(workerNames, start + 60 * minuteMs)), []);
  // A job request permits a later alert about the worker once it is silent again.
  recordJobRequest('Worker Two', start + 61 * minuteMs);
  assert.deepEqual(await getSilenceAlerts(() => alertOnSilentWorkers(workerNames, start + 71 * minuteMs)), []);
  alerts = await getSilenceAlerts(() => alertOnSilentWorkers(workerNames, start + 72 * minuteMs));
  assert.equal(alerts.length, 1);
  assert.ok(alerts[0]!.includes('Worker Two'));
  // A worker not named is never alerted about.
  forgetJobRequests(start);
  assert.deepEqual(await getSilenceAlerts(() => alertOnSilentWorkers([], start + 60 * minuteMs)), []);
  // After a restart, silence is measured from the restart.
  forgetJobRequests(start + 60 * minuteMs);
  assert.deepEqual(await getSilenceAlerts(() => alertOnSilentWorkers(workerNames, start + 61 * minuteMs)), []);
  forgetJobRequests();
});

test('startSilenceMonitor checks periodically for silent workers', async () => {
  forgetJobRequests(Date.now() - 11 * minuteMs);
  const alerts = await getSilenceAlerts(async () => {
    const monitor = startSilenceMonitor(() => ['Worker One'], 5);
    await new Promise(resolve => setTimeout(resolve, 50));
    clearInterval(monitor);
  });
  // The worker was alerted about once, although checked repeatedly.
  assert.equal(alerts.length, 1);
  assert.ok(alerts[0]!.includes('Worker One'));
  forgetJobRequests();
});
