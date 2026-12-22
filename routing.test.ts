/*
  routing.test.ts
  Integration tests for HTTP routing in index.js, verifying that POST-only API services reject GET requests.
*/

// IMPORTS

import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {requestHandler} from './index.ts';

// CONSTANTS

const port = 3999;

// SETUP AND TEARDOWN

const savedDBDir = process.env.DB_DIR;
let server: http.Server;

before(async () => {
  process.env.DB_DIR = (await import('./test/dbFixture.ts')).fixtureDBDir;
  server = http.createServer(requestHandler);
  await new Promise<void>(resolve => server.listen(port, () => resolve()));
});

after(async () => {
  if (savedDBDir !== undefined) {
    process.env.DB_DIR = savedDBDir;
  }
  else {
    delete process.env.DB_DIR;
  }
  server.closeAllConnections?.();
  await new Promise<void>(resolve => {
    const timer = setTimeout(() => {
      server.closeAllConnections?.();
      resolve();
    }, 1000);
    server.close(() => {
      clearTimeout(timer);
      resolve();
    });
  });
});

// HELPERS

// Sends a GET request and returns the response body as a string.
const get = (requestPath: string): Promise<any> => new Promise((resolve, reject) => {
  http.request({method: 'GET', host: 'localhost', port, path: requestPath}, response => {
    const chunks: any[] = [];
    response.on('data', chunk => chunks.push(chunk));
    response.on('end', () => {
      resolve({statusCode: response.statusCode, body: chunks.join('')});
    });
  })
  .on('error', reject)
  .end();
});

// TESTS

test('GET /api/requestNewTest returns an error, not a test-request response', async () => {
  const result = await get('/api/requestNewTest');
  assert.ok(result.body.includes('Invalid service request'));
});

test('GET /api/requestRetest returns an error, not a retest-request response', async () => {
  const result = await get('/api/requestRetest/260101T0001-act');
  assert.ok(result.body.includes('Invalid service request'));
});

test('GET /api/requestFeature returns an error, not a feature-request response', async () => {
  const result = await get('/api/requestFeature');
  assert.ok(result.body.includes('Invalid service request'));
});

test('GET /api/listPages/s-fixtur returns a valid JSON response', async () => {
  const result = await get('/api/listPages/s-fixtur');
  const body = JSON.parse(result.body);
  assert.equal(body['tool name'], 'listPages');
  const pages = body['response content']['basics about all tested pages of the site'];
  assert.equal(pages.length, 7);
});
