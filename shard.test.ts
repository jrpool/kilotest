/*
  shard.test.ts
  Tests for shard.ts.
*/

// IMPORTS

import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {getParentJobID, getShardID, isValidShardStarts, mergeShardReports, parseShardID, partitionJob} from './shard.ts';
import type {ShardableJob} from './shard.ts';
import type {Report} from './reportSchema.ts';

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

// Returns a report of shard m of 2 of a job.
const makeShardReport = (m: number, overrides: Record<string, unknown> = {}): Report => ({
  id: `${jobID}-${m}of2`,
  target: {what: 'Example', url: 'https://example.com/'},
  creationTimeStamp: '261220T2245',
  sources: {pageID: 'p-example', worker: `Worker ${m}`, assignmentTime: `2026-12-20T22:4${6 - m}:00Z`},
  acts: [],
  catalog: {},
  checkpoints: [{index: 0, elementCount: 10, testActs: [0]}],
  jobData: {
    endTime: `26-12-20T22:5${m}`,
    startTime: `26-12-20T22:4${7 - m}`,
    elapsedSeconds: 30 * m,
    logCount: m,
    toolTimes: {},
    preventions: {},
    catalogData: {elementCount: 10, entryCount: 0, checkpoints: {'0': {elementCount: 10, entryCount: 0}}, text: {}}
  },
  ...overrides
} as unknown as Report);
// Returns a test act with instances citing catalog indexes.
const makeAct = (which: string, catalogIndexes: (string | undefined)[]) => ({
  type: 'test',
  which,
  result: {standardResult: {instances: catalogIndexes.map(catalogIndex => ({
    ruleID: 'r', what: 'w', ordinalSeverity: 3, ...(catalogIndex === undefined ? {} : {catalogIndex})
  }))}}
});

test('mergeShardReports unites the catalogs, keeping the base indexes and reassigning the others', () => {
  const first = makeShardReport(1, {
    acts: [makeAct('testaro', ['0', '3', '7', undefined, '99'])],
    catalog: {
      '0': {tagName: 'HTML', pathID: '/html'},
      '3': {tagName: 'DIV', pathID: '/html/body/div[1]', text: 'Div'},
      '4': {tagName: 'H2', pathID: '/html/body/h2[1]'},
      '7': {tagName: 'SPAN', pathID: '/html/body/span[1]', headingIndex: '4'},
      '8': {tagName: 'P', pathID: '/html/body/p[2]', headingIndex: '2'}
    }
  });
  (first.jobData as any).catalogData.elementCount = 12;
  const second = makeShardReport(2, {
    acts: [makeAct('wave', ['0', '5'])],
    catalog: {
      '0': {tagName: 'HTML', pathID: '/html'},
      '5': {tagName: 'P', pathID: '/html/body/p[1]', text: 'P', textLinkable: true}
    }
  });
  const merged = mergeShardReports([first, second], jobID);
  assert.equal(merged.id, jobID);
  assert.deepEqual(Object.keys(merged.catalog), ['0', '5', '12', '13', '14', '15']);
  assert.equal(merged.catalog['12']!.pathID, '/html/body/div[1]');
  // An appended entry's heading is reassigned, or removed if the shard's catalog lacks it.
  assert.equal(merged.catalog['14']!.headingIndex, '13');
  assert.equal(merged.catalog['15']!.headingIndex, '');
  // The acts are concatenated in shard order, with the earlier shard's catalog indexes reassigned.
  assert.deepEqual(merged.acts.map(act => act.which), ['testaro', 'wave']);
  assert.deepEqual(
    merged.acts[0]!.result!.standardResult!.instances!.map(instance => instance.catalogIndex),
    ['0', '12', '14', undefined, '99']
  );
  assert.deepEqual(merged.acts[1]!.result!.standardResult!.instances!.map(instance => instance.catalogIndex), ['0', '5']);
  // The shards are unchanged.
  assert.equal(first.acts[0]!.result!.standardResult!.instances![1]!.catalogIndex, '3');
  const jobData = merged.jobData as any;
  assert.deepEqual(jobData.catalogData.tools.testaro, {instanceCount: 5, catalogCount: 4, catalogPercent: 80});
  assert.equal(jobData.catalogData.elementCount, 12);
  assert.equal(jobData.catalogData.entryCount, 6);
  assert.deepEqual(jobData.catalogData.text, {count: 2, countPercent: 33, linkableCount: 1, linkablePercent: 50});
  assert.deepEqual((merged as any).checkpoints[0].testActs, [0, 1]);
});

test('mergeShardReports derives the sources and job data from the shards', () => {
  const first = makeShardReport(1, {acts: [{type: 'test', which: 'testaro'}]});
  Object.assign(first.jobData, {toolTimes: {testaro: 40}, preventions: {testaro: 'Reason'}, visitLatency: 5});
  const second = makeShardReport(2, {acts: [{type: 'launch'}, {type: 'test', which: 'wave'}]});
  Object.assign(second.jobData, {toolTimes: {wave: 9}, visitLatency: 3});
  (second.sources as any).intervention = {action: 'retestShards', time: '2026-12-20T23:00:00Z'};
  const merged = mergeShardReports([first, second], jobID);
  const sources = merged.sources as any;
  assert.equal(sources.worker, 'Worker 1&Worker 2');
  assert.equal(sources.assignmentTime, '2026-12-20T22:44:00Z');
  assert.deepEqual(sources.intervention, {action: 'retestShards', time: '2026-12-20T23:00:00Z'});
  assert.deepEqual(sources.shards.map((shard: any) => [shard.id, shard.sources.worker, shard.jobData.elapsedSeconds]), [
    [`${jobID}-1of2`, 'Worker 1', 30], [`${jobID}-2of2`, 'Worker 2', 60]
  ]);
  assert.equal(sources.shards[0].jobData.catalogData.elementCount, 10);
  const jobData = merged.jobData as any;
  assert.equal(jobData.startTime, '26-12-20T22:45');
  assert.equal(jobData.endTime, '26-12-20T22:52');
  assert.equal(jobData.logCount, 3);
  assert.equal(jobData.elapsedSeconds, 60);
  assert.equal(jobData.visitLatency, 5);
  assert.deepEqual(jobData.toolTimes, {testaro: 40, wave: 9});
  assert.deepEqual(jobData.preventions, {testaro: 'Reason'});
  assert.deepEqual((merged as any).checkpoints[0].testActs, [0, 2]);
});

test('mergeShardReports tolerates shards lacking optional parts', () => {
  const bare = (m: number) => ({
    id: `${jobID}-${m}of2`,
    target: {what: 'Example', url: 'https://example.com/'},
    acts: [{type: 'test', which: m === 1 ? 'testaro' : 'wave'}],
    catalog: {},
    jobData: {endTime: '26-12-20T22:50'}
  } as unknown as Report);
  const merged = mergeShardReports([bare(1), bare(2)], jobID);
  const sources = merged.sources as any;
  assert.equal(sources.worker, '&');
  assert.equal(sources.assignmentTime, null);
  assert.equal(sources.intervention, undefined);
  assert.deepEqual(sources.shards[0].sources, {assignmentTime: null, worker: null});
  const jobData = merged.jobData as any;
  assert.equal(jobData.startTime, undefined);
  assert.deepEqual(jobData.toolTimes, {});
  assert.equal(jobData.catalogData.elementCount, 0);
  assert.equal((merged as any).checkpoints, undefined);
});
