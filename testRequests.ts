/*
  testRequests.ts
  Processes requests to test pages, as described in docs/decisions/011-site-page-ontology.md. A request is submitted with immediate review, which creates a job at once if the request passes every check, or with management review, which adds it to the pending requests (testRequests.json) for a manager to approve or reject. A request with immediate review that has possible duplicates or similar sites is referred to management review. Submission, approval, and rejection all run under testRequestsLock, so that no two of them can act on stale facts about the pending requests, the jobs, or the registry.
*/

// IMPORTS

import fs from 'node:fs/promises';
import path from 'node:path';
import {sendAlert} from './alerts.ts';
import {addImmediateApproval, getImmediateApprovals} from './immediateApprovals.ts';
import {getParentJobID} from './shard.ts';
import {
  changeRegistry, getDomain, getHost, getPageTitle, getRegistry, getSiteKey, getSitePages, isPageError, normalizeName, planPage,
  registerPage
} from './registry.ts';
import type {PageError, PageRecord, PageTarget, PlannedPage, RegisteredPage, Registry} from './registry.ts';
import type {ImmediateApproval} from './immediateApprovals.ts';
import {
  createLock,
  describeMax,
  errorMessage,
  getEnvMax,
  getJobNames,
  getJobsData,
  getJSON,
  getNowStamp,
  getNowTime,
  getPlainText,
  getRandomString,
  getReportExtract,
  getReportExtracts,
  getReportPageID,
  hiddenReportsPath,
  jobsPath,
  minifyURL,
  readdirOrCreate,
  reportShardsPath,
  reportsPath,
  testRequestsPath,
  writeFileWhole
} from './util.ts';
import type {ReportExtract} from './util.ts';

// TYPES

// The interface through which a request is submitted.
export type RequestInterface = 'web' | 'API' | 'MCP';
// The target of a submitted request: a page to be added, or the identifier of a report about a page to be retested.
export type RequestTarget = Exclude<PageTarget, {pageID: string}> | {reportID: string};
// An existing tested page that may be the requested page.
export type PossibleDuplicate = {pageID: string; reason: string};
// An existing site that may be the requested site.
export type SimilarSite = {siteID: string; reason: string};
// The possible duplicates and similar sites of a request.
export type Checks = {possibleDuplicates: PossibleDuplicate[]; similarSites: SimilarSite[]};
// A referral rule identifier (see docs/decisions/018-request-referral-rules.md).
export type ReferralRule = 'possibleDuplicate' | 'similarSite' | 'sitePageCount' | 'siblingPage'
| 'firstPageNotHome' | 'otherDomain' | 'pageName' | 'siteName' | 'retestFrequency' | 'serviceRate' | 'siteRate';
// A reason why a request is or would be referred to management review: the rule that produced it and a sentence stating the facts that triggered it.
export type ReferralReason = {rule: ReferralRule; explanation: string};
// A request awaiting approval.
export type TestRequest = {
  id: string;
  timeStamp: string;
  // When the request was submitted (ISO 8601, second precision), whether it asked for immediate review, and the interface it was submitted through; absent from requests saved before these were recorded.
  requestTime?: string;
  reviewImmediately?: boolean;
  interface?: RequestInterface;
  target: PageTarget;
  reason: string;
  referred: boolean;
  // Why the request is or would be referred to management review; absent from requests saved before reasons were recorded.
  referralReasons?: ReferralReason[];
} & Checks;
// The requests awaiting approval, by URL.
export type TestRequests = Record<string, TestRequest[]>;
// The result of starting a job.
export type StartResult = PageError | {result: 'ordered'; page: RegisteredPage; reportID: string};
// The result of submitting a request. Results other than 'pending' and 'ordered' are refusals:
//   nonreport: the report cited for a retest does not exist.
//   urlLength: the URL is not 12 to 300 characters long.
//   noSite, noPage, siteExists, pageExists: the target cannot be resolved (see PageError).
//   page: a job for the page is already queued or claimed.
//   url: a job for a page with an equivalent URL is already queued or claimed.
//   duplicate: an identical request is already pending.
//   superseded: the report cited for a retest is not the latest about its page.
//   queueFull: the pending requests (or, for an immediate order, the job queue) are full.
export type SubmitResult
= {result: 'nonreport' | 'urlLength'}
| PageError
| {result: 'page' | 'url' | 'duplicate' | 'superseded'; page: PlannedPage}
| ({result: 'queueFull' | 'pending'; page: PlannedPage; referred: boolean; referralReasons: ReferralReason[]} & Checks)
| {result: 'ordered'; page: RegisteredPage; reportID: string};
// The result of approving a request.
export type ApproveResult = StartResult | {result: 'noRequest'};

// CONSTANTS

// The name of a site’s home page.
const homeName = 'home';
// The suffixes of the job identifiers that this process has created in the minute of the latest one.
const jobIDSuffixes = new Set<string>();
// The time stamp of the minute of the latest job identifier.
let jobIDMinute = '';
// Whether a manager has been alerted that the requests awaiting approval are full, so that a flood of refused requests produces only the first alert; cleared when the count falls below the limit, so the next filling alerts again.
let pendingFullAlerted = false;

// FUNCTIONS

// Maximum number of requests awaiting approval at once, across all URLs. Once reached, a new, distinct request is refused rather than added, so the pending requests and the manager alerts they generate cannot grow without bound (see GitHub issue #3, abuse type 3). Configurable via TEST_REQUEST_QUEUE_MAX; 0 means no limit.
const testRequestQueueMax = () => getEnvMax('TEST_REQUEST_QUEUE_MAX', 20);
// Maximum number of jobs in the job queue at once. This queue is shared by every path that creates a job (immediate orders and approvals of pending requests), but only immediate orders are refused when it is full, since an approval is a manager’s decision. Configurable via JOB_QUEUE_MAX; 0 means no limit.
const jobQueueMax = () => getEnvMax('JOB_QUEUE_MAX', 20);
// Limits of the referral rules (see docs/decisions/018-request-referral-rules.md), each configurable via its environment variable; 0 means no limit. sitePageMin: count of registered pages of a site at which a request for a new page of it is referred (rule 1). pageNameMax: length of a page name beyond which the request is referred (rule 5). pageDayTestMax: count of tests of a page in the preceding 24 hours at which a request to retest it is referred (rule 7). immediateHourMax: count of immediate approvals in the preceding hour at which any request is referred (rule 8). siteImmediateDayMax: count of immediate approvals for pages of a site in the preceding 24 hours at which a request for a page of the site is referred (rule 9).
export const getReferralLimits = () => ({
  sitePageMin: getEnvMax('SITE_PAGE_REFERRAL_MIN', 12),
  pageNameMax: getEnvMax('PAGE_NAME_REFERRAL_MAX', 90),
  pageDayTestMax: getEnvMax('PAGE_DAY_TEST_MAX', 2),
  immediateHourMax: getEnvMax('IMMEDIATE_HOUR_MAX', 10),
  siteImmediateDayMax: getEnvMax('SITE_IMMEDIATE_DAY_MAX', 10)
});
// Returns the total number of requests awaiting approval.
const getPendingCount = (testRequests: TestRequests): number =>
  Object.values(testRequests).reduce((total, requests) => total + requests.length, 0);
// Concurrency lock for submissions, approvals, and rejections of requests.
export const testRequestsLock = createLock();
// Returns the requests awaiting approval.
export const getTestRequests = async (): Promise<TestRequests> => {
  let testRequestsJSON: string;
  try {
    testRequestsJSON = await fs.readFile(testRequestsPath(), 'utf8');
  }
  catch(error: unknown) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      await fs.writeFile(testRequestsPath(), '{}\n');
      return {};
    }
    throw new Error(`Test-requests file not readable (${errorMessage(error)})`, {cause: error});
  }
  try {
    return JSON.parse(testRequestsJSON) as TestRequests;
  }
  catch(error: unknown) {
    throw new Error('Test-requests file not JSON', {cause: error});
  }
};
// Saves the requests awaiting approval.
const saveTestRequests = (testRequests: TestRequests): Promise<void> =>
  fs.writeFile(testRequestsPath(), getJSON(testRequests));
// Rejects all requests awaiting approval for a URL, as a transaction.
export const rejectTestRequests = (url: string): Promise<void> => testRequestsLock(async (): Promise<void> => {
  const testRequests = await getTestRequests();
  delete testRequests[url];
  await saveTestRequests(testRequests);
});
// Returns the page identifiers of the reports in a directory.
const getReportPageIDs = async (dirPath: string, label: string): Promise<string[]> => {
  const pageIDs: string[] = [];
  // For each report in the directory:
  for (const fileName of await readdirOrCreate(dirPath, label)) {
    pageIDs.push(getReportPageID(JSON.parse(await fs.readFile(path.join(dirPath, fileName), 'utf8'))));
  }
  return pageIDs;
};
// Removes the orphans from the registry and returns the names of the removed pages and sites. An orphan page is one with no available or hidden report, no report shard awaiting the reports of its job's other shards, and no queued or claimed job (see docs/decisions/011-site-page-ontology.md) that no request awaiting approval identifies as a page to retest; it arises when the only report about a page is deleted or when every job to test a page fails. It is removed because it has no use and prevents any request to test the page: a request for a new test is refused because the site has a page with the name, and a request for a retest requires a report. An orphan site is one with no page; it is removed unless a request awaiting approval identifies it as the site of a new page. Managers have no other way to delete a registration, so they cannot delete one that a report needs. The removal runs under testRequestsLock, so that no page registered for a job that has not yet been created is taken for an orphan. If the reports, jobs, or requests cannot be read, nothing is removed.
export const removeOrphans = (): Promise<{pages: string[]; sites: string[]}> => testRequestsLock(
  async (): Promise<{pages: string[]; sites: string[]}> => {
    try {
      const targets = Object.values(await getTestRequests()).flat().map(request => request.target);
      // Get the identifiers of the pages in use, including those that requests awaiting approval identify as pages to retest. The jobs are read before the reports, because a completed job is deleted only after its report is saved, and the available reports are read both before and after the hidden ones, because a report can be moved in either direction between them; so a page in use is found whatever happens during the reading.
      const usedPageIDs = new Set([
        // Report shards awaiting their siblings (see docs/decisions/016-sharding.md) are read before and after the jobs, because a shard's job is deleted when its report is saved, and its report is deleted only when the merged report is saved.
        ...await getReportPageIDs(reportShardsPath(), 'Report-shards directory'),
        ...(await getJobsData('queue')).map(job => job.pageID),
        ...(await getJobsData('claimed')).map(job => job.pageID),
        ...await getReportPageIDs(reportsPath(), 'Reports directory'),
        ...await getReportPageIDs(hiddenReportsPath(), 'Hidden reports directory'),
        ...await getReportPageIDs(reportsPath(), 'Reports directory'),
        ...await getReportPageIDs(reportShardsPath(), 'Report-shards directory'),
        ...targets.map(target => 'pageID' in target ? target.pageID : '')
      ]);
      // Get the identifiers of the sites that requests awaiting approval identify as sites of new pages.
      const requestedSiteIDs = new Set(targets.map(target => 'siteID' in target ? target.siteID : ''));
      const removed = await changeRegistry(registry => {
        const pages: string[] = [];
        const sites: string[] = [];
        // For each orphan page:
        for (const pageID of Object.keys(registry.pages).filter(id => !usedPageIDs.has(id))) {
          // Remove it.
          pages.push(getPageTitle(registry, pageID, ''));
          delete registry.pages[pageID];
        }
        const pagedSiteIDs = new Set(Object.values(registry.pages).flatMap(page => page.sites));
        // For each orphan site that no request awaiting approval identifies:
        for (const siteID of Object.keys(registry.sites).filter(id => !pagedSiteIDs.has(id) && !requestedSiteIDs.has(id))) {
          // Remove it.
          sites.push(registry.sites[siteID] as string);
          delete registry.sites[siteID];
        }
        return {write: pages.length + sites.length > 0, result: {pages, sites}};
      });
      // If any registration was removed:
      if (removed.pages.length + removed.sites.length) {
        console.log(`Orphan registrations removed: pages [${removed.pages.join('; ')}], sites [${removed.sites.join('; ')}]`);
      }
      return removed;
    }
    catch (error: unknown) {
      console.error(`ERROR: Orphan registrations not removed (${errorMessage(error)})`);
      return {pages: [], sites: []};
    }
  }
);
// The facts about a job's request and approval that its sources record. A fact that is unknown, as for a request saved before it was recorded, is null.
export type JobOrigin = {
  reason: string;
  requestTime: string | null;
  reviewImmediately: boolean | null;
  // Whether the job was approved immediately on request (true), after manager review (false), or the fact is not recorded (null, as for a request via the web interface or saved before it was recorded — see docs/decisions/018-request-referral-rules.md).
  approvedImmediately: boolean | null;
  // The interface, as a request names it or as a job's sources record it.
  interface: RequestInterface | Lowercase<RequestInterface> | null;
  // Whether the job was approved immediately on request.
  immediate: boolean;
  // When the request was approved, if not now, as when a manager retests a job (see docs/decisions/016-sharding.md).
  approvalTime?: string | null;
  // A manager's intervention that created the job, if any.
  intervention?: Record<string, unknown>;
};
// Returns a new job identifier: a time stamp of the current minute and a random suffix that no job identifier created in that minute by this process has. Job identifiers are also report identifiers, so an identifier used twice would let a job or report overwrite another. Only identifiers created in the same minute can be equal, and one process creates all jobs, so this prevents that, except across a restart within a minute.
export const getNewJobID = (nowStamp: string): string => {
  // If the minute has changed, forget the suffixes used in the previous one.
  if (nowStamp !== jobIDMinute) {
    jobIDMinute = nowStamp;
    jobIDSuffixes.clear();
  }
  let suffix: string;
  // Generate suffixes until one is unused.
  do {
    suffix = getRandomString(3);
  } while (jobIDSuffixes.has(suffix));
  jobIDSuffixes.add(suffix);
  return `${nowStamp}-${suffix}`;
};
// Creates a job to test a registered page, queues it, and returns its identifier. Analyses of rule violations across reports assume that every job tests all rules of all rule engines and that the testaro act does not stop on a failure (see docs/decisions/012-rule-test-coverage.md), so a change to the job template that violates those assumptions requires revising those analyses.
export const createJob = async (page: RegisteredPage, origin: JobOrigin): Promise<string> => {
  const jobTemplateJSON = await fs.readFile(path.join(import.meta.dirname, 'job.json'), 'utf8');
  const job = JSON.parse(jobTemplateJSON);
  const nowStamp = getNowStamp();
  const jobName = getNewJobID(nowStamp);
  job.id = jobName;
  job.creationTimeStamp = nowStamp;
  job.executionTimeStamp = nowStamp;
  job.target.what = `${page.siteName} ${page.pageName}`;
  job.target.url = page.url;
  const {siteID, pageID, siteName, pageName} = page;
  job.sources = {
    ...job.sources,
    siteID,
    pageID,
    siteName,
    pageName,
    reason: origin.reason,
    requestTime: origin.requestTime,
    reviewImmediately: origin.reviewImmediately,
    approvedImmediately: origin.approvedImmediately,
    interface: origin.interface?.toLowerCase() ?? null,
    approvalTime: origin.approvalTime === undefined ? getNowTime() : origin.approvalTime,
    assignmentTime: null,
    ...(origin.intervention ? {intervention: origin.intervention} : {})
  };
  // Unless the job was approved immediately, prevent its sharding, which is decided when it is assigned to a worker (see docs/decisions/016-sharding.md).
  if (!origin.immediate) {
    delete job.sources.shardStarts;
  }
  await writeFileWhole(path.join(jobsPath(), 'queue', `${jobName}.json`), getJSON(job));
  console.log(`Job ${jobName} created for ${job.target.what}`);
  return jobName;
};
// Registers the page of a target if necessary and creates a job to test it.
const startJob = async (target: PageTarget, origin: JobOrigin): Promise<StartResult> => {
  const page = await registerPage(target);
  // If the target cannot be resolved:
  if (isPageError(page)) {
    return page;
  }
  return {result: 'ordered', page, reportID: await createJob(page, origin)};
};
// Returns the tested pages that may be a requested new page, and the sites that may be the site of a requested new site.
const getChecks = (
  registry: Registry, testedPageIDs: Set<string>, page: PlannedPage, finalURL: string
): Checks => {
  const miniURL = minifyURL(page.url);
  const miniFinalURL = minifyURL(finalURL);
  const possibleDuplicates: PossibleDuplicate[] = [];
  // For each tested page:
  for (const [pageID, {url}] of Object.entries(registry.pages).filter(([id]) => testedPageIDs.has(id))) {
    const miniPageURL = minifyURL(url);
    // If its URL is equivalent to the requested one:
    if (miniPageURL === miniURL) {
      possibleDuplicates.push({pageID, reason: 'Its URL is equivalent to the requested URL.'});
    }
    // Otherwise, if its URL is equivalent to the one the requested URL redirects to:
    else if (miniPageURL === miniFinalURL) {
      possibleDuplicates.push({pageID, reason: 'Its URL is equivalent to the URL to which the requested URL redirects.'});
    }
  }
  const similarSites: SimilarSite[] = [];
  // If the site is new:
  if (!page.siteID) {
    const siteKey = getSiteKey(page.siteName);
    const domain = getDomain(getHost(page.url));
    // For each existing site:
    for (const [siteID, siteName] of Object.entries(registry.sites)) {
      const home = getSitePages(registry, siteID).find(([, sitePage]) => normalizeName(sitePage.name) === homeName);
      // If its name is similar to the requested one:
      if (getSiteKey(siteName) === siteKey) {
        similarSites.push({
          siteID, reason: 'Its name differs from the requested site name only in case, punctuation, or a parenthesized part.'
        });
      }
      // Otherwise, if its home page has the domain of the requested page:
      else if (home && getDomain(getHost(home[1].url)) === domain) {
        similarSites.push({siteID, reason: 'Its home page has the same domain as the requested page.'});
      }
    }
  }
  return {possibleDuplicates, similarSites};
};
// Referral helpers (see docs/decisions/018-request-referral-rules.md)

// The path segments of a URL, without the empty parts of leading and trailing slashes; none for an invalid URL.
const getPathSegments = (url: string): string[] => {
  try {
    return new URL(url).pathname.split('/').filter(segment => segment !== '');
  }
  catch {
    return [];
  }
};
// The host of a URL for comparison, without a leading "www.".
const getComparableHost = (url: string): string => getHost(url).replace(/^www\./, '');
// Whether the URL has the root path (queries ignored: "/?lang=en" is the root).
const hasRootPath = (url: string): boolean => {
  try {
    return new URL(url).pathname.replace(/\/+$/, '') === '';
  }
  catch {
    return false;
  }
};
// The job-creation time of a job or report identifier (its YYMMDDTHHMM prefix, in UTC), or NaN when it has no such prefix.
const parseJobIDTime = (id: string): number => {
  const match = /^(\d{2})(\d{2})(\d{2})T(\d{2})(\d{2})/.exec(id);
  if (!match) {
    return NaN;
  }
  return Date.UTC(2000 + Number(match[1]), Number(match[2]) - 1, Number(match[3]), Number(match[4]), Number(match[5]));
};
// Characters that mark a page name as copied from a URL, a path, or a quoted title (rule 5). Hyphen-minuses, apostrophes, right single quotation marks, and slashes are excluded: they occur in conformant names.
const pageNameMarkPattern = /[\\?=#%_|"“”‘~]/;
// File extensions that mark a page name as copied from a file name (rule 5).
const pageNameFileExtensionPattern = /\.(html?|php|aspx?|jsp)$/i;
// Whether the lowercased page name contains a run of at least two consecutive path segments of the URL joined by slashes, as in "blog/page/2" (rule 5).
const nameContainsPathRun = (nameLC: string, url: string): boolean => {
  const segments = getPathSegments(url).map(segment => segment.toLowerCase());
  for (let start = 0; start + 2 <= segments.length; start++) {
    let run = segments[start] as string;
    for (let end = start + 1; end < segments.length; end++) {
      run += `/${segments[end]}`;
      if (end - start + 1 >= 2 && nameLC.includes(run)) {
        return true;
      }
    }
  }
  return false;
};
// Returns every referral reason of a request (see docs/decisions/018-request-referral-rules.md): all rules are evaluated rather than stopping at the first violation, so the requester and the manager see every reason at once. page is the planned page of the target; jobs holds the queued/claimed job data by category (each sharded job once); approvals holds the immediate approvals of the preceding 24 hours.
const getReferralReasons = (context: {
  registry: Registry;
  page: PlannedPage;
  target: PageTarget;
  finalURL: string;
  checks: Checks;
  reportExtracts: ReportExtract[];
  jobs: {queue: {pageID: string; url: string}[]; claimed: {pageID: string; url: string}[]};
  approvals: ImmediateApproval[];
  now: number;
}): ReferralReason[] => {
  const {registry, page, finalURL, checks, reportExtracts, jobs, approvals, now} = context;
  const limits = getReferralLimits();
  const reasons: ReferralReason[] = [];
  for (const duplicate of checks.possibleDuplicates) {
    reasons.push({rule: 'possibleDuplicate', explanation: duplicate.reason});
  }
  for (const site of checks.similarSites) {
    reasons.push({rule: 'similarSite', explanation: site.reason});
  }
  const effectiveURL = finalURL || page.url;
  const sitePages = page.siteID ? getSitePages(registry, page.siteID) : [];
  // Rules 1 to 6 apply to new tests; a retest registers no page.
  if (!page.pageID) {
    // Rule 1 (site page count): registered pages are counted, so a batch cannot exceed the limit while its jobs are still queued or claimed.
    if (limits.sitePageMin > 0 && sitePages.length >= limits.sitePageMin) {
      reasons.push({
        rule: 'sitePageCount',
        explanation: `The site already has ${sitePages.length} registered pages (limit ${limits.sitePageMin}).`
      });
    }
    // Rule 2 (sibling page): same host, same segment count, same path except for the last segment.
    const segments = getPathSegments(effectiveURL);
    if (segments.length >= 2 && page.siteID) {
      const host = getComparableHost(effectiveURL);
      const sibling = sitePages.find(([, sitePage]) => {
        const pageSegments = getPathSegments(sitePage.url);
        return pageSegments.length === segments.length
          && getComparableHost(sitePage.url) === host
          && segments.slice(0, -1).every((segment, index) => segment === pageSegments[index]);
      });
      if (sibling) {
        reasons.push({
          rule: 'siblingPage',
          explanation: `The registered page “${sibling[1].name}” has the same host and path except for the last segment.`
        });
      }
    }
    // Rule 3 (first page not home): a first test of a site should generally be of its home page.
    if (!page.siteID && !hasRootPath(page.url) && (finalURL === '' || !hasRootPath(finalURL))) {
      reasons.push({
        rule: 'firstPageNotHome',
        explanation: 'A first test of a site should generally be of its home page, whose URL has the root path.'
      });
    }
    // Rule 4 (other domain): the approximate registrable domain of the requested URL is that of none of the site's pages.
    if (page.siteID) {
      const domain = getDomain(getHost(effectiveURL));
      if (!sitePages.some(([, sitePage]) => getDomain(getHost(sitePage.url)) === domain)) {
        reasons.push({
          rule: 'otherDomain',
          explanation: `The page's domain (${domain}) is that of none of the site's registered pages.`
        });
      }
    }
    // Rule 5 (page name format): marks of a name copied from a URL, a path, or a quoted title.
    const nameMarks: string[] = [];
    if (pageNameMarkPattern.test(page.pageName)) {
      nameMarks.push('it contains characters copied from a URL, a path, or a quoted title');
    }
    if (page.pageName.includes('://')) {
      nameMarks.push('it contains “://”');
    }
    const nameLC = page.pageName.toLowerCase();
    if (nameContainsPathRun(nameLC, page.url) || (finalURL !== '' && nameContainsPathRun(nameLC, finalURL))) {
      nameMarks.push('it contains segments of the requested URL path');
    }
    if (pageNameFileExtensionPattern.test(page.pageName)) {
      nameMarks.push('it ends with a file extension');
    }
    if (limits.pageNameMax > 0 && page.pageName.length > limits.pageNameMax) {
      nameMarks.push(`it has more than ${limits.pageNameMax} characters`);
    }
    if (nameMarks.length) {
      reasons.push({rule: 'pageName', explanation: `The page name is not a purpose name: ${nameMarks.join('; ')}.`});
    }
    // Rule 6 (site name format): a site is a brand as presented to visitors, not a hostname.
    if (!page.siteID) {
      const siteNameLC = page.siteName.toLowerCase();
      const nameIsHost = [page.url, finalURL].some(url => {
        const host = getHost(url);
        return host !== '' && (siteNameLC === host || siteNameLC === host.replace(/^www\./, ''));
      });
      if (page.siteName.includes('://') || siteNameLC.startsWith('www.') || nameIsHost) {
        reasons.push({
          rule: 'siteName',
          explanation: 'The site name is a hostname or URL rather than the brand as presented to visitors.'
        });
      }
    }
  }
  else {
    // Rule 7 (retest frequency): tests of the page in the preceding 24 hours — available reports by job-creation time, plus queued and claimed jobs.
    if (limits.pageDayTestMax > 0) {
      const dayAgo = now - 24 * 60 * 60 * 1000;
      const count = reportExtracts.filter(extract => extract.pageID === page.pageID && parseJobIDTime(extract.id) >= dayAgo).length
        + jobs.queue.filter(job => job.pageID === page.pageID).length
        + jobs.claimed.filter(job => job.pageID === page.pageID).length;
      if (count >= limits.pageDayTestMax) {
        reasons.push({
          rule: 'retestFrequency',
          explanation: `The page already has ${count} tests in the preceding 24 hours (limit ${limits.pageDayTestMax}).`
        });
      }
    }
  }
  // Rule 8 (service rate): immediate approvals in the preceding hour, across all sites.
  if (limits.immediateHourMax > 0) {
    const count = approvals.filter(approval => now - Date.parse(approval.time) <= 60 * 60 * 1000).length;
    if (count >= limits.immediateHourMax) {
      reasons.push({
        rule: 'serviceRate',
        explanation: `${count} jobs were approved immediately in the preceding hour (limit ${limits.immediateHourMax}).`
      });
    }
  }
  // Rule 9 (site rate): immediate approvals for pages of the site in the preceding 24 hours.
  if (limits.siteImmediateDayMax > 0 && page.siteID) {
    const count = approvals.filter(approval => approval.siteID === page.siteID).length;
    if (count >= limits.siteImmediateDayMax) {
      reasons.push({
        rule: 'siteRate',
        explanation: `${count} jobs for pages of the site were approved immediately in the preceding 24 hours (limit ${limits.siteImmediateDayMax}).`
      });
    }
  }
  return reasons;
};
// Returns a new request identifier not used by any request awaiting approval.
const getRequestID = (testRequests: TestRequests): string => {
  const usedIDs = new Set(Object.values(testRequests).flat().map(request => request.id));
  let id: string;
  // Generate identifiers until one is unused.
  do {
    id = `q-${getRandomString(6)}`;
  } while (usedIDs.has(id));
  return id;
};
// Submits a request as a transaction and returns the result. via is the interface through which the request was submitted, and finalURL is the URL to which the requested URL redirects, if known. A manager is alerted to every request that is added to the pending requests or for which a job is created, and the alert names the interface.
export const submitTestRequest = ({target, reason, reviewImmediately, via, finalURL = ''}: {
  target: RequestTarget; reason: string; reviewImmediately: boolean; via: RequestInterface; finalURL?: string;
}): Promise<SubmitResult> => testRequestsLock(async (): Promise<SubmitResult> => {
  const requestTime = getNowTime();
  let pageTarget: PageTarget;
  // Whether the cited report (for a retest) has been superseded by a later one.
  let superseded = false;
  const reportExtracts = await getReportExtracts();
  // If the target identifies a report about a page to retest:
  if ('reportID' in target) {
    const {reportID} = target;
    const extract = await getReportExtract(reportID);
    // If the report does not exist:
    if ('error' in extract) {
      return {result: 'nonreport'};
    }
    pageTarget = {pageID: extract.pageID};
    superseded = reportExtracts.some(ex => ex.id === reportID && ex.superseded);
  }
  // Otherwise, i.e. if the target is a page to add:
  else {
    // If the URL violates the 12-to-300-character bound:
    if (target.url.length < 12 || target.url.length > 300) {
      return {result: 'urlLength'};
    }
    pageTarget = target;
  }
  const registry = await getRegistry();
  const page = planPage(registry, pageTarget);
  // If the target cannot be resolved:
  if (isPageError(page)) {
    return page;
  }
  try {
    const miniURL = minifyURL(page.url);
    // The queued/claimed job data by category, kept for the referral rules.
    const jobsByCategory: {queue: {pageID: string; url: string}[]; claimed: {pageID: string; url: string}[]} = {
      queue: [], claimed: []
    };
    // For each category of approved jobs:
    for (const category of ['claimed', 'queue'] as const) {
      const jobsData = await getJobsData(category);
      jobsByCategory[category] = jobsData;
      // If a job for the page is in it:
      if (page.pageID && jobsData.some(job => job.pageID === page.pageID)) {
        return {result: 'page', page};
      }
      // If a job for a page with an equivalent URL is in it:
      if (jobsData.some(job => minifyURL(job.url) === miniURL)) {
        return {result: 'url', page};
      }
    }
    const testRequests = await getTestRequests();
    const targetJSON = JSON.stringify(pageTarget);
    // If an identical request is awaiting approval:
    if (testRequests[page.url]?.some(
      request => JSON.stringify(request.target) === targetJSON && request.reason === reason
    )) {
      return {result: 'duplicate', page};
    }
    // If the cited report has been superseded:
    if (superseded) {
      return {result: 'superseded', page};
    }
    const testedPageIDs = new Set(reportExtracts.filter(ex => !ex.superseded).map(ex => ex.pageID));
    // Get the possible duplicates and similar sites of a page to add.
    const checks = page.pageID ? {possibleDuplicates: [], similarSites: []} : getChecks(
      registry, testedPageIDs, page, finalURL
    );
    // Every request is evaluated against the referral rules; any reason refers a request for immediate review (see docs/decisions/018-request-referral-rules.md).
    const approvals = await getImmediateApprovals();
    const referralReasons = getReferralReasons({
      registry, page, target: pageTarget, finalURL, checks, reportExtracts, jobs: jobsByCategory,
      approvals, now: Date.now()
    });
    const referred = reviewImmediately && referralReasons.length > 0;
    const kind = page.pageID ? 'a retest' : 'a new test';
    // If immediate review was requested and the request passes every check:
    if (reviewImmediately && !referred) {
      const queueMax = jobQueueMax();
      const {queue: queuedJobNames} = await getJobNames();
      // Count the queued jobs, counting the shards of a job as one job.
      const queuedJobCount = new Set(queuedJobNames.map(name => getParentJobID(name.replace(/\.json$/, '')))).size;
      // If the job queue is full, the request is refused, not referred; the reasons state what would have caused a referral.
      if (queueMax > 0 && queuedJobCount >= queueMax) {
        return {result: 'queueFull', page, referred: false, referralReasons, ...checks};
      }
      // Otherwise, create the job.
      const startResult = await startJob(pageTarget, {
        reason, requestTime, reviewImmediately, approvedImmediately: true, interface: via, immediate: true
      });
      // If it was created:
      if (startResult.result === 'ordered') {
        const {page: jobPage, reportID} = startResult;
        // Record the immediate approval for rules 8 and 9, whatever happens to the test later.
        await addImmediateApproval({time: getNowTime(), pageID: jobPage.pageID, siteID: jobPage.siteID});
        // Alert a manager.
        await sendAlert(
          `Kilotest: ${via} request for ${kind} approved immediately`,
          `Interface: ${via}\nSite: ${jobPage.siteName}\nPage: ${jobPage.pageName}\nURL: ${jobPage.url}\n` +
          `Reason: ${getPlainText(reason)}\nReport: ${reportID}`
        );
      }
      return startResult;
    }
    // Otherwise, i.e. if the request is for or referred to management review, if the pending requests are full the request is refused, not referred; the reasons state what would have caused a referral.
    const queueMax = testRequestQueueMax();
    if (queueMax > 0 && getPendingCount(testRequests) >= queueMax) {
      // Alert a manager to the first refusal while the queue is full, so that they are aware of it without an alert per refused request.
      if (!pendingFullAlerted) {
        pendingFullAlerted = true;
        await sendAlert(
          `Kilotest: requests awaiting approval are full (${getPendingCount(testRequests)} of ${describeMax(queueMax)})`,
          `A ${via} request for ${kind} was refused, because the requests awaiting approval are full.\n` +
          `Site: ${page.siteName}\nPage: ${page.pageName}\nURL: ${page.url}`
        );
      }
      return {result: 'queueFull', page, referred: false, referralReasons, ...checks};
    }
    // The queue is not full, so the next filling will alert again.
    pendingFullAlerted = false;
    // Otherwise, add the request to the pending requests.
    (testRequests[page.url] ??= []).push({
      id: getRequestID(testRequests),
      timeStamp: getNowStamp(),
      requestTime,
      reviewImmediately,
      interface: via,
      target: pageTarget,
      reason,
      referred,
      ...(referralReasons.length ? {referralReasons} : {}),
      ...checks
    });
    await saveTestRequests(testRequests);
    // Alert a manager, including the referral reasons and the resulting number of pending requests.
    const referral = referred ? ' (referred from immediate review)' : '';
    const reasonsText = referralReasons.length
      ? `Referral reasons:\n${referralReasons.map(reason => `- ${reason.explanation}`).join('\n')}\n`
      : '';
    await sendAlert(
      `Kilotest: ${via} request for ${kind} awaits approval${referral}`,
      `Interface: ${via}\nSite: ${page.siteName}\nPage: ${page.pageName}\nURL: ${page.url}\nReason: ${getPlainText(reason)}\n` +
      reasonsText +
      `Requests now awaiting approval: ${getPendingCount(testRequests)} of ${describeMax(queueMax)}`
    );
    return {result: 'pending', page, referred, referralReasons, ...checks};
  }
  catch(error) {
    throw new Error('Failed to process test request', {cause: error});
  }
});
// Approves a request awaiting approval as a transaction: creates a job for it and, if this succeeds, removes all requests awaiting approval for its URL.
export const approveTestRequest = (
  url: string, requestID: string
): Promise<ApproveResult> => testRequestsLock(async (): Promise<ApproveResult> => {
  const testRequests = await getTestRequests();
  const request = testRequests[url]?.find(pending => pending.id === requestID);
  // If the request does not exist:
  if (!request) {
    return {result: 'noRequest'};
  }
  const result = await startJob(request.target, {
    reason: request.reason,
    requestTime: request.requestTime ?? null,
    reviewImmediately: request.reviewImmediately ?? null,
    // A pending request submitted through the API or MCP interface records that it was approved by a manager; for the web interface (always manager-reviewed) or for a request saved before the interface was recorded, the fact is null.
    approvedImmediately: request.interface && request.interface !== 'web' ? false : null,
    interface: request.interface ?? null,
    immediate: false
  });
  // If a job was created:
  if (result.result === 'ordered') {
    delete testRequests[url];
    await saveTestRequests(testRequests);
  }
  return result;
});
// Returns a human-readable statement of why a page error prevents a request or approval.
export const describePageError = (error: PageError, registry: Registry): string => {
  if (error.result === 'siteExists') {
    return `a site named “${registry.sites[error.siteID]}” (identifier ${error.siteID}) already exists, so request the test with its identifier as siteID instead.`;
  }
  if (error.result === 'pageExists') {
    return `the site already has a page named “${(registry.pages[error.pageID] as PageRecord).name}” (identifier ${error.pageID}).`;
  }
  if (error.result === 'noSite') {
    return 'the specified site does not exist.';
  }
  return 'the page of the specified report is not in the registry.';
};
// Returns why a request was refused, given a refusal result other than nonreport.
export const describeRefusal = (
  result: Exclude<SubmitResult, {result: 'nonreport' | 'pending' | 'ordered'}>, registry: Registry
): string => {
  switch (result.result) {
    case 'urlLength':
      return 'the URL is not between 12 and 300 characters long.';
    case 'page':
      return 'a test of the page is already approved and not yet complete.';
    case 'url':
      return 'a test of a page with an equivalent URL is already approved and not yet complete.';
    case 'duplicate':
      return 'an identical request is already awaiting approval.';
    case 'superseded':
      return 'a later report about the page is available.';
    case 'queueFull':
      return 'too many requests are awaiting approval right now. Please try again later, ' +
        'or post your request at https://github.com/jrpool/kilotest/issues or email info@kilotest.com.';
    default:
      return describePageError(result as PageError, registry);
  }
};
// Returns a label for the target of a request awaiting approval: the names of its site and page, marked if the site is new.
export const getTargetLabel = (registry: Registry, target: PageTarget): string => {
  if ('pageID' in target) {
    const page = registry.pages[target.pageID];
    return page ? `${registry.sites[page.sites[0] as string]} ${page.name} (retest)` : `${target.pageID} (retest of a page not in the registry)`;
  }
  if ('siteID' in target) {
    return `${registry.sites[target.siteID] ?? target.siteID} ${target.pageName}`;
  }
  return `${target.siteName} ${target.pageName} (new site)`;
};
