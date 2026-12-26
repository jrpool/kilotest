/*
  enqueueForm.test.ts
  Unit tests for web/enqueueForm/index.ts.
*/

// IMPORTS

import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {answer} from './index.ts';
import {getJSON, testRequestsPath} from '../../util.ts';
import type {TestRequests} from '../../testRequests.ts';

// FUNCTIONS

// Runs an asynchronous function with DB_DIR pointing to a new copy of the fixture data directory, and then removes the copy.
const withDB = async (run: () => Promise<void>): Promise<void> => {
  const savedDBDir = process.env.DB_DIR;
  const dbDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kilotest-enqueue-'));
  try {
    fs.cpSync(path.join(import.meta.dirname, '..', '..', 'test', 'fixtures', 'db'), dbDir, {recursive: true});
    process.env.DB_DIR = dbDir;
    await run();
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
// Writes the pending requests.
const writeRequests = (requests: TestRequests): void => {
  fs.mkdirSync(path.dirname(testRequestsPath()), {recursive: true});
  fs.writeFileSync(testRequestsPath(), getJSON(requests));
};

// TESTS

test('enqueueForm reports when no requests exist', async () => {
  await withDB(async () => {
    writeRequests({});
    const result: any = await answer();
    assert.equal(result.status, 'ok');
    assert.ok(result.answerPage.includes('No requests exist now.'));
    assert.ok(result.answerPage.includes('disabled'));
  });
});

test('enqueueForm lists requests with their referral reasons', async () => {
  await withDB(async () => {
    writeRequests({
      'https://example.com/referred': [{
        id: 'q-aaaaaa',
        timeStamp: '261225T0000',
        requestTime: '2026-12-25T00:00:00Z',
        reviewImmediately: true,
        interface: 'API',
        target: {siteID: 's-fixtur', pageName: 'x.html', url: 'https://example.com/referred'},
        reason: 'because accessibility matters here',
        referred: true,
        referralReasons: [
          {rule: 'pageName', explanation: 'The page name is not a purpose name: it ends with a file extension.'},
          {rule: 'possibleDuplicate', explanation: 'Its URL is equivalent to the requested URL.'}
        ],
        possibleDuplicates: [{pageID: 'p-canttell', reason: 'Its URL is equivalent to the requested URL.'}],
        similarSites: []
      }],
      'https://example.com/legacy': [{
        id: 'q-bbbbbb',
        timeStamp: '261201T0000',
        target: {pageID: 'p-mixedout'},
        reason: 'because accessibility matters here',
        referred: false,
        possibleDuplicates: [],
        similarSites: []
      }]
    });
    const result: any = await answer();
    assert.equal(result.status, 'ok');
    // A referred request is marked.
    assert.ok(result.answerPage.includes('[referred from immediate review]'));
    // Its possible duplicate is listed with the page's facts.
    assert.ok(result.answerPage.includes('Fixture Site All CantTell Page: Its URL is equivalent to the requested URL.'));
    // Its other referral reasons are listed with their rule identifiers, while the possibleDuplicate reason is not repeated.
    assert.ok(result.answerPage.includes('pageName: The page name is not a purpose name'));
    assert.equal((result.answerPage.match(/equivalent to the requested URL/g) ?? []).length, 1);
    // A request saved before reasons were recorded is listed without them.
    assert.ok(result.answerPage.includes('Fixture Site Mixed Outcomes (retest): because accessibility matters here'));
  });
});
