/*
  workerActivity.test.ts
  Tests for workerActivity.ts.
*/

// IMPORTS

import {test} from 'node:test';
import assert from 'node:assert/strict';
import {forgetJobRequests, getActiveWorkerCount, recordJobRequest} from './workerActivity.ts';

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
