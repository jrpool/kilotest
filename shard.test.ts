/*
  shard.test.ts
  Tests for shard.ts.
*/

// IMPORTS

import {test} from 'node:test';
import assert from 'node:assert/strict';
import {getMergeObstacle, mergeCatalogs, mergeShardReports} from './shard.ts';
import {getReportDefects} from './reportSchema.ts';
import type {Report} from './reportSchema.ts';

// HELPERS

// Returns a minimal shard report with one test act per tool, each citing the given catalog indexes.
const makeShard = (
  id: string,
  catalog: Record<string, {pathID: string; tagName: string; text?: string}>,
  tools: Record<string, string[]>,
  jobData: Record<string, unknown> = {}
): Report => ({
  id,
  creationTimeStamp: '261216T1559',
  executionTimeStamp: '261216T1559',
  target: {what: 'Example', url: 'https://example.com/'},
  acts: Object.entries(tools).map(([which, indexes]) => ({
    type: 'test',
    which,
    result: {
      standardResult: {
        instances: indexes.map(catalogIndex => ({ruleID: 'r', what: 'w', ordinalSeverity: 3, catalogIndex}))
      }
    }
  })),
  catalog,
  checkpoints: [{index: 0, elementCount: 10, testActs: Object.keys(tools).map((_, index) => index)}],
  jobData: {
    endTime: '26-12-16T16:00',
    startTime: '26-12-16T15:59',
    elapsedSeconds: 30,
    logCount: 2,
    toolTimes: Object.fromEntries(Object.keys(tools).map(which => [which, 1])),
    preventions: {},
    issuelessRules: [],
    catalogData: {elementCount: 10},
    ...jobData
  }
} as Report);

// TESTS

test('getMergeObstacle refuses too few shards, different targets, and more than 1 checkpoint', () => {
  const shard = makeShard('a', {}, {axe: []});
  assert.match(getMergeObstacle([shard]), /Fewer than 2/);
  const other = {...makeShard('b', {}, {testaro: []}), target: {what: 'Other', url: 'https://example.org/'}};
  assert.match(getMergeObstacle([shard, other]), /has target/);
  const interactive = {...makeShard('c', {}, {testaro: []}), checkpoints: [{index: 0}, {index: 1}]} as Report;
  assert.match(getMergeObstacle([shard, interactive]), /more than 1 checkpoint/);
  assert.equal(getMergeObstacle([shard, makeShard('d', {}, {testaro: []})]), '');
  assert.throws(() => mergeShardReports([shard], {id: 'm'}), /cannot be merged/);
});

test('mergeCatalogs matches by XPath and tag name, keeps free indexes, and remaps clashes', () => {
  const first = makeShard('a', {
    '1': {pathID: '/html/body/p[1]', tagName: 'P', text: 'One'},
    '2': {pathID: '/html/body/p[2]', tagName: 'P', text: 'Two'},
    '10': {pathID: '/html/body/div[9]', tagName: 'DIV'}
  }, {axe: ['1', '2', '10']});
  const second = makeShard('b', {
    // Same element, same index, changed text (e.g. a live region).
    '1': {pathID: '/html/body/p[1]', tagName: 'P', text: 'Uno'},
    // Same element at a different index.
    '5': {pathID: '/html/body/p[2]', tagName: 'P', text: 'Two'},
    // Different element at a free index.
    '3': {pathID: '/html/body/p[3]', tagName: 'P'},
    // Different element at a taken index (e.g. a stub that each shard numbered from the element count).
    '10': {pathID: '/html/body/span[1]', tagName: 'SPAN'}
  }, {testaro: ['1', '5', '3', '10']});
  const {catalog, remappings, stats} = mergeCatalogs([first, second]);
  assert.deepEqual(Object.keys(catalog).sort(), ['1', '10', '11', '2', '3']);
  assert.equal(catalog['1']!.text, 'One');
  assert.equal(catalog['11']!.pathID, '/html/body/span[1]');
  assert.deepEqual([...remappings[1]!], [['5', '2'], ['10', '11']]);
  assert.equal(remappings[0]!.size, 0);
  assert.deepEqual(stats, {matchedCount: 2, textMismatchCount: 1, remappedCount: 1});
});

test('mergeShardReports remaps instances and combines job data', () => {
  const first = makeShard('a', {
    '2': {pathID: '/html/body/p[2]', tagName: 'P', text: 'Two'},
    '10': {pathID: '/html/body/div[9]', tagName: 'DIV'}
  }, {axe: ['2', '10'], wave: []}, {toolTimes: {axe: 2, wave: 9}, elapsedSeconds: 20, logCount: 3});
  const second = {...makeShard('b', {
    '5': {pathID: '/html/body/p[2]', tagName: 'P', text: 'Two'},
    '10': {pathID: '/html/body/span[1]', tagName: 'SPAN'}
  }, {testaro: ['5', '10']}, {
    toolTimes: {testaro: 35},
    elapsedSeconds: 37,
    startTime: '26-12-16T15:58',
    aborted: true,
    abortedAct: 0,
    abortMessage: 'Stopped',
    issuelessRules: ['ruleX'],
    visitLatency: 21
  }), executionTimeStamp: '261216T1558'} as Report;
  const report = mergeShardReports([first, second], {id: 'merged'});
  assert.equal(getReportDefects(report), '');
  assert.equal(report.id, 'merged');
  assert.deepEqual(report.acts.map(act => act.which), ['axe', 'wave', 'testaro']);
  const instances = report.acts[2]!.result!.standardResult!.instances!;
  assert.deepEqual(instances.map(instance => instance.catalogIndex), ['2', '11']);
  // The input shards are not changed.
  assert.equal(second.acts[0]!.result!.standardResult!.instances![0]!.catalogIndex, '5');
  const jobData = report.jobData as Record<string, any>;
  assert.deepEqual(jobData.toolTimes, {axe: 2, wave: 9, testaro: 35});
  assert.equal(jobData.elapsedSeconds, undefined);
  assert.equal(jobData.visitLatency, undefined);
  assert.equal((report as any).executionTimeStamp, '261216T1558');
  assert.equal((report as any).creationTimeStamp, '261216T1559');
  assert.equal(jobData.logCount, 5);
  assert.equal(jobData.startTime, '26-12-16T15:58');
  assert.equal(jobData.aborted, true);
  assert.equal(jobData.abortedAct, 2);
  assert.equal(jobData.abortMessage, 'Stopped');
  assert.deepEqual(jobData.issuelessRules, ['ruleX']);
  assert.equal(jobData.catalogData.entryCount, 3);
  assert.equal(jobData.catalogData.elementCount, 10);
  assert.deepEqual(jobData.catalogData.tools.testaro, {instanceCount: 2, catalogCount: 2, catalogPercent: 100});
  assert.deepEqual(jobData.catalogData.tools.wave, {instanceCount: 0, catalogCount: 0, catalogPercent: null});
  assert.deepEqual(jobData.shardMerge, {
    shards: [{id: 'a', elapsedSeconds: 20}, {id: 'b', elapsedSeconds: 37, visitLatency: 21}],
    matchedCount: 1, textMismatchCount: 0, remappedCount: 1
  });
  assert.deepEqual((report as any).checkpoints[0].testActs, [0, 1, 2]);
});

test('mergeShardReports handles reports that lack optional parts', () => {
  const first = {
    id: 'a',
    target: {what: 'Example', url: 'https://example.com/'},
    acts: [{type: 'launch'}, {type: 'test', which: 'axe'}],
    catalog: {'1': {pathID: '/html/body/p[1]', tagName: 'P'}},
    checkpoints: [{index: 0, testActs: [1]}],
    jobData: {endTime: '26-12-16T16:00'}
  } as unknown as Report;
  const second = {
    id: 'b',
    target: {what: 'Example', url: 'https://example.com/'},
    acts: [{
      type: 'test',
      which: 'testaro',
      result: {standardResult: {instances: [
        {ruleID: 'r', what: 'w', ordinalSeverity: 3},
        {ruleID: 'r', what: 'w', ordinalSeverity: 3, catalogIndex: '2'},
        {ruleID: 'r', what: 'w', ordinalSeverity: 3, catalogIndex: '1'},
        {ruleID: 'r', what: 'w', ordinalSeverity: 3, catalogIndex: '9'}
      ]}}
    }],
    catalog: {
      '1': {pathID: '/html/body/div[1]', tagName: 'DIV'},
      '2': {pathID: '/html/body/p[1]', tagName: 'P'}
    },
    jobData: {aborted: true, abortedAct: 'unknown'}
  } as unknown as Report;
  const report = mergeShardReports([first, second], {id: 'm'});
  assert.deepEqual(report.acts.map(act => act.type), ['launch', 'test', 'test']);
  assert.deepEqual(
    report.acts[2]!.result!.standardResult!.instances!.map(instance => instance.catalogIndex),
    [undefined, '1', '3', '9']
  );
  // The checkpoint lists only the test acts.
  assert.deepEqual((report as any).checkpoints[0].testActs, [1, 2]);
  const jobData = report.jobData as Record<string, any>;
  assert.equal(jobData.endTime, '26-12-16T16:00');
  assert.equal(jobData.abortedAct, 'unknown');
  assert.equal(jobData.startTime, undefined);
  assert.deepEqual(jobData.shardMerge, {
    shards: [{id: 'a'}, {id: 'b'}], matchedCount: 1, textMismatchCount: 0, remappedCount: 1
  });
});
