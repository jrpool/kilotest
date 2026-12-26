/*
  testRequests.test.ts
  Tests for testRequests.ts.
*/

// IMPORTS

import {mock, test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {getRegistry, registryPath} from './registry.ts';
import type {Registry} from './registry.ts';
import {
  approveTestRequest,
  createJob,
  describePageError,
  describeRefusal,
  getNewJobID,
  getReferralLimits,
  getTargetLabel,
  getTestRequests,
  rejectTestRequests,
  removeOrphans,
  submitTestRequest
} from './testRequests.ts';
import type {SubmitResult, TestRequests} from './testRequests.ts';
import {getJSON, getNowStamp, immediateApprovalsPath, jobsPath, reportsPath, testRequestsPath} from './util.ts';
import {forgetJobRequests, recordJobRequest} from './workerActivity.ts';

// CONSTANTS

// A reason long enough to be valid.
const reason = 'because accessibility matters here';
// A site created by tests that need a home page.
const homeSite = {
  siteID: 's-homesit',
  pageID: 'p-homesite',
  page: {sites: ['s-homesit'], name: 'Home', url: 'https://www.homesite.org/'}
};

// FUNCTIONS

// Runs an asynchronous function with DB_DIR pointing to a new copy of the fixture data directory, and then removes the copy.
const withDB = async (run: (dbDir: string) => Promise<void>, copyFixtures = true): Promise<void> => {
  const savedDBDir = process.env.DB_DIR;
  const dbDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kilotest-requests-'));
  try {
    // If the fixtures are to be copied:
    if (copyFixtures) {
      fs.cpSync(path.join(import.meta.dirname, 'test', 'fixtures', 'db'), dbDir, {recursive: true});
      for (const category of ['queue', 'claimed', 'failed']) {
        fs.mkdirSync(path.join(dbDir, 'jobs', category), {recursive: true});
      }
    }
    process.env.DB_DIR = dbDir;
    await run(dbDir);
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
// Runs an asynchronous function with an environment variable set, and then restores it.
const withEnv = async (name: string, value: string, run: () => Promise<void>): Promise<void> => {
  const saved = process.env[name];
  process.env[name] = value;
  try {
    await run();
  }
  finally {
    if (saved === undefined) {
      delete process.env[name];
    }
    else {
      process.env[name] = saved;
    }
  }
};
// Changes the registry in the current data directory.
const editRegistry = async (edit: (registry: Registry) => void): Promise<void> => {
  const registry = await getRegistry();
  edit(registry);
  fs.writeFileSync(registryPath(), getJSON(registry));
};
// Adds a site with a home page to the registry.
const addHomeSite = () => editRegistry(registry => {
  registry.sites[homeSite.siteID] = 'Home Site';
  registry.pages[homeSite.pageID] = homeSite.page;
});
// Writes a job file into a job category.
const writeJob = (category: 'queue' | 'claimed', name: string, job: unknown): void => {
  fs.writeFileSync(path.join(jobsPath(), category, `${name}.json`), getJSON(job));
};
// Returns the job in the queue with an identifier.
const readJob = (jobID: string) => JSON.parse(fs.readFileSync(path.join(jobsPath(), 'queue', `${jobID}.json`), 'utf8'));
// Returns the pending requests.
const readRequests = (): TestRequests => JSON.parse(fs.readFileSync(testRequestsPath(), 'utf8'));

// TESTS

test('getTestRequests creates an empty file if none exists, and throws if the file is defective', async () => {
  await withDB(async dbDir => {
    fs.mkdirSync(path.join(dbDir, 'jobs'), {recursive: true});
    assert.deepEqual(await getTestRequests(), {});
    assert.equal(fs.readFileSync(testRequestsPath(), 'utf8'), '{}\n');
    fs.writeFileSync(testRequestsPath(), 'not JSON');
    await assert.rejects(getTestRequests(), /not JSON/);
    fs.rmSync(testRequestsPath());
    fs.mkdirSync(testRequestsPath());
    await assert.rejects(getTestRequests(), /not readable/);
  }, false);
});
test('submitTestRequest records a request for a page of a new site for management review', async () => {
  await withDB(async () => {
    const result = await submitTestRequest({
      target: {siteName: 'New Org', pageName: 'home', url: 'https://neworg.example/'}, reason, reviewImmediately: false, via: 'API'
    });
    assert.deepEqual(result, {
      result: 'pending',
      page: {siteID: null, siteName: 'New Org', pageID: null, pageName: 'home', url: 'https://neworg.example/'},
      referred: false,
      referralReasons: [],
      possibleDuplicates: [],
      similarSites: []
    });
    const [request] = readRequests()['https://neworg.example/'] ?? [];
    assert.match(request?.id ?? '', /^q-[0-9a-z]{6}$/);
    assert.deepEqual(request?.target, {siteName: 'New Org', pageName: 'home', url: 'https://neworg.example/'});
    assert.equal(request?.referred, false);
    // The registry is unchanged until approval.
    assert.equal(Object.keys((await getRegistry()).sites).length, 1);
    // An identical request is a duplicate.
    const duplicate = await submitTestRequest({
      target: {siteName: 'New Org', pageName: 'home', url: 'https://neworg.example/'}, reason, reviewImmediately: false, via: 'API'
    });
    assert.equal(duplicate.result, 'duplicate');
  });
});
test('submitTestRequest refuses unresolvable targets and URLs of invalid length', async () => {
  await withDB(async () => {
    const submit = (target: Parameters<typeof submitTestRequest>[0]['target']) => submitTestRequest({
      target, reason, reviewImmediately: true, via: 'API'
    });
    assert.deepEqual(await submit({siteName: 'X', pageName: 'home', url: 'https://x.c'}), {result: 'urlLength'});
    assert.deepEqual(
      await submit({siteName: 'X', pageName: 'home', url: `https://x.example/${'a'.repeat(300)}`}), {result: 'urlLength'}
    );
    assert.deepEqual(
      await submit({siteName: 'fixture site', pageName: 'home', url: 'https://fixture.example/'}),
      {result: 'siteExists', siteID: 's-fixtur'}
    );
    assert.deepEqual(
      await submit({siteID: 's-zzzzzz', pageName: 'home', url: 'https://fixture.example/'}), {result: 'noSite'}
    );
    assert.deepEqual(
      await submit({siteID: 's-fixtur', pageName: 'mixed outcomes', url: 'https://fixture.example/'}),
      {result: 'pageExists', pageID: 'p-mixedout'}
    );
    assert.deepEqual(await submit({reportID: '990101T0000-zzz'}), {result: 'nonreport'});
    await editRegistry(registry => {
      delete registry.pages['p-canttell'];
    });
    assert.deepEqual(await submit({reportID: '260101T0001-act'}), {result: 'noPage'});
  });
});
test('submitTestRequest handles retests of superseded and latest reports', async () => {
  await withDB(async () => {
    const superseded = await submitTestRequest({target: {reportID: '260101T0000-mix'}, reason, reviewImmediately: false, via: 'API'});
    assert.equal(superseded.result, 'superseded');
    const pending = await submitTestRequest({target: {reportID: '260202T0000-new'}, reason, reviewImmediately: false, via: 'API'});
    assert.equal(pending.result, 'pending');
    assert.deepEqual(readRequests()['https://example.com/mixed']?.[0]?.target, {pageID: 'p-mixedout'});
    const ordered = await submitTestRequest({target: {reportID: '260101T0009-brd'}, reason, reviewImmediately: true, via: 'API'});
    assert.equal(ordered.result, 'ordered');
    const {reportID} = ordered as Extract<SubmitResult, {result: 'ordered'}>;
    const job = readJob(reportID);
    assert.equal(job.target.what, 'Fixture Site Branch Coverage Page');
    assert.equal(job.target.url, 'https://example.com/branch');
    assert.deepEqual(
      {siteID: job.sources.siteID, pageID: job.sources.pageID, reason: job.sources.reason},
      {siteID: 's-fixtur', pageID: 'p-branchco', reason}
    );
    // A retest of a page whose job is queued is refused.
    const again = await submitTestRequest({target: {reportID: '260101T0009-brd'}, reason, reviewImmediately: true, via: 'API'});
    assert.equal(again.result, 'page');
  });
});
test('submitTestRequest refuses pages with claimed or queued jobs', async () => {
  await withDB(async () => {
    writeJob('claimed', 'claimed', {sources: {pageID: 'p-emptyres'}, target: {url: 'https://example.com/empty'}});
    writeJob('queue', 'queued', {target: {url: 'https://www.example.com/queued/'}});
    const claimed = await submitTestRequest({target: {reportID: '260101T0005-emp'}, reason, reviewImmediately: false, via: 'API'});
    assert.equal(claimed.result, 'page');
    const queued = await submitTestRequest({
      target: {siteID: 's-fixtur', pageName: 'Queued', url: 'https://example.com/queued'}, reason, reviewImmediately: false, via: 'API'
    });
    assert.equal(queued.result, 'url');
    fs.writeFileSync(path.join(jobsPath(), 'claimed', 'defective.json'), 'not JSON');
    await assert.rejects(
      submitTestRequest({target: {reportID: '260101T0005-emp'}, reason, reviewImmediately: false, via: 'API'}),
      /Failed to process test request/
    );
  });
});
test('submitTestRequest refers a request with possible duplicates to management review', async () => {
  await withDB(async () => {
    const sameURL = await submitTestRequest({
      target: {siteID: 's-fixtur', pageName: 'Other', url: 'https://www.example.com/mixed/'}, reason, reviewImmediately: true, via: 'API'
    });
    assert.equal(sameURL.result, 'pending');
    assert.deepEqual(
      (sameURL as Extract<SubmitResult, {referred: boolean}>).possibleDuplicates,
      [{pageID: 'p-mixedout', reason: 'Its URL is equivalent to the requested URL.'}]
    );
    assert.equal((sameURL as Extract<SubmitResult, {referred: boolean}>).referred, true);
    assert.equal(readRequests()['https://www.example.com/mixed/']?.[0]?.referred, true);
    const redirected = await submitTestRequest({
      target: {siteID: 's-fixtur', pageName: 'Redirector', url: 'https://example.com/redirector'},
      reason,
      reviewImmediately: false,
      via: 'API',
      finalURL: 'https://example.com/branch'
    });
    assert.deepEqual(
      (redirected as Extract<SubmitResult, {referred: boolean}>).possibleDuplicates,
      [{pageID: 'p-branchco', reason: 'Its URL is equivalent to the URL to which the requested URL redirects.'}]
    );
    // A page with only hidden reports is not a tested page.
    const hidden = await submitTestRequest({
      target: {siteID: 's-fixtur', pageName: 'Hidden Again', url: 'https://example.com/hidden'}, reason, reviewImmediately: true, via: 'API'
    });
    assert.equal(hidden.result, 'ordered');
  });
});
test('submitTestRequest reports sites with similar names or home-page domains', async () => {
  await withDB(async () => {
    await addHomeSite();
    const byName = await submitTestRequest({
      target: {siteName: 'Fixture Site (FS)', pageName: 'home', url: 'https://fs.example/'}, reason, reviewImmediately: true, via: 'API'
    });
    assert.deepEqual((byName as Extract<SubmitResult, {referred: boolean}>).similarSites, [{
      siteID: 's-fixtur',
      reason: 'Its name differs from the requested site name only in case, punctuation, or a parenthesized part.'
    }]);
    const byDomain = await submitTestRequest({
      target: {siteName: 'Shop', pageName: 'home', url: 'https://shop.homesite.org/'}, reason, reviewImmediately: false, via: 'API'
    });
    assert.deepEqual((byDomain as Extract<SubmitResult, {referred: boolean}>).similarSites, [{
      siteID: homeSite.siteID, reason: 'Its home page has the same domain as the requested page.'
    }]);
  });
});
test('submitTestRequest creates a job for a request that passes every check under immediate review', async () => {
  await withDB(async () => {
    const result = await submitTestRequest({
      target: {siteName: 'New Org', pageName: 'home', url: 'https://neworg.example/'}, reason, reviewImmediately: true, via: 'API'
    });
    assert.equal(result.result, 'ordered');
    const {page, reportID} = result as Extract<SubmitResult, {result: 'ordered'}>;
    assert.equal((await getRegistry()).sites[page.siteID], 'New Org');
    const job = readJob(reportID);
    assert.equal(job.target.what, 'New Org home');
    assert.deepEqual(
      {siteName: job.sources.siteName, pageName: job.sources.pageName, pageID: job.sources.pageID},
      {siteName: 'New Org', pageName: 'home', pageID: page.pageID}
    );
    assert.equal(job.sources.application, 'Kilotest');
    // No request is pending.
    assert.deepEqual(readRequests(), {});
  });
});
test('submitTestRequest alerts a manager to every pending or ordered request, naming the interface', async () => {
  await withDB(async () => {
    const logged: string[] = [];
    const originalLog = console.log;
    console.log = (...args) => logged.push(args.join(' '));
    try {
      const submit = (via: 'web' | 'API' | 'MCP', pageName: string, reviewImmediately: boolean) => submitTestRequest({
        target: {siteID: 's-fixtur', pageName, url: `https://example.com/${pageName}`}, reason, reviewImmediately, via
      });
      assert.equal((await submit('web', 'viaweb', false)).result, 'pending');
      assert.equal((await submit('API', 'viaapi', false)).result, 'pending');
      const ordered = await submit('API', 'orderedapi', true);
      assert.equal(ordered.result, 'ordered');
      assert.equal((await submit('MCP', 'orderedmcp', true)).result, 'ordered');
      // A refused request triggers no alert.
      assert.equal((await submit('API', 'orderedapi', true)).result, 'pageExists');
      const alerts = logged.filter(line => line.startsWith('WARNING (Kilotest: '));
      assert.equal(alerts.length, 4);
      assert.ok(alerts[0]?.startsWith(
        'WARNING (Kilotest: web request for a new test awaits approval): Interface: web\nSite: Fixture Site\nPage: viaweb\n'
      ));
      assert.ok(alerts[1]?.startsWith(
        'WARNING (Kilotest: API request for a new test awaits approval): Interface: API\nSite: Fixture Site\nPage: viaapi\n'
      ));
      assert.ok(alerts[1]?.includes('Requests now awaiting approval: 2 of 20'));
      assert.ok(alerts[2]?.startsWith(
        'WARNING (Kilotest: API request for a new test approved immediately): Interface: API\nSite: Fixture Site\n'
        + 'Page: orderedapi\nURL: https://example.com/orderedapi\n'
      ));
      assert.ok(alerts[2]?.includes(`Report: ${(ordered as Extract<SubmitResult, {result: 'ordered'}>).reportID}`));
      assert.ok(alerts[3]?.startsWith('WARNING (Kilotest: MCP request for a new test approved immediately): Interface: MCP\n'));
    }
    finally {
      console.log = originalLog;
    }
  });
});
test('submitTestRequest honors the limits on the job queue and the pending requests', async () => {
  await withDB(async () => {
    const submit = (url: string, reviewImmediately: boolean) => submitTestRequest({
      target: {siteID: 's-fixtur', pageName: `Limit Page ${url.split('/').pop()}`, url}, reason, reviewImmediately, via: 'API'
    });
    writeJob('queue', 'filler', {target: {url: 'https://example.com/filler'}});
    await withEnv('JOB_QUEUE_MAX', '1', async () => {
      const full = await submit('https://example.com/full1', true);
      assert.deepEqual(
        {result: full.result, referred: (full as Extract<SubmitResult, {referred: boolean}>).referred},
        {result: 'queueFull', referred: false}
      );
    });
    await withEnv('JOB_QUEUE_MAX', '0', async () => {
      assert.equal((await submit('https://example.com/unlimited1', true)).result, 'ordered');
    });
    await withEnv('TEST_REQUEST_QUEUE_MAX', '1', async () => {
      assert.equal((await submit('https://example.com/pending1', false)).result, 'pending');
      assert.equal((await submit('https://example.com/pending2', false)).result, 'queueFull');
    });
    await withEnv('TEST_REQUEST_QUEUE_MAX', '0', async () => {
      assert.equal((await submit('https://example.com/pending3', false)).result, 'pending');
    });
  });
});
test('submitTestRequest regenerates a request identifier that is already used', async () => {
  await withDB(async () => {
    const submit = (url: string) => submitTestRequest({target: {siteID: 's-fixtur', pageName: url, url}, reason, reviewImmediately: false, via: 'API'});
    let callCount = 0;
    // Make the first two identifiers all zeros and the third all ones.
    const random = mock.method(Math, 'random', () => callCount++ < 12 ? 0 : 1 / 36);
    try {
      await submit('https://example.com/first');
      await submit('https://example.com/second');
    }
    finally {
      random.mock.restore();
    }
    const requests = readRequests();
    assert.equal(requests['https://example.com/first']?.[0]?.id, 'q-000000');
    assert.equal(requests['https://example.com/second']?.[0]?.id, 'q-111111');
  });
});
test('approveTestRequest creates a job and removes the requests for its URL, unless the target is no longer valid', async () => {
  await withDB(async () => {
    const url = 'https://neworg.example/';
    await submitTestRequest({target: {siteName: 'New Org', pageName: 'home', url}, reason, reviewImmediately: false, via: 'API'});
    await submitTestRequest({
      target: {siteName: 'New Org', pageName: 'about', url: `${url}about`}, reason, reviewImmediately: false, via: 'API'
    });
    assert.deepEqual(await approveTestRequest(url, 'q-zzzzzz'), {result: 'noRequest'});
    assert.deepEqual(await approveTestRequest('https://other.example/', 'q-zzzzzz'), {result: 'noRequest'});
    const [first] = readRequests()[url] ?? [];
    const approved = await approveTestRequest(url, first?.id ?? '');
    assert.equal(approved.result, 'ordered');
    const {page, reportID} = approved as Extract<SubmitResult, {result: 'ordered'}>;
    assert.equal(readJob(reportID).sources.pageID, page.pageID);
    assert.equal(readRequests()[url], undefined);
    // The site now exists, so a request naming it as a new site cannot be approved.
    const [second] = readRequests()[`${url}about`] ?? [];
    assert.deepEqual(
      await approveTestRequest(`${url}about`, second?.id ?? ''), {result: 'siteExists', siteID: page.siteID}
    );
    assert.equal(readRequests()[`${url}about`]?.length, 1);
    await rejectTestRequests(`${url}about`);
    assert.deepEqual(readRequests(), {});
  });
});
test('getNewJobID regenerates a suffix already used in the same minute', () => {
  let callCount = 0;
  // Make the first two suffixes all zeros and the third all ones.
  const random = mock.method(Math, 'random', () => callCount++ < 6 ? 0 : 1 / 36);
  try {
    assert.equal(getNewJobID('991231T2358'), '991231T2358-000');
    assert.equal(getNewJobID('991231T2358'), '991231T2358-111');
    // In another minute, a suffix used in the previous minute is used again.
    callCount = 0;
    assert.equal(getNewJobID('991231T2359'), '991231T2359-000');
  }
  finally {
    random.mock.restore();
  }
});
test('createJob writes a job with the names and identifiers of the page', async () => {
  await withDB(async () => {
    const jobID = await createJob({
      siteID: 's-fixtur', siteName: 'Fixture Site', pageID: 'p-mixedout', pageName: 'Mixed Outcomes', url: 'https://example.com/mixed'
    }, {reason, requestTime: '2026-12-20T22:45:07Z', reviewImmediately: true, approvedImmediately: true, interface: 'MCP', immediate: true});
    assert.match(jobID, /^\d{6}T\d{4}-[0-9a-z]{3}$/);
    const job = readJob(jobID);
    assert.equal(job.id, jobID);
    assert.equal(job.creationTimeStamp, jobID.slice(0, 11));
    const {approvalTime, ...otherSources} = job.sources;
    assert.match(approvalTime, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/);
    assert.deepEqual(otherSources, {
      application: 'Kilotest',
      siteID: 's-fixtur',
      pageID: 'p-mixedout',
      siteName: 'Fixture Site',
      pageName: 'Mixed Outcomes',
      reason,
      shardStarts: ['wave'],
      requestTime: '2026-12-20T22:45:07Z',
      reviewImmediately: true,
      approvedImmediately: true,
      interface: 'mcp',
      assignmentTime: null
    });
  });
});
test('createJob queues every job whole and keeps its shard starts only if it was approved immediately', async () => {
  await withDB(async () => {
    const page = {
      siteID: 's-fixtur', siteName: 'Fixture Site', pageID: 'p-mixedout', pageName: 'Mixed Outcomes', url: 'https://example.com/mixed'
    };
    const origin = {reason, requestTime: null, reviewImmediately: true, approvedImmediately: true, interface: 'API' as const, immediate: true};
    const queued = () => fs.readdirSync(path.join(jobsPath(), 'queue')).sort();
    // Even with 2 active and idle workers, an immediately approved job is queued whole, to be sharded, if at all, when it is assigned.
    forgetJobRequests();
    recordJobRequest('Worker One');
    recordJobRequest('Worker Two');
    try {
      const immediateID = await createJob(page, origin);
      assert.deepEqual(queued(), [`${immediateID}.json`]);
      assert.deepEqual(readJob(immediateID).sources.shardStarts, ['wave']);
      // A job not approved immediately is queued whole without shard starts, so it is never sharded.
      const managedID = await createJob(page, {...origin, immediate: false, approvedImmediately: false});
      assert.deepEqual(queued(), [`${immediateID}.json`, `${managedID}.json`].sort());
      assert.equal(readJob(managedID).sources.shardStarts, undefined);
    }
    finally {
      forgetJobRequests();
    }
  });
});
test('jobs record when and how their requests were made and approved', async () => {
  await withDB(async () => {
    // An immediately approved request.
    const ordered = await submitTestRequest({
      target: {siteID: 's-fixtur', pageName: 'immediate', url: 'https://example.com/immediate'}, reason, reviewImmediately: true, via: 'API'
    });
    const immediateSources = readJob((ordered as Extract<SubmitResult, {result: 'ordered'}>).reportID).sources;
    assert.match(immediateSources.requestTime, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/);
    assert.match(immediateSources.approvalTime, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/);
    assert.equal(immediateSources.reviewImmediately, true);
    assert.equal(immediateSources.approvedImmediately, true);
    assert.equal(immediateSources.interface, 'api');
    assert.equal(immediateSources.assignmentTime, null);
    // A request approved by a manager keeps its request time.
    const url = 'https://example.com/managed';
    await submitTestRequest({target: {siteID: 's-fixtur', pageName: 'managed', url}, reason, reviewImmediately: false, via: 'web'});
    const [request] = readRequests()[url] ?? [];
    assert.match(request?.requestTime ?? '', /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/);
    const approved = await approveTestRequest(url, request?.id ?? '');
    const managedSources = readJob((approved as Extract<SubmitResult, {result: 'ordered'}>).reportID).sources;
    assert.equal(managedSources.requestTime, request?.requestTime);
    assert.equal(managedSources.reviewImmediately, false);
    assert.equal(managedSources.interface, 'web');
    // Web requests are always manager-reviewed, so immediate approval is not recorded.
    assert.equal(managedSources.approvedImmediately, null);
    // An API request approved by a manager records that it was not approved immediately.
    const apiUrl = 'https://example.com/managed-api';
    await submitTestRequest({target: {siteID: 's-fixtur', pageName: 'managed-api', url: apiUrl}, reason, reviewImmediately: false, via: 'API'});
    const [apiRequest] = readRequests()[apiUrl] ?? [];
    const apiApproved = await approveTestRequest(apiUrl, apiRequest?.id ?? '');
    const apiManagedSources = readJob((apiApproved as Extract<SubmitResult, {result: 'ordered'}>).reportID).sources;
    assert.equal(apiManagedSources.approvedImmediately, false);
    assert.equal(apiManagedSources.interface, 'api');
    // A request saved before these facts were recorded yields nulls.
    const legacyURL = 'https://example.com/legacy';
    fs.writeFileSync(testRequestsPath(), getJSON({[legacyURL]: [{
      id: 'q-legacy', timeStamp: '261201T0000', target: {siteID: 's-fixtur', pageName: 'legacy', url: legacyURL},
      reason, referred: false, possibleDuplicates: [], similarSites: []
    }]}));
    const legacy = await approveTestRequest(legacyURL, 'q-legacy');
    const legacySources = readJob((legacy as Extract<SubmitResult, {result: 'ordered'}>).reportID).sources;
    assert.deepEqual(
      [legacySources.requestTime, legacySources.reviewImmediately, legacySources.interface, legacySources.approvedImmediately],
      [null, null, null, null]
    );
    assert.match(legacySources.approvalTime, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/);
  });
});
test('describeRefusal and describePageError explain every refusal', () => {
  const registry: Registry = {
    sites: {'s-aaaaaa': 'A Site'},
    pages: {'p-aaaaaaaa': {sites: ['s-aaaaaa'], name: 'A Page', url: 'https://a.example/'}}
  };
  const page = {siteID: 's-aaaaaa', siteName: 'A Site', pageID: 'p-aaaaaaaa', pageName: 'A Page', url: 'https://a.example/'};
  const checks = {referred: false, referralReasons: [], possibleDuplicates: [], similarSites: []};
  const reasons = [
    describeRefusal({result: 'urlLength'}, registry),
    describeRefusal({result: 'page', page}, registry),
    describeRefusal({result: 'url', page}, registry),
    describeRefusal({result: 'duplicate', page}, registry),
    describeRefusal({result: 'superseded', page}, registry),
    describeRefusal({result: 'queueFull', page, ...checks}, registry),
    describeRefusal({result: 'siteExists', siteID: 's-aaaaaa'}, registry),
    describeRefusal({result: 'pageExists', pageID: 'p-aaaaaaaa'}, registry),
    describeRefusal({result: 'noSite'}, registry),
    describeRefusal({result: 'noPage'}, registry)
  ];
  assert.equal(new Set(reasons).size, reasons.length);
  assert.match(reasons[6] ?? '', /“A Site” \(identifier s-aaaaaa\)/);
  assert.match(reasons[7] ?? '', /“A Page” \(identifier p-aaaaaaaa\)/);
  assert.equal(describePageError({result: 'noSite'}, registry), reasons[8]);
});
test('getTargetLabel labels new sites, new pages, and retests', () => {
  const registry: Registry = {
    sites: {'s-aaaaaa': 'A Site'},
    pages: {'p-aaaaaaaa': {sites: ['s-aaaaaa'], name: 'A Page', url: 'https://a.example/'}}
  };
  assert.equal(getTargetLabel(registry, {pageID: 'p-aaaaaaaa'}), 'A Site A Page (retest)');
  assert.equal(getTargetLabel(registry, {pageID: 'p-zzzzzzzz'}), 'p-zzzzzzzz (retest of a page not in the registry)');
  assert.equal(getTargetLabel(registry, {siteID: 's-aaaaaa', pageName: 'B', url: 'https://a.example/b'}), 'A Site B');
  assert.equal(getTargetLabel(registry, {siteID: 's-zzzzzz', pageName: 'B', url: 'https://a.example/b'}), 's-zzzzzz B');
  assert.equal(getTargetLabel(registry, {siteName: 'C', pageName: 'home', url: 'https://c.example/'}), 'C home (new site)');
});
test('removeOrphans removes pages with no report, job, or request and sites with no page or request', async () => {
  await withDB(async dbDir => {
    // Every fixture page has an available or hidden report, so there is no orphan.
    assert.deepEqual(await removeOrphans(), {pages: [], sites: []});
    const fixtureRegistry = await getRegistry();
    const addPage = (registry: Registry, pageID: string, siteID: string, name: string) => {
      registry.pages[pageID] = {sites: [siteID], name, url: `https://example.com/${pageID}`};
    };
    // Adds a site with an orphan home page, an orphan page of the fixture site, pages in use only by a queued job, a claimed job, and a request for a retest, and a site in use only by a request for a new page.
    const addRegistrations = () => editRegistry(registry => {
      registry.sites[homeSite.siteID] = 'Home Site';
      registry.pages[homeSite.pageID] = homeSite.page;
      registry.sites['s-wanted'] = 'Wanted Site';
      addPage(registry, 'p-orphan00', 's-fixtur', 'Orphan');
      addPage(registry, 'p-queued00', 's-fixtur', 'Queued');
      addPage(registry, 'p-claimed0', 's-fixtur', 'Claimed');
      addPage(registry, 'p-retest00', 's-fixtur', 'Retest');
    });
    await addRegistrations();
    writeJob('queue', 'queued', {sources: {pageID: 'p-queued00'}, target: {url: 'https://example.com/p-queued00'}});
    writeJob('claimed', 'claimed', {sources: {pageID: 'p-claimed0'}, target: {url: 'https://example.com/p-claimed0'}});
    const request = {id: 'q-000000', timeStamp: '', reason, referred: false, possibleDuplicates: [], similarSites: []};
    fs.writeFileSync(testRequestsPath(), getJSON({
      'https://example.com/a': [{...request, target: {pageID: 'p-retest00'}}],
      'https://example.com/b': [{...request, target: {siteID: 's-wanted', pageName: 'New', url: 'https://example.com/b'}}],
      'https://example.com/c': [{...request, target: {siteName: 'New Site', pageName: 'home', url: 'https://example.com/c'}}]
    }));
    // Only the orphans are removed.
    assert.deepEqual(await removeOrphans(), {pages: ['Home Site Home', 'Fixture Site Orphan'], sites: ['Home Site']});
    const registry = await getRegistry();
    assert.deepEqual(Object.keys(registry.sites).sort(), ['s-fixtur', 's-wanted']);
    assert.deepEqual(
      Object.keys(registry.pages).sort(),
      [...Object.keys(fixtureRegistry.pages), 'p-queued00', 'p-claimed0', 'p-retest00'].sort()
    );
    // Once nothing uses them, the other pages and the other site are removed.
    fs.rmSync(path.join(jobsPath(), 'queue', 'queued.json'));
    fs.rmSync(path.join(jobsPath(), 'claimed', 'claimed.json'));
    fs.writeFileSync(testRequestsPath(), '{}');
    assert.deepEqual(
      await removeOrphans(), {pages: ['Fixture Site Queued', 'Fixture Site Claimed', 'Fixture Site Retest'], sites: ['Wanted Site']}
    );
    assert.deepEqual(await getRegistry(), fixtureRegistry);
    // If a report cannot be read, nothing is removed.
    await addRegistrations();
    const errorLog = mock.method(console, 'error', () => {});
    fs.writeFileSync(path.join(dbDir, 'hiddenReports', 'defective.json'), 'not JSON');
    try {
      assert.deepEqual(await removeOrphans(), {pages: [], sites: []});
      assert.equal(errorLog.mock.callCount(), 1);
    }
    finally {
      errorLog.mock.restore();
    }
    assert.ok((await getRegistry()).pages['p-orphan00']);
  });
});

test('the referral limits take their defaults', () => {
  assert.deepEqual(getReferralLimits(), {
    sitePageMin: 12,
    pageNameMax: 90,
    pageDayTestMax: 2,
    immediateHourMax: 10,
    siteImmediateDayMax: 10
  });
});

test('the referral limits are configurable via environment variables', async () => {
  await withEnv('SITE_PAGE_REFERRAL_MIN', '0', async () => {
    await withEnv('PAGE_NAME_REFERRAL_MAX', '60', async () => {
      await withEnv('PAGE_DAY_TEST_MAX', '4', async () => {
        await withEnv('IMMEDIATE_HOUR_MAX', '1', async () => {
          await withEnv('SITE_IMMEDIATE_DAY_MAX', 'invalid', async () => {
            assert.deepEqual(getReferralLimits(), {
              sitePageMin: 0,
              pageNameMax: 60,
              pageDayTestMax: 4,
              immediateHourMax: 1,
              siteImmediateDayMax: 10
            });
          });
        });
      });
    });
  });
});

// Referral rules (see docs/decisions/018-request-referral-rules.md)

// The rule identifiers of a submission result's referral reasons.
const rulesOf = (result: SubmitResult): string[] =>
  ((result as {referralReasons?: {rule: string}[]}).referralReasons ?? []).map(entry => entry.rule);
// Writes a report about a page, with a current-timestamp identifier and completion time so that it counts for rule 7 and supersedes the page's older reports.
const writeRecentReport = (pageID: string, suffix: string, siteID = 's-fixtur', siteName = 'Fixture Site', pageName = 'Mixed Outcomes', url = 'https://example.com/mixed'): string => {
  const base = JSON.parse(fs.readFileSync(path.join(reportsPath(), '260202T0000-new.json'), 'utf8'));
  const id = `${getNowStamp()}-${suffix}`;
  const date = new Date();
  const pad = (value: number) => String(value).padStart(2, '0');
  const now = `${String(date.getUTCFullYear()).slice(2)}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}T${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}`;
  base.id = id;
  base.creationTimeStamp = getNowStamp();
  base.executionTimeStamp = getNowStamp();
  base.jobData = {...base.jobData, startTime: now, endTime: now};
  base.sources = {...base.sources, siteID, siteName, pageID, pageName};
  base.target = {what: `${siteName} ${pageName}`, url};
  fs.writeFileSync(path.join(reportsPath(), `${id}.json`), getJSON(base));
  return id;
};
// Writes entries into the record of immediate approvals.
const writeApprovals = (entries: {time: string; pageID: string; siteID: string}[]): void => {
  fs.mkdirSync(path.dirname(immediateApprovalsPath()), {recursive: true});
  fs.writeFileSync(immediateApprovalsPath(), getJSON(entries));
};
// An ISO time hours back from now.
const hoursAgo = (hours: number): string => new Date(Date.now() - hours * 60 * 60 * 1000).toISOString();

test('submitTestRequest refers requests that break the referral rules', async () => {
  await withDB(async () => {
    const submitNew = (target: Parameters<typeof submitTestRequest>[0]['target'], reviewImmediately = true) =>
      submitTestRequest({target, reason, reviewImmediately, via: 'API'});

    // A conformant request for a new page of an existing site breaks no rule and is ordered.
    const baseline = await submitNew({siteID: 's-fixtur', pageName: 'About Us', url: 'https://example.com/about'});
    assert.equal(baseline.result, 'ordered');
    assert.deepEqual(rulesOf(baseline), []);
    // The immediate approval is recorded with the identifiers of the registered page.
    const approvals = JSON.parse(fs.readFileSync(immediateApprovalsPath(), 'utf8'));
    assert.equal(approvals.length, 1);
    assert.deepEqual(
      {siteID: approvals[0].siteID, pageID: approvals[0].pageID},
      {siteID: 's-fixtur', pageID: (baseline as Extract<SubmitResult, {result: 'ordered'}>).page.pageID}
    );

    // Rule 1: a site with at least the limit of registered pages.
    await editRegistry(registry => {
      for (let index = 1; index <= 4; index++) {
        registry.pages[`p-extra0${index}`] = {
          sites: ['s-fixtur'], name: `Extra ${index}`, url: `https://example.com/extra${index}`
        };
      }
    });
    const tooManyPages = await submitNew({siteID: 's-fixtur', pageName: 'One More', url: 'https://example.com/more'});
    assert.equal(tooManyPages.result, 'pending');
    assert.ok(rulesOf(tooManyPages).includes('sitePageCount'));
    await editRegistry(registry => {
      for (let index = 1; index <= 4; index++) {
        delete registry.pages[`p-extra0${index}`];
      }
    });

    // Rule 2: a URL that shares host and path with a registered page except for the last segment.
    await editRegistry(registry => {
      registry.pages['p-blogaaaa'] = {sites: ['s-fixtur'], name: 'Blog Post A', url: 'https://example.com/blog/a'};
    });
    const sibling = await submitNew({siteID: 's-fixtur', pageName: 'Blog Post B', url: 'https://example.com/blog/b'});
    assert.ok(rulesOf(sibling).includes('siblingPage'));
    // A top-level path is exempt.
    const topLevel = await submitNew({siteID: 's-fixtur', pageName: 'Contact', url: 'https://example.com/contact'});
    assert.ok(!rulesOf(topLevel).includes('siblingPage'));
    // A different parent path is not a sibling.
    const notSibling = await submitNew({siteID: 's-fixtur', pageName: 'Docs B', url: 'https://example.com/docs/b'});
    assert.ok(!rulesOf(notSibling).includes('siblingPage'));

    // Rule 3: a first request for a new site whose URL does not have the root path.
    const notHome = await submitNew({siteName: 'New Co', pageName: 'about', url: 'https://newco.example/about'});
    // An invalid URL has no path segments and no root path.
    const invalidURL = await submitNew({siteName: 'Odd Co', pageName: 'home', url: 'not a url at all!!'});
    assert.ok(rulesOf(invalidURL).includes('firstPageNotHome'));
    assert.ok(rulesOf(notHome).includes('firstPageNotHome'));
    const home = await submitNew({siteName: 'New Co', pageName: 'home', url: 'https://newco.example/'});
    assert.ok(!rulesOf(home).includes('firstPageNotHome'));
    // A redirect to the root path also exempts the request.
    const redirectsHome = await submitTestRequest({
      target: {siteName: 'New Co Two', pageName: 'start', url: 'https://newco2.example/start'},
      reason, reviewImmediately: true, via: 'API', finalURL: 'https://newco2.example/'
    });
    assert.ok(!rulesOf(redirectsHome).includes('firstPageNotHome'));

    // Rule 4: a page of an existing site on a domain that no registered page has.
    const otherDomain = await submitNew({siteID: 's-fixtur', pageName: 'Microsite', url: 'https://other-domain.org/x'});
    assert.ok(rulesOf(otherDomain).includes('otherDomain'));

    // Rule 5: page names that do not conform to the naming practice.
    const pathName = await submitNew({siteID: 's-fixtur', pageName: 'blog/page/2', url: 'https://example.com/blog/page/2'});
    assert.ok(rulesOf(pathName).includes('pageName'));
    const extensionName = await submitNew({siteID: 's-fixtur', pageName: 'Terms.html', url: 'https://example.com/terms'});
    assert.ok(rulesOf(extensionName).includes('pageName'));
    const markedName = await submitNew({siteID: 's-fixtur', pageName: 'what=1', url: 'https://example.com/what'});
    assert.ok(rulesOf(markedName).includes('pageName'));
    const urlName = await submitNew({siteID: 's-fixtur', pageName: 'https://example.com/x', url: 'https://example.com/urlname'});
    assert.ok(rulesOf(urlName).includes('pageName'));
    const longName = await submitNew({siteID: 's-fixtur', pageName: 'x'.repeat(91), url: 'https://example.com/long'});
    assert.ok(rulesOf(longName).includes('pageName'));
    // Hyphens, apostrophes, and slashes in purpose names are conformant.
    const conformant = await submitNew({siteID: 's-fixtur', pageName: 'King’s TCP/IP settings', url: 'https://example.com/kings'});
    assert.ok(!rulesOf(conformant).includes('pageName'));
    // A zero length limit disables only the length restriction.
    await withEnv('PAGE_NAME_REFERRAL_MAX', '0', async () => {
      const unlimited = await submitNew({siteID: 's-fixtur', pageName: 'y'.repeat(120), url: 'https://example.com/unlimited'});
      assert.ok(!rulesOf(unlimited).includes('pageName'));
    });

    // Rule 6: site names that are a hostname or URL rather than a brand.
    const wwwName = await submitNew({siteName: 'www.acme.com', pageName: 'home', url: 'https://acme.example/'});
    assert.ok(rulesOf(wwwName).includes('siteName'));
    const hostName = await submitNew({siteName: 'acme.example', pageName: 'home', url: 'https://acme.example/'});
    assert.ok(rulesOf(hostName).includes('siteName'));
    const schemeName = await submitNew({siteName: 'https://acme.example', pageName: 'home', url: 'https://acme.example/home'});
    assert.ok(rulesOf(schemeName).includes('siteName'));
    const brandName = await submitNew({siteName: 'Water.org', pageName: 'home', url: 'https://water.example/'});
    assert.ok(!rulesOf(brandName).includes('siteName'));

    // Rule 7: retests of a page tested at least the limit of times in the preceding 24 hours.
    // Reports older than 24 hours do not count: the fixture reports are months old, and a report identifier without the timestamp prefix has no job-creation time.
    const legacyReport = JSON.parse(fs.readFileSync(path.join(reportsPath(), '260202T0000-new.json'), 'utf8'));
    legacyReport.id = '0legacy';
    fs.writeFileSync(path.join(reportsPath(), '0legacy.json'), getJSON(legacyReport));
    const firstReport = writeRecentReport('p-mixedout', 'rr1');
    const firstRetest = await submitTestRequest({target: {reportID: firstReport}, reason, reviewImmediately: true, via: 'API'});
    assert.ok(!rulesOf(firstRetest).includes('retestFrequency'));
    // The first retest queued a job for the page; retests of other reports are refused, so test the count through a second page.
    writeRecentReport('p-branchco', 'rr2', 's-fixtur', 'Fixture Site', 'Branch Coverage Page', 'https://example.com/branch');
    const latestReport = writeRecentReport('p-branchco', 'rr3', 's-fixtur', 'Fixture Site', 'Branch Coverage Page', 'https://example.com/branch');
    const frequentRetest = await submitTestRequest({target: {reportID: latestReport}, reason, reviewImmediately: true, via: 'API'});
    assert.ok(rulesOf(frequentRetest).includes('retestFrequency'));

    // Rule 8: immediate approvals in the preceding hour, across all sites.
    writeApprovals(Array.from({length: 10}, (_, index) => ({time: hoursAgo(0.5), pageID: `p-hour${index}`, siteID: 's-other00'})));
    const busyService = await submitNew({siteID: 's-fixtur', pageName: 'Busy Hour', url: 'https://example.com/busy'});
    assert.ok(rulesOf(busyService).includes('serviceRate'));
    writeApprovals(Array.from({length: 9}, (_, index) => ({time: hoursAgo(0.5), pageID: `p-hour${index}`, siteID: 's-other00'})));
    const calmService = await submitNew({siteID: 's-fixtur', pageName: 'Calm Hour', url: 'https://example.com/calm'});
    assert.ok(!rulesOf(calmService).includes('serviceRate'));

    // Rule 9: immediate approvals for pages of the site in the preceding 24 hours, even outside the hour window.
    writeApprovals(Array.from({length: 10}, (_, index) => ({time: hoursAgo(20), pageID: `p-day${index}`, siteID: 's-fixtur'})));
    const busySite = await submitNew({siteID: 's-fixtur', pageName: 'Busy Day', url: 'https://example.com/busyday'});
    assert.ok(rulesOf(busySite).includes('siteRate'));
    assert.ok(!rulesOf(busySite).includes('serviceRate'));
    writeApprovals([]);

    // A request that breaks several rules is referred with all of their reasons.
    await editRegistry(registry => {
      for (let index = 1; index <= 3; index++) {
        registry.pages[`p-multi0${index}`] = {
          sites: ['s-fixtur'], name: `Multi ${index}`, url: `https://example.com/multi${index}`
        };
      }
    });
    const several = await submitNew({siteID: 's-fixtur', pageName: 'Page.php', url: 'https://other-domain.org/deep'});
    const severalRules = rulesOf(several);
    assert.ok(severalRules.includes('sitePageCount'));
    assert.ok(severalRules.includes('otherDomain'));
    assert.ok(severalRules.includes('pageName'));
    assert.equal(several.result, 'pending');
    assert.equal((several as Extract<SubmitResult, {referred: boolean}>).referred, true);
    await editRegistry(registry => {
      for (let index = 1; index <= 3; index++) {
        delete registry.pages[`p-multi0${index}`];
      }
    });

    // A request for management review records its reasons without being otherwise changed.
    fs.writeFileSync(testRequestsPath(), '{}');
    const managed = await submitNew({siteID: 's-fixtur', pageName: 'x.html', url: 'https://example.com/managedname'}, false);
    assert.equal(managed.result, 'pending');
    assert.equal((managed as Extract<SubmitResult, {referred: boolean}>).referred, false);
    const [managedRequest] = readRequests()['https://example.com/managedname'] ?? [];
    assert.ok((managedRequest?.referralReasons ?? []).some(entry => entry.rule === 'pageName'));

    // A request that finds the pending requests full is refused, not referred, with the reasons stated.
    fs.writeFileSync(testRequestsPath(), '{}');
    await withEnv('TEST_REQUEST_QUEUE_MAX', '1', async () => {
      const logged: string[] = [];
      const log = mock.method(console, 'log', (...args: unknown[]) => {
        logged.push(args.join(' '));
      });
      const fullAlerts = () => logged.filter(line => line.startsWith('WARNING (Kilotest: requests awaiting approval are full')).length;
      try {
        const first = await submitNew({siteID: 's-fixtur', pageName: 'First In', url: 'https://example.com/firstin'});
        assert.equal(first.result, 'pending');
        const refused = await submitNew({siteID: 's-fixtur', pageName: 'x.html', url: 'https://example.com/refused'});
        assert.equal(refused.result, 'queueFull');
        assert.ok(rulesOf(refused).includes('pageName'));
        assert.equal((refused as Extract<SubmitResult, {referred: boolean}>).referred, false);
        // The first refusal while the queue is full alerts the manager.
        assert.equal(fullAlerts(), 1);
        // A second refusal while the queue stays full does not alert again.
        const refusedAgain = await submitNew({siteID: 's-fixtur', pageName: 'x.html', url: 'https://example.com/refused2'});
        assert.equal(refusedAgain.result, 'queueFull');
        assert.equal(fullAlerts(), 1);
        // After the queue empties and fills again, the next refusal alerts again.
        const [firstRequest] = readRequests()['https://example.com/firstin'] ?? [];
        await approveTestRequest('https://example.com/firstin', firstRequest?.id ?? '');
        const second = await submitNew({siteID: 's-fixtur', pageName: 'Second In', url: 'https://example.com/secondin'});
        assert.equal(second.result, 'pending');
        const refusedThird = await submitNew({siteID: 's-fixtur', pageName: 'x.html', url: 'https://example.com/refused3'});
        assert.equal(refusedThird.result, 'queueFull');
        assert.equal(fullAlerts(), 2);
      }
      finally {
        log.mock.restore();
      }
    });
  });
});
