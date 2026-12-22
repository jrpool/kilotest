/*
  rewindReportsForm.test.ts
  Unit tests for web/rewindReportsForm/index.ts.
*/

// IMPORTS

import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'fs/promises';
import {parse} from 'node-html-parser';
import {answer} from './index.ts';
import {reportsPath} from '../../util.ts';

// SETUP AND TEARDOWN

const savedAuthCode = process.env.AUTH_CODE;
const savedDBDir = process.env.DB_DIR;
import {fixtureDBDir} from '../../test/dbFixture.ts';

before(() => {
  process.env.AUTH_CODE = 'test-auth-code';
  process.env.DB_DIR = fixtureDBDir;
});

after(async () => {
  if (savedAuthCode !== undefined) {
    process.env.AUTH_CODE = savedAuthCode;
  }
  if (savedDBDir !== undefined) {
    process.env.DB_DIR = savedDBDir;
  }
});

// TESTS

test('rewindReportsForm displays a list of reports on a GET request', async () => {
  const result = await answer(null, '', 'GET');
  assert.equal(result.status, 'ok');
  assert.ok(result.answerPage);
  const html = parse(result.answerPage);
  assert.ok(html.querySelector('title'));
});

test('rewindReportsForm ignores a report query string on a GET request', async () => {
  const reportPath = path.join(reportsPath(), '260202T0000-new.json');
  const result = await answer(null, 'authCode=test-auth-code&report=260202T0000-new', 'GET');
  assert.equal(result.status, 'ok');
  // The report should NOT have been deleted by a mere GET request.
  await fs.access(reportPath);
});

test('rewindReportsForm returns an error for an invalid auth code on a POST request', async () => {
  const result = await answer(null, 'authCode=wrong&report=260202T0000-new', 'POST');
  assert.equal(result.status, 'error');
  assert.equal(result.message, 'Invalid request');
});

test('rewindReportsForm deletes nothing and says why when a submitted report is not deletable', async () => {
  // 999999T9999-nope does not exist, and 260101T0000-mix and 260202T0000-new are never both deletable with this form.
  for (const reports of [['999999T9999-nope'], ['260101T0000-mix', '260202T0000-new']]) {
    const search = `authCode=test-auth-code&${reports.map(report => `report=${report}`).join('&')}`;
    const result = await answer(null, search, 'POST');
    assert.equal(result.status, 'ok');
    const alert = parse(result.answerPage as string).querySelector('h1 + p.error[role="alert"]')?.text ?? '';
    assert.match(alert, /^Nothing was deleted, because report \S+ is not deletable with this form\./);
    await fs.access(path.join(reportsPath(), '260101T0000-mix.json'));
    await fs.access(path.join(reportsPath(), '260202T0000-new.json'));
  }
});

test('rewindReportsForm deletes a latest superseding report with valid auth code on a POST request', async () => {
  // 260202T0000-new is the latest report for its URL, superseding 260101T0000-mix.
  const reportPath = path.join(reportsPath(), '260202T0000-new.json');
  const backup = await fs.readFile(reportPath, 'utf8');
  try {
    const result = await answer(null, 'authCode=test-auth-code&report=260202T0000-new', 'POST');
    assert.equal(result.status, 'ok');
    await fs.access(reportPath).then(
      () => {throw new Error('Report should have been deleted');},
      () => {}
    );
  }
  finally {
    await fs.writeFile(reportPath, backup);
  }
});

test('rewindReportsForm returns an error when a report file is corrupt', {timeout: 500}, async () => {
  const reportPath = path.join(reportsPath(), '260101T0001-act.json');
  const backup = await fs.readFile(reportPath, 'utf8');
  try {
    await fs.writeFile(reportPath, 'not valid json');
    const result = await answer(null, '', 'GET');
    assert.equal(result.status, 'error');
  }
  finally {
    await fs.writeFile(reportPath, backup);
  }
});
