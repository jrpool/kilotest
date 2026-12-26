/*
  immediateApprovals.test.ts
  Tests for immediateApprovals.ts.
*/

// IMPORTS

import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {addImmediateApproval, getImmediateApprovals} from './immediateApprovals.ts';
import {immediateApprovalsPath} from './util.ts';

// CONSTANTS

// The time used as the present in these tests.
const now = Date.parse('2026-12-24T12:00:00Z');
// An immediate approval and one made more than 24 hours earlier.
const approval = {time: '2026-12-24T10:00:00Z', pageID: 'p-aaaaaaaa', siteID: 's-bbbbbb'};
const expiredApproval = {time: '2026-12-23T09:00:00Z', pageID: 'p-cccccccc', siteID: 's-bbbbbb'};

// FUNCTIONS

// Runs an asynchronous function with DB_DIR pointing to a new temporary data directory, and then removes the directory.
const withDB = async (run: (dbDir: string) => Promise<void>): Promise<void> => {
  const savedDBDir = process.env.DB_DIR;
  const dbDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kilotest-approvals-'));
  try {
    process.env.DB_DIR = dbDir;
    await run(dbDir);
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

test('a missing record yields no approvals', async () => {
  await withDB(async () => {
    assert.deepEqual(await getImmediateApprovals(now), []);
  });
});

test('an addition is retained and reported', async () => {
  await withDB(async () => {
    await addImmediateApproval(approval, now);
    assert.deepEqual(await getImmediateApprovals(now), [approval]);
  });
});

test('approvals more than 24 hours old are removed on addition and not reported', async () => {
  await withDB(async () => {
    await addImmediateApproval(expiredApproval, Date.parse(expiredApproval.time));
    assert.deepEqual(await getImmediateApprovals(now), []);
    await addImmediateApproval(approval, now);
    assert.deepEqual(await getImmediateApprovals(now), [approval]);
  });
});

test('an unreadable record throws a labeled error', async () => {
  await withDB(async () => {
    fs.mkdirSync(immediateApprovalsPath());
    await assert.rejects(getImmediateApprovals(now), /^Error: Immediate-approvals file not readable /);
  });
});

test('a non-JSON record throws a labeled error', async () => {
  await withDB(async () => {
    fs.writeFileSync(immediateApprovalsPath(), 'not json');
    await assert.rejects(getImmediateApprovals(now), /^Error: Immediate-approvals file not JSON$/);
  });
});
