/*
  shard.test.ts
  Tests for shard.ts.
*/

// IMPORTS

import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {getParentJobID, getShardID, isValidShardStarts, parseShardID, partitionJob} from './shard.ts';
import type {ShardableJob} from './shard.ts';

// CONSTANTS

const jobID = '261220T2245-abc';

// FUNCTIONS

// Returns a job with test acts of rule engines and a shardStarts value.
const makeJob = (engines: string[], shardStarts?: unknown): ShardableJob => ({
  id: jobID,
  what: 'A job',
  sources: shardStarts === undefined ? {application: 'Kilotest'} : {application: 'Kilotest', shardStarts},
  acts: engines.map(which => ({type: 'test', which}))
});

// TESTS

test('shard IDs are made and parsed', () => {
  assert.equal(getShardID(jobID, 2, 3), `${jobID}-2of3`);
  assert.deepEqual(parseShardID(`${jobID}-2of3`), {jobID, m: 2, n: 3});
  assert.deepEqual(parseShardID(`${jobID}-12of12`), {jobID, m: 12, n: 12});
  for (const id of [jobID, `${jobID}-3of2`, `${jobID}-1of1`, `${jobID}-0of2`, 'abc-1of2', `${jobID}-1of2x`]) {
    assert.equal(parseShardID(id), null, id);
  }
  assert.equal(getParentJobID(`${jobID}-1of2`), jobID);
  assert.equal(getParentJobID(jobID), jobID);
});

test('isValidShardStarts accepts only a non-empty subsequence of the distinct engines after the first', () => {
  const engines = ['testaro', 'wave', 'alfa', 'axe'];
  assert.equal(isValidShardStarts(makeJob(engines, ['wave'])), true);
  assert.equal(isValidShardStarts(makeJob(engines, ['wave', 'axe'])), true);
  for (const shardStarts of [undefined, 'wave', [], ['testaro'], ['axe', 'wave'], ['wave', 'wave'], ['nuVal'], [1]]) {
    assert.equal(isValidShardStarts(makeJob(engines, shardStarts)), false, JSON.stringify(shardStarts));
  }
  // An engine that also has the first test act is not a valid start, even where it has a later test act too.
  assert.equal(isValidShardStarts(makeJob(['wave', 'alfa', 'wave'], ['wave'])), false);
  // A job with no test acts has no valid start.
  assert.equal(isValidShardStarts(makeJob([], ['wave'])), false);
});

test('the shardStarts value of the job template is valid', () => {
  const template: ShardableJob = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, 'job.json'), 'utf8'));
  assert.equal(isValidShardStarts(template), true);
  const shards = partitionJob(template);
  assert.deepEqual(shards.map(shard => shard.acts.map(act => act.which)), [
    ['testaro'],
    ['wave', 'alfa', 'aslint', 'axe', 'ed11y', 'htmlcs', 'ibm', 'nuVal', 'nuVnu', 'pour', 'qualWeb', 'surea11y']
  ]);
});

test('partitionJob divides a job at its shard starts and refuses an invalid value', () => {
  const job = makeJob(['testaro', 'wave', 'alfa', 'axe'], ['wave', 'axe']);
  job.acts.unshift({type: 'launch'});
  const shards = partitionJob(job);
  assert.deepEqual(shards.map(shard => shard.id), [`${jobID}-1of3`, `${jobID}-2of3`, `${jobID}-3of3`]);
  assert.deepEqual(shards.map(shard => shard.acts.map(act => act.which ?? act.type)), [
    ['launch', 'testaro'], ['wave', 'alfa'], ['axe']
  ]);
  assert.equal(shards[1]!.what, 'A job');
  // The shards are copies: changing one changes neither the job nor another shard.
  shards[0]!.sources!.application = 'Changed';
  assert.equal(job.sources!.application, 'Kilotest');
  assert.equal(shards[1]!.sources!.application, 'Kilotest');
  assert.throws(() => partitionJob(makeJob(['testaro', 'wave'], ['testaro'])), /invalid sources.shardStarts/);
});
