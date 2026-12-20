/*
  sharding.test.ts
  Tests of how Kilotest counts, awaits, and keeps the registrations of sharded jobs (see docs/decisions/016-sharding.md).
*/

// IMPORTS

import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {changeRegistry, getRegistry} from './registry.ts';
import {removeOrphans, submitTestRequest} from './testRequests.ts';
import {awaitJob, getJobsData, getJSON, jobsPath, reportShardsPath, unusableReportsPath} from './util.ts';

// CONSTANTS

const jobID = '261220T2300-shd';
const url = 'https://example.com/sharded';

// FUNCTIONS

// Runs an asynchronous function with DB_DIR pointing to a new copy of the fixture data directory, and then removes the copy.
const withDB = async (run: () => Promise<void>): Promise<void> => {
  const savedDBDir = process.env.DB_DIR;
  const dbDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kilotest-sharding-'));
  try {
    fs.cpSync(path.join(import.meta.dirname, 'test', 'fixtures', 'db'), dbDir, {recursive: true});
    for (const category of ['queue', 'claimed', 'failed']) {
      fs.mkdirSync(path.join(dbDir, 'jobs', category), {recursive: true});
    }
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
// Writes a file of shard m of 2 of the test job in a directory.
const writeShard = (dirPath: string, m: number, pageID = 'p-sharded'): void => {
  fs.mkdirSync(dirPath, {recursive: true});
  fs.writeFileSync(path.join(dirPath, `${jobID}-${m}of2.json`), getJSON({
    id: `${jobID}-${m}of2`, target: {what: 'Sharded', url}, sources: {pageID}
  }));
};
// Returns the path of a job directory.
const jobDir = (category: string) => path.join(jobsPath(), category);

// TESTS

test('getJobsData counts a sharded job once, as claimed if any shard is claimed', async () => {
  await withDB(async () => {
    writeShard(jobDir('queue'), 1);
    writeShard(jobDir('queue'), 2);
    assert.deepEqual(await getJobsData('queue'), [{pageID: 'p-sharded', url}]);
    assert.deepEqual(await getJobsData('claimed'), []);
    fs.renameSync(path.join(jobDir('queue'), `${jobID}-1of2.json`), path.join(jobDir('claimed'), `${jobID}-1of2.json`));
    assert.deepEqual(await getJobsData('queue'), []);
    writeShard(jobDir('claimed'), 2);
    assert.deepEqual(await getJobsData('claimed'), [{pageID: 'p-sharded', url}]);
  });
});

test('awaitJob follows the shards of a sharded job', async () => {
  await withDB(async () => {
    const savedTimeout = process.env.AWAIT_JOB_TIMEOUT_MS;
    process.env.AWAIT_JOB_TIMEOUT_MS = '1';
    try {
      assert.equal(await awaitJob(jobID), 'notFound');
      // A shard report awaiting its sibling keeps the job pending.
      writeShard(reportShardsPath(), 1);
      assert.equal(await awaitJob(jobID), 'timedOut');
      // A queued shard keeps the job pending.
      fs.rmSync(path.join(reportShardsPath(), `${jobID}-1of2.json`));
      writeShard(jobDir('queue'), 2);
      assert.equal(await awaitJob(jobID), 'timedOut');
      // An unusable shard report fails the job.
      writeShard(unusableReportsPath(), 1);
      assert.equal(await awaitJob(jobID), 'failed');
      // So does a failed shard job.
      fs.rmSync(path.join(unusableReportsPath(), `${jobID}-1of2.json`));
      writeShard(jobDir('failed'), 1);
      assert.equal(await awaitJob(jobID), 'failed');
      // An unusable report of an unsharded job with the same ID is not a shard and does not fail it.
      fs.rmSync(path.join(jobDir('failed'), `${jobID}-1of2.json`));
      fs.writeFileSync(path.join(unusableReportsPath(), `${jobID}.json`), '{}');
      assert.equal(await awaitJob(jobID), 'timedOut');
    }
    finally {
      if (savedTimeout === undefined) {
        delete process.env.AWAIT_JOB_TIMEOUT_MS;
      }
      else {
        process.env.AWAIT_JOB_TIMEOUT_MS = savedTimeout;
      }
    }
  });
});

test('the job-queue limit counts the shards of a job as one job', async () => {
  await withDB(async () => {
    const savedMax = process.env.JOB_QUEUE_MAX;
    process.env.JOB_QUEUE_MAX = '2';
    try {
      writeShard(jobDir('queue'), 1);
      writeShard(jobDir('queue'), 2);
      const submit = (pageName: string) => submitTestRequest({
        target: {siteID: 's-fixtur', pageName, url: `https://example.com/${pageName}`},
        reason: 'because accessibility matters here',
        reviewImmediately: true,
        via: 'API'
      });
      assert.equal((await submit('second')).result, 'ordered');
      assert.equal((await submit('third')).result, 'queueFull');
    }
    finally {
      if (savedMax === undefined) {
        delete process.env.JOB_QUEUE_MAX;
      }
      else {
        process.env.JOB_QUEUE_MAX = savedMax;
      }
    }
  });
});

test('a page with a report shard awaiting its siblings is not an orphan', async () => {
  await withDB(async () => {
    await changeRegistry(registry => {
      registry.sites['s-sharded'] = 'Sharded';
      registry.pages['p-sharded'] = {sites: ['s-sharded'], name: 'home', url};
      return {write: true, result: null};
    });
    writeShard(reportShardsPath(), 1);
    assert.deepEqual(await removeOrphans(), {pages: [], sites: []});
    fs.rmSync(path.join(reportShardsPath(), `${jobID}-1of2.json`));
    assert.equal((await removeOrphans()).pages.length, 1);
    assert.equal((await getRegistry()).pages['p-sharded'], undefined);
  });
});
