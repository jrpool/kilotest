/*
  abandonShardForm.test.ts
  Unit tests for web/abandonShardForm/index.ts.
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
const jobID = '261220T2330-abn';
const reportShardsDir = path.join(fixtureDBDir, 'reportShards');
const unusableDir = path.join(fixtureDBDir, 'unusableReports');

// FUNCTIONS

// Writes report shard m of 2 of the test job.
const writeShard = async (m: number) => {
  await fs.writeFile(path.join(reportShardsDir, `${jobID}-${m}of2.json`), JSON.stringify({
    id: `${jobID}-${m}of2`, target: {what: 'Fixture Site Mixed Outcomes', url: 'https://example.com/mixed'}, sources: {pageID: 'p-mixedout'}
  }));
};
// Returns the names of the files in a directory.
const list = async (dirPath: string) => (await fs.readdir(dirPath).catch(() => [] as string[])).sort();

// SETUP AND TEARDOWN

before(() => {
  process.env.AUTH_CODE = 'test-auth-code';
  process.env.DB_DIR = fixtureDBDir;
});

beforeEach(async () => {
  for (const dirPath of [reportShardsDir, unusableDir]) {
    await fs.rm(dirPath, {recursive: true, force: true});
  }
  await fs.mkdir(reportShardsDir, {recursive: true});
});

after(async () => {
  process.env.AUTH_CODE = savedAuthCode;
  process.env.DB_DIR = savedDBDir;
  await fs.rm(unusableDir, {recursive: true, force: true});
  await fs.mkdir(unusableDir, {recursive: true});
});

// TESTS

test('abandonShardForm says when no report shard awaits merger', async () => {
  // A file that is not a report shard is ignored.
  await fs.writeFile(path.join(reportShardsDir, 'notes.txt'), 'not a shard');
  const result: any = await answer(null, '', 'GET');
  assert.equal(result.status, 'ok');
  assert.ok(result.answerPage.includes('There are no report shards to abandon.'));
  assert.ok(result.answerPage.includes('disabled'));
});

test('abandonShardForm lists the report shards awaiting merger', async () => {
  await writeShard(1);
  const result: any = await answer(null, `shard=${jobID}-1of2`, 'GET');
  const checkbox = parse(result.answerPage).querySelector(`input[name="shard"][value="${jobID}-1of2"]`);
  assert.ok(checkbox);
  assert.ok((checkbox.parentNode?.text ?? '').includes('received'));
  // A GET request processes nothing.
  assert.deepEqual(await list(reportShardsDir), [`${jobID}-1of2.json`]);
});

test('abandonShardForm refuses an invalid authorization code and a shard not awaiting merger', async () => {
  await writeShard(1);
  assert.deepEqual(await answer(null, `authCode=bad&shard=${jobID}-1of2`, 'POST'), {status: 'error', message: 'Invalid request'});
  const result: any = await answer(null, `authCode=test-auth-code&shard=${jobID}-1of2&shard=${jobID}-2of2`, 'POST');
  assert.ok(result.answerPage.includes(`Nothing was abandoned, because report shard ${jobID}-2of2`));
  assert.deepEqual(await list(reportShardsDir), [`${jobID}-1of2.json`]);
});

test('abandonShardForm moves the selected report shards to the unusable reports', async () => {
  await writeShard(1);
  await writeShard(2);
  const one: any = await answer(null, `authCode=test-auth-code&shard=${jobID}-1of2`, 'POST');
  assert.ok(one.answerPage.includes(`Abandoned 1 report shard: ${jobID}-1of2.`));
  const two: any = await answer(null, `authCode=test-auth-code&shard=${jobID}-2of2`, 'POST');
  assert.ok(two.answerPage.includes('Abandoned 1 report shard'));
  assert.deepEqual(await list(reportShardsDir), []);
  assert.deepEqual(await list(unusableDir), [`${jobID}-1of2.json`, `${jobID}-2of2.json`]);
});

test('abandonShardForm abandons several shards at once and reports a failure', async () => {
  await writeShard(1);
  await writeShard(2);
  const both: any = await answer(null, `authCode=test-auth-code&shard=${jobID}-1of2&shard=${jobID}-2of2`, 'POST');
  assert.ok(both.answerPage.includes('Abandoned 2 report shards'));
  // A failure to move a shard is reported.
  await writeShard(1);
  await fs.rm(unusableDir, {recursive: true, force: true});
  await fs.writeFile(unusableDir, 'not a directory');
  try {
    const failed: any = await answer(null, `authCode=test-auth-code&shard=${jobID}-1of2`, 'POST');
    assert.equal(failed.status, 'error');
    assert.match(failed.message, /Abandoning report shards failed/);
  }
  finally {
    await fs.rm(unusableDir, {force: true});
  }
});
