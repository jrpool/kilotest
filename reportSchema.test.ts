/*
  reportSchema.test.ts
  Tests for reportSchema.ts, validating a real Testaro report and defective variants of it.
*/

// IMPORTS

import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {getReportDefects} from './reportSchema.ts';

// HELPER

// Returns a fresh copy of a real Testaro report (of https://example.com, with the worker’s self-reported agent label replaced by a placeholder), as produced by a worker and saved by Kilotest.
const getRealReport = (): any => JSON.parse(
  fs.readFileSync(path.join(import.meta.dirname, 'test/fixtures/testaroReport.json'), 'utf8')
);

// TESTS

test('getReportDefects finds no defect in a real Testaro report', () => {
  assert.equal(getReportDefects(getRealReport()), '');
});

test('getReportDefects allows a null or absent ordinalSeverity, as in some qualWeb instances', () => {
  const report = getRealReport();
  const [first, second] = report.acts.find((act: any) => act.which === 'qualWeb').result.standardResult.instances;
  first.ordinalSeverity = null;
  delete second.ordinalSeverity;
  assert.equal(getReportDefects(report), '');
});

test('getReportDefects reports a test act naming an unknown rule engine or none', () => {
  const report = getRealReport();
  report.acts[0].which = 'unknownEngine';
  delete report.acts[1].which;
  const defects = getReportDefects(report);
  assert.match(defects, /acts\[0\]/);
  assert.match(defects, /acts\[1\]/);
  assert.equal(defects.match(/A test act names no known rule engine/g)?.length, 2);
});

test('getReportDefects reports an invalid job end time', () => {
  const report = getRealReport();
  report.jobData.endTime = 'not a time';
  assert.match(getReportDefects(report), /The job end time is invalid/);
});

test('getReportDefects reports a missing catalog and an instance without a rule identifier', () => {
  const report = getRealReport();
  delete report.catalog;
  delete report.acts.find((act: any) => act.which === 'axe').result.standardResult.instances[0].ruleID;
  const defects = getReportDefects(report);
  assert.match(defects, /catalog/);
  assert.match(defects, /ruleID/);
});

test('getReportDefects truncates a long description of defects', () => {
  const report = getRealReport();
  for (const act of report.acts) {
    for (const instance of act.result.standardResult.instances ?? []) {
      instance.ruleID = 0;
    }
  }
  assert.equal(getReportDefects(report).length, 1000);
});
