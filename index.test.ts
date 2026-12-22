/*
  index.test.ts
  Integration tests for index.js requestHandler, covering GET routes, POST routes,
  error paths, worker authentication, and helper function behavior.
*/

// ENVIRONMENT (the test environment configuration; all modules now read
// process.env at call time, so load order no longer matters.)

import path from 'node:path';
import {fixtureDBDir} from './test/dbFixture.ts';

const testCommentsDir = path.join(import.meta.dirname, 'test/fixtures/comments');
process.env.DB_DIR = fixtureDBDir;
process.env.AUTH_CODE = 'test-auth-code';
process.env.TUTORIAL_WEB_COMMENTS_PATH = path.join(testCommentsDir, 'tutorialWeb.json');
process.env.TUTORIAL_AI_COMMENTS_PATH = path.join(testCommentsDir, 'tutorialAI.json');
process.env.FEATURE_REQUESTS_PATH = path.join(testCommentsDir, 'featureRequests.json');
process.env.TESTARO_WORKERS = JSON.stringify({
  worker1: {secret: 'secret1', name: 'Worker One'}
});
// Allow internal targets by default, so tests that submit an ordinary https://example.com/...
// URL do not depend on real DNS/network access to pass the resolution check that
// isAllowedTarget performs. Tests of the check itself (below) override this per test.
process.env.ALLOW_INTERNAL_TARGETS = 'true';
// Blank the alert configuration unconditionally, so this file sends no real alert
// emails (e.g. from the requestNewTest/requestRetest/tutorial-comment tests below) even
// when run directly (e.g. `npx tsx --test index.test.ts`) rather than via `npm test`,
// which normally guards against this by --require-ing test/setup.ts first. dotenv does
// not override an already-set env var, so setting these here, before index.ts is ever
// imported, prevents a real .env file's alert credentials from ever taking effect.
for (const key of ['MANAGER_EMAIL', 'ALERT_API_HOST', 'ALERT_API_PATH', 'ALERT_API_KEY', 'ALERT_FROM']) {
  process.env[key] = '';
}

// IMPORTS

import {test, before, beforeEach, after} from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs/promises';
import * as indexModule from './index.ts';
import {getLinkSegment} from './web/signedLinks.ts';
import {forgetJobRequests, getActiveWorkerCount, recordJobRequest} from './workerActivity.ts';
import {getWorkerNames} from './worker/index.ts';
const {requestHandler, routes, serveError, startServer, runIfMain, isPathAllowed, getAbuseError} = indexModule;

// CONSTANTS

const port = 3997;
const testRequestsPath = path.join(fixtureDBDir, 'jobs', 'testRequests.json');
// Returns the identifier of the first request awaiting approval for a URL.
const getPendingRequestID = async (url: string): Promise<string> => JSON.parse(
  await fs.readFile(testRequestsPath, 'utf8')
)[url][0].id;
const metricsPath = path.join(fixtureDBDir, 'metrics.json');

// SETUP AND TEARDOWN

let server: http.Server;

before(async () => {
  server = http.createServer(requestHandler);
  await new Promise<void>(resolve => server.listen(port, () => resolve()));
});

// Restore testRequests.json and clean job directories before each test, so tests do not depend on execution order.
beforeEach(async () => {
  await fs.writeFile(testRequestsPath, '{}\n');
  for (const sub of ['claimed', 'queue', 'failed']) {
    const dir = path.join(fixtureDBDir, 'jobs', sub);
    await fs.mkdir(dir, {recursive: true});
    const files = await fs.readdir(dir).catch(() => []);
    for (const file of files) {
      await fs.unlink(path.join(dir, file)).catch(() => {});
    }
  }
  // Create test comments directory and reset test comment files so tests start clean.
  await fs.mkdir(testCommentsDir, {recursive: true});
  await fs.writeFile(path.join(testCommentsDir, 'tutorialWeb.json'), '[]\n');
  await fs.writeFile(path.join(testCommentsDir, 'tutorialAI.json'), '[]\n');
  await fs.writeFile(path.join(testCommentsDir, 'featureRequests.json'), '[]\n');
});

after(async () => {
  // Close all idle connections, then close the server with a timeout.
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
  // Restore testRequests.json and clean job directories after running.
  await fs.writeFile(testRequestsPath, '{}\n');
  for (const sub of ['claimed', 'queue', 'failed']) {
    const dir = path.join(fixtureDBDir, 'jobs', sub);
    await fs.mkdir(dir, {recursive: true});
    const files = await fs.readdir(dir).catch(() => []);
    for (const file of files) {
      await fs.unlink(path.join(dir, file)).catch(() => {});
    }
  }
});

// CONSTANTS

const uniqueStamp = Date.now();

// HELPERS

const request = (method: string, requestPath: string, body: any = null, headers: any = {}): Promise<any> => new Promise((resolve, reject) => {
  const options = {method, host: 'localhost', port, path: requestPath, headers: {...headers}};
  let bodyData = '';
  if (body) {
    if (typeof body === 'object') {
      bodyData = JSON.stringify(body);
      options.headers['content-type'] = options.headers['content-type'] || 'application/json';
    }
    else {
      bodyData = body;
    }
    options.headers['content-length'] = Buffer.byteLength(bodyData);
  }
  const req = http.request(options, response => {
    const chunks: Buffer[] = [];
    response.on('data', chunk => chunks.push(chunk));
    response.on('end', () => {
      resolve({statusCode: response.statusCode, headers: response.headers, body: Buffer.concat(chunks).toString()});
    });
  });
  req.on('error', reject);
  req.end(bodyData || '');
});

const formRequest = (method: string, requestPath: string, formData: any, headers: any = {}): Promise<any> => new Promise((resolve, reject) => {
  const body = new URLSearchParams(formData).toString();
  const options = {
    method,
    host: 'localhost',
    port,
    path: requestPath,
    headers: {
      ...headers,
      'content-type': 'application/x-www-form-urlencoded',
      'content-length': Buffer.byteLength(body)
    }
  };
  const req = http.request(options, response => {
    const chunks: Buffer[] = [];
    response.on('data', chunk => chunks.push(chunk));
    response.on('end', () => {
      resolve({statusCode: response.statusCode, headers: response.headers, body: Buffer.concat(chunks).toString()});
    });
  });
  req.on('error', reject);
  req.end(body);
});

const jsonBody = (res: any) => {
  try {
    return JSON.parse(res.body);
  }
  catch {
    return null;
  }
};
// Returns the current count for a metrics category and name, or 0 if the file or the
// entry is absent (the file does not exist until the first metric is recorded).
const getMetricCount = async (category: string, name: string): Promise<number> => {
  let metricsJSON: string;
  try {
    metricsJSON = await fs.readFile(metricsPath, 'utf8');
  }
  catch {
    return 0;
  }
  const metrics = JSON.parse(metricsJSON);
  return metrics[category][name] ?? 0;
};
// Returns the current managerActivity ok/error count for a page name, or 0 if absent.
const getManagerActivityCount = async (name: string, outcome: 'ok' | 'error'): Promise<number> => {
  let metricsJSON: string;
  try {
    metricsJSON = await fs.readFile(metricsPath, 'utf8');
  }
  catch {
    return 0;
  }
  const metrics = JSON.parse(metricsJSON);
  return metrics.managerActivity[name]?.[outcome] ?? 0;
};

// TESTS: routes table

test('routes has GET and POST arrays', () => {
  assert.ok(Array.isArray(routes.GET));
  assert.ok(Array.isArray(routes.POST));
});

// TESTS: smoke-test short-circuit

test('GET with x-kilotest-smoke header returns a perfunctory 200', async () => {
  const res = await request('GET', '/api/listPages', null, {'x-kilotest-smoke': '1'});
  assert.equal(res.statusCode, 200);
  assert.equal(res.body, '{}');
});

test('POST with x-kilotest-smoke header returns a perfunctory 200', async () => {
  const res = await request('POST', '/api/requestFeature', {}, {'x-kilotest-smoke': '1'});
  assert.equal(res.statusCode, 200);
  assert.equal(res.body, '{}');
});

test('GET without x-kilotest-smoke header executes the handler', async () => {
  const res = await request('GET', '/api/listPages');
  assert.equal(res.statusCode, 200);
  assert.notEqual(res.body, '{}');
});

// TESTS: GET routes

test('GET / serves the home page as HTML', async () => {
  const res = await request('GET', '/');
  assert.equal(res.statusCode, 200);
  assert.ok(res.headers['content-type'].includes('text/html'));
  assert.ok(res.body.includes('<html'));
});

test('GET /index.html serves the home page', async () => {
  const res = await request('GET', '/index.html');
  assert.equal(res.statusCode, 200);
  assert.ok(res.headers['content-type'].includes('text/html'));
});

// TESTS: HEAD routes

test('HEAD / returns the same status and headers as GET /, with no body', async () => {
  const getRes = await request('GET', '/');
  const headRes = await request('HEAD', '/');
  assert.equal(headRes.statusCode, getRes.statusCode);
  assert.equal(headRes.headers['content-type'], getRes.headers['content-type']);
  assert.equal(headRes.body, '');
});

test('HEAD /index.html returns the same status and headers as GET /, with no body', async () => {
  const getRes = await request('GET', '/');
  const headRes = await request('HEAD', '/index.html');
  assert.equal(headRes.statusCode, getRes.statusCode);
  assert.equal(headRes.headers['content-type'], getRes.headers['content-type']);
  assert.equal(headRes.body, '');
});

test('HEAD /robots.txt returns an invalid HEAD request error, since only the home page supports HEAD', async () => {
  const res = await request('HEAD', '/robots.txt');
  assert.equal(res.statusCode, 400);
  assert.equal(res.body, '');
});

test('GET /robots.txt serves the robots file as text', async () => {
  const res = await request('GET', '/robots.txt');
  assert.equal(res.statusCode, 200);
  assert.ok(res.headers['content-type'].includes('text/plain'));
  assert.ok(res.body.length > 0);
});

test('GET /openapi.yaml serves the OpenAPI spec as YAML', async () => {
  const res = await request('GET', '/openapi.yaml');
  assert.equal(res.statusCode, 200);
  assert.ok(res.headers['content-type'].includes('text/yaml'));
  assert.ok(res.body.includes('openapi'));
});

test('GET /openapi.json redirects to /openapi.yaml', async () => {
  const res = await request('GET', '/openapi.json');
  assert.equal(res.statusCode, 301);
  assert.equal(res.headers.location, '/openapi.yaml');
});

test('GET /swagger.yaml redirects to /openapi.yaml', async () => {
  const res = await request('GET', '/swagger.yaml');
  assert.equal(res.statusCode, 301);
  assert.equal(res.headers.location, '/openapi.yaml');
});

test('GET /listRuleMatches.html with a minPages query redirects to the path with the minimum as its tail', async () => {
  const res = await request('GET', '/listRuleMatches.html?minPages=5');
  assert.equal(res.statusCode, 301);
  assert.equal(res.headers.location, '/listRuleMatches.html/5');
});

test('GET /listRuleMatches.html with the default minimum in the query or path redirects to the bare path', async () => {
  for (const requestPath of ['/listRuleMatches.html?minPages=3', '/listRuleMatches.html/3']) {
    const res = await request('GET', requestPath);
    assert.equal(res.statusCode, 301, requestPath);
    assert.equal(res.headers.location, '/listRuleMatches.html', requestPath);
  }
});

test('GET /listRuleMatches.html with another query parameter redirects to the bare path', async () => {
  const res = await request('GET', '/listRuleMatches.html?x=5');
  assert.equal(res.statusCode, 301);
  assert.equal(res.headers.location, '/listRuleMatches.html');
});

test('GET /listRuleMatches.html with a minimum as its tail serves the page', async () => {
  const res = await request('GET', '/listRuleMatches.html/5');
  assert.equal(res.statusCode, 200);
  assert.ok(res.headers['content-type'].includes('text/html'));
});

test('GET /swagger.json redirects to /openapi.yaml', async () => {
  const res = await request('GET', '/swagger.json');
  assert.equal(res.statusCode, 301);
  assert.equal(res.headers.location, '/openapi.yaml');
});

test('GET /api-docs redirects to /openapi.yaml', async () => {
  const res = await request('GET', '/api-docs');
  assert.equal(res.statusCode, 301);
  assert.equal(res.headers.location, '/openapi.yaml');
});

test('GET /llms.txt serves the LLM summary as text', async () => {
  const res = await request('GET', '/llms.txt');
  assert.equal(res.statusCode, 200);
  assert.ok(res.headers['content-type'].includes('text/plain'));
  assert.ok(res.body.length > 0);
});

test('GET /llms-full.txt serves the LLM detailed guide as text', async () => {
  const res = await request('GET', '/llms-full.txt');
  assert.equal(res.statusCode, 200);
  assert.ok(res.headers['content-type'].includes('text/plain'));
  assert.ok(res.body.length > 0);
});

test('GET /capability.md serves the capability manifest as markdown', async () => {
  const res = await request('GET', '/capability.md');
  assert.equal(res.statusCode, 200);
  assert.ok(res.headers['content-type'].includes('text/markdown'));
  assert.ok(res.body.length > 0);
});

test('GET /sitemap.xml serves the sitemap as XML', async () => {
  const res = await request('GET', '/sitemap.xml');
  assert.equal(res.statusCode, 200);
  assert.ok(res.headers['content-type'].includes('application/xml'));
  assert.ok(res.body.includes('<urlset') || res.body.includes('<?xml'));
});

test('GET /style.css serves the stylesheet as CSS', async () => {
  const res = await request('GET', '/style.css');
  assert.equal(res.statusCode, 200);
  assert.ok(res.headers['content-type'].includes('text/css'));
});

test('GET /favicon.ico serves the logo as SVG', async () => {
  const res = await request('GET', '/favicon.ico');
  assert.equal(res.statusCode, 200);
  assert.ok(res.headers['content-type'].includes('image/svg+xml'));
});

test('GET /favicon.svg serves the logo as SVG', async () => {
  const res = await request('GET', '/favicon.svg');
  assert.equal(res.statusCode, 200);
  assert.ok(res.headers['content-type'].includes('image/svg+xml'));
});

test('GET /exemplars/index.html serves the exemplar landing page as HTML', async () => {
  const res = await request('GET', '/exemplars/index.html');
  assert.equal(res.statusCode, 200);
  assert.ok(res.headers['content-type'].includes('text/html'));
  assert.ok(res.body.includes('Kilotest exemplars'));
});

test('GET /exemplars/index.html with a query redirects to the queryless URL', async () => {
  const res = await request('GET', '/exemplars/index.html?x=1');
  assert.equal(res.statusCode, 301);
  assert.equal(res.headers.location, '/exemplars/index.html');
});

test('GET /exemplars/nonexistent.html returns an error page', async () => {
  const res = await request('GET', '/exemplars/nonexistent.html');
  assert.equal(res.statusCode, 400);
});

test('GET /exemplars/ with no file name returns an invalid GET request error', async () => {
  const res = await request('GET', '/exemplars/');
  assert.equal(res.statusCode, 400);
});

test('GET /exemplars/file.txt is rejected as an invalid GET request', async () => {
  const res = await request('GET', '/exemplars/file.txt');
  assert.equal(res.statusCode, 400);
});

test('GET /exemplars/index.html/extra returns an invalid exemplar request error', async () => {
  const res = await request('GET', '/exemplars/index.html/extra');
  assert.equal(res.statusCode, 400);
});

test('GET /logo.png serves the logo as PNG', async () => {
  const res = await request('GET', '/logo.png');
  assert.equal(res.statusCode, 200);
  assert.ok(res.headers['content-type'].includes('image/png'));
  assert.equal(res.body.slice(1, 4), 'PNG');
});

test('GET /api/listSites returns JSON with site data and records an API-operation metric', async () => {
  const countBefore = await getMetricCount('apiOperations', 'listSites');
  const res = await request('GET', '/api/listSites');
  assert.equal(res.statusCode, 200);
  const body = jsonBody(res);
  assert.equal(body['tool name'], 'listSites');
  assert.equal(await getMetricCount('apiOperations', 'listSites'), countBefore + 1);
});

test('GET /api/listPages/s-fixtur returns JSON with page data and records an API-operation metric', async () => {
  const countBefore = await getMetricCount('apiOperations', 'listPages');
  const res = await request('GET', '/api/listPages/s-fixtur');
  assert.equal(res.statusCode, 200);
  const body = jsonBody(res);
  assert.equal(body['tool name'], 'listPages');
  assert.equal(await getMetricCount('apiOperations', 'listPages'), countBefore + 1);
});

test('GET /api/listIssues/260101T0000-mix returns JSON with issue data', async () => {
  const res = await request('GET', '/api/listIssues/260101T0000-mix');
  assert.equal(res.statusCode, 200);
  const body = jsonBody(res);
  assert.equal(body['tool name'], 'listIssues');
});

test('GET /api/listViolators/linkNoText/260101T0000-mix returns JSON', async () => {
  const res = await request('GET', '/api/listViolators/linkNoText/260101T0000-mix');
  assert.equal(res.statusCode, 200);
  const body = jsonBody(res);
  assert.equal(body['tool name'], 'listViolators');
});

test('GET /api/listDiagnoses/linkNoText/260101T0000-mix/0 returns JSON', {timeout: 500}, async () => {
  const res = await request('GET', '/api/listDiagnoses/linkNoText/260101T0000-mix/0');
  assert.equal(res.statusCode, 200);
  const body = jsonBody(res);
  assert.equal(body['tool name'], 'listDiagnoses');
});

test('GET /api/getReport/260101T0000-mix returns JSON with the report', async () => {
  const res = await request('GET', '/api/getReport/260101T0000-mix');
  assert.equal(res.statusCode, 200);
  const body = jsonBody(res);
  assert.equal(body['tool name'], 'getReport');
});

test('GET /api/invalidService returns an error', {timeout: 500}, async () => {
  const res = await request('GET', '/api/invalidService');
  assert.equal(res.statusCode, 400);
  const body = jsonBody(res);
  assert.ok(body.error);
});

test('GET /fullReport.json/260101T0000-mix downloads the report as JSON', async () => {
  const res = await request(
    'GET', '/fullReport.json/260101T0000-mix', null, {'user-agent': 'Claude-User'}
  );
  assert.equal(res.statusCode, 200);
  assert.ok(res.headers['content-type'].includes('application/json'));
  assert.ok(res.headers['content-disposition'].includes('attachment'));
  const body = jsonBody(res);
  assert.ok(body.target);
});

test('GET /fullReport.json/invalid/invalid returns an error page', {timeout: 500}, async () => {
  const res = await request('GET', '/fullReport.json/invalid/invalid');
  assert.equal(res.statusCode, 400);
  assert.ok(res.headers['content-type'].includes('text/html'));
  assert.ok(res.body.includes('Invalid report request'));
});

test('GET /fullReport.json/990101T0000-xxx returns 410 for a nonexistent report', async () => {
  const res = await request(
    'GET', '/fullReport.json/990101T0000-xxx', null, {'user-agent': 'Claude-User'}
  );
  assert.equal(res.statusCode, 410);
  assert.ok(res.body.includes('no longer available'));
});

test('GET /tutorialWeb/images/newsletter-form.png serves the image', async () => {
  const res = await request('GET', '/tutorialWeb/images/newsletter-form.png');
  assert.equal(res.statusCode, 200);
  assert.ok(res.headers['content-type'].includes('image/png'));
});

test('GET /tutorialWeb/images with an unknown extension serves octet-stream', async () => {
  // Create a temporary image file with an unknown extension.
  const imgPath = path.join(import.meta.dirname, 'web', 'tutorialWeb', 'images', 'test.bmp');
  await fs.writeFile(imgPath, 'fake bitmap data');
  try {
    const res = await request('GET', '/tutorialWeb/images/test.bmp');
    assert.equal(res.statusCode, 200);
    assert.ok(res.headers['content-type'].includes('application/octet-stream'));
  }
  finally {
    await fs.unlink(imgPath).catch(() => {});
  }
});

test('GET /tutorialWeb/images/nonexistent.png returns an error page', async () => {
  const res = await request('GET', '/tutorialWeb/images/nonexistent.png');
  assert.equal(res.statusCode, 400);
  assert.ok(res.body.includes('Image not found'));
});

test('GET /tutorialAI/images/test.png serves the image', async () => {
  // Create a temporary image file in tutorialAI.
  const imgPath = path.join(import.meta.dirname, 'web', 'tutorialAI', 'images', 'test.png');
  await fs.mkdir(path.dirname(imgPath), {recursive: true});
  await fs.writeFile(imgPath, 'fake png data');
  try {
    const res = await request('GET', '/tutorialAI/images/test.png');
    assert.equal(res.statusCode, 200);
    assert.ok(res.headers['content-type'].includes('image/png'));
  }
  finally {
    await fs.unlink(imgPath).catch(() => {});
  }
});

test('GET /tutorialAI/images/nonexistent.png returns an error page', async () => {
  const res = await request('GET', '/tutorialAI/images/nonexistent.png');
  assert.equal(res.statusCode, 400);
  assert.ok(res.body.includes('Image not found'));
});

test('GET /blog/posts/pnsqc/images/ai-qc.png serves the blog-post image', async () => {
  const res = await request('GET', '/blog/posts/pnsqc/images/ai-qc.png');
  assert.equal(res.statusCode, 200);
  assert.ok(res.headers['content-type'].includes('image/png'));
});

test('GET /media/demo-chatgpt.mp4 serves the video', async () => {
  const res = await request('GET', '/media/demo-chatgpt.mp4');
  assert.equal(res.statusCode, 200);
  assert.ok(res.headers['content-type'].includes('video/mp4'));
});

test('GET /media with an unknown extension serves octet-stream', async () => {
  // Create a temporary media file with an unknown extension.
  const mediaPath = path.join(import.meta.dirname, 'media', 'test.xyz');
  await fs.writeFile(mediaPath, 'fake media data');
  try {
    const res = await request('GET', '/media/test.xyz');
    assert.equal(res.statusCode, 200);
    assert.ok(res.headers['content-type'].includes('application/octet-stream'));
  }
  finally {
    await fs.unlink(mediaPath).catch(() => {});
  }
});

test('GET /media/nonexistent.mp4 returns an error page', async () => {
  const res = await request('GET', '/media/nonexistent.mp4');
  assert.equal(res.statusCode, 400);
  assert.ok(res.body.includes('Media file not found'));
});

test('GET /.well-known serves a well-known resource as text', async () => {
  // Create a temporary well-known file.
  const knownPath = path.join(import.meta.dirname, 'well-known', 'test-resource');
  await fs.writeFile(knownPath, 'test-token-value');
  try {
    const res = await request('GET', '/.well-known/test-resource');
    assert.equal(res.statusCode, 200);
    assert.ok(res.headers['content-type'].includes('text/plain'));
    assert.ok(res.body.includes('test-token-value'));
  }
  finally {
    await fs.unlink(knownPath).catch(() => {});
  }
});

test('GET /.well-known/nonexistent returns an error page', async () => {
  const res = await request('GET', '/.well-known/nonexistent');
  assert.equal(res.statusCode, 400);
  assert.ok(res.body.includes('Well-known resource not found'));
});

test('GET /nonexistent.html returns an abuse error', {timeout: 500}, async () => {
  const res = await request('GET', '/nonexistent.html');
  assert.equal(res.statusCode, 400);
  assert.ok(res.body.includes('Invalid request'));
});

test('GET /forbidden-path returns an invalid GET request error', async () => {
  const res = await request('GET', '/forbidden-path');
  assert.equal(res.statusCode, 400);
  assert.ok(res.body.includes('Invalid GET request'));
});

// TESTS: POST routes

test('POST /requestNewTest.html with valid data returns an HTML page', async () => {
  const res = await formRequest('POST', '/requestNewTest.html', {
    siteName: `Unique Test Org ${uniqueStamp}`,
    pageName: 'home',
    url: `https://example.com/unique-${uniqueStamp}`,
    why: 'Because accessibility matters'
  });
  assert.equal(res.statusCode, 200);
  assert.ok(res.headers['content-type'].includes('text/html'));
});

test('POST /requestNewTest.html with the name of an existing site returns an error', async () => {
  const res = await formRequest('POST', '/requestNewTest.html', {
    siteName: 'Fixture Site',
    pageName: 'home',
    url: 'https://example.com/fixture-home',
    why: 'Because accessibility matters'
  });
  assert.equal(res.statusCode, 400);
  assert.ok(res.body.includes('already exists'));
});

test('POST /requestNewTest.html with invalid data returns an error', async () => {
  const res = await formRequest('POST', '/requestNewTest.html', {
    siteName: '',
    pageName: '',
    url: 'not-a-url',
    why: ''
  });
  assert.equal(res.statusCode, 400);
  assert.ok(res.body.includes('Invalid test request'));
});

test('POST /requestNewTest.html with a URL shorter than 12 characters returns an error', async () => {
  // processTestRequest enforces the 12-to-300-character bound on new-test
  // request URLs for every surface, so this 11-character URL is rejected even
  // though it is a syntactically valid https URL.
  const res = await formRequest('POST', '/requestNewTest.html', {
    siteName: `Short URL Org ${uniqueStamp}`,
    pageName: 'home',
    url: 'https://a.b',
    why: 'Because accessibility matters'
  });
  assert.equal(res.statusCode, 400);
  assert.ok(res.body.includes('the URL is not between 12 and 300 characters long'));
});

test('POST /requestNewTest.html with a URL longer than 300 characters returns an error', async () => {
  // The same bound rejects this 320-character URL.
  const res = await formRequest('POST', '/requestNewTest.html', {
    siteName: `Long URL Org ${uniqueStamp}`,
    pageName: 'home',
    url: `https://example.com/${'a'.repeat(300)}`,
    why: 'Because accessibility matters'
  });
  assert.equal(res.statusCode, 400);
  assert.ok(res.body.includes('the URL is not between 12 and 300 characters long'));
});

test('POST /requestNewTest.html with an unreadable body returns an error', async () => {
  const res = await request('POST', '/requestNewTest.html', 'rawbody', {'content-type': 'text/plain'});
  assert.equal(res.statusCode, 400);
  assert.ok(res.body.includes('Unreadable request body'));
});

test('POST /requestRetest.html/260202T0000-new with valid data returns HTML', async () => {
  // Reset testRequests.json to avoid duplicate-request errors from prior tests.
  await fs.writeFile(testRequestsPath, '{}\n');
  const res = await formRequest('POST', '/requestRetest.html/260202T0000-new', {
    why: 'Because the report is obsolete and needs refreshing'
  });
  assert.equal(res.statusCode, 200);
  assert.ok(res.headers['content-type'].includes('text/html'));
});

test('POST /requestRetest.html/invalid/invalid with invalid data returns an error', async () => {
  const res = await formRequest('POST', '/requestRetest.html/invalid/invalid', {
    why: 'Because'
  });
  assert.equal(res.statusCode, 400);
  assert.ok(res.body.includes('Invalid retest request'));
});

test('POST /api/requestNewTest with valid JSON returns a JSON response', {timeout: 500}, async () => {
  const res = await request('POST', '/api/requestNewTest', {
    description: `API Test Page ${uniqueStamp}`,
    URL: `https://example.com/api-test-${uniqueStamp}`,
    reason: 'Because accessibility matters'
  });
  assert.equal(res.statusCode, 200);
  const body = jsonBody(res);
  assert.ok(body['tool name'] || body['response content']);
});

test('POST /api/requestRetest/260202T0000-new with valid JSON returns a JSON response', async () => {
  const res = await request('POST', '/api/requestRetest/260202T0000-new', {
    reason: 'Because the report is obsolete and needs refreshing'
  });
  assert.equal(res.statusCode, 200);
  const body = jsonBody(res);
  assert.ok(body['tool name'] || body['response content']);
});

test('POST /api/requestFeature with valid JSON returns a JSON response and records an API-operation metric', async () => {
  const countBefore = await getMetricCount('apiOperations', 'requestFeature');
  const res = await request('POST', '/api/requestFeature', {
    feature: 'Add a dark mode toggle'
  });
  assert.equal(res.statusCode, 200);
  const body = jsonBody(res);
  assert.ok(body['tool name'] || body['response content']);
  assert.equal(await getMetricCount('apiOperations', 'requestFeature'), countBefore + 1);
});

test('POST /api/requestNewTest with reviewImmediately enqueues a job directly and records an API-operation metric', {timeout: 500}, async () => {
  const countBefore = await getMetricCount('apiOperations', 'requestNewTest');
  const res = await request('POST', '/api/requestNewTest', {
    siteName: `API Ordered Org ${uniqueStamp}`,
    pageName: 'home',
    URL: `https://api-ordered-${uniqueStamp}.example/`,
    reason: 'Because accessibility matters here',
    reviewImmediately: true
  });
  assert.equal(res.statusCode, 200);
  const body = jsonBody(res);
  assert.ok(body['tool name'] || body['response content']);
  assert.equal(await getMetricCount('apiOperations', 'requestNewTest'), countBefore + 1);
  const reportIdentifier = body['response content']['disposition of your request']['report identifier'];
  assert.ok(reportIdentifier);
  await fs.unlink(path.join(fixtureDBDir, 'jobs', 'queue', `${reportIdentifier}.json`));
});

test('POST /api/requestNewTest with a siteID records a request and an API-operation metric', async () => {
  const countBefore = await getMetricCount('apiOperations', 'requestNewTest');
  const res = await request('POST', '/api/requestNewTest', {
    siteID: 's-fixtur',
    pageName: `API Page ${uniqueStamp}`,
    URL: `https://example.com/api-page-${uniqueStamp}`,
    reason: 'Because accessibility matters here'
  });
  assert.equal(res.statusCode, 200);
  const body = jsonBody(res);
  assert.equal(body['tool name'], 'requestNewTest');
  assert.equal(body['response content']['disposition of your request']['whether your request was referred to management review'], false);
  assert.equal(await getMetricCount('apiOperations', 'requestNewTest'), countBefore + 1);
});

test('POST /api/requestRetest/260202T0000-new with reviewImmediately enqueues a job directly and records an API-operation metric', async () => {
  const countBefore = await getMetricCount('apiOperations', 'requestRetest');
  const res = await request('POST', '/api/requestRetest/260202T0000-new', {
    reason: 'Because the report is obsolete and needs refreshing',
    reviewImmediately: true
  });
  assert.equal(res.statusCode, 200);
  const body = jsonBody(res);
  assert.ok(body['tool name'] || body['response content']);
  assert.equal(await getMetricCount('apiOperations', 'requestRetest'), countBefore + 1);
  const reportIdentifier = body['response content']['disposition of your request']['report identifier'];
  assert.ok(reportIdentifier);
  await fs.unlink(path.join(fixtureDBDir, 'jobs', 'queue', `${reportIdentifier}.json`));
});

test('POST /api/awaitTest/260101T0000-mix with an already-completed report records an API-operation metric', async () => {
  const countBefore = await getMetricCount('apiOperations', 'awaitTest');
  const res = await request('POST', '/api/awaitTest/260101T0000-mix', {});
  assert.equal(res.statusCode, 200);
  const body = jsonBody(res);
  assert.equal(body['response content']['disposition of your wait'].outcome, 'completed');
  assert.equal(await getMetricCount('apiOperations', 'awaitTest'), countBefore + 1);
});

test('POST /api/invalidService returns an error', async () => {
  const res = await request('POST', '/api/invalidService', {data: 'test'});
  assert.equal(res.statusCode, 400);
  const body = jsonBody(res);
  assert.ok(body.error);
});

test('POST /forbidden-path returns an invalid POST request error', async () => {
  const res = await request('POST', '/forbidden-path', {data: 'test'});
  assert.equal(res.statusCode, 400);
  assert.ok(res.body.includes('Invalid POST request'));
});

// TESTS: worker routes

test('POST /worker/job without authentication returns 401', async () => {
  const res = await request('POST', '/worker/job', {});
  assert.equal(res.statusCode, 401);
  const body = jsonBody(res);
  assert.ok(body.error.message.includes('Unauthorized'));
});

test('POST /worker/job when TESTARO_WORKERS is unset returns 401', async () => {
  const saved = process.env.TESTARO_WORKERS;
  delete process.env.TESTARO_WORKERS;
  try {
    const auth = Buffer.from('worker1:secret1').toString('base64');
    const res = await request('POST', '/worker/job', {}, {
      authorization: `Basic ${auth}`
    });
    assert.equal(res.statusCode, 401);
  }
  finally {
    process.env.TESTARO_WORKERS = saved;
  }
});

test('POST /worker/job when TESTARO_WORKERS is invalid JSON returns 401', async () => {
  const saved = process.env.TESTARO_WORKERS;
  process.env.TESTARO_WORKERS = 'not valid JSON {';
  try {
    const auth = Buffer.from('worker1:secret1').toString('base64');
    const res = await request('POST', '/worker/job', {}, {
      authorization: `Basic ${auth}`
    });
    assert.equal(res.statusCode, 401);
  }
  finally {
    process.env.TESTARO_WORKERS = saved;
  }
});

test('getWorkerNames returns the names of the workers in TESTARO_WORKERS that have names', () => {
  const saved = process.env.TESTARO_WORKERS;
  try {
    assert.deepEqual(getWorkerNames(), ['Worker One']);
    process.env.TESTARO_WORKERS = JSON.stringify({
      a: {secret: 's', name: 'A'}, b: {secret: 's'}, c: {secret: 's', name: ''}, d: null, e: {secret: 's', name: 'E'}
    });
    assert.deepEqual(getWorkerNames(), ['A', 'E']);
    delete process.env.TESTARO_WORKERS;
    assert.deepEqual(getWorkerNames(), []);
  }
  finally {
    process.env.TESTARO_WORKERS = saved;
  }
});

test('POST /worker/job with valid authentication returns a job or no-job response', async () => {
  // Clean up any claimed jobs left by prior tests.
  const claimedDir = path.join(fixtureDBDir, 'jobs', 'claimed');
  const claimedFiles = await fs.readdir(claimedDir).catch(() => []);
  for (const file of claimedFiles) {
    await fs.unlink(path.join(claimedDir, file)).catch(() => {});
  }
  const auth = Buffer.from('worker1:secret1').toString('base64');
  const res = await request('POST', '/worker/job', {}, {
    authorization: `Basic ${auth}`
  });
  assert.equal(res.statusCode, 200);
  const body = jsonBody(res);
  assert.ok(typeof body === 'object');
});

test('POST /worker/report with invalid authentication returns 401', async () => {
  const res = await request('POST', '/worker/report', {report: {}}, {
    authorization: 'Basic invalid'
  });
  assert.equal(res.statusCode, 401);
});

test('POST /worker/report with valid authentication but invalid report returns an error', async () => {
  const auth = Buffer.from('worker1:secret1').toString('base64');
  const res = await request('POST', '/worker/report', {report: {}}, {
    authorization: `Basic ${auth}`
  });
  assert.equal(res.statusCode, 400);
  const body = jsonBody(res);
  assert.ok(body.error);
});

test('POST /worker/report with valid authentication but no report field returns an error', async () => {
  const auth = Buffer.from('worker1:secret1').toString('base64');
  const res = await request('POST', '/worker/report', {}, {
    authorization: `Basic ${auth}`
  });
  assert.equal(res.statusCode, 400);
  const body = jsonBody(res);
  assert.ok(body.error);
});

// TESTS: error handling

test('PUT / returns an invalid method error', async () => {
  const res = await request('PUT', '/');
  assert.equal(res.statusCode, 400);
  assert.ok(res.body.includes('Invalid request method'));
});

// TESTS: requestHandler catch boundary

test('GET /listSites.html returns a 500 error when an unexpected internal error occurs', {timeout: 500}, async () => {
  // Corrupt testRequests.json so that getTestRequests throws, an error that should never occur in normal
  // operation and so is not handled by handleRequest itself, only by requestHandler's
  // outer catch boundary.
  const backup = await fs.readFile(testRequestsPath, 'utf8');
  await fs.writeFile(testRequestsPath, 'not valid json');
  try {
    const res = await request('GET', '/listSites.html');
    assert.equal(res.statusCode, 500);
    assert.ok(res.headers['content-type'].includes('application/json'));
    const body = jsonBody(res);
    assert.ok(body.error);
  }
  finally {
    await fs.writeFile(testRequestsPath, backup);
  }
});

// TESTS: serveError behavior

test('serveError sends JSON for agent requests (isHumanUser = false)', async () => {
  const res = await request('GET', '/api/invalidService');
  assert.equal(res.statusCode, 400);
  assert.ok(res.headers['content-type'].includes('application/json'));
  const body = jsonBody(res);
  assert.ok(body.error);
});

test('serveError sends HTML for human requests (isHumanUser = true)', async () => {
  const res = await request('GET', '/forbidden-path');
  assert.equal(res.statusCode, 400);
  assert.ok(res.headers['content-type'].includes('text/html'));
});

// TESTS: requestAction.html

test('POST /requestAction.html with invalid auth code returns an error and records a managerActivity failure', {timeout: 500}, async () => {
  const countBefore = await getManagerActivityCount('requestAction.html', 'error');
  const res = await formRequest('POST', '/requestAction.html', {
    target: 'https://example.com\tTest Page',
    authCode: 'wrong-code'
  });
  assert.equal(res.statusCode, 400);
  assert.ok(res.body.includes('Invalid request'));
  assert.equal(await getManagerActivityCount('requestAction.html', 'error'), countBefore + 1);
});

test('POST /requestAction.html with valid auth code and rejection (no description) returns HTML and records a managerActivity success', async () => {
  await formRequest('POST', '/requestNewTest.html', {
    description: `Reject Test Page ${uniqueStamp}`,
    url: `https://example.com/reject-${uniqueStamp}`,
    why: 'Because accessibility matters'
  });
  const countBefore = await getManagerActivityCount('requestAction.html', 'ok');
  const res = await formRequest('POST', '/requestAction.html', {
    target: `https://example.com/reject-${uniqueStamp}`,
    authCode: 'test-auth-code'
  });
  assert.equal(res.statusCode, 200);
  assert.ok(res.headers['content-type'].includes('text/html'));
  assert.equal(await getManagerActivityCount('requestAction.html', 'ok'), countBefore + 1);
});

// TESTS: tutorialWeb (web user tutorial)

test('GET /tutorialWeb.html returns HTML and records a page-view metric', async () => {
  const countBefore = await getMetricCount('pageViews', 'tutorialWeb');
  const res = await request('GET', '/tutorialWeb.html');
  assert.equal(res.statusCode, 200);
  assert.ok(res.headers['content-type'].includes('text/html'));
  assert.equal(await getMetricCount('pageViews', 'tutorialWeb'), countBefore + 1);
});

test('POST /tutorialWebComment.html with content returns JSON', async () => {
  const res = await request('POST', '/tutorialWebComment.html', {
    content: `This is a test comment ${uniqueStamp}`
  });
  assert.ok(res.headers['content-type'].includes('application/json'));
  assert.deepEqual(JSON.parse(res.body), {status: 'ok'});
});

// TESTS: additional branch coverage

test('GET /fullReport.json/260101T0007-hid returns 410 for an unavailable report', async () => {
  const res = await request(
    'GET', '/fullReport.json/260101T0007-hid', null, {'user-agent': 'Claude-User'}
  );
  assert.equal(res.statusCode, 410);
  assert.ok(res.body.includes('no longer available'));
});

test('GET /fullReport.json/<reportID> returns an error for a report that exists but is unusable', async () => {
  const reportPath = path.join(fixtureDBDir, 'reports', '990101T0002-bad.json');
  await fs.writeFile(reportPath, '{not JSON');
  try {
    const res = await request(
      'GET', '/fullReport.json/990101T0002-bad', null, {'user-agent': 'Claude-User'}
    );
    assert.equal(res.statusCode, 400);
    assert.ok(res.body.includes('Invalid request'));
  }
  finally {
    // getReport quarantines the corrupt file, so it may already be gone.
    await fs.unlink(reportPath).catch(() => {});
  }
});

test('POST /requestAction.html with valid auth code and approval returns HTML', {timeout: 500}, async () => {
  await fs.writeFile(testRequestsPath, '{}\n');
  const url = `https://example.com/approval-${uniqueStamp}`;
  await formRequest('POST', '/requestNewTest.html', {
    siteName: `Approval Test Org ${uniqueStamp}`,
    pageName: 'home',
    url,
    why: 'Because accessibility matters'
  });
  const res = await formRequest('POST', '/requestAction.html', {
    target: `${url}\t${await getPendingRequestID(url)}`,
    authCode: 'test-auth-code'
  });
  assert.equal(res.statusCode, 200);
  assert.ok(res.headers['content-type'].includes('text/html'));
  assert.ok(res.body.includes(`Approval Test Org ${uniqueStamp} home`));
});

test('POST /reannotate.html with invalid auth code returns an error page and records a managerActivity failure', async () => {
  const countBefore = await getManagerActivityCount('reannotate.html', 'error');
  const res = await formRequest('POST', '/reannotate.html', {
    authCode: 'wrong-code'
  });
  assert.ok(res.headers['content-type'].includes('text/html'));
  assert.equal(await getManagerActivityCount('reannotate.html', 'error'), countBefore + 1);
});

test('POST /reannotate.html with valid auth code serves the answer page and records a managerActivity success', async () => {
  // Back up all fixture reports, because reannotation modifies them in place.
  const reportsDir = path.join(fixtureDBDir, 'reports');
  const reportFiles = await fs.readdir(reportsDir);
  const backups: Record<string, string> = {};
  for (const file of reportFiles) {
    backups[file] = await fs.readFile(path.join(reportsDir, file), 'utf8');
  }
  try {
    const countBefore = await getManagerActivityCount('reannotate.html', 'ok');
    const res = await formRequest('POST', '/reannotate.html', {
      authCode: 'test-auth-code'
    });
    assert.equal(res.statusCode, 200);
    assert.ok(res.headers['content-type'].includes('text/html'));
    assert.ok(res.body.includes('Reannotation order'));
    assert.equal(await getManagerActivityCount('reannotate.html', 'ok'), countBefore + 1);
  }
  finally {
    // Restore all fixture reports.
    for (const file of reportFiles) {
      await fs.writeFile(path.join(reportsDir, file), backups[file]!);
    }
  }
});

test('POST /renewWCAG.html with invalid auth code returns an error page and records a managerActivity failure', async () => {
  const countBefore = await getManagerActivityCount('renewWCAG.html', 'error');
  const res = await formRequest('POST', '/renewWCAG.html', {
    authCode: 'wrong-code'
  });
  assert.ok(res.headers['content-type'].includes('text/html'));
  assert.equal(await getManagerActivityCount('renewWCAG.html', 'error'), countBefore + 1);
});

test('POST /renewWCAG.html with valid auth code serves the answer page and records a managerActivity success', async () => {
  // Mock fetch to avoid a network dependency.
  const originalFetch = global.fetch;
  const wcagMapPath = path.join(import.meta.dirname, 'wcagMap.json');
  const wcagMapBackup = await fs.readFile(wcagMapPath, 'utf8');
  // @ts-expect-error: Replacing the real function with a mock for testing.
  global.fetch = async () => ({
    status: 200,
    text: async () => '<a href="understanding/contrast-minimum"><span class="secno">1.4.3 </span>'
  });
  try {
    const countBefore = await getManagerActivityCount('renewWCAG.html', 'ok');
    const res = await formRequest('POST', '/renewWCAG.html', {
      authCode: 'test-auth-code'
    });
    assert.equal(res.statusCode, 200);
    assert.ok(res.headers['content-type'].includes('text/html'));
    assert.ok(res.body.includes('WCAG map renewed'));
    assert.equal(await getManagerActivityCount('renewWCAG.html', 'ok'), countBefore + 1);
  }
  finally {
    global.fetch = originalFetch;
    await fs.writeFile(wcagMapPath, wcagMapBackup);
  }
});

test('POST /tutorialWebComment.html with empty content returns a JSON error', {timeout: 500}, async () => {
  const res = await request('POST', '/tutorialWebComment.html', {
    content: ''
  });
  assert.ok(res.headers['content-type'].includes('application/json'));
});

// TESTS: tutorialAI (AI agent configuration tutorial)

test('GET /tutorialAI.html returns HTML', async () => {
  const res = await request('GET', '/tutorialAI.html');
  assert.equal(res.statusCode, 200);
  assert.ok(res.headers['content-type'].includes('text/html'));
});

test('POST /tutorialAIComment.html with content returns JSON', async () => {
  const res = await request('POST', '/tutorialAIComment.html', {
    content: `This is a test AI tutorial comment ${uniqueStamp}`
  });
  assert.ok(res.headers['content-type'].includes('application/json'));
  assert.deepEqual(JSON.parse(res.body), {status: 'ok'});
});

test('POST /tutorialAIComment.html with empty content returns a JSON error', {timeout: 500}, async () => {
  const res = await request('POST', '/tutorialAIComment.html', {
    content: ''
  });
  assert.ok(res.headers['content-type'].includes('application/json'));
});

test('GET /qai and /qai/comments return the invalid-page error', async () => {
  const res = await request('GET', '/qai', {}, {followRedirects: false});
  assert.notEqual(res.statusCode, 301);
  const res2 = await request('GET', '/qai/comments', {}, {followRedirects: false});
  assert.notEqual(res2.statusCode, 301);
});

test('GET /diagnoses.html/<segments> returns 410 for the retired page', async () => {
  const res = await request(
    'GET', '/diagnoses.html/linkNoText/260101T0000/mix/0?pathID=/html/body', {}, {followRedirects: false}
  );
  assert.equal(res.statusCode, 410);
  assert.ok(res.body.includes('retired'));
});

test('GET /reportIssues.html/<reportID> redirects to the equivalent /listIssues.html/<reportID>', async () => {
  const res = await request('GET', '/reportIssues.html/260101T0000-mix', {}, {followRedirects: false});
  assert.equal(res.statusCode, 301);
  assert.equal(res.headers['location'], '/listIssues.html/260101T0000-mix');
});

test('GET /listIssues.html/<timeStamp>/<jobID> redirects to the single-reportID URL', async () => {
  const res = await request('GET', '/listIssues.html/260101T0000/mix', {}, {followRedirects: false});
  assert.equal(res.statusCode, 301);
  assert.equal(res.headers['location'], '/listIssues.html/260101T0000-mix');
});

test('GET /listIssues.html/<timeStamp>/<jobID> with an invalid identifier does not redirect', async () => {
  const res = await request('GET', '/listIssues.html/notATimeStamp/mix', {}, {followRedirects: false});
  assert.notEqual(res.statusCode, 301);
});

test('GET /tutorial.html redirects to /tutorialWeb.html', async () => {
  const res = await request('GET', '/tutorial.html', {}, {followRedirects: false});
  assert.equal(res.statusCode, 301);
  assert.equal(res.headers['location'], '/tutorialWeb.html');
});

test('no renamedPagePrefixes redirect is past its retireAfter date', () => {
  const today = new Date().toISOString().slice(0, 10);
  const expired = Object.keys(indexModule.renamedPagePrefixes).filter(
    name => indexModule.renamedPagePrefixes[name]!.retireAfter < today
  );
  assert.deepEqual(
    expired,
    [],
    `Expired renamedPagePrefixes redirects in index.ts: ${expired.join(', ')}. Remove each expired entry and any test in index.test.ts that exercises it, or extend its retireAfter date if retirement must be postponed.`
  );
});

test('no legacyReportTails redirect is past its retireAfter date', () => {
  const today = new Date().toISOString().slice(0, 10);
  const expired = Object.keys(indexModule.legacyReportTails).filter(
    name => indexModule.legacyReportTails[name]!.retireAfter < today
  );
  assert.deepEqual(
    expired,
    [],
    `Expired legacyReportTails redirects in index.ts: ${expired.join(', ')}. Remove each expired entry and any test in index.test.ts that exercises it, or extend its retireAfter date if retirement must be postponed.`
  );
});

test('GET /reportIssue.html/<segments> returns 410 for the retired page', async () => {
  const res = await request(
    'GET', '/reportIssue.html/duplicateID/260101T0000-mix', {}, {followRedirects: false}
  );
  assert.equal(res.statusCode, 410);
  assert.ok(res.body.includes('retired'));
});

test('GET /rules.html/<segment> redirects to the equivalent /listRules.html/<segment>', async () => {
  const res = await request('GET', '/rules.html/allCaps', {}, {followRedirects: false});
  assert.equal(res.statusCode, 301);
  assert.equal(res.headers['location'], '/listRules.html/allCaps');
});

test('GET /listPages.html without a site redirects to /listSites.html', async () => {
  const res = await request('GET', '/listPages.html', {}, {followRedirects: false});
  assert.equal(res.statusCode, 301);
  assert.equal(res.headers['location'], '/listSites.html');
});

test('GET /targets.html redirects to /listSites.html', async () => {
  const res = await request('GET', '/targets.html', {}, {followRedirects: false});
  assert.equal(res.statusCode, 301);
  assert.equal(res.headers['location'], '/listSites.html');
});

test('GET /listReports.html redirects to /listSites.html', async () => {
  const res = await request('GET', '/listReports.html', {}, {followRedirects: false});
  assert.equal(res.statusCode, 301);
  assert.equal(res.headers['location'], '/listSites.html');
});

test('GET /api/listReports returns the invalid-service error', async () => {
  const res = await request('GET', '/api/listReports', {}, {followRedirects: false});
  assert.notEqual(res.statusCode, 301);
});

// TESTS: query-string canonicalization
// No GET page handler reads the query string, so a request with a query returns a
// duplicate of the queryless page. These verify that such requests permanently
// redirect to the queryless URL.

test('GET /listDiagnoses.html/<segments> with a query string redirects to the queryless URL', async () => {
  const res = await request(
    'GET', '/listDiagnoses.html/linkNoText/260101T0000-mix/0?pathID=/html/body', {}, {followRedirects: false}
  );
  assert.equal(res.statusCode, 301);
  assert.equal(res.headers['location'], '/listDiagnoses.html/linkNoText/260101T0000-mix/0');
});

test('GET /listIssues.html/<reportID> with a query string redirects to the queryless URL', async () => {
  const res = await request(
    'GET', '/listIssues.html/260101T0000-mix?foo=bar', {}, {followRedirects: false}
  );
  assert.equal(res.statusCode, 301);
  assert.equal(res.headers['location'], '/listIssues.html/260101T0000-mix');
});

test('GET / with a query string redirects to /', async () => {
  const res = await request('GET', '/?utm_source=example', {}, {followRedirects: false});
  assert.equal(res.statusCode, 301);
  assert.equal(res.headers['location'], '/');
});

test('GET /requestTest.html redirects to /requestNewTest.html', async () => {
  const res = await request('GET', '/requestTest.html', {}, {followRedirects: false});
  assert.equal(res.statusCode, 301);
  assert.equal(res.headers['location'], '/requestNewTest.html');
});

test('GET /requestTestForm.html redirects to /requestNewTestForm.html', async () => {
  const res = await request('GET', '/requestTestForm.html', {}, {followRedirects: false});
  assert.equal(res.statusCode, 301);
  assert.equal(res.headers['location'], '/requestNewTestForm.html');
});

test('POST /api/requestTest and /api/orderTest return the invalid-service error', async () => {
  const res = await request('POST', '/api/requestTest', {
    description: `Old Path Page ${uniqueStamp}`,
    URL: `https://example.com/old-path-${uniqueStamp}`,
    reason: 'Because accessibility matters'
  }, {followRedirects: false});
  assert.notEqual(res.statusCode, 308);
  assert.notEqual(res.statusCode, 200);
  const res2 = await request('POST', '/api/orderTest', {
    description: `Old Path Ordered Page ${uniqueStamp}`,
    URL: `https://example.com/old-path-ordered-${uniqueStamp}`,
    reason: 'Because accessibility matters'
  }, {followRedirects: false});
  assert.notEqual(res2.statusCode, 200);
});

test('POST /requestNewTest.html with a siteID and valid data returns an HTML page', async () => {
  const res = await formRequest('POST', '/requestNewTest.html', {
    siteID: 's-fixtur',
    pageName: `Web Page ${uniqueStamp}`,
    url: `https://example.com/web-page-${uniqueStamp}`,
    why: 'Because accessibility matters'
  });
  assert.equal(res.statusCode, 200);
  assert.ok(res.body.includes(`Fixture Site Web Page ${uniqueStamp}`));
});

test('POST /requestNewTest.html with a siteID and an existing page name returns an answer error', async () => {
  const res = await formRequest('POST', '/requestNewTest.html', {
    siteID: 's-fixtur',
    pageName: 'Mixed Outcomes',
    url: `https://example.com/web-mixed-${uniqueStamp}`,
    why: 'Because accessibility matters'
  });
  assert.equal(res.statusCode, 400);
  assert.ok(res.body.includes('already has a page named'));
});

test('POST /requestNewTest.html with a malformed siteID or missing data returns an error', async () => {
  for (const form of [
    {siteID: 'nonsense', pageName: 'About', url: 'https://example.com/about', why: 'Because'},
    {siteID: 's-fixtur', pageName: '', url: 'https://example.com/about', why: 'Because'}
  ]) {
    const res = await formRequest('POST', '/requestNewTest.html', form);
    assert.equal(res.statusCode, 400);
    assert.ok(res.body.includes('Invalid test request'));
  }
});

test('POST /requestNewTest.html with non-https URL returns an error', async () => {
  const res = await formRequest('POST', '/requestNewTest.html', {
    siteName: 'Test Org',
    pageName: 'home',
    url: 'http://example.com',
    why: 'Because accessibility matters'
  });
  assert.equal(res.statusCode, 400);
  assert.ok(res.body.includes('Invalid test request'));
});

test('POST /requestNewTest.html with a private-address URL returns an error unless internal targets are allowed', async () => {
  delete process.env.ALLOW_INTERNAL_TARGETS;
  try {
    const res = await formRequest('POST', '/requestNewTest.html', {
      siteName: 'Internal Org',
      pageName: 'home',
      url: 'https://192.168.1.1/page',
      why: 'Because accessibility matters'
    });
    assert.equal(res.statusCode, 400);
    assert.ok(res.body.includes('Invalid test request'));
  } finally {
    process.env.ALLOW_INTERNAL_TARGETS = 'true';
  }
});

test('POST /requestRetest.html/260202T0000-new with missing why returns an error', async () => {
  const res = await formRequest('POST', '/requestRetest.html/260202T0000-new', {
    why: ''
  });
  assert.equal(res.statusCode, 400);
  assert.ok(res.body.includes('Invalid retest request'));
});

test('POST /worker/report with valid authentication and wrong worker returns an error', async () => {
  const auth = Buffer.from('worker1:secret1').toString('base64');
  const report = {
    id: '260101T0000-mix',
    target: {what: 'Test', url: 'https://example.com/test'},
    acts: []
  };
  const res = await request('POST', '/worker/report', {report}, {
    authorization: `Basic ${auth}`
  });
  assert.equal(res.statusCode, 400);
  const body = jsonBody(res);
  assert.ok(body.error);
});

test('POST /worker/report with a claimed job file that is not valid JSON returns a 500 error', {timeout: 500}, async () => {
  // A corrupt claimed-job file is not the normal "no such claim" outcome (ENOENT), so it
  // should propagate as an unexpected error rather than being treated as an unassigned job.
  const jobID = '990101T0002-bad';
  const claimedDir = path.join(fixtureDBDir, 'jobs', 'claimed');
  const jobPath = path.join(claimedDir, `${jobID}.json`);
  await fs.writeFile(jobPath, 'not valid json');
  const auth = Buffer.from('worker1:secret1').toString('base64');
  const report = {
    id: jobID,
    target: {what: 'Test', url: 'https://example.com/test'}
  };
  try {
    const res = await request('POST', '/worker/report', {report}, {
      authorization: `Basic ${auth}`
    });
    assert.equal(res.statusCode, 500);
    const body = jsonBody(res);
    assert.ok(body.error);
  }
  finally {
    await fs.unlink(jobPath).catch(() => {});
  }
});

test('POST /worker/job with wrong secret returns 401', async () => {
  const auth = Buffer.from('worker1:wrongsecret').toString('base64');
  const res = await request('POST', '/worker/job', {}, {
    authorization: `Basic ${auth}`
  });
  assert.equal(res.statusCode, 401);
});

test('POST /worker/job with malformed authorization header returns 401', async () => {
  const res = await request('POST', '/worker/job', {}, {
    authorization: 'NotBasic abc'
  });
  assert.equal(res.statusCode, 401);
});

test('POST /worker/job with malformed base64 returns 401', async () => {
  const res = await request('POST', '/worker/job', {}, {
    authorization: 'Basic !!!'
  });
  assert.equal(res.statusCode, 401);
});

test('POST /worker/job with no colon in decoded credentials returns 401', async () => {
  const auth = Buffer.from('nocolonhere').toString('base64');
  const res = await request('POST', '/worker/job', {}, {
    authorization: `Basic ${auth}`
  });
  assert.equal(res.statusCode, 401);
});

// TESTS: processJobRequest branches

test('POST /worker/job with a claimed job assigned to the worker returns an error and reclassifies the job', {timeout: 500}, async () => {
  // Create a claimed job assigned to Worker One.
  const claimedDir = path.join(fixtureDBDir, 'jobs', 'claimed');
  const failedDir = path.join(fixtureDBDir, 'jobs', 'failed');
  const jobFile = '260101T0000-mix.json';
  const claimedJobPath = path.join(claimedDir, jobFile);
  const failedJobPath = path.join(failedDir, jobFile);
  // Clean up any existing files.
  await fs.unlink(failedJobPath).catch(() => {});
  await fs.writeFile(claimedJobPath, JSON.stringify({
    id: '260101T0000-mix',
    browserID: 'firefox',
    target: {what: 'Test', url: 'https://example.com/test'},
    sources: {worker: 'Worker One'}
  }));
  const auth = Buffer.from('worker1:secret1').toString('base64');
  const res = await request('POST', '/worker/job', {}, {
    authorization: `Basic ${auth}`
  });
  // The worker should get an error about the incomplete job.
  const body = jsonBody(res);
  assert.ok(body.error.message.includes('has not completed job'));
  // Wait for the async rename to complete.
  await new Promise<void>(resolve => setTimeout(resolve, 100));
  // The job should have been moved to failed.
  const failedExists = await fs.access(failedJobPath).then(() => true).catch(() => false);
  assert.ok(failedExists, 'Job should be moved to failed directory');
  // Clean up.
  await fs.unlink(failedJobPath).catch(() => {});
});

test('POST /worker/job with a claimed job fails it without a retry', {timeout: 500}, async () => {
  // Create a claimed job assigned to Worker One.
  const claimedDir = path.join(fixtureDBDir, 'jobs', 'claimed');
  const queueDir = path.join(fixtureDBDir, 'jobs', 'queue');
  const failedDir = path.join(fixtureDBDir, 'jobs', 'failed');
  const jobFile = '260101T0000-mix.json';
  const claimedJobPath = path.join(claimedDir, jobFile);
  const queuedJobPath = path.join(queueDir, jobFile);
  const failedJobPath = path.join(failedDir, jobFile);
  // Clean up any existing files.
  await fs.unlink(queuedJobPath).catch(() => {});
  await fs.unlink(failedJobPath).catch(() => {});
  await fs.writeFile(claimedJobPath, JSON.stringify({
    id: '260101T0000-mix',
    browserID: 'chromium',
    target: {what: 'Test', url: 'https://example.com/test'},
    sources: {worker: 'Worker One'}
  }));
  const auth = Buffer.from('worker1:secret1').toString('base64');
  const res = await request('POST', '/worker/job', {}, {
    authorization: `Basic ${auth}`
  });
  // The worker should still get an error about the incomplete job.
  const body = jsonBody(res);
  assert.ok(body.error.message.includes('has not completed job'));
  // Wait for the async rename to complete.
  await new Promise<void>(resolve => setTimeout(resolve, 100));
  // The job should have been moved to failed rather than left claimed or requeued.
  const claimedExists = await fs.access(claimedJobPath).then(() => true).catch(() => false);
  assert.equal(claimedExists, false, 'Job should be removed from the claimed directory');
  const queuedExists = await fs.access(queuedJobPath).then(() => true).catch(() => false);
  assert.equal(queuedExists, false, 'Job should not be requeued');
  const failedExists = await fs.access(failedJobPath).then(() => true).catch(() => false);
  assert.ok(failedExists, 'Job should be moved to the failed directory');
  // Clean up.
  await fs.unlink(failedJobPath).catch(() => {});
});

test('POST /worker/job with a claimed job lacking a browser type fails it as defective', {timeout: 500}, async () => {
  // Create a claimed job assigned to Worker One, with no browserID, although
  // every job is created from job.json, which specifies one.
  const claimedDir = path.join(fixtureDBDir, 'jobs', 'claimed');
  const failedDir = path.join(fixtureDBDir, 'jobs', 'failed');
  const jobFile = '260101T0000-mix.json';
  const claimedJobPath = path.join(claimedDir, jobFile);
  const failedJobPath = path.join(failedDir, jobFile);
  // Clean up any existing files.
  await fs.unlink(failedJobPath).catch(() => {});
  await fs.writeFile(claimedJobPath, JSON.stringify({
    id: '260101T0000-mix',
    target: {what: 'Test', url: 'https://example.com/test'},
    sources: {worker: 'Worker One'}
  }));
  const auth = Buffer.from('worker1:secret1').toString('base64');
  const res = await request('POST', '/worker/job', {}, {
    authorization: `Basic ${auth}`
  });
  // The worker should still get an error about the incomplete job.
  const body = jsonBody(res);
  assert.ok(body.error.message.includes('has not completed job'));
  // Wait for the async rename to complete.
  await new Promise<void>(resolve => setTimeout(resolve, 100));
  // The job should have been moved to failed, since a defective job cannot be retried.
  const claimedExists = await fs.access(claimedJobPath).then(() => true).catch(() => false);
  assert.equal(claimedExists, false, 'Job should be removed from the claimed directory');
  const failedExists = await fs.access(failedJobPath).then(() => true).catch(() => false);
  assert.ok(failedExists, 'Job should be moved to the failed directory');
  // Clean up.
  await fs.unlink(failedJobPath).catch(() => {});
});

test('POST /worker/job skips a claimed job file that disappears between the directory listing and the read', {timeout: 500}, async (t) => {
  // Create a claimed job assigned to a different worker, so it does not match this
  // worker and would otherwise just be skipped normally, then make the read of that
  // specific file (not the directory listing) throw ENOENT, simulating the file
  // vanishing between getJobNames listing the claimed directory and this loop's read
  // of the file it found there (e.g. because a concurrent report submission completed
  // the job just after the listing).
  const claimedDir = path.join(fixtureDBDir, 'jobs', 'claimed');
  const queueDir = path.join(fixtureDBDir, 'jobs', 'queue');
  for (const dir of [claimedDir, queueDir]) {
    await fs.mkdir(dir, {recursive: true});
    const files = await fs.readdir(dir).catch(() => []);
    for (const file of files) {
      await fs.unlink(path.join(dir, file)).catch(() => {});
    }
  }
  const jobFile = '260101T0000-mix.json';
  const claimedJobPath = path.join(claimedDir, jobFile);
  await fs.writeFile(claimedJobPath, JSON.stringify({
    id: '260101T0000-mix',
    target: {what: 'Test', url: 'https://example.com/test'},
    sources: {worker: 'Worker Two'}
  }));
  const originalReadFile = fs.readFile;
  t.mock.method(fs, 'readFile', async (filePath: any, ...rest: any[]) => {
    if (String(filePath) === claimedJobPath) {
      await fs.unlink(claimedJobPath);
      const error: any = new Error('ENOENT: no such file or directory');
      error.code = 'ENOENT';
      throw error;
    }
    return (originalReadFile as any)(filePath, ...rest);
  });
  try {
    const auth = Buffer.from('worker1:secret1').toString('base64');
    const res = await request('POST', '/worker/job', {}, {
      authorization: `Basic ${auth}`
    });
    // With no queued jobs and the claimed job having vanished mid-read, the worker
    // should just get told there is no job, rather than a 500 error from an
    // unhandled ENOENT.
    assert.equal(res.statusCode, 200);
    const body = jsonBody(res);
    assert.ok(!body.error);
  }
  finally {
    t.mock.reset();
    await fs.unlink(claimedJobPath).catch(() => {});
  }
});

test('POST /worker/job propagates a non-ENOENT failure to read a claimed job file', {timeout: 500}, async (t) => {
  // The catch in processJobRequest's claimed-job loop rethrows any failure other than
  // the file having vanished (ENOENT). This confirms that a different failure, such as
  // a permissions error, is not swallowed alongside the expected race condition.
  const claimedDir = path.join(fixtureDBDir, 'jobs', 'claimed');
  const queueDir = path.join(fixtureDBDir, 'jobs', 'queue');
  for (const dir of [claimedDir, queueDir]) {
    await fs.mkdir(dir, {recursive: true});
    const files = await fs.readdir(dir).catch(() => []);
    for (const file of files) {
      await fs.unlink(path.join(dir, file)).catch(() => {});
    }
  }
  const jobFile = '260101T0000-mix.json';
  const claimedJobPath = path.join(claimedDir, jobFile);
  await fs.writeFile(claimedJobPath, JSON.stringify({
    id: '260101T0000-mix',
    target: {what: 'Test', url: 'https://example.com/test'},
    sources: {worker: 'Worker Two'}
  }));
  const originalReadFile = fs.readFile;
  t.mock.method(fs, 'readFile', async (filePath: any, ...rest: any[]) => {
    if (String(filePath) === claimedJobPath) {
      const error: any = new Error('EACCES: permission denied');
      error.code = 'EACCES';
      throw error;
    }
    return (originalReadFile as any)(filePath, ...rest);
  });
  try {
    const auth = Buffer.from('worker1:secret1').toString('base64');
    const res = await request('POST', '/worker/job', {}, {
      authorization: `Basic ${auth}`
    });
    // The request should fail loudly rather than silently proceeding as if there
    // were no claimed job.
    assert.equal(res.statusCode, 500);
  }
  finally {
    t.mock.reset();
    await fs.unlink(claimedJobPath).catch(() => {});
  }
});

test('POST /worker/job with a queued job assigns it to the worker', {timeout: 500}, async () => {
  // Clean up claimed and queue directories.
  const claimedDir = path.join(fixtureDBDir, 'jobs', 'claimed');
  const queueDir = path.join(fixtureDBDir, 'jobs', 'queue');
  for (const dir of [claimedDir, queueDir]) {
    await fs.mkdir(dir, {recursive: true});
    const files = await fs.readdir(dir).catch(() => []);
    for (const file of files) {
      await fs.unlink(path.join(dir, file)).catch(() => {});
    }
  }
  // Create a queued job.
  const jobFile = '260101T0000-mix.json';
  await fs.writeFile(path.join(queueDir, jobFile), JSON.stringify({
    id: '260101T0000-mix',
    target: {what: 'Test Page', url: 'https://example.com/test'},
    sources: {}
  }));
  const auth = Buffer.from('worker1:secret1').toString('base64');
  const res = await request('POST', '/worker/job', {}, {
    authorization: `Basic ${auth}`
  });
  assert.equal(res.statusCode, 200);
  const body = jsonBody(res);
  assert.equal(body.id, '260101T0000-mix');
  assert.equal(body.sources.worker, 'Worker One');
  assert.match(body.sources.assignmentTime, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/);
  // The request shows that the worker is active.
  assert.ok(getActiveWorkerCount() >= 1);
  // Wait for the async unlink to complete.
  await new Promise<void>(resolve => setTimeout(resolve, 100));
  // The job should have been moved from queue to claimed.
  const queueExists = await fs.access(path.join(queueDir, jobFile)).then(() => true).catch(() => false);
  assert.equal(queueExists, false, 'Job should be removed from queue');
  const claimedExists = await fs.access(path.join(claimedDir, jobFile)).then(() => true).catch(() => false);
  assert.ok(claimedExists, 'Job should be moved to claimed directory');
  // Clean up.
  await fs.unlink(path.join(claimedDir, jobFile)).catch(() => {});
});

test('POST /worker/job shards the only queued job, if it is not a shard and specifies its shards, when another active worker is idle, and assigns queued shards first', {timeout: 2000}, async () => {
  const claimedDir = path.join(fixtureDBDir, 'jobs', 'claimed');
  const queueDir = path.join(fixtureDBDir, 'jobs', 'queue');
  // Empties the claimed and queue directories.
  const clear = async () => {
    for (const dir of [claimedDir, queueDir]) {
      await fs.mkdir(dir, {recursive: true});
      for (const file of await fs.readdir(dir)) {
        await fs.unlink(path.join(dir, file));
      }
    }
  };
  const template = JSON.parse(await fs.readFile(path.join(import.meta.dirname, 'job.json'), 'utf8'));
  // Queues a job created from the template.
  const queueJob = async (id: string, sources: Record<string, unknown> = template.sources) => {
    await fs.writeFile(path.join(queueDir, `${id}.json`), JSON.stringify({
      ...template, id, target: {what: 'Test Page', url: 'https://example.com/test'}, sources
    }));
  };
  // Requests a job as Worker One and returns the ID of the assigned job and the names of the claimed and queued jobs.
  const requestJob = async () => {
    const auth = Buffer.from('worker1:secret1').toString('base64');
    const res = await request('POST', '/worker/job', {}, {authorization: `Basic ${auth}`});
    assert.equal(res.statusCode, 200);
    const {id} = jsonBody(res);
    // Wait for the claimed job to be saved and the queued job to be deleted.
    await new Promise<void>(resolve => setTimeout(resolve, 100));
    return {id, claimed: (await fs.readdir(claimedDir)).sort(), queued: (await fs.readdir(queueDir)).sort()};
  };
  forgetJobRequests();
  // Worker Two is active and idle.
  recordJobRequest('Worker Two');
  try {
    // The only queued job is sharded: its first shard is assigned and its second is queued in its place.
    await clear();
    await queueJob('261222T1200-abc');
    let result = await requestJob();
    assert.deepEqual(result, {
      id: '261222T1200-abc-1of2', claimed: ['261222T1200-abc-1of2.json'], queued: ['261222T1200-abc-2of2.json']
    });
    const firstShard = JSON.parse(await fs.readFile(path.join(claimedDir, '261222T1200-abc-1of2.json'), 'utf8'));
    assert.equal(firstShard.sources.worker, 'Worker One');
    assert.deepEqual(firstShard.acts.map((act: {which: string}) => act.which), ['testaro']);
    const secondShard = JSON.parse(await fs.readFile(path.join(queueDir, '261222T1200-abc-2of2.json'), 'utf8'));
    assert.equal(secondShard.sources.worker, undefined);
    assert.equal(secondShard.acts[0].which, 'wave');
    // A queued shard is assigned as it is, before a job created later in the same minute whose identifier sorts first.
    await fs.unlink(path.join(claimedDir, '261222T1200-abc-1of2.json'));
    await queueJob('261222T1200-aaa');
    result = await requestJob();
    assert.deepEqual(result, {
      id: '261222T1200-abc-2of2', claimed: ['261222T1200-abc-2of2.json'], queued: ['261222T1200-aaa.json']
    });
    // A job that is not the only queued job is assigned whole.
    await clear();
    await queueJob('261222T1200-abc');
    await queueJob('261222T1201-def');
    result = await requestJob();
    assert.deepEqual(result, {id: '261222T1200-abc', claimed: ['261222T1200-abc.json'], queued: ['261222T1201-def.json']});
    // A job is assigned whole if the other active worker is performing a job.
    await clear();
    await fs.writeFile(path.join(claimedDir, '261222T1159-xyz.json'), JSON.stringify({
      id: '261222T1159-xyz', target: {what: 'Other Page', url: 'https://example.com/other'}, sources: {worker: 'Worker Two'}
    }));
    await queueJob('261222T1200-abc');
    result = await requestJob();
    assert.deepEqual(result, {
      id: '261222T1200-abc', claimed: ['261222T1159-xyz.json', '261222T1200-abc.json'], queued: []
    });
    // A job without shard starts, as a job not approved immediately has, is assigned whole.
    await clear();
    const {shardStarts, ...unshardableSources} = template.sources;
    assert.ok(shardStarts);
    await queueJob('261222T1200-abc', unshardableSources);
    result = await requestJob();
    assert.deepEqual(result, {id: '261222T1200-abc', claimed: ['261222T1200-abc.json'], queued: []});
  }
  finally {
    forgetJobRequests();
    await clear();
  }
});

test('POST /worker/job with a queued job whose host now redirects to a disallowed target rejects it without assigning it', {timeout: 500}, async (t) => {
  delete process.env.ALLOW_INTERNAL_TARGETS;
  // Clean up claimed, queue, and failed directories.
  const claimedDir = path.join(fixtureDBDir, 'jobs', 'claimed');
  const queueDir = path.join(fixtureDBDir, 'jobs', 'queue');
  const failedDir = path.join(fixtureDBDir, 'jobs', 'failed');
  for (const dir of [claimedDir, queueDir]) {
    await fs.mkdir(dir, {recursive: true});
    const files = await fs.readdir(dir).catch(() => []);
    for (const file of files) {
      await fs.unlink(path.join(dir, file)).catch(() => {});
    }
  }
  const jobFile = '260101T0000-mix.json';
  const failedJobPath = path.join(failedDir, jobFile);
  await fs.unlink(failedJobPath).catch(() => {});
  // The job's host still resolves publicly, but by the time it is dequeued for
  // assignment it has been reconfigured (e.g. by an attacker) to redirect to a
  // private address, which only a fetch-based check, not a DNS-only one, can see.
  t.mock.method(globalThis, 'fetch', async () => ({url: 'https://192.168.1.1/test'}) as Response);
  try {
    await fs.writeFile(path.join(queueDir, jobFile), JSON.stringify({
      id: '260101T0000-mix',
      browserID: 'firefox',
      target: {what: 'Test Page', url: 'https://example.com/test'},
      sources: {}
    }));
    const auth = Buffer.from('worker1:secret1').toString('base64');
    const res = await request('POST', '/worker/job', {}, {
      authorization: `Basic ${auth}`
    });
    // The worker should be told there is no job, not given the disallowed job.
    assert.equal(res.statusCode, 200);
    const body = jsonBody(res);
    assert.equal(body.id, undefined);
    // Wait for the async rename to complete.
    await new Promise<void>(resolve => setTimeout(resolve, 100));
    // The job should have been moved from queue to failed, never to claimed.
    const queueExists = await fs.access(path.join(queueDir, jobFile)).then(() => true).catch(() => false);
    assert.equal(queueExists, false, 'Job should be removed from queue');
    const claimedExists = await fs.access(path.join(claimedDir, jobFile)).then(() => true).catch(() => false);
    assert.equal(claimedExists, false, 'Job should not be moved to claimed directory');
    const failedExists = await fs.access(failedJobPath).then(() => true).catch(() => false);
    assert.ok(failedExists, 'Job should be moved to the failed directory');
  } finally {
    t.mock.reset();
    process.env.ALLOW_INTERNAL_TARGETS = 'true';
    // Clean up.
    await fs.unlink(failedJobPath).catch(() => {});
  }
});

test('POST /worker/job with a queued job on a disallowed target fails it without assigning or requeuing it', {timeout: 500}, async (t) => {
  delete process.env.ALLOW_INTERNAL_TARGETS;
  // Clean up claimed, queue, and failed directories.
  const claimedDir = path.join(fixtureDBDir, 'jobs', 'claimed');
  const queueDir = path.join(fixtureDBDir, 'jobs', 'queue');
  const failedDir = path.join(fixtureDBDir, 'jobs', 'failed');
  for (const dir of [claimedDir, queueDir]) {
    await fs.mkdir(dir, {recursive: true});
    const files = await fs.readdir(dir).catch(() => []);
    for (const file of files) {
      await fs.unlink(path.join(dir, file)).catch(() => {});
    }
  }
  const jobFile = '260101T0000-mix.json';
  const queuedJobPath = path.join(queueDir, jobFile);
  const failedJobPath = path.join(failedDir, jobFile);
  await fs.unlink(failedJobPath).catch(() => {});
  // The job's host still resolves publicly, but by the time it is dequeued for
  // assignment it has been reconfigured (e.g. by an attacker) to redirect to a
  // private address, which only a fetch-based check, not a DNS-only one, can see.
  t.mock.method(globalThis, 'fetch', async () => ({url: 'https://192.168.1.1/test'}) as Response);
  try {
    await fs.writeFile(queuedJobPath, JSON.stringify({
      id: '260101T0000-mix',
      browserID: 'chromium',
      target: {what: 'Test Page', url: 'https://example.com/test'},
      sources: {}
    }));
    const auth = Buffer.from('worker1:secret1').toString('base64');
    const res = await request('POST', '/worker/job', {}, {
      authorization: `Basic ${auth}`
    });
    // The worker should be told there is no job, not given the rejected job.
    assert.equal(res.statusCode, 200);
    const body = jsonBody(res);
    assert.equal(body.id, undefined);
    // Wait for the async rename to complete.
    await new Promise<void>(resolve => setTimeout(resolve, 100));
    // The job should have been moved from queue to failed, never claimed or requeued.
    const queueExists = await fs.access(queuedJobPath).then(() => true).catch(() => false);
    assert.equal(queueExists, false, 'Job should be removed from queue');
    const claimedExists = await fs.access(path.join(claimedDir, jobFile)).then(() => true).catch(() => false);
    assert.equal(claimedExists, false, 'Job should not be moved to claimed directory');
    const failedExists = await fs.access(failedJobPath).then(() => true).catch(() => false);
    assert.ok(failedExists, 'Job should be moved to the failed directory');
  } finally {
    t.mock.reset();
    process.env.ALLOW_INTERNAL_TARGETS = 'true';
    // Clean up.
    await fs.unlink(queuedJobPath).catch(() => {});
    await fs.unlink(failedJobPath).catch(() => {});
  }
});

test('POST /worker/job with a queued disallowed job lacking a browser type fails it without assigning it', {timeout: 500}, async (t) => {
  delete process.env.ALLOW_INTERNAL_TARGETS;
  // Clean up claimed, queue, and failed directories.
  const claimedDir = path.join(fixtureDBDir, 'jobs', 'claimed');
  const queueDir = path.join(fixtureDBDir, 'jobs', 'queue');
  const failedDir = path.join(fixtureDBDir, 'jobs', 'failed');
  for (const dir of [claimedDir, queueDir]) {
    await fs.mkdir(dir, {recursive: true});
    const files = await fs.readdir(dir).catch(() => []);
    for (const file of files) {
      await fs.unlink(path.join(dir, file)).catch(() => {});
    }
  }
  const jobFile = '260101T0000-mix.json';
  const queuedJobPath = path.join(queueDir, jobFile);
  const failedJobPath = path.join(failedDir, jobFile);
  await fs.unlink(failedJobPath).catch(() => {});
  t.mock.method(globalThis, 'fetch', async () => ({url: 'https://192.168.1.1/test'}) as Response);
  try {
    // The job has no browserID, although every job is created from job.json,
    // which specifies one, so it is defective and cannot be retried.
    await fs.writeFile(queuedJobPath, JSON.stringify({
      id: '260101T0000-mix',
      target: {what: 'Test Page', url: 'https://example.com/test'},
      sources: {}
    }));
    const auth = Buffer.from('worker1:secret1').toString('base64');
    const res = await request('POST', '/worker/job', {}, {
      authorization: `Basic ${auth}`
    });
    // The worker should be told there is no job, not given the defective job.
    assert.equal(res.statusCode, 200);
    const body = jsonBody(res);
    assert.equal(body.id, undefined);
    // Wait for the async rename to complete.
    await new Promise<void>(resolve => setTimeout(resolve, 100));
    // The job should have been moved from queue to failed, never to claimed.
    const queueExists = await fs.access(queuedJobPath).then(() => true).catch(() => false);
    assert.equal(queueExists, false, 'Job should be removed from queue');
    const claimedExists = await fs.access(path.join(claimedDir, jobFile)).then(() => true).catch(() => false);
    assert.equal(claimedExists, false, 'Job should not be moved to claimed directory');
    const failedExists = await fs.access(failedJobPath).then(() => true).catch(() => false);
    assert.ok(failedExists, 'Job should be moved to the failed directory');
  } finally {
    t.mock.reset();
    process.env.ALLOW_INTERNAL_TARGETS = 'true';
    // Clean up.
    await fs.unlink(queuedJobPath).catch(() => {});
    await fs.unlink(failedJobPath).catch(() => {});
  }
});

// TESTS: worker/report valid submission

test('POST /worker/report with valid authentication and valid claimed job processes the report', {timeout: 500}, async () => {
  // Use a unique job ID that does not conflict with existing fixtures.
  const jobID = '990101T0000-tst';
  const reportPath = path.join(fixtureDBDir, 'reports', `${jobID}.json`);
  // Clean up any leftover report file.
  await fs.unlink(reportPath).catch(() => {});
  // Create a claimed job assigned to Worker One.
  const claimedDir = path.join(fixtureDBDir, 'jobs', 'claimed');
  const jobPath = path.join(claimedDir, `${jobID}.json`);
  await fs.writeFile(jobPath, JSON.stringify({
    id: jobID,
    target: {what: 'Test', url: 'https://example.com/test'},
    sources: {worker: 'Worker One'}
  }));
  const auth = Buffer.from('worker1:secret1').toString('base64');
  const report = {
    id: jobID,
    target: {what: 'Test', url: 'https://example.com/test'},
    acts: [{type: 'test', which: 'axe', result: {standardResult: {instances: []}}}],
    jobData: {endTime: '26-01-01T00:00'},
    catalog: {}
  };
  const res = await request('POST', '/worker/report', {report}, {
    authorization: `Basic ${auth}`
  });
  // Clean up the report file and any remaining claimed job.
  await fs.unlink(reportPath).catch(() => {});
  await fs.unlink(jobPath).catch(() => {});
  assert.equal(res.statusCode, 200);
  const body = jsonBody(res);
  assert.equal(body.status, 'ok');
});

test('POST /worker/report saves the sources of the job, not sources that the worker added', {timeout: 500}, async () => {
  // Use a unique job ID that does not conflict with existing fixtures.
  const jobID = '990101T0006-src';
  const reportPath = path.join(fixtureDBDir, 'reports', `${jobID}.json`);
  const jobPath = path.join(fixtureDBDir, 'jobs', 'claimed', `${jobID}.json`);
  await fs.unlink(reportPath).catch(() => {});
  // Create a claimed job assigned to Worker One, with the sources that Kilotest wrote.
  const jobSources = {application: 'Kilotest', pageID: 'p-test0001', worker: 'Worker One'};
  await fs.writeFile(jobPath, JSON.stringify({
    id: jobID,
    target: {what: 'Test', url: 'https://example.com/test'},
    sources: jobSources
  }));
  const auth = Buffer.from('worker1:secret1').toString('base64');
  // A report whose sources the worker altered, adding its ID (as Testaro's netWatch does) and changing a value.
  const report = {
    id: jobID,
    target: {what: 'Test', url: 'https://example.com/test'},
    sources: {...jobSources, agent: 'worker1', pageID: 'p-forged01'},
    acts: [{type: 'test', which: 'axe', result: {standardResult: {instances: []}}}],
    jobData: {endTime: '26-01-01T00:00'},
    catalog: {}
  };
  try {
    const res = await request('POST', '/worker/report', {report}, {
      authorization: `Basic ${auth}`
    });
    assert.equal(res.statusCode, 200);
    const savedReport = JSON.parse(await fs.readFile(reportPath, 'utf8'));
    assert.deepEqual(savedReport.sources, jobSources);
  }
  finally {
    // Clean up the report file and any remaining claimed job.
    await fs.unlink(reportPath).catch(() => {});
    await fs.unlink(jobPath).catch(() => {});
  }
});

test('POST /worker/report with prevented test acts saves the report and sends an alert', {timeout: 500}, async () => {
  // Use a unique job ID that does not conflict with existing fixtures.
  const jobID = '990101T0007-prv';
  const reportPath = path.join(fixtureDBDir, 'reports', `${jobID}.json`);
  const jobPath = path.join(fixtureDBDir, 'jobs', 'claimed', `${jobID}.json`);
  await fs.unlink(reportPath).catch(() => {});
  await fs.unlink(jobPath).catch(() => {});
  // Create a claimed job assigned to Worker One.
  await fs.writeFile(jobPath, JSON.stringify({
    id: jobID,
    target: {what: 'Test', url: 'https://example.com/test'},
    sources: {worker: 'Worker One'}
  }));
  const auth = Buffer.from('worker1:secret1').toString('base64');
  // A report in which the alfa rule engine was prevented from testing.
  const report = {
    id: jobID,
    target: {what: 'Test', url: 'https://example.com/test'},
    acts: [
      {type: 'test', which: 'axe', result: {standardResult: {instances: []}}},
      {type: 'test', which: 'alfa', data: {prevented: true, error: 'page timed out'}}
    ],
    jobData: {endTime: '26-01-01T00:00', preventions: {alfa: 'page timed out'}},
    catalog: {}
  };
  const logged: string[] = [];
  const originalLog = console.log;
  console.log = (line: string) => logged.push(line);
  let res;
  try {
    res = await request('POST', '/worker/report', {report}, {
      authorization: `Basic ${auth}`
    });
  }
  finally {
    console.log = originalLog;
    // Clean up the report file and any remaining claimed job.
    await fs.unlink(reportPath).catch(() => {});
    await fs.unlink(jobPath).catch(() => {});
  }
  assert.equal(res.statusCode, 200);
  assert.equal(jsonBody(res).status, 'ok');
  // With the alert configuration blanked, sendAlert logs a warning containing
  // the alert subject and body instead of sending an email.
  const warning = logged.find(line => line.startsWith(
    'WARNING (Kilotest: report with prevented test acts received)'
  ));
  assert.ok(warning, 'A prevention alert should have been logged');
  assert.ok(warning.includes('alfa'));
  assert.ok(warning.includes('page timed out'));
});

test('POST /worker/report without prevented test acts sends no prevention alert', {timeout: 500}, async () => {
  // Use a unique job ID that does not conflict with existing fixtures.
  const jobID = '990101T0008-npv';
  const reportPath = path.join(fixtureDBDir, 'reports', `${jobID}.json`);
  const jobPath = path.join(fixtureDBDir, 'jobs', 'claimed', `${jobID}.json`);
  await fs.unlink(reportPath).catch(() => {});
  await fs.unlink(jobPath).catch(() => {});
  // Create a claimed job assigned to Worker One.
  await fs.writeFile(jobPath, JSON.stringify({
    id: jobID,
    target: {what: 'Test', url: 'https://example.com/test'},
    sources: {worker: 'Worker One'}
  }));
  const auth = Buffer.from('worker1:secret1').toString('base64');
  const report = {
    id: jobID,
    target: {what: 'Test', url: 'https://example.com/test'},
    acts: [{type: 'test', which: 'axe', result: {standardResult: {instances: []}}}],
    jobData: {endTime: '26-01-01T00:00'},
    catalog: {}
  };
  const logged: string[] = [];
  const originalLog = console.log;
  console.log = (line: string) => logged.push(line);
  let res;
  try {
    res = await request('POST', '/worker/report', {report}, {
      authorization: `Basic ${auth}`
    });
  }
  finally {
    console.log = originalLog;
    // Clean up the report file and any remaining claimed job.
    await fs.unlink(reportPath).catch(() => {});
    await fs.unlink(jobPath).catch(() => {});
  }
  assert.equal(res.statusCode, 200);
  assert.equal(jsonBody(res).status, 'ok');
  assert.ok(!logged.some(line => line.includes('prevented test acts')));
});

test('POST /worker/report with a claimed job but an unusable report returns an error and reclassifies the job', {timeout: 500}, async () => {
  // Use a unique job ID that does not conflict with existing fixtures.
  const jobID = '990101T0001-unu';
  const reportPath = path.join(fixtureDBDir, 'reports', `${jobID}.json`);
  const claimedDir = path.join(fixtureDBDir, 'jobs', 'claimed');
  const failedDir = path.join(fixtureDBDir, 'jobs', 'failed');
  const jobFile = `${jobID}.json`;
  const claimedJobPath = path.join(claimedDir, jobFile);
  const failedJobPath = path.join(failedDir, jobFile);
  // Clean up any leftover files.
  await fs.unlink(reportPath).catch(() => {});
  await fs.unlink(failedJobPath).catch(() => {});
  // Create a claimed job assigned to Worker One.
  await fs.writeFile(claimedJobPath, JSON.stringify({
    id: jobID,
    browserID: 'firefox',
    target: {what: 'Test', url: 'https://example.com/test'},
    sources: {worker: 'Worker One'}
  }));
  const auth = Buffer.from('worker1:secret1').toString('base64');
  // A report that is syntactically valid (has id, target.what, target.url) but is not
  // usable by Kilotest, because it has no acts, jobData, or catalog.
  const report = {
    id: jobID,
    target: {what: 'Test', url: 'https://example.com/test'}
  };
  const res = await request('POST', '/worker/report', {report}, {
    authorization: `Basic ${auth}`
  });
  assert.equal(res.statusCode, 400);
  const body = jsonBody(res);
  assert.ok(body.error.message.includes('not usable'));
  // The report should not have been recorded.
  const reportExists = await fs.access(reportPath).then(() => true).catch(() => false);
  assert.equal(reportExists, false, 'Unusable report should not be saved');
  // The report is saved for diagnosis in the unusable-reports directory.
  const unusablePath = path.join(fixtureDBDir, 'unusableReports', `${jobID}.json`);
  assert.ok(await fs.access(unusablePath).then(() => true).catch(() => false), 'Report should be saved for diagnosis');
  await fs.unlink(unusablePath);
  // Wait for the async rename to complete.
  await new Promise<void>(resolve => setTimeout(resolve, 100));
  // The job should have been reclassified as failed rather than left claimed.
  const failedExists = await fs.access(failedJobPath).then(() => true).catch(() => false);
  assert.ok(failedExists, 'Job should be moved to the failed directory');
  const claimedExists = await fs.access(claimedJobPath).then(() => true).catch(() => false);
  assert.equal(claimedExists, false, 'Job should be removed from the claimed directory');
  // Clean up.
  await fs.unlink(failedJobPath).catch(() => {});
});

test('POST /worker/report with a report of an aborted job saves it only for diagnosis and fails the job without a retry', {timeout: 500}, async () => {
  // Use a unique job ID that does not conflict with existing fixtures.
  const jobID = '990101T0005-abo';
  const reportPath = path.join(fixtureDBDir, 'reports', `${jobID}.json`);
  const claimedDir = path.join(fixtureDBDir, 'jobs', 'claimed');
  const queueDir = path.join(fixtureDBDir, 'jobs', 'queue');
  const failedDir = path.join(fixtureDBDir, 'jobs', 'failed');
  const jobFile = `${jobID}.json`;
  const claimedJobPath = path.join(claimedDir, jobFile);
  const queuedJobPath = path.join(queueDir, jobFile);
  const failedJobPath = path.join(failedDir, jobFile);
  // Clean up any leftover files.
  await fs.unlink(reportPath).catch(() => {});
  await fs.unlink(queuedJobPath).catch(() => {});
  await fs.unlink(failedJobPath).catch(() => {});
  // Create a claimed job assigned to Worker One, tried only under chromium, so a
  // retry under another browser type would be possible.
  await fs.writeFile(claimedJobPath, JSON.stringify({
    id: jobID,
    browserID: 'chromium',
    target: {what: 'Test', url: 'https://example.com/test'},
    sources: {worker: 'Worker One'}
  }));
  const auth = Buffer.from('worker1:secret1').toString('base64');
  // A report that has every property isUsableReport requires, but whose job was
  // aborted, so its test acts have no results and it would be indistinguishable from
  // a report of a page with no violations.
  const report = {
    id: jobID,
    target: {what: 'Test', url: 'https://example.com/test'},
    acts: [{type: 'test', which: 'axe'}],
    jobData: {
      endTime: '26-01-01T00:00',
      aborted: true,
      abortedAct: 'none',
      abortMessage: 'Launch or navigation failed; retries and browser types exhausted'
    },
    catalog: {}
  };
  const res = await request('POST', '/worker/report', {report}, {
    authorization: `Basic ${auth}`
  });
  assert.equal(res.statusCode, 400);
  const body = jsonBody(res);
  assert.ok(body.error.message.includes('aborted job'));
  // The report should not have been recorded.
  const reportExists = await fs.access(reportPath).then(() => true).catch(() => false);
  assert.equal(reportExists, false, 'Report of an aborted job should not be saved');
  // The report is saved for diagnosis in the unusable-reports directory.
  const unusablePath = path.join(fixtureDBDir, 'unusableReports', `${jobID}.json`);
  assert.ok(await fs.access(unusablePath).then(() => true).catch(() => false), 'Report should be saved for diagnosis');
  await fs.unlink(unusablePath);
  // Wait for the async rename to complete.
  await new Promise<void>(resolve => setTimeout(resolve, 100));
  // The job should have been reclassified as failed rather than left claimed or requeued.
  const failedExists = await fs.access(failedJobPath).then(() => true).catch(() => false);
  assert.ok(failedExists, 'Job should be moved to the failed directory');
  const claimedExists = await fs.access(claimedJobPath).then(() => true).catch(() => false);
  assert.equal(claimedExists, false, 'Job should be removed from the claimed directory');
  const queuedExists = await fs.access(queuedJobPath).then(() => true).catch(() => false);
  assert.equal(queuedExists, false, 'Job should not be requeued');
  // Clean up.
  await fs.unlink(failedJobPath).catch(() => {});
});

test('POST /worker/report with an unusable report fails the job without a retry', {timeout: 500}, async () => {
  // Use a unique job ID that does not conflict with existing fixtures.
  const jobID = '990101T0003-ret';
  const reportPath = path.join(fixtureDBDir, 'reports', `${jobID}.json`);
  const claimedDir = path.join(fixtureDBDir, 'jobs', 'claimed');
  const queueDir = path.join(fixtureDBDir, 'jobs', 'queue');
  const failedDir = path.join(fixtureDBDir, 'jobs', 'failed');
  const jobFile = `${jobID}.json`;
  const claimedJobPath = path.join(claimedDir, jobFile);
  const queuedJobPath = path.join(queueDir, jobFile);
  const failedJobPath = path.join(failedDir, jobFile);
  // Clean up any leftover files.
  await fs.unlink(reportPath).catch(() => {});
  await fs.unlink(queuedJobPath).catch(() => {});
  await fs.unlink(failedJobPath).catch(() => {});
  // Create a claimed job assigned to Worker One, tried only under chromium, so a
  // retry under another browser type would be possible.
  await fs.writeFile(claimedJobPath, JSON.stringify({
    id: jobID,
    browserID: 'chromium',
    target: {what: 'Test', url: 'https://example.com/test'},
    sources: {worker: 'Worker One'}
  }));
  const auth = Buffer.from('worker1:secret1').toString('base64');
  // A report that is syntactically valid (has id, target.what, target.url) but is not
  // usable by Kilotest, because it has no acts, jobData, or catalog.
  const report = {
    id: jobID,
    target: {what: 'Test', url: 'https://example.com/test'}
  };
  const res = await request('POST', '/worker/report', {report}, {
    authorization: `Basic ${auth}`
  });
  assert.equal(res.statusCode, 400);
  const body = jsonBody(res);
  assert.ok(body.error.message.includes('not usable'));
  // The report should not have been recorded.
  const reportExists = await fs.access(reportPath).then(() => true).catch(() => false);
  assert.equal(reportExists, false, 'Unusable report should not be saved');
  // The report is saved for diagnosis in the unusable-reports directory.
  const unusablePath = path.join(fixtureDBDir, 'unusableReports', `${jobID}.json`);
  assert.ok(await fs.access(unusablePath).then(() => true).catch(() => false), 'Report should be saved for diagnosis');
  await fs.unlink(unusablePath);
  // Wait for the async move to complete.
  await new Promise<void>(resolve => setTimeout(resolve, 100));
  // The job should have been reclassified as failed rather than left claimed or requeued.
  const claimedExists = await fs.access(claimedJobPath).then(() => true).catch(() => false);
  assert.equal(claimedExists, false, 'Job should be removed from the claimed directory');
  const queuedExists = await fs.access(queuedJobPath).then(() => true).catch(() => false);
  assert.equal(queuedExists, false, 'Job should not be requeued');
  const failedExists = await fs.access(failedJobPath).then(() => true).catch(() => false);
  assert.ok(failedExists, 'Job should be moved to the failed directory');
  // Clean up.
  await fs.unlink(failedJobPath).catch(() => {});
});

test('POST /worker/report with an unusable report fails a job lacking a browser type as defective', {timeout: 500}, async () => {
  // Use a unique job ID that does not conflict with existing fixtures.
  const jobID = '990101T0004-def';
  const reportPath = path.join(fixtureDBDir, 'reports', `${jobID}.json`);
  const claimedDir = path.join(fixtureDBDir, 'jobs', 'claimed');
  const failedDir = path.join(fixtureDBDir, 'jobs', 'failed');
  const jobFile = `${jobID}.json`;
  const claimedJobPath = path.join(claimedDir, jobFile);
  const failedJobPath = path.join(failedDir, jobFile);
  // Clean up any leftover files.
  await fs.unlink(reportPath).catch(() => {});
  await fs.unlink(failedJobPath).catch(() => {});
  // Create a claimed job assigned to Worker One, with no browserID, although
  // every job is created from job.json, which specifies one.
  await fs.writeFile(claimedJobPath, JSON.stringify({
    id: jobID,
    target: {what: 'Test', url: 'https://example.com/test'},
    sources: {worker: 'Worker One'}
  }));
  const auth = Buffer.from('worker1:secret1').toString('base64');
  // A report that is syntactically valid (has id, target.what, target.url) but is not
  // usable by Kilotest, because it has no acts, jobData, or catalog.
  const report = {
    id: jobID,
    target: {what: 'Test', url: 'https://example.com/test'}
  };
  const res = await request('POST', '/worker/report', {report}, {
    authorization: `Basic ${auth}`
  });
  assert.equal(res.statusCode, 400);
  const body = jsonBody(res);
  assert.ok(body.error.message.includes('not usable'));
  // The report should not have been recorded.
  const reportExists = await fs.access(reportPath).then(() => true).catch(() => false);
  assert.equal(reportExists, false, 'Unusable report should not be saved');
  // The report is saved for diagnosis in the unusable-reports directory.
  const unusablePath = path.join(fixtureDBDir, 'unusableReports', `${jobID}.json`);
  assert.ok(await fs.access(unusablePath).then(() => true).catch(() => false), 'Report should be saved for diagnosis');
  await fs.unlink(unusablePath);
  // Wait for the async rename to complete.
  await new Promise<void>(resolve => setTimeout(resolve, 100));
  // The job should have been moved to failed, since a defective job cannot be retried.
  const claimedExists = await fs.access(claimedJobPath).then(() => true).catch(() => false);
  assert.equal(claimedExists, false, 'Job should be removed from the claimed directory');
  const failedExists = await fs.access(failedJobPath).then(() => true).catch(() => false);
  assert.ok(failedExists, 'Job should be moved to the failed directory');
  // Clean up.
  await fs.unlink(failedJobPath).catch(() => {});
});

test('POST /worker/report with a report on a disallowed target rejects it and reclassifies the job', {timeout: 500}, async () => {
  delete process.env.ALLOW_INTERNAL_TARGETS;
  // Use a unique job ID that does not conflict with existing fixtures.
  const jobID = '990101T0002-ssr';
  const reportPath = path.join(fixtureDBDir, 'reports', `${jobID}.json`);
  const claimedDir = path.join(fixtureDBDir, 'jobs', 'claimed');
  const failedDir = path.join(fixtureDBDir, 'jobs', 'failed');
  const jobFile = `${jobID}.json`;
  const claimedJobPath = path.join(claimedDir, jobFile);
  const failedJobPath = path.join(failedDir, jobFile);
  try {
    // Clean up any leftover files.
    await fs.unlink(reportPath).catch(() => {});
    await fs.unlink(failedJobPath).catch(() => {});
    // Create a claimed job assigned to Worker One.
    await fs.writeFile(claimedJobPath, JSON.stringify({
      id: jobID,
      target: {what: 'Test', url: 'https://example.com/test'},
      sources: {worker: 'Worker One'}
    }));
    const auth = Buffer.from('worker1:secret1').toString('base64');
    // A report that is otherwise usable, but whose test act was redirected (actualURL)
    // to a private address that this deployment does not allow as a testing target.
    const report = {
      id: jobID,
      target: {what: 'Test', url: 'https://example.com/test'},
      acts: [{
        type: 'test', which: 'axe', actualURL: 'https://192.168.1.1/test',
        result: {standardResult: {instances: []}}
      }],
      jobData: {endTime: '26-01-01T00:00'},
      catalog: {}
    };
    const res = await request('POST', '/worker/report', {report}, {
      authorization: `Basic ${auth}`
    });
    assert.equal(res.statusCode, 400);
    const body = jsonBody(res);
    assert.ok(body.error.message.includes('disallowed target'));
    // The report should not have been recorded.
    const reportExists = await fs.access(reportPath).then(() => true).catch(() => false);
    assert.equal(reportExists, false, 'Report on a disallowed target should not be saved');
    // The report is saved for diagnosis in the unusable-reports directory.
    const unusablePath = path.join(fixtureDBDir, 'unusableReports', `${jobID}.json`);
    assert.ok(await fs.access(unusablePath).then(() => true).catch(() => false), 'Report should be saved for diagnosis');
    await fs.unlink(unusablePath);
    // Wait for the async rename to complete.
    await new Promise<void>(resolve => setTimeout(resolve, 100));
    // The job should have been reclassified as failed rather than left claimed.
    const failedExists = await fs.access(failedJobPath).then(() => true).catch(() => false);
    assert.ok(failedExists, 'Job should be moved to the failed directory');
    const claimedExists = await fs.access(claimedJobPath).then(() => true).catch(() => false);
    assert.equal(claimedExists, false, 'Job should be removed from the claimed directory');
  } finally {
    process.env.ALLOW_INTERNAL_TARGETS = 'true';
    // Clean up.
    await fs.unlink(failedJobPath).catch(() => {});
  }
});

// TESTS: remaining error branches and web pages

test('GET /style.css with a read error returns an error page', async () => {
  // Temporarily rename style.css to trigger a read error.
  const stylePath = path.join(import.meta.dirname, 'style.css');
  const tempPath = path.join(import.meta.dirname, 'style.css.bak');
  await fs.rename(stylePath, tempPath);
  try {
    const res = await request('GET', '/style.css');
    assert.equal(res.statusCode, 400);
    assert.ok(res.headers['content-type'].includes('text/html'));
  }
  finally {
    await fs.rename(tempPath, stylePath);
  }
});

// requestNewTest.html and requestRetest.html are POST-only routes (see the
// `routes.POST` list above). They also match the generic '*.html*' GET pattern,
// but the generic `pageName.endsWith('.html')` branch of the GET dispatcher
// excludes any path that is POST-only, since such a path's answer handler
// expects POST's argument list and performs no GET-appropriate rendering.

test('GET /requestNewTest.html without arguments is rejected as an invalid GET request', async () => {
  const res = await request('GET', '/requestNewTest.html');
  assert.equal(res.statusCode, 400);
});

test('GET /requestRetest.html/260202T0000-new is rejected as an invalid GET request', async () => {
  const res = await request('GET', '/requestRetest.html/260202T0000-new');
  assert.equal(res.statusCode, 400);
});

// TESTS: GET HTML page routing
// These verify that the HTTP routing layer connects each URL to the correct
// handler and returns HTML with a 200 status. The handler logic itself is
// tested by the unit tests in web/*/*.test.cjs.

const htmlPagePaths = [
  '/listSites.html',
  '/listPages.html/s-fixtur',
  '/requestNewTestForm.html/s-fixtur',
  '/listViolators.html/linkNoText/260101T0000-mix',
  '/listDiagnoses.html/linkNoText/260101T0000-mix/0',
  '/enqueueForm.html',
  '/manage.html',
  '/tutorialWeb.html',
  '/tutorialAI.html',
  '/listTopIssues.html',
  '/listPreventingPages.html',
  '/listPreventedEngines.html',
  '/listRuleMatches.html',
  '/reannotateForm.html',
  '/renewWCAGForm.html',
  '/hideReportForm.html',
  '/showHiddenReportsForm.html',
  '/expungeReportsForm.html',
  '/pruneReportsForm.html',
  '/rewindReportsForm.html',
  '/ai0BalanceForm.html',
  '/deleteNotesForm.html',
  '/reregisterForm.html',
  '/reregisterForm.html/s-fixtur',
  '/metrics.html'
];

for (const pagePath of htmlPagePaths) {
  test(`GET ${pagePath} serves a generated HTML page`, {timeout: 500}, async () => {
    // A diagnoses page refuses a request that did not follow a link from its
    // parent page unless the client is an exempt user-driven agent, so this
    // test of the page itself identifies as one.
    const headers = pagePath.startsWith('/listDiagnoses.html/') ? {'user-agent': 'Claude-User'} : {};
    const res = await request('GET', pagePath, null, headers);
    assert.equal(res.statusCode, 200);
    assert.ok(res.headers['content-type'].includes('text/html'));
  });
}

// TESTS: the diagnoses-page gate (see docs/decisions/017-link-gate.md)

test('GET /listViolators.html emits signed nofollow diagnoses links and sends private, noindex headers', async () => {
  const res = await request(
    'GET', '/listViolators.html/linkNoText/260101T0000-mix', null, {'x-forwarded-for': '203.0.113.7'}
  );
  assert.equal(res.statusCode, 200);
  assert.equal(res.headers['cache-control'], 'private, max-age=3');
  assert.equal(res.headers['x-robots-tag'], 'noindex, nofollow');
  const hrefPattern = /\/listDiagnoses\.html\/linkNoText\/260101T0000-mix\/\d+\/[0-9a-z]+-[0-9A-Za-z_-]{16}/;
  const link = hrefPattern.exec(res.body)?.[0];
  assert.ok(link, 'a signed diagnoses link is emitted');
  assert.match(res.body, /rel="nofollow"/);
  // The emitted link is servable by the address it was signed for.
  const diagnoses = await request('GET', link!, null, {'x-forwarded-for': '203.0.113.7'});
  assert.equal(diagnoses.statusCode, 200);
  assert.equal(diagnoses.headers['x-robots-tag'], 'noindex, nofollow');
});

test('GET /listDiagnoses.html without a segment is refused with a page linking to its parent', async () => {
  const res = await request('GET', '/listDiagnoses.html/linkNoText/260101T0000-mix/0');
  assert.equal(res.statusCode, 403);
  assert.equal(res.headers['cache-control'], 'no-store');
  assert.equal(res.headers['x-robots-tag'], 'noindex');
  assert.ok(res.body.includes('Diagnoses of element 0'));
  assert.ok(res.body.includes('href="/listViolators.html/linkNoText/260101T0000-mix"'));
});

test('GET /listDiagnoses.html with a segment signed for another address is refused', async () => {
  const segment = getLinkSegment(
    '198.51.100.9', 'listDiagnoses/linkNoText/260101T0000-mix/0'
  );
  const res = await request(
    'GET', `/listDiagnoses.html/linkNoText/260101T0000-mix/0/${segment}`, null, {'x-forwarded-for': '203.0.113.7'}
  );
  assert.equal(res.statusCode, 403);
});

test('GET /listDiagnoses.html with an expired segment is refused', async () => {
  const segment = getLinkSegment(
    '203.0.113.7', 'listDiagnoses/linkNoText/260101T0000-mix/0', Date.now() - 1000 * 7201
  );
  const res = await request(
    'GET', `/listDiagnoses.html/linkNoText/260101T0000-mix/0/${segment}`, null, {'x-forwarded-for': '203.0.113.7'}
  );
  assert.equal(res.statusCode, 403);
});

test('GET /listDiagnoses.html serves an exempt user-driven agent without a segment', async () => {
  const res = await request(
    'GET', '/listDiagnoses.html/linkNoText/260101T0000-mix/0', null, {'user-agent': 'ChatGPT-User'}
  );
  assert.equal(res.statusCode, 200);
});

test('GET report pages return 410 for a report that no longer exists', async () => {
  for (const path of ['/listIssues.html/990101T0000-xxx', '/listViolators.html/linkNoText/990101T0000-xxx']) {
    const res = await request('GET', path);
    assert.equal(res.statusCode, 410, path);
    assert.ok(res.body.includes('no longer available'), path);
  }
  const diagnoses = await request(
    'GET', '/listDiagnoses.html/linkNoText/990101T0000-xxx/0', null, {'user-agent': 'Claude-User'}
  );
  assert.equal(diagnoses.statusCode, 410);
});

test('GET /fullReport.json/<reportID> without a segment is refused with a page linking to its parent', async () => {
  const res = await request('GET', '/fullReport.json/260101T0000-mix');
  assert.equal(res.statusCode, 403);
  assert.equal(res.headers['cache-control'], 'no-store');
  assert.equal(res.headers['x-robots-tag'], 'noindex');
  assert.ok(res.body.includes('Full report'));
  assert.ok(res.body.includes('href="/listIssues.html/260101T0000-mix"'));
});

test('GET /fullReport.json/<reportID>/<segment> with a valid segment downloads the report', async () => {
  const segment = getLinkSegment('203.0.113.7', 'fullReport.json/260101T0000-mix');
  const res = await request(
    'GET', `/fullReport.json/260101T0000-mix/${segment}`, null, {'x-forwarded-for': '203.0.113.7'}
  );
  assert.equal(res.statusCode, 200);
  assert.ok(res.headers['content-type'].includes('application/json'));
  assert.ok((res.headers['content-disposition'] ?? '').includes('260101T0000-mix.json'));
});

test('GET /fullReport.json/<reportID>/<segment> with a segment signed for another address is refused', async () => {
  const segment = getLinkSegment('198.51.100.9', 'fullReport.json/260101T0000-mix');
  const res = await request(
    'GET', `/fullReport.json/260101T0000-mix/${segment}`, null, {'x-forwarded-for': '203.0.113.7'}
  );
  assert.equal(res.statusCode, 403);
});

test('GET drill-down pages emit a signed full-report link and send private Cache-Control', async () => {
  const hrefPattern = /\/fullReport\.json\/260101T0000-mix\/[0-9a-z]+-[0-9A-Za-z_-]{16}/;
  for (
    const path of [
      '/listIssues.html/260101T0000-mix',
      '/listViolators.html/linkNoText/260101T0000-mix',
      '/listDiagnoses.html/linkNoText/260101T0000-mix/0'
    ]
  ) {
    // A diagnoses page needs a signed link or an exempt agent; use the latter.
    const headers = {
      'x-forwarded-for': '203.0.113.7',
      'user-agent': 'Claude-User'
    };
    const res = await request('GET', path, null, headers);
    assert.equal(res.statusCode, 200, path);
    assert.equal(res.headers['cache-control'], 'private, max-age=3', path);
    const href = hrefPattern.exec(res.body)?.[0];
    assert.ok(href, `a signed full-report link is emitted on ${path}`);
    // The emitted link is servable by the address it was signed for, even
    // without the agent exemption.
    const download = await request('GET', href, null, {'x-forwarded-for': '203.0.113.7'});
    assert.equal(download.statusCode, 200, path);
  }
});

test('POST /metrics.html with a valid authCode serves the usage-metrics table and records a managerActivity success', async () => {
  const countBefore = await getManagerActivityCount('metrics', 'ok');
  const res = await formRequest('POST', '/metrics.html', {authCode: 'test-auth-code'});
  assert.equal(res.statusCode, 200);
  assert.ok(res.headers['content-type'].includes('text/html'));
  assert.equal(await getManagerActivityCount('metrics', 'ok'), countBefore + 1);
});

test('POST /metrics.html with a valid authCode sets a metrics-exclusion cookie', async () => {
  const res = await formRequest('POST', '/metrics.html', {authCode: 'test-auth-code'});
  const setCookie = res.headers['set-cookie']?.[0] ?? res.headers['set-cookie'];
  assert.ok(setCookie);
  assert.ok(setCookie.startsWith('kilotestExclude='));
  assert.ok(setCookie.includes('Max-Age=2592000'));
  assert.ok(setCookie.includes('HttpOnly'));
});

test('GET /metrics.html with a valid authCode in the query string redirects to the queryless URL, which does not set a cookie or show the counts', async () => {
  const res = await request('GET', '/metrics.html?authCode=test-auth-code');
  assert.equal(res.statusCode, 301);
  assert.equal(res.headers['location'], '/metrics.html');
  const redirected = await request('GET', res.headers['location']);
  assert.equal(redirected.statusCode, 200);
  assert.equal(redirected.headers['set-cookie'], undefined);
  assert.ok(redirected.body.includes('Authorization code'));
  assert.ok(!redirected.body.includes('Web page views'));
});

test('a request carrying the metrics-exclusion cookie does not record a pageViews or apiOperations metric', async () => {
  const {getExclusionCookieValue} = await import('./util.ts');
  const cookieHeader = `kilotestExclude=${getExclusionCookieValue()}`;
  const pageViewCountBefore = await getMetricCount('pageViews', 'tutorialWeb');
  const apiOperationCountBefore = await getMetricCount('apiOperations', 'listPages');
  await request('GET', '/tutorialWeb.html', null, {cookie: cookieHeader});
  await request('GET', '/api/listPages', null, {cookie: cookieHeader});
  assert.equal(await getMetricCount('pageViews', 'tutorialWeb'), pageViewCountBefore);
  assert.equal(await getMetricCount('apiOperations', 'listPages'), apiOperationCountBefore);
});

test('a request carrying an invalid exclusion cookie still records metrics normally', async () => {
  const pageViewCountBefore = await getMetricCount('pageViews', 'tutorialWeb');
  await request('GET', '/tutorialWeb.html', null, {cookie: 'kilotestExclude=wrong-value'});
  assert.equal(await getMetricCount('pageViews', 'tutorialWeb'), pageViewCountBefore + 1);
});

test('a request with an unrelated cookie still records metrics normally', async () => {
  const pageViewCountBefore = await getMetricCount('pageViews', 'tutorialWeb');
  await request('GET', '/tutorialWeb.html', null, {cookie: 'someOtherCookie=1'});
  assert.equal(await getMetricCount('pageViews', 'tutorialWeb'), pageViewCountBefore + 1);
});

test('GET / and GET /index.html record a pageViews metric under "index"', async () => {
  const countBefore = await getMetricCount('pageViews', 'index');
  await request('GET', '/');
  await request('GET', '/index.html');
  assert.equal(await getMetricCount('pageViews', 'index'), countBefore + 2);
});

test('POST /metrics.html with an invalid authCode is rejected and records a managerActivity failure', async () => {
  const countBefore = await getManagerActivityCount('metrics', 'error');
  const res = await formRequest('POST', '/metrics.html', {authCode: 'wrong'});
  assert.equal(res.statusCode, 400);
  assert.equal(await getManagerActivityCount('metrics', 'error'), countBefore + 1);
});

test('GET /hideReportForm.html records managerActivity, not a pageViews entry', async () => {
  const managerCountBefore = await getManagerActivityCount('hideReportForm', 'ok');
  const pageViewCountBefore = await getMetricCount('pageViews', 'hideReportForm');
  const res = await request('GET', '/hideReportForm.html');
  assert.equal(res.statusCode, 200);
  assert.equal(await getManagerActivityCount('hideReportForm', 'ok'), managerCountBefore + 1);
  assert.equal(await getMetricCount('pageViews', 'hideReportForm'), pageViewCountBefore);
});

// TESTS: hidden report list is never served on a direct GET, only via showHiddenReports

test('GET /unhideReportForm.html is rejected, since the hidden-report list must not be disclosed without an authorization code', async () => {
  const res = await request('GET', '/unhideReportForm.html');
  assert.equal(res.statusCode, 400);
  assert.ok(!res.body.includes('260101T0007-hid'));
});

test('GET /showHiddenReportsForm.html displays a bare authCode form, disclosing no report names', async () => {
  const res = await request('GET', '/showHiddenReportsForm.html');
  assert.equal(res.statusCode, 200);
  assert.ok(res.body.includes('Authorization code'));
  assert.ok(!res.body.includes('260101T0007-hid'));
});

test('POST /showHiddenReportsForm.html with a valid authCode serves the hidden-report list and records a managerActivity success', async () => {
  const countBefore = await getManagerActivityCount('showHiddenReportsForm', 'ok');
  const res = await formRequest('POST', '/showHiddenReportsForm.html', {authCode: 'test-auth-code'});
  assert.equal(res.statusCode, 200);
  assert.ok(res.body.includes('type="radio"'));
  assert.equal(await getManagerActivityCount('showHiddenReportsForm', 'ok'), countBefore + 1);
});

test('POST /showHiddenReportsForm.html with an invalid authCode is rejected and records a managerActivity failure', async () => {
  const countBefore = await getManagerActivityCount('showHiddenReportsForm', 'error');
  const res = await formRequest('POST', '/showHiddenReportsForm.html', {authCode: 'wrong'});
  assert.equal(res.statusCode, 400);
  assert.equal(await getManagerActivityCount('showHiddenReportsForm', 'error'), countBefore + 1);
});

// TESTS: self-submitting manager pages now POST their own submissions (formerly GET)

test('POST /ai0BalanceForm.html with a valid authCode records the balance and records a managerActivity success', async () => {
  const countBefore = await getManagerActivityCount('ai0BalanceForm', 'ok');
  const res = await formRequest('POST', '/ai0BalanceForm.html', {
    newBalance: '42.50',
    authCode: 'test-auth-code'
  });
  assert.equal(res.statusCode, 200);
  assert.ok(res.headers['content-type'].includes('text/html'));
  assert.ok(res.body.includes('$42.5'));
  assert.equal(await getManagerActivityCount('ai0BalanceForm', 'ok'), countBefore + 1);
});

test('POST /ai0BalanceForm.html with an invalid authCode is rejected and records a managerActivity failure', async () => {
  const countBefore = await getManagerActivityCount('ai0BalanceForm', 'error');
  const res = await formRequest('POST', '/ai0BalanceForm.html', {
    newBalance: '10',
    authCode: 'wrong-code'
  });
  assert.equal(res.statusCode, 400);
  assert.equal(await getManagerActivityCount('ai0BalanceForm', 'error'), countBefore + 1);
});

test('POST /hideReportForm.html with an invalid authCode is rejected and records a managerActivity failure', async () => {
  const countBefore = await getManagerActivityCount('hideReportForm', 'error');
  const res = await formRequest('POST', '/hideReportForm.html', {
    report: '260101T0009-brd',
    authCode: 'wrong-code'
  });
  assert.equal(res.statusCode, 400);
  assert.equal(await getManagerActivityCount('hideReportForm', 'error'), countBefore + 1);
});

test('POST /unhideReportForm.html with an invalid authCode is rejected and records a managerActivity failure', async () => {
  const countBefore = await getManagerActivityCount('unhideReportForm', 'error');
  const res = await formRequest('POST', '/unhideReportForm.html', {
    report: '260101T0009-brd',
    authCode: 'wrong-code'
  });
  assert.equal(res.statusCode, 400);
  assert.equal(await getManagerActivityCount('unhideReportForm', 'error'), countBefore + 1);
});

test('POST /expungeReportsForm.html with no selections shows the form and records a managerActivity success', async () => {
  const countBefore = await getManagerActivityCount('expungeReportsForm', 'ok');
  const res = await formRequest('POST', '/expungeReportsForm.html', {});
  assert.equal(res.statusCode, 200);
  assert.equal(await getManagerActivityCount('expungeReportsForm', 'ok'), countBefore + 1);
});

test('POST /pruneReportsForm.html with no selections shows the form and records a managerActivity success', async () => {
  const countBefore = await getManagerActivityCount('pruneReportsForm', 'ok');
  const res = await formRequest('POST', '/pruneReportsForm.html', {});
  assert.equal(res.statusCode, 200);
  assert.equal(await getManagerActivityCount('pruneReportsForm', 'ok'), countBefore + 1);
});

test('POST /rewindReportsForm.html with no selections shows the form and records a managerActivity success', async () => {
  const countBefore = await getManagerActivityCount('rewindReportsForm', 'ok');
  const res = await formRequest('POST', '/rewindReportsForm.html', {});
  assert.equal(res.statusCode, 200);
  assert.equal(await getManagerActivityCount('rewindReportsForm', 'ok'), countBefore + 1);
});

test('POST /deleteNotesForm.html deletes multiple selected notes across sources in one submission', async () => {
  await fs.writeFile(process.env.TUTORIAL_WEB_COMMENTS_PATH!, JSON.stringify([
    {timeStamp: '260101T0000', content: 'A web tutorial comment'}
  ]));
  await fs.writeFile(process.env.FEATURE_REQUESTS_PATH!, JSON.stringify([
    {timeStamp: '260101T0001', content: 'A feature request'},
    {timeStamp: '260101T0001', content: 'A different feature request'}
  ]));
  // Reconstructing the POST body's query string uses querystring.stringify, which (unlike
  // the URLSearchParams object constructor) preserves multiple values for the same field
  // name as repeated key=value pairs rather than collapsing them into one comma-joined
  // value, so this exercises that multi-checkbox submission actually deletes every
  // selected note, not just the one whose value happens to survive the collapse.
  const res = await formRequest('POST', '/deleteNotesForm.html', [
    ['authCode', 'test-auth-code'],
    ['note', `tutorialWeb\t${encodeURIComponent('A web tutorial comment')}`],
    ['note', `featureRequest\t${encodeURIComponent('A feature request')}`]
  ]);
  assert.equal(res.statusCode, 200);
  const webComments = JSON.parse(await fs.readFile(process.env.TUTORIAL_WEB_COMMENTS_PATH!, 'utf8'));
  assert.equal(webComments.length, 0);
  const featureRequests = JSON.parse(await fs.readFile(process.env.FEATURE_REQUESTS_PATH!, 'utf8'));
  assert.equal(featureRequests.length, 1);
  assert.equal(featureRequests[0].content, 'A different feature request');
});

test('GET /pruneReportsForm.html records a managerActivity failure when a report file is corrupt', {timeout: 500}, async () => {
  const reportPath = path.join(fixtureDBDir, 'reports', '260101T0001-act.json');
  const backup = await fs.readFile(reportPath, 'utf8');
  const countBefore = await getManagerActivityCount('pruneReportsForm', 'error');
  try {
    await fs.writeFile(reportPath, 'not valid json');
    const res = await request('GET', '/pruneReportsForm.html');
    assert.equal(res.statusCode, 400);
    assert.equal(await getManagerActivityCount('pruneReportsForm', 'error'), countBefore + 1);
  }
  finally {
    await fs.writeFile(reportPath, backup);
  }
});

test('GET /enqueueForm.html shows requests when testRequests.json has entries', async () => {
  await fs.writeFile(testRequestsPath, JSON.stringify({
    'https://example.com/enqueue-test': [{
      id: 'q-enqueue',
      timeStamp: '260101T0000',
      target: {siteID: 's-fixtur', pageName: 'Enqueue Test Page', url: 'https://example.com/enqueue-test'},
      reason: 'Needs testing for accessibility',
      referred: true,
      possibleDuplicates: [{pageID: 'p-mixedout', reason: 'Its URL is equivalent to the requested URL.'}],
      similarSites: [{siteID: 's-fixtur', reason: 'Its home page has the same domain as the requested page.'}]
    }, {
      id: 'q-enqueu2',
      timeStamp: '260101T0000',
      target: {siteID: 's-fixtur', pageName: 'Plain Page', url: 'https://example.com/enqueue-test'},
      reason: 'Needs testing too',
      referred: false,
      possibleDuplicates: [],
      similarSites: []
    }]
  }));
  const res = await request('GET', '/enqueueForm.html');
  assert.equal(res.statusCode, 200);
  assert.ok(res.body.includes('https://example.com/enqueue-test'));
  assert.ok(res.body.includes('Fixture Site Enqueue Test Page [referred from immediate review]'));
  assert.ok(res.body.includes('value="https://example.com/enqueue-test\tq-enqueue"'));
  assert.ok(res.body.includes('Fixture Site Mixed Outcomes: Its URL is equivalent to the requested URL.'));
  assert.ok(res.body.includes('Fixture Site: Its home page has the same domain as the requested page.'));
  assert.ok(res.body.includes('Fixture Site Plain Page: Needs testing too'));
});

test('GET /listRules.html returns an error page when called without arguments', async () => {
  const res = await request('GET', '/listRules.html');
  assert.equal(res.statusCode, 400);
  assert.ok(res.headers['content-type'].includes('text/html'));
});

// TESTS: catch-all and MCP branches

test('GET /test.html.bak matches isPathAllowed but falls through to catch-all', async () => {
  const res = await request('GET', '/test.html.bak');
  assert.equal(res.statusCode, 400);
  assert.ok(res.body.includes('Invalid GET request'));
});

test('GET /mcp with an SSE-capable Accept header returns a JSON-RPC 405 error instead of opening an SSE stream', async () => {
  const res = await request('GET', '/mcp', null, {accept: 'application/json, text/event-stream'});
  assert.equal(res.statusCode, 405);
  const body = jsonBody(res);
  assert.equal(body.jsonrpc, '2.0');
  assert.equal(body.error.code, -32000);
});

test('GET /mcp without an SSE-capable Accept header serves an HTML explanation page instead of the MCP protocol response', async () => {
  const res = await request('GET', '/mcp', null, {accept: 'text/html'});
  assert.equal(res.statusCode, 400);
  assert.ok(res.headers['content-type'].includes('text/html'));
  assert.ok(res.body.includes('/tutorialAI.html'));
});

test('POST /mcp without an SSE-capable Accept header returns a JSON-RPC 406 error', async () => {
  const res = await request('POST', '/mcp', {jsonrpc: '2.0', method: 'initialize', id: 1, params: {}});
  assert.equal(res.statusCode, 406);
  assert.equal(jsonBody(res).error.code, -32000);
});

test('POST /mcp with malformed JSON returns a JSON-RPC 400 parse error', async () => {
  const res = await request('POST', '/mcp', '{not json', {
    'content-type': 'application/json',
    accept: 'application/json, text/event-stream'
  });
  assert.equal(res.statusCode, 400);
  assert.equal(jsonBody(res).error.code, -32700);
});

test('POST /mcp with an oversized body returns a JSON-RPC 400 parse error', async () => {
  const res = await request('POST', '/mcp', JSON.stringify({padding: 'x'.repeat(4 * 1024 * 1024)}), {
    'content-type': 'application/json',
    accept: 'application/json, text/event-stream'
  });
  assert.equal(res.statusCode, 400);
  assert.equal(jsonBody(res).error.code, -32700);
});

test('POST /mcp with a non-JSON-RPC body returns a JSON-RPC 400 error', async () => {
  const res = await request('POST', '/mcp', {foo: 'bar'}, {accept: 'application/json, text/event-stream'});
  assert.equal(res.statusCode, 400);
  assert.equal(jsonBody(res).error.code, -32700);
});

test('POST /mcp with a non-JSON content type returns a JSON-RPC 415 error', async () => {
  const res = await request('POST', '/mcp', 'x=1', {
    'content-type': 'application/x-www-form-urlencoded',
    accept: 'application/json, text/event-stream'
  });
  assert.equal(res.statusCode, 415);
  assert.equal(jsonBody(res).error.code, -32000);
});

test('POST /mcp with an unknown JSON-RPC method returns a -32601 error', async () => {
  const res = await request('POST', '/mcp', {jsonrpc: '2.0', method: 'bogus/method', id: 9}, {
    accept: 'application/json, text/event-stream'
  });
  assert.equal(res.statusCode, 200);
  const dataLine = res.body.split('\n').find((line: string) => line.startsWith('data: '));
  assert.ok(dataLine);
  const message = JSON.parse(dataLine.slice(6));
  assert.equal(message.error.code, -32601);
});

test('POST /mcp with a valid initialize request returns server info via SSE', async () => {
  const res = await request('POST', '/mcp', {
    jsonrpc: '2.0',
    method: 'initialize',
    id: 1,
    params: {
      protocolVersion: '2025-06-18',
      capabilities: {},
      clientInfo: {name: 'test-client', version: '1.0'}
    }
  }, {
    accept: 'application/json, text/event-stream'
  });
  assert.equal(res.statusCode, 200);
  const dataLine = res.body.split('\n').find((line: string) => line.startsWith('data: '));
  assert.ok(dataLine);
  const message = JSON.parse(dataLine.slice(6));
  assert.equal(message.result.serverInfo.name, 'Kilotest');
});

// TESTS: answer error branches

test('POST /requestNewTest.html with valid format but duplicate URL returns an answer error', {timeout: 500}, async () => {
  await fs.writeFile(testRequestsPath, '{}\n');
  // First request to create the request. processTestRequest treats a request as a
  // duplicate only when description, URL, AND reason all match an existing pending
  // request, so the reason must be identical between the two requests here.
  const form = {
    siteName: `Dup Test Org ${uniqueStamp}`,
    pageName: 'home',
    url: `https://example.com/dup-${uniqueStamp}`,
    why: 'Because accessibility matters'
  };
  await formRequest('POST', '/requestNewTest.html', form);
  // Second, identical request should get a duplicate error.
  const res = await formRequest('POST', '/requestNewTest.html', form);
  assert.equal(res.statusCode, 400);
  assert.ok(res.body.includes('an identical request is already awaiting approval'));
});

test('POST /requestRetest.html with valid format but duplicate retest returns an answer error', {timeout: 500}, async () => {
  await fs.writeFile(testRequestsPath, '{}\n');
  // First retest to create the recommendation. As above, the reason must match
  // exactly between the two requests for processTestRequest to treat the second as
  // a duplicate rather than a second, independent (and thus also 'ok') request.
  await formRequest('POST', '/requestRetest.html/260202T0000-new', {
    why: 'Because the report is obsolete and needs refreshing'
  });
  // Second, identical retest of the same report should get a duplicate error.
  const res = await formRequest('POST', '/requestRetest.html/260202T0000-new', {
    why: 'Because the report is obsolete and needs refreshing'
  });
  assert.equal(res.statusCode, 400);
  assert.ok(res.body.includes('an identical request is already awaiting approval'));
});

test('POST /requestAction.html refuses an approval of a request whose site was created after it', {timeout: 500}, async () => {
  await fs.writeFile(testRequestsPath, '{}\n');
  const siteName = `Late Site Org ${uniqueStamp}`;
  const url = `https://example.com/late-${uniqueStamp}`;
  await formRequest('POST', '/requestNewTest.html', {siteName, pageName: 'about', url, why: 'Because accessibility matters'});
  const requestID = await getPendingRequestID(url);
  // A request for another page of the same new site is approved first, creating the site.
  const otherURL = `${url}/home`;
  await formRequest('POST', '/requestNewTest.html', {siteName, pageName: 'home', url: otherURL, why: 'Because accessibility matters'});
  await formRequest('POST', '/requestAction.html', {target: `${otherURL}\t${await getPendingRequestID(otherURL)}`, authCode: 'test-auth-code'});
  const res = await formRequest('POST', '/requestAction.html', {target: `${url}\t${requestID}`, authCode: 'test-auth-code'});
  assert.equal(res.statusCode, 400);
  assert.ok(res.body.includes('The request cannot be approved, because a site named'));
});

test('POST /requestAction.html refuses a second approval of a request, which the first approval removed', {timeout: 500}, async () => {
  await fs.writeFile(testRequestsPath, '{}\n');
  const url = `https://example.com/action-dup-${uniqueStamp}`;
  await formRequest('POST', '/requestNewTest.html', {
    siteName: `Action Dup Org ${uniqueStamp}`,
    pageName: 'home',
    url,
    why: 'Because accessibility matters'
  });
  const target = `${url}\t${await getPendingRequestID(url)}`;
  const first = await formRequest('POST', '/requestAction.html', {target, authCode: 'test-auth-code'});
  assert.equal(first.statusCode, 200);
  const countBefore = await getManagerActivityCount('requestAction.html', 'error');
  const second = await formRequest('POST', '/requestAction.html', {target, authCode: 'test-auth-code'});
  assert.equal(second.statusCode, 400);
  assert.ok(second.body.includes('Invalid request'));
  assert.equal(await getManagerActivityCount('requestAction.html', 'error'), countBefore + 1);
});

test('POST /requestAction.html with valid auth code and approval of an invalid URL returns an error', async () => {
  // A URL that starts with https:// but is not a valid URL fails index.ts's own isURL check.
  const res = await formRequest('POST', '/requestAction.html', {
    target: 'https://\tTest Page',
    authCode: 'test-auth-code',
    what: 'yes'
  });
  assert.equal(res.statusCode, 400);
  assert.ok(res.body.includes('Invalid request'));
});

// UNIT TESTS FOR serveError

const mockRes = (): any => {
  const state: any = {statusCode: null, headers: {}, body: null, writableEnded: false};
  return {
    get statusCode() {return state.statusCode;},
    set statusCode(value: any) {state.statusCode = value;},
    setHeader(name: any, value: any) {state.headers[name] = value;},
    end(data: any) {state.body = data; state.writableEnded = true;},
    _state: state
  };
};

test('serveError does not write to a response that has already ended', async () => {
  let wrote = false;
  const mockResponse: any = {
    writableEnded: true,
    set statusCode(value: any) {
      wrote = true;
    },
    setHeader() {
      wrote = true;
    },
    end() {
      wrote = true;
    }
  };
  await serveError({message: 'test error'}, mockResponse);
  assert.equal(wrote, false);
});

test('serveError logs ERROR when the error object has no entries', async () => {
  const res = mockRes();
  await serveError({}, res, true);
  // The response should still be sent with the fallback message.
  assert.ok(res._state.body);
});

test('serveError uses ERROR fallback when error has no message property', async () => {
  const res = mockRes();
  await serveError({code: 500}, res, true);
  assert.ok(res._state.body.includes('ERROR'));
});

// UNIT TESTS FOR isPathAllowed

test('isPathAllowed returns false for a method with no routes', () => {
  assert.equal(isPathAllowed('DELETE', '/'), false);
});

// UNIT TESTS FOR getAbuseError

test('getAbuseError uses unknown IP when no forwarding header or remote address', () => {
  const mockRequest = {
    method: 'GET',
    url: '/suspicious',
    headers: {},
    socket: {remoteAddress: undefined}
  };
  const result = getAbuseError(mockRequest as any, 'test reason');
  assert.equal(result['IP address'], 'unknown');
  assert.equal(result.reason, 'test reason');
});

// TESTS FOR general per-request logging

test('a request logs a single-line JSON record with the expected fields', async () => {
  const logged: string[] = [];
  const originalLog = console.log;
  console.log = (line: string) => logged.push(line);
  try {
    await request('GET', '/listSites.html');
  }
  finally {
    console.log = originalLog;
  }
  const requestLines = logged.filter(line => {
    try {
      return JSON.parse(line).type === 'request';
    }
    catch {
      return false;
    }
  });
  assert.equal(requestLines.length, 1);
  const record = JSON.parse(requestLines[0]!);
  assert.equal(record.method, 'GET');
  assert.equal(record.path, '/listSites.html');
  assert.equal(record.status, 200);
  assert.ok(record.ip);
  assert.ok(record.userAgent);
  assert.ok(record.time);
});

test('a request logs its path without its query string', async () => {
  const logged: string[] = [];
  const originalLog = console.log;
  console.log = (line: string) => logged.push(line);
  try {
    await request('GET', '/listIssues.html/260101T0000-mix?authCode=secret');
  }
  finally {
    console.log = originalLog;
  }
  const record = logged
  .map(line => { try {return JSON.parse(line);} catch {return null;} })
  .find(parsed => parsed?.type === 'request');
  assert.ok(record);
  assert.equal(record.path, '/listIssues.html/260101T0000-mix');
  assert.ok(!JSON.stringify(record).includes('secret'));
});

test('a smoke-test-flagged request is not logged as a general request', async () => {
  const logged: string[] = [];
  const originalLog = console.log;
  console.log = (line: string) => logged.push(line);
  try {
    await request('GET', '/listSites.html', null, {'x-kilotest-smoke': '1'});
  }
  finally {
    console.log = originalLog;
  }
  const requestLines = logged.filter(line => {
    try {
      return JSON.parse(line).type === 'request';
    }
    catch {
      return false;
    }
  });
  assert.equal(requestLines.length, 0);
});

// UNIT TESTS FOR startServer

test('startServer starts an HTTP server when protocol is http', {timeout: 500}, async () => {
  // Delete PROTOCOL to exercise the 'http' fallback in startServer.
  const savedProtocol = process.env.PROTOCOL;
  // Use port 0 so the OS assigns an ephemeral port, avoiding collisions with production.
  const savedPort = process.env.PORT;
  process.env.PORT = '0';
  delete process.env.PROTOCOL;
  const server = await startServer();
  process.env.PROTOCOL = savedProtocol;
  if (savedPort !== undefined) {
    process.env.PORT = savedPort;
  }
  else {
    delete process.env.PORT;
  }
  try {
    assert.ok(server);
    assert.equal(typeof server.listen, 'function');
    // Verify the server is listening by making a request.
    const address = server.address();
    assert.ok(typeof address === 'object' && address !== null && address.port > 0);
  }
  finally {
    server?.closeAllConnections?.();
    await new Promise<void>(resolve => {
      const timer = setTimeout(() => {
        server?.closeAllConnections?.();
        resolve();
      }, 1000);
      server?.close(() => {
        clearTimeout(timer);
        resolve();
      });
    });
  }
});

test('serve uses the default port 3000 when PORT is not set', {timeout: 500}, async () => {
  // Exercise the '|| 3000' fallback branch in serve by deleting PORT and calling
  // serve directly. The server will attempt to bind to port 3000. On a system
  // where port 3000 is free, it succeeds and we close it. Where it is occupied,
  // the error event fires and we accept that as proof the fallback was reached.
  const savedPort = process.env.PORT;
  delete process.env.PORT;
  try {
    const server = await indexModule.serve(http, {});
    let bindError: any = null;
    server.on('error', error => {
      bindError = error;
    });
    // Wait briefly for either successful binding or an EADDRINUSE error.
    await new Promise<void>(resolve => {
      const timer = setTimeout(resolve, 200);
      server.on('listening', () => {
        clearTimeout(timer);
        resolve();
      });
    });
    if (bindError) {
      assert.equal(bindError.code, 'EADDRINUSE', `Expected EADDRINUSE, got: ${bindError.message}`);
    }
    else {
      const address = server.address();
      assert.ok(typeof address === 'object' && address !== null && address.port === 3000);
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
  }
  finally {
    if (savedPort !== undefined) {
      process.env.PORT = savedPort;
    }
    else {
      delete process.env.PORT;
    }
  }
});

test('startServer starts an HTTPS server when protocol is https', {timeout: 2000}, async () => {
  // Generate a self-signed certificate for the test using openssl.
  const {execSync} = await import('node:child_process');
  const os = await import('node:os');
  const fsSync = await import('node:fs');
  const tmpDir = fsSync.mkdtempSync(path.join(os.tmpdir(), 'kilotest-https-'));
  const keyPath = path.join(tmpDir, 'key.pem');
  const certPath = path.join(tmpDir, 'cert.pem');
  // Generate a self-signed certificate valid for 1 day.
  execSync(
    `openssl req -x509 -newkey rsa:2048 -keyout "${keyPath}" -out "${certPath}" -days 1 -nodes -subj "/CN=localhost"`,
    {stdio: 'pipe'}
  );
  const savedProtocol = process.env.PROTOCOL;
  const savedKey = process.env.KEY;
  const savedCert = process.env.CERT;
  // Use port 0 so the OS assigns an ephemeral port, avoiding collisions with production.
  const savedPort = process.env.PORT;
  process.env.PORT = '0';
  process.env.PROTOCOL = 'https';
  process.env.KEY = keyPath;
  process.env.CERT = certPath;
  try {
    const server = await startServer();
    assert.ok(server);
    assert.equal(typeof server.listen, 'function');
    const address = server.address();
    assert.ok(typeof address === 'object' && address !== null && address.port > 0);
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
  }
  finally {
    if (savedProtocol !== undefined) {
      process.env.PROTOCOL = savedProtocol;
    }
    else {
      delete process.env.PROTOCOL;
    }
    if (savedKey !== undefined) {
      process.env.KEY = savedKey;
    }
    else {
      delete process.env.KEY;
    }
    if (savedCert !== undefined) {
      process.env.CERT = savedCert;
    }
    else {
      delete process.env.CERT;
    }
    if (savedPort !== undefined) {
      process.env.PORT = savedPort;
    }
    else {
      delete process.env.PORT;
    }
    fsSync.rmSync(tmpDir, {recursive: true, force: true});
  }
});

test('startServer throws when THIS_KILOTEST_HOST is unset', async () => {
  const savedHost = process.env.THIS_KILOTEST_HOST;
  const savedProtocol = process.env.PROTOCOL;
  delete process.env.THIS_KILOTEST_HOST;
  delete process.env.PROTOCOL;
  try {
    await assert.rejects(startServer(), /THIS_KILOTEST_HOST/);
  }
  finally {
    if (savedHost !== undefined) {
      process.env.THIS_KILOTEST_HOST = savedHost;
    }
    if (savedProtocol !== undefined) {
      process.env.PROTOCOL = savedProtocol;
    }
  }
});

test('startServer throws when PROTOCOL is https and KEY and CERT are unset', async () => {
  const savedProtocol = process.env.PROTOCOL;
  const savedKey = process.env.KEY;
  const savedCert = process.env.CERT;
  process.env.PROTOCOL = 'https';
  delete process.env.KEY;
  delete process.env.CERT;
  try {
    await assert.rejects(startServer(), /KEY.*CERT|CERT.*KEY/);
  }
  finally {
    if (savedProtocol !== undefined) {
      process.env.PROTOCOL = savedProtocol;
    }
    else {
      delete process.env.PROTOCOL;
    }
    if (savedKey !== undefined) {
      process.env.KEY = savedKey;
    }
    if (savedCert !== undefined) {
      process.env.CERT = savedCert;
    }
  }
});

test('runIfMain calls startServer when mainModule matches currentModule', async () => {
  let called = false;
  const starter = async () => {
    called = true;
    return null;
  };
  // Pass the same object for both arguments so the guard is true.
  const fakeModule = {};
  runIfMain(fakeModule, fakeModule, starter);
  // Wait for the microtask queue to flush the promise.
  await new Promise<void>(resolve => setImmediate(resolve));
  assert.equal(called, true);
});

test('runIfMain does not call startServer when mainModule differs from currentModule', async () => {
  let called = false;
  const starter = async () => {
    called = true;
    return null;
  };
  runIfMain({}, {}, starter);
  await new Promise<void>(resolve => setImmediate(resolve));
  assert.equal(called, false);
});

test('runIfMain logs the error and sets a failing exit code when the starter rejects', async () => {
  const savedExitCode = process.exitCode;
  const logged: string[] = [];
  const originalLog = console.log;
  console.log = (line: string) => logged.push(line);
  const starter = async () => {
    throw new Error('injected startup failure');
  };
  const fakeModule = {};
  try {
    runIfMain(fakeModule, fakeModule, starter);
    // Wait for the rejection handler's microtasks to run.
    await new Promise<void>(resolve => setImmediate(resolve));
    assert.ok(logged.some(line => line.includes('injected startup failure')));
    assert.equal(process.exitCode, 1);
  }
  finally {
    console.log = originalLog;
    process.exitCode = savedExitCode;
  }
});
