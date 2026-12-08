/*
  util.test.ts
  Tests for api/util.ts.
*/

// IMPORTS

import {test} from 'node:test';
import assert from 'node:assert/strict';

// Blank the alert configuration unconditionally, before ../util.ts (which
// testRequests.ts calls sendAlert from) is ever imported below, so this file sends
// no real alert emails even when run directly (e.g. `npx tsx --test api/util.test.ts`)
// rather than via `npm test`, which normally guards against this via test/setup.ts.
for (const key of ['MANAGER_EMAIL', 'ALERT_API_HOST', 'ALERT_API_PATH', 'ALERT_API_KEY', 'ALERT_FROM']) {
  process.env[key] = '';
}

import {compareIssuePriority, getReportBasics, getResponseMetadata, getRuleEngineFacts, getRuleEnginesFacts, getIssueSpec, getToolsFacts} from './util.ts';
import {toolsFactsSchema} from './schemas.ts';

// SETUP

const savedDBDir = process.env.DB_DIR;

test('getRuleEngineFacts returns the name and sponsor of a known rule engine', () => {
  const facts = getRuleEngineFacts('axe');
  assert.deepEqual(facts, {
    identifier: 'axe',
    name: 'Axe',
    sponsor: 'Deque'
  });
});

test('getRuleEngineFacts returns nulls for name and sponsor of an unknown rule engine', () => {
  const facts = getRuleEngineFacts('nonexistentEngine');
  assert.deepEqual(facts, {
    identifier: 'nonexistentEngine',
    name: null,
    sponsor: null
  });
});

test('getRuleEnginesFacts returns facts sorted alphabetically by name', () => {
  // Names: ibm -> "Accessibility Checker", axe -> "Axe", wave -> "WAVE".
  const facts = getRuleEnginesFacts(new Set(['wave', 'axe', 'ibm']));
  assert.deepEqual(facts.map(fact => fact.identifier), ['ibm', 'axe', 'wave']);
  assert.deepEqual(facts.map(fact => fact.name), ['Accessibility Checker', 'Axe', 'WAVE']);
});

test('getRuleEnginesFacts returns an empty array for an empty set', () => {
  const facts = getRuleEnginesFacts(new Set());
  assert.deepEqual(facts, []);
});

test('getIssueSpec returns a specification for a known non-ignorable issue', () => {
  const spec = getIssueSpec('linkNoText');
  assert.ok(spec);
  assert.ok(spec.summary);
  assert.ok(spec.wcag);
  assert.ok([1, 2, 3, 4].includes(spec.weight));
  assert.ok(spec.why);
});

test('getIssueSpec returns null for an unknown issue ID', () => {
  const spec = getIssueSpec('nonexistentIssue');
  assert.equal(spec, null);
});

test('getIssueSpec returns null for the ignorable issue ID', () => {
  const spec = getIssueSpec('ignorable');
  assert.equal(spec, null);
});

test('getReportBasics returns an error for a nonexistent report', async () => {
  process.env.DB_DIR = (await import('../test/dbFixture.ts')).fixtureDBDir;
  const basics: any = await getReportBasics('999999T9999-xyz');
  assert.ok(basics.error);
  if (savedDBDir !== undefined) {
    process.env.DB_DIR = savedDBDir;
  }
  else {
    delete process.env.DB_DIR;
  }
});

test('getReportBasics returns an error for a report whose extract cannot be read', async () => {
  process.env.DB_DIR = (await import('../test/dbFixture.ts')).fixtureDBDir;
  const fs = await import('node:fs/promises');
  const path = await import('node:path');
  const reportPath = path.join(process.env.DB_DIR, 'reports', '888888T8888-bad.json');
  await fs.writeFile(reportPath, '{"malformed": true}\n');
  try {
    const basics: any = await getReportBasics('888888T8888-bad');
    assert.ok(basics.error);
  }
  finally {
    await fs.unlink(reportPath);
    if (savedDBDir !== undefined) {
      process.env.DB_DIR = savedDBDir;
    }
    else {
      delete process.env.DB_DIR;
    }
  }
});

test('getReportBasics describes the page of a report by the registry, or by the report if the page is not registered', async () => {
  const fs = await import('node:fs/promises');
  const path = await import('node:path');
  const dbDir = (await import('../test/dbFixture.ts')).fixtureDBDir;
  process.env.DB_DIR = dbDir;
  const registryPath = path.join(dbDir, 'registry.json');
  const original = await fs.readFile(registryPath, 'utf8');
  try {
    const registered: any = await getReportBasics('260101T0000-mix');
    assert.deepEqual(registered['tested web page'], {
      identifier: 'p-mixedout',
      name: 'Mixed Outcomes',
      sites: [{identifier: 's-fixtur', name: 'Fixture Site'}],
      URL: 'https://example.com/mixed'
    });
    const registry = JSON.parse(original);
    delete registry.pages['p-mixedout'];
    await fs.writeFile(registryPath, JSON.stringify(registry));
    const unregistered: any = await getReportBasics('260101T0000-mix');
    assert.deepEqual(unregistered['tested web page'], {
      identifier: 'p-mixedout', name: 'Mixed Outcomes', sites: [], URL: 'https://example.com/mixed'
    });
  }
  finally {
    await fs.writeFile(registryPath, original);
    if (savedDBDir !== undefined) {
      process.env.DB_DIR = savedDBDir;
    }
    else {
      delete process.env.DB_DIR;
    }
  }
});

test('getResponseMetadata returns an identifier and date string', () => {
  const meta = getResponseMetadata();
  assert.ok(meta.identifier);
  assert.ok(meta.identifier.includes('-'));
  assert.ok(meta['date and time']);
  assert.equal(typeof meta['date and time'], 'string');
});

test('getToolsFacts returns facts about the Kilotest tool collection', () => {
  const facts = getToolsFacts();
  assert.equal(facts.name, 'Kilotest');
  assert.ok(facts.description);
  assert.ok(facts.description['what Kilotest does']);
  assert.ok(facts.description['how to retrieve findings']);
  assert.ok(facts.description['how to generate more findings']);
});

test('getToolsFacts output conforms to toolsFactsSchema', () => {
  // parse() catches missing or mistyped keys, and comparing the parsed result to
  // the original catches extra keys that zod strips but that the strict JSON
  // schema advertised to MCP clients (additionalProperties: false) rejects.
  const facts = getToolsFacts();
  assert.deepEqual(toolsFactsSchema.parse(facts), facts);
});

test('compareIssuePriority sorts issues by priority, highest first, and then by summary', () => {
  const issues = [
    {weight: 1, summary: 'b'},
    {weight: 4, summary: 'z'},
    {weight: 1, summary: 'A'},
    {weight: 4, summary: 'c'}
  ];
  assert.deepEqual(issues.sort(compareIssuePriority), [
    {weight: 4, summary: 'c'},
    {weight: 4, summary: 'z'},
    {weight: 1, summary: 'A'},
    {weight: 1, summary: 'b'}
  ]);
});
