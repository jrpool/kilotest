/*
  util.ts
  Utility functions.
*/

// IMPORTS

/* c8 ignore start */
// c8 intermittently reports import lines as uncovered due to a range-merge
// artifact in its remapping of Node's type-stripped source.
import {sendAlert} from './alerts.ts';
import {rules as ruleSpecs} from 'testaro-issues';
import type {Act, Report, StandardInstance} from './reportSchema.ts';
import {getParentJobID} from './shard.ts';
import {execFile} from 'node:child_process';
import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import fs from 'node:fs/promises';
import ipaddr from 'ipaddr.js';
import net from 'node:net';
import path from 'node:path';
import querystring from 'node:querystring';
import {promisify} from 'node:util';
/* c8 ignore stop */

// CONSTANTS

// Path of the data directory. Read afresh on every call (rather than cached at module load) so that tests can point Kilotest at a fixture directory via the DB_DIR environment variable.
export const dbPath = (): string => process.env.DB_DIR || path.join(import.meta.dirname, 'db');
// Path of the jobs directory.
export const jobsPath = (): string => path.join(dbPath(), 'jobs');
// Path of the test requests file.
export const testRequestsPath = (): string => path.join(jobsPath(), 'testRequests.json');
// Path of the record of immediate approvals of test requests (see docs/decisions/018-request-referral-rules.md).
export const immediateApprovalsPath = (): string => path.join(dbPath(), 'immediateApprovals.json');
// Path of the reports directory.
export const reportsPath = (): string => path.join(dbPath(), 'reports');
// Path of the hidden-reports directory.
export const hiddenReportsPath = (): string => path.join(dbPath(), 'hiddenReports');
// Path of the unusable-reports directory, where reports that fail the usability
// checks are quarantined for a manager to repair or delete.
export const unusableReportsPath = (): string => path.join(dbPath(), 'unusableReports');
// Path of the directory of the reports of shards awaiting the reports of the other shards of their jobs (see docs/decisions/016-sharding.md).
export const reportShardsPath = (): string => path.join(dbPath(), 'reportShards');
// Path of the usage-metrics file.
export const metricsPath = (): string => path.join(dbPath(), 'metrics.json');
// IDs, names, and sponsors of Testaro rule engines.
const ruleEngines: Record<string, [string, string]> = {
  alfa: ['Alfa', 'Siteimprove'],
  aslint: ['ASLint', 'eSSENTIAL Accessibility'],
  axe: ['Axe', 'Deque'],
  ed11y: ['Editoria11y', 'Princeton University'],
  htmlcs: ['HTML CodeSniffer', 'Squiz Labs'],
  ibm: ['Accessibility Checker', 'IBM'],
  nuVal: ['Html Checker API', 'World Wide Web Consortium'],
  nuVnu: ['Html Checker', 'World Wide Web Consortium'],
  pour: ['Pour', 'David Yarham and Geoffrey Crofte'],
  qualWeb: ['QualWeb', 'University of Lisbon'],
  surea11y: ['SureA11y', 'Jorge Rumoroso'],
  testaro: ['Testaro', 'CVS Health'],
  wave: ['WAVE', 'Utah State University'],
  wax: ['WallyAX', 'Wally']
};
export {ruleEngines};

// TYPES

// Usage-metrics categories, each a map from an event name (page name, MCP tool name, or
// API operation name) to a count of how many times it has occurred. managerActivity
// counts manager-only pages separately from pageViews, by outcome, since a spike in
// failed authCode attempts against a manager page is a signal of suspected abuse.
export type Metrics = {
  since: string;
  pageViews: Record<string, number>;
  mcpToolCalls: Record<string, number>;
  apiOperations: Record<string, number>;
  managerActivity: Record<string, {ok: number; error: number}>;
};

// A StandardInstance extended with the issueID that Kilotest's annotateReportObject adds.
export interface AnnotatedInstance extends StandardInstance {
  issueID?: string;
}

// An Act whose standardResult instances (if any) are AnnotatedInstances.
// An intersection is used because Omit<Act, 'result'> would collapse Act's
// string index signature and lose its named properties.
export type AnnotatedAct = Act & {
  result?: {
    nativeResult?: unknown;
    standardResult?: {
      instances?: AnnotatedInstance[];
      [key: string]: unknown;
    };
    [key: string]: unknown;
  };
};

// The shape of a Report that has passed isUsableReport, with its instances annotated.
// error?: never is a discriminant: UsableReport.error is always undefined/never (falsy),
// so if (report.error) narrows a UsableReport | {error: string} union to {error: string},
// and the else/after-return branch is narrowed to UsableReport.
export type UsableReport = Report & {
  error?: never;
  acts: AnnotatedAct[];
};

// An extract of an available report.
export type ReportExtract = {
  id: string;
  pageID: string;
  description: string;
  url: string;
  reportTime: string;
  // Identifiers of the rule engines that tried to test, in alphabetical order.
  ruleEngineIDs: string[];
  // Reasons why rule engines were prevented from testing, by rule-engine identifier.
  preventions: Record<string, string>;
  // Identifiers of the rules whose individual tests were prevented, in alphabetical order, by identifier of a rule engine (in practice, only testaro) that was not itself prevented from testing.
  rulePreventions: Record<string, string[]>;
  superseded?: boolean;
};
// Data on the instances of one outcome of a rule in a report. The count is the sum of the instance counts, each defaulting to 1, and the unlocated count is the part of it from instances without catalog indexes.
export type OutcomeViolations = {
  violators: ReadonlySet<string>;
  count: number;
  unlocatedCount: number;
};
// Data on the instances of the rules of a report, by rule-engine identifier and rule key. A rule key is the identifier of an invariant rule or the pattern of a variable rule, as in the rule classification. Instances without an outcome are violations, as in getTestActInstances.
export type ReportViolations = Readonly<Record<string, Readonly<Record<string, Readonly<{
  failed: OutcomeViolations;
  cantTell: OutcomeViolations;
}>>>>>;
// The extract and the violation data of a report.
export type ViolationData = {
  extract: ReportExtract;
  violations: ReportViolations;
};

// MISCELLANEOUS FUNCTIONS

// Compares strings alphabetically and case-insensitively.
export const alphaCompare = (a: string, b: string) => a.localeCompare(b, 'en', {sensitivity: 'base'});
// Returns whether a string's length is within the given bounds. Generic length check
// shared by any field with a min/max character-count rule (e.g. a request description
// or reason), so each caller states its own bounds and label instead of hardcoding an
// ad hoc length comparison.
export const checkLength = (
  text: string, min: number, max: number, label: string
): {status: 'ok'} | {status: 'error'; message: string} => {
  const {length} = text;
  // If the length is invalid:
  if (length < min || length > max) {
    // Return the applicable error message.
    return {
      status: 'error',
      message: `The ${label} must be between ${min} and ${max} characters long`
    };
  }
  return {status: 'ok'};
};
// Returns whether a comment repeats, verbatim, one of the given comments, regardless
// of when the earlier one was submitted: a legitimate need to resubmit exactly the
// same content never arises (the near-term case is a browser "Back" resubmission),
// so storing a second copy would only ever be redundant. The content passed in
// should be the content as it will be stored (e.g. after sanitization), so that it
// is compared on the same basis as the stored comments. Content, not any time
// stamp, is what this checks and what identifies a comment as unique.
export const checkCommentDuplicate = (
  comments: {content: string}[], content: string
): {status: 'ok'} | {status: 'error'; message: string} => {
  // If the comment duplicates one already stored:
  if (comments.some(comment => comment.content === content)) {
    // Return this.
    return {
      status: 'error',
      message: 'Your comment is identical to one already submitted, but you are welcome to submit a different comment'
    };
  }
  // Otherwise, the comment is not a duplicate.
  return {status: 'ok'};
};
// Returns a function that executes a function sequentially.
export const createLock = (): (<T>(fn: () => T | Promise<T>) => Promise<T>) => {
  let queue: Promise<void> = Promise.resolve();
  return <T>(fn: () => T | Promise<T>): Promise<T> => {
    const result = queue.then(fn, fn);
    queue = result.then(() => {}, () => {});
    return result;
  };
};
// Returns the time in days since a Date or time stamp, or null if the argument is invalid.
export const getAgoDays = (timeArg: string | Date): number | null => {
  let dateTime;
  // If the argument is a string:
  if (typeof timeArg === 'string') {
    // Convert it from a time stamp to a Date, or null if invalid.
    dateTime = getDateTime(timeArg);
  }
  // Otherwise, if it is a Date:
  else if (timeArg instanceof Date) {
    // Convert it to null if it is invalid.
    dateTime = timeArg.toString() === 'Invalid Date' ? null : timeArg;
  }
  // Otherwise, i.e. if the argument is not a string or a Date:
  else {
    // Return this.
    return null;
  }
  // If the argument is invalid:
  if (!dateTime) {
    // Return this.
    return null;
  }
  // Otherwise, i.e. if it is valid, return the elapsed days since then.
  return Math.round((Date.now() - dateTime.getTime()) / (1000 * 60 * 60 * 24));
};
// Returns a date string from a time stamp.
export const getDateString = (timeStamp: string): string => {
  const dateString = `20${timeStamp.slice(0, 2)}-${timeStamp.slice(2, 4)}-${timeStamp.slice(4,6)}`;
  // If the date part of the time stamp is valid:
  if (!isNaN(Date.parse(dateString))) {
    // Return a date string from it.
    return dateString;
  }
  // Otherwise, return a failure.
  return '';
};
// Returns the date and time represented by a time stamp.
export const getDateTime = (timeStamp: string): Date | null => {
  const dateString
  = `20${timeStamp.slice(0, 2)}-${timeStamp.slice(2, 4)}-${timeStamp.slice(4,6)}T${timeStamp.slice(7,9)}:${timeStamp.slice(9,11)}Z`;
  const dateTime = new Date(dateString);
  return dateTime.toString() === 'Invalid Date' ? null : dateTime;
};
// Returns the key of the classified rule that a rule ID identifies (the rule ID itself if invariant, or the first matching pattern if variable) and the issue that the rule belongs to, or null if the rule is unclassified.
export const getRuleClass = (
  engineID: string, ruleID: string
): {ruleKey: string; issueID: string} | null => {
  const engineRules = ruleSpecs[engineID];
  // If the rule engine has no rule specifications:
  if (!engineRules) {
    // Return a failure result.
    return null;
  }
  const {invariant, variable} = engineRules;
  // If the rule ID is invariant and classified:
  if (invariant[ruleID]) {
    // Return it and its issue ID.
    return {ruleKey: ruleID, issueID: invariant[ruleID].issueID};
  }
  // Otherwise, find the first matching variable rule ID pattern.
  const variableRuleID = Object
  .keys(variable)
  .find(pattern => new RegExp(`^${pattern}$`).test(ruleID));
  // Return the pattern and its issue ID if a pattern matched, or a failure result otherwise.
  return variableRuleID ? {ruleKey: variableRuleID, issueID: variable[variableRuleID]!.issueID} : null;
};
// Returns the issue that a rule belongs to, or null if none.
export const getIssue = (engineID: string, ruleID: string): string | null => getRuleClass(
  engineID, ruleID
)?.issueID ?? null;
// Returns the description and issue of the classified rule with a rule key (as returned by getRuleClass), or null if there is no such rule.
export const getRuleKeySpec = (engineID: string, ruleKey: string): {what: string; issueID: string} | null => {
  const engineRules = ruleSpecs[engineID];
  const ruleSpec = engineRules?.invariant[ruleKey] ?? engineRules?.variable[ruleKey];
  return ruleSpec ? {what: ruleSpec.what, issueID: ruleSpec.issueID} : null;
};
// Returns the issue that the classified rule with a rule key (as returned by getRuleClass) belongs to, or null if there is no such rule.
export const getRuleKeyIssue = (engineID: string, ruleKey: string): string | null => getRuleKeySpec(
  engineID, ruleKey
)?.issueID ?? null;
// Returns the names of the files in a directory. A missing directory is a normal,
// recoverable condition (e.g. on first run, before anything has ever been written to
// it) and is created empty; any other failure to read it should never occur, so it is
// thrown rather than returned. label identifies the directory in the thrown message.
export const readdirOrCreate = async (dirPath: string, label: string): Promise<string[]> => {
  try {
    return await fs.readdir(dirPath);
  }
  catch(error: unknown) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      await fs.mkdir(dirPath, {recursive: true});
      return [];
    }
    throw new Error(`${label} not readable (${errorMessage(error)})`, {cause: error});
  }
};
// Gets the names and categories of the job files.
export const getJobNames = async (): Promise<{queue: string[], claimed: string[], failed: string[]}> => {
  const jobNames: {queue: string[], claimed: string[], failed: string[]} = {
    queue: [],
    claimed: [],
    failed: []
  };
  for (const category of ['queue', 'claimed', 'failed'] as const) {
    jobNames[category] = await readdirOrCreate(
      path.join(jobsPath(), category), `Job directory ${category}`
    );
  }
  return jobNames;
}
// Gets the page identifiers and URLs of all jobs of a category. A job created before the site/page ontology has no page identifier, so its page identifier is empty. Uses
// getJobNames rather than reading the category directory directly, so that a
// missing directory (e.g. because no job has ever been claimed or queued yet on
// this deployment) is created empty instead of throwing ENOENT. A job file that
// disappears between the directory listing and the read of that specific file is
// likewise a normal, recoverable condition (a worker completed or reclaimed that
// job in the interim), so it is skipped rather than treated as defective.
// A sharded job (see docs/decisions/016-sharding.md) counts once: as claimed if any of its shards is claimed, and otherwise as queued.
export const getJobsData = async (category: 'queue' | 'claimed'): Promise<{pageID: string, url: string}[]> => {
  const jobsDir = path.join(jobsPath(), category);
  const jobNames = await getJobNames();
  const getParent = (fileName: string) => getParentJobID(fileName.replace(/\.json$/, ''));
  // Get the jobs that count as claimed.
  const claimedJobIDs = new Set(jobNames.claimed.map(getParent));
  const jobFileNames = category === 'claimed'
    ? jobNames.claimed
    : jobNames.queue.filter(fileName => !claimedJobIDs.has(getParent(fileName)));
  // For each job in the category, counting each sharded job once:
  const data: {pageID: string, url: string}[] = [];
  const countedJobIDs = new Set<string>();
  for (const jobFileName of jobFileNames) {
    const jobID = getParent(jobFileName);
    if (countedJobIDs.has(jobID)) {
      continue;
    }
    const jobPath = path.join(jobsDir, jobFileName);
    let jobData: string;
    try {
      jobData = await fs.readFile(jobPath, 'utf8');
    }
    catch(error: unknown) {
      // If the job file has been removed since the directory was listed:
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        // Skip it.
        continue;
      }
      throw new Error(`Job file ${jobPath} defective`, {cause: error});
    }
    try {
      const job = JSON.parse(jobData);
      const {sources, target} = job;
      countedJobIDs.add(jobID);
      data.push({
        pageID: sources?.pageID ?? '',
        url: target.url
      });
    }
    catch(error: unknown) {
      throw new Error(`Job file ${jobPath} defective`, {cause: error});
    }
  }
  return data;
};
// Returns the JSON stringification of an object, with a final newline.
export const getJSON = (object: unknown): string => `${JSON.stringify(object, null, 2)}\n`;
// Path of the directory of files being written, each of which is moved into place once complete.
export const writingPath = (): string => path.join(dbPath(), 'writing');
// Writes a file by writing a temporary file in the writing directory and then moving it into place, so that a reader never finds the file empty or partly written and a listing of the file's directory never includes the temporary file. The writing directory is in the data directory, so that the move is within one file system and therefore atomic.
export const writeFileWhole = async (filePath: string, content: string): Promise<void> => {
  await fs.mkdir(writingPath(), {recursive: true});
  const tempPath = path.join(writingPath(), `${path.basename(filePath)}.${process.pid}.${crypto.randomUUID()}`);
  await fs.writeFile(tempPath, content);
  try {
    await fs.rename(tempPath, filePath);
  }
  catch (error: unknown) {
    await fs.rm(tempPath, {force: true});
    throw error;
  }
};
// Returns the message of an error, or its string representation if it is not an Error instance.
export const errorMessage = (error: unknown): string => error instanceof Error ? error.message : String(error);
// Returns an object from a JSON file. A missing, unreadable, or non-JSON file should never
// occur for the files this is called on (job and report files Kilotest itself wrote), so
// failure is thrown rather than returned.
export const getObject = async (filePath: string): Promise<unknown> => {
  let fileContent;
  try {
    fileContent = await fs.readFile(filePath, 'utf8');
  }
  catch(error: unknown) {
    // The cause is preserved so that a caller for whom a missing file is a normal,
    // expected outcome (rather than one that should never occur) can distinguish it,
    // by its code, from any other (thrown) read failure.
    throw new Error(`File ${filePath} not readable (${errorMessage(error)})`, {cause: error});
  }
  try {
    return JSON.parse(fileContent);
  }
  catch(error: unknown) {
    throw new Error(`File ${filePath} not JSON (${errorMessage(error)})`, {cause: error});
  }
};
// Returns a random string.
export const getRandomString = (length: number): string => {
  let result = '';
  while (result.length < length) {
    result += Math.floor(Math.random() * 36).toString(36);
  }
  return result;
};
// Returns a time stamp from a date.
export const getTimeStamp = (date: Date): string => {
  const timeStamp = date.toISOString().slice(2).replace(/[-:]/g, '').slice(0, 11);
  return timeStamp;
};
// Returns a time stamp for now.
export const getNowStamp = (): string => {
  return getTimeStamp(new Date());
};
// Returns the current time in the ISO 8601 format with second precision, such as 2026-12-20T22:45:07Z.
export const getNowTime = (): string => new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
// Returns a text with white space trimmed and each internal run of it reduced to one space.
export const normalizeSpace = (text: string): string => text.replace(/\s+/g, ' ').trim();
// Converts a string to a plain-text 1-line ASCII string.
export const getPlainText = (string: string): string => string
.replace(/&/g, '+')
.replace(/[<>"']/g, ' ');
// Markup shared by populated templates, lazily read once from files.
let sharedContent: {head: string, header: string, headerNL: string, footer: string, logo: string} | undefined;
// Returns the markup shared by populated templates.
const getSharedContent = async (): Promise<{head: string, header: string, headerNL: string, footer: string, logo: string}> => {
  // Trailing newlines are stripped so injection does not add blank lines.
  if (!sharedContent) {
    const webDir = path.join(import.meta.dirname, 'web');
    const logo = (await fs.readFile(path.join(import.meta.dirname, 'logo.svg'), 'utf8')).trimEnd();
    const header = (await fs.readFile(path.join(webDir, 'header.partial'), 'utf8')).trimEnd()
    .replace(/__logo__/g, () => logo);
    // A short content hash of the stylesheet, appended to its URL as a query so that a
    // deployment changing it busts the long-lived caches its response headers permit. An
    // unreadable stylesheet degrades to a constant version, so that pages, including error
    // pages reporting that very failure, can still be rendered.
    const styleVersion = await fs.readFile(path.join(import.meta.dirname, 'style.css'), 'utf8')
    .then(css => crypto.createHash('sha256').update(css).digest('hex').slice(0, 12))
    .catch(() => 'missing');
    sharedContent = {
      head: (await fs.readFile(path.join(webDir, 'head.partial'), 'utf8')).trimEnd()
      .replace(/__styleVersion__/g, styleVersion),
      header,
      // The home page gets the same header with its brand as its h1, not a link to itself.
      headerNL: header.replace('<a class="brand" href="/">Kilotest</a>', '<h1 class="brand">Kilotest</h1>'),
      footer: (await fs.readFile(path.join(webDir, 'footer.partial'), 'utf8')).trimEnd(),
      logo
    };
  }
  return sharedContent;
};
// Populates an HTML template file with named values.
export const populateFile = async (filePath: string, query: Record<string, string>): Promise<string> => {
  // Get the template.
  let answerPage = await fs.readFile(filePath, 'utf8');
  // Inject the markup shared by all templates.
  const shared = await getSharedContent();
  answerPage = answerPage
  .replace(/__head__/g, () => shared.head)
  .replace(/__headerNL__/g, () => shared.headerNL)
  .replace(/__header__/g, () => shared.header)
  .replace(/__footer__/g, () => shared.footer)
  .replace(/__logo__/g, () => shared.logo);
  // Replace its placeholders.
  Object.keys(query).forEach(param => {
    // A replacer function keeps $-patterns in a value from being interpreted.
    answerPage = answerPage.replace(new RegExp(`__${param}__`, 'g'), () => query[param]!);
  });
  return answerPage;
};
// Populates an index.html template in a directory with named values.
export const populateTemplate = (dirName: string, query: Record<string, string>): Promise<string> =>
  populateFile(path.join(dirName, 'index.html'), query);
// Returns the data from a POST request. Resolves null for an unrecognized content-type or a
// malformed JSON body; callers treat null as an unreadable request.
export const getPOSTData = (request: import('node:http').IncomingMessage): Promise<unknown> => new Promise(resolve => {
  const bodyParts: Buffer[] = [];
  request.on('data', chunk => {
    bodyParts.push(chunk);
  });
  request.on('end', () => {
    const {headers} = request;
    const contentType = String(headers['content-type'] || headers['body-type'] || '');
    if (contentType.startsWith('application/json')) {
      const bodyJSON = bodyParts.join('');
      try {
        resolve(JSON.parse(bodyJSON));
      }
      catch {
        resolve(null);
      }
    }
    else if (contentType.startsWith('application/x-www-form-urlencoded')) {
      const body = bodyParts.join('');
      const query = querystring.parse(body);
      resolve(query);
    }
    else {
      resolve(null);
    }
  });
});
// Makes a string HTML-safe.
export const htmlSafe = (string: string): string => string ? string
.replace(/&/g, '&amp;')
.replace(/</g, '&lt;')
.replace(/>/g, '&gt;')
.replace(/"/g, '&quot;')
.replace(/'/g, '&apos;')
: '';
// Returns whether a string is a job ID.
export const isJobID = (string: string): boolean => {
  return /^[a-z0-9]{3}$/.test(string);
};
// Returns whether a string is a time stamp.
export const isTimeStamp = (string: string): boolean => {
  return !!getDateString(string);
};
// Returns whether a string is a report identifier: the identifier of the job
// that produced the report, composed of the job's creation time stamp and its
// random suffix, joined with a hyphen (example: 260503T0432-x9z).
export const isReportID = (string: string): boolean => {
  const match = /^(\d{6}T\d{4})-([a-z0-9]{3})$/.exec(string);
  return !!match && isTimeStamp(match[1]!) && isJobID(match[2]!);
};
// Returns whether a string is a URL.
export const isURL = (string: string): boolean => {
  try {
    return string.startsWith('https://') && !!new URL(string);
  } catch {
    return false;
  }
};
// The ipaddr.js range labels, for each address family, that are not part of
// the public, globally routable address space and so must never be a testing
// target. Sourced from ipaddr.js's own IPv4/IPv6 SpecialRanges tables, which
// track the IANA special-purpose address registries (e.g. RFC 1918 private
// ranges, RFC 5737/3849 documentation ranges, RFC 6598 carrier-grade NAT,
// RFC 6890 link-local, including the 169.254.169.254 cloud-metadata address).
// A version bump of ipaddr.js is not pinned or specially reviewed here (this
// deployment always installs the latest of every dependency); instead, the
// isAllowedTarget/isAllowedRedirectTarget tests enumerate specific addresses
// in every one of these ranges, so a future release that narrowed this
// coverage would fail those tests rather than silently allowing an address
// that should be rejected.
const nonPublicIPv4Ranges = new Set([
  'unspecified', 'broadcast', 'multicast', 'linkLocal', 'loopback', 'carrierGradeNat', 'private', 'reserved'
]);
const nonPublicIPv6Ranges = new Set([
  'unspecified', 'linkLocal', 'multicast', 'loopback', 'uniqueLocal', 'deprecatedSiteLocal', 'discard',
  'rfc6145', 'rfc6052', '6to4', 'teredo', 'benchmarking', 'amt', 'as112v6', 'deprecatedOrchid', 'orchid2'
]);
// Returns whether an IP address (v4 or v6) is outside the public address
// space, i.e. is a loopback, private, link-local, or other reserved address
// that a public deployment should never intend to test.
const isNonPublicIP = (address: string): boolean => {
  let parsed;
  try {
    // process(), rather than parse(), so an IPv4-mapped IPv6 address (e.g.
    // ::ffff:10.0.0.5) is unwrapped and classified by its embedded IPv4 address.
    parsed = ipaddr.process(address);
  }
  catch {
    // Not a recognizable IP address, so treat it as non-public, i.e. as unsafe.
    return true;
  }
  const ranges = parsed.kind() === 'ipv4' ? nonPublicIPv4Ranges : nonPublicIPv6Ranges;
  return ranges.has(parsed.range());
};
// Returns whether ALLOW_INTERNAL_TARGETS opts this deployment in to testing
// pages at private, loopback, or link-local addresses. A deployment that
// intentionally runs a Testaro worker inside a private network to test
// intranet pages sets this to "true"; a public deployment, whose Testaro
// workers may run on hosts with access to their own cloud metadata service,
// leaves it unset so private addresses are rejected by default (fail safe).
const allowsInternalTargets = (): boolean => process.env.ALLOW_INTERNAL_TARGETS === 'true';
// The signature of dns.lookup with {all: true}, extracted so tests can inject
// a fake resolver and avoid depending on real network/DNS access.
type LookupAll = (hostname: string, options: {all: true}) => Promise<{address: string; family: number}[]>;
// The signature of a promisified child_process.execFile taking a file and an
// argument array, extracted so tests can inject a fake process runner and avoid
// depending on real subprocesses.
type ExecFile = (file: string, args: string[]) => Promise<{stdout: string | Buffer; stderr: string | Buffer}>;
const execFileAsync: ExecFile = promisify(execFile);
// Returns whether the host a URL resolves to consists only of addresses this
// deployment is configured to allow as testing targets. This governs where
// the Testaro browser is allowed to navigate, so it is the control against
// submitting (or, via a redirect, being routed to) an unintended internal
// target such as a cloud metadata service or another host on a private
// network. It is deliberately independent of the syntax check that isURL
// performs, because it requires a DNS lookup, and therefore an internal
// deployment can use it to check both a requested URL (at submission time)
// and the actual, possibly redirected, URL of a report (at report-ingestion
// time). The lookup parameter defaults to the real dns.lookup and exists so
// tests can inject a fake resolver.
export const isAllowedTarget = async (url: string, lookup: LookupAll = dns.lookup): Promise<boolean> => {
  // If this deployment allows internal targets, every syntactically valid URL is allowed.
  if (allowsInternalTargets()) {
    return true;
  }
  let hostname: string;
  try {
    // URL.hostname keeps the surrounding brackets of a literal IPv6 host (e.g.
    // "[::1]"), which net.isIP and dns.lookup both reject, so they are stripped here.
    hostname = new URL(url).hostname.replace(/^\[(.*)\]$/, '$1');
  } catch {
    return false;
  }
  // If the hostname is itself a literal IP address, check it directly.
  if (net.isIP(hostname)) {
    return !isNonPublicIP(hostname);
  }
  // Otherwise, resolve the hostname and reject it if any address it resolves
  // to is non-public, since a hostname can resolve to more than one address
  // and an attacker need control only one of them.
  try {
    const addresses = await lookup(hostname, {all: true});
    return addresses.length > 0 && addresses.every(({address}) => !isNonPublicIP(address));
  } catch {
    // An unresolvable hostname cannot be a usable testing target either way.
    return false;
  }
};
// Returns whether a URL, when actually requested, resolves through any
// redirects to a final response whose URL is an allowed target. isAllowedTarget
// only resolves DNS, so it cannot see an application-layer redirect (e.g. a
// legitimately resolving host issuing a 302 to a private address); this
// check is what can catch that at request time, before a job is ever queued.
// It cannot catch a redirect introduced after it runs, e.g. an attacker who
// reconfigures the target host once a request is accepted, so isAllowedReport
// remains the backstop that re-checks the URL a worker actually visited.
// Returns the URL to which a URL resolves through any redirects if that URL is an allowed target, or null otherwise. If this deployment allows internal targets, no request is made, and the URL itself is returned.
export const getAllowedRedirectURL = async (
  url: string, fetchImpl: typeof fetch = fetch, lookup: LookupAll = dns.lookup, execFileImpl: ExecFile = execFileAsync
): Promise<string | null> => {
  // If this deployment allows internal targets, every syntactically valid URL is
  // allowed, and no fetch is needed, consistent with isAllowedTarget's own early return.
  if (allowsInternalTargets()) {
    return url;
  }
  let finalURL: string;
  try {
    // redirect: 'follow' is the default, but named here because observing
    // where redirects lead is the entire purpose of this request.
    const response = await fetchImpl(url, {redirect: 'follow', signal: AbortSignal.timeout(10000)});
    finalURL = response.url;
  } catch {
    // A fetch failure does not prove the target disallowed: the edge protection
    // of a target may reject the HTTP client fetch is built on while tolerating
    // others (e.g. Akamai bot mitigation resetting the HTTP/2 streams of undici
    // for datacenter clients while passing curl), so curl is tried as a fallback
    // before the failure is accepted. Its --max-time limit matches the fetch
    // timeout, --proto and --proto-redir confine it to the protocols fetch would
    // follow (preventing e.g. a file: URL or redirect from reading a local
    // file), and -- ends option parsing so the URL cannot inject an option.
    try {
      const {stdout} = await execFileImpl('curl', [
        '-sLo', '/dev/null', '-w', '%{url_effective}', '--max-time', '10',
        '--proto', '=http,https', '--proto-redir', '=http,https', '--', url
      ]);
      finalURL = stdout.toString().trim();
    } catch {
      // An unreachable or errored target cannot be verified as safe either way.
      return null;
    }
  }
  return await isAllowedTarget(finalURL, lookup) ? finalURL : null;
};
// Returns whether a URL resolves through any redirects to an allowed target.
export const isAllowedRedirectTarget = async (
  url: string, fetchImpl: typeof fetch = fetch, lookup: LookupAll = dns.lookup, execFileImpl: ExecFile = execFileAsync
): Promise<boolean> => await getAllowedRedirectURL(url, fetchImpl, lookup, execFileImpl) !== null;
// Returns whether a string is the authorization code, the shared check every
// manager-facing page and action uses to gate a submission. Centralized so all call
// sites compare against process.env.AUTH_CODE the same way.
export const isValidAuthCode = (authCode: string | undefined | null): boolean => {
  return !!authCode && authCode === process.env.AUTH_CODE;
};
// Minifies a URL for duplicate detection: lowercases it, removes a www. label that begins its host, and removes a final slash. Lowercasing precedes the removal, so that the label is removed whatever its case, and the removal is limited to the start of the host, so that a www. elsewhere in the URL (as in /docs/www.pdf) is kept.
export const minifyURL = (url: string): string => url
.toLowerCase()
.replace(/^(https?:\/\/)www\./, '$1')
.replace(/\/$/, '');
// Sorts objects by a property value and returns the sorted array.
export const objectSort = <T extends Record<string, unknown>>(
  objects: T[],
  property: string,
  sortType: 'numericUp' | 'numericDown' | 'alpha'
): T[] => objects
.sort((a, b) => {
  // If the property values are numbers to be sorted in increasing order:
  if (sortType === 'numericUp') {
    // Sort by increasing numeric value.
    return Number(a[property]) - Number(b[property]);
  }
  // Otherwise, if they are numbers to be sorted in decreasing order:
  else if (sortType === 'numericDown') {
    // Sort by decreasing numeric value.
    return Number(b[property]) - Number(a[property]);
  }
  // Otherwise, if they are strings to be sorted alphabetically:
  else if (sortType === 'alpha') {
    // Sort alphabetically.
    return alphaCompare(String(a[property]), String(b[property]));
  }
  // Otherwise, do not sort.
  return 0;
});

// REPORT FUNCTIONS

// Returns the test acts of a report.
export const getTestActs = (report: UsableReport): AnnotatedAct[] =>
  report.acts.filter(act => act.type === 'test');
// Returns whether all URLs actually visited for a report are allowed targets.
// A URL submitted for testing can pass isAllowedTarget at submission time and
// still result in a report on a disallowed target, because the browser
// running in a worker can be redirected (possibly through DNS rebinding, so
// the same hostname resolves differently at fetch time) to a host this
// deployment does not allow as a testing target. Since each test act records
// the URL it actually visited (actualURL, defaulting to the requested URL of
// the job if a tool did not report one), checking every act here, right
// before a report is stored or served, is what actually closes that gap,
// independently of whatever happened during navigation.
export const isAllowedReport = async (
  report: Partial<Report>, lookup: LookupAll = dns.lookup
): Promise<boolean> => {
  const acts = Array.isArray(report.acts) ? report.acts : [];
  const testActs = acts.filter((act): act is AnnotatedAct => act?.type === 'test');
  const urlsVisited = new Set(
    testActs.map(act => act.actualURL ?? report.target?.url).filter((url): url is string => !!url)
  );
  for (const url of urlsVisited) {
    if (!(await isAllowedTarget(url, lookup))) {
      return false;
    }
  }
  return true;
};
// Returns the standard instances of a report's test acts, optionally filtered.
export const getTestActInstances = (
  report: UsableReport,
  filter: {violationsOnly?: boolean; issueID?: string; catalogIndex?: string | number} = {}
): {act: AnnotatedAct; instance: AnnotatedInstance}[] => {
  const pairs: {act: AnnotatedAct; instance: AnnotatedInstance}[] = [];
  // For each act of the report:
  for (const act of report.acts) {
    // If it is a test act:
    if (act.type === 'test') {
      // For each standard instance of its result:
      for (const instance of act.result?.standardResult?.instances ?? []) {
        if (
          (filter.violationsOnly && instance.outcome === 'cantTell')
          || (filter.issueID !== undefined && instance.issueID !== filter.issueID)
          || (filter.catalogIndex !== undefined && instance.catalogIndex !== filter.catalogIndex)
        ) {
          continue;
        }
        pairs.push({act, instance});
      }
    }
  }
  return pairs;
};
// Returns the path of an available report file.
export const getReportPath = (reportID: string): string => path
.join(reportsPath(), `${reportID}.json`);
// Returns whether a report is usable by Kilotest.
export const isUsableReport = (report: unknown): report is UsableReport => {
  // Cast to any for the property checks inside the guard — this is appropriate
  // for a type predicate that validates an unknown value at runtime.
  const r = report as any;
  // Return whether it has the type and properties required by Kilotest:
  return typeof r === 'object'
  && r !== null
  && typeof r.target?.what === 'string'
  && typeof r.target?.url === 'string'
  && Array.isArray(r.acts)
  && r.acts.every((act: any) =>
    typeof act === 'object'
    && typeof act.type === 'string'
    && act.type === 'test' ? Object.keys(ruleEngines).includes(act.which) : true
  )
  && typeof r.jobData === 'object'
  && r.jobData.endTime
  && !isNaN(getReportEndTime(r).getTime())
  && typeof r.catalog === 'object';
};
// Minimum age, in milliseconds, of the last modification of a report file for the
// file to be quarantined. A more recently modified file may still be being written
// by a worker or a reannotation, so quarantining it could mistake an incomplete write
// for a defect. Read at call time so tests can shrink it via REPORT_QUARANTINE_MIN_AGE_MS;
// a value of 0 disables the age check.
const quarantineMinAgeMs = () => getEnvMax('REPORT_QUARANTINE_MIN_AGE_MS', 60000);
// Moves a report file from the reports directory to the unusable-reports directory
// and alerts a manager, if the file exists and is old enough that it can no longer
// plausibly be mid-write. Called by getReport whenever a report proves defective, so
// that a defective report is quarantined rather than merely hidden from whichever
// listing encountered it. Never throws: a failure here must not displace the error
// that getReport is already reporting.
export const quarantineReport = async (reportID: string, defect: string): Promise<void> => {
  // Get the modification time of the report file. A missing file needs no move.
  const stat = await fs.stat(getReportPath(reportID)).catch(() => null);
  if (!stat) {
    return;
  }
  // Leave a recently modified file alone, since it may still be being written.
  if (Date.now() - stat.mtimeMs < quarantineMinAgeMs()) {
    return;
  }
  try {
    await fs.mkdir(unusableReportsPath(), {recursive: true});
    await fs.rename(
      getReportPath(reportID), path.join(unusableReportsPath(), `${reportID}.json`)
    );
  }
  catch (error: unknown) {
    // The report stays excluded regardless, so a failed move is only logged.
    console.error(`ERROR: Failed to quarantine report ${reportID} (${errorMessage(error)})`);
    return;
  }
  // Alert a manager, who can repair the report in place or delete it.
  await sendAlert(
    'Kilotest: unusable report',
    `Report ${reportID} is ${defect}. It was moved to the unusableReports directory, where a manager can repair or delete it.`
  );
};
// Returns a report, or an error object if it is missing, unreadable, unparsable, or
// unusable. A report that exists but cannot be read or is unusable is defective, so
// it is quarantined rather than merely rejected by whichever read encountered it.
// The error object carries missing: true when the report file is absent, so callers
// can answer requests for it as permanently gone rather than as invalid requests.
export const getReport = async (
  reportID: string
): Promise<UsableReport | {error: string; missing?: boolean}> => {
  try {
    const reportJSON = await fs.readFile(getReportPath(reportID), 'utf8');
    const report = JSON.parse(reportJSON);
    // If it is usable:
    if (isUsableReport(report)) {
      // Return it.
      return report;
    }
  } catch (error: unknown) {
    // The file exists but cannot be read or parsed, or is already missing.
    // quarantineReport ignores a missing file, so no existence check is needed here.
    await quarantineReport(reportID, 'unreadable or not JSON');
    return {
      error: `Report ${reportID} is missing, unreadable, or not JSON (${errorMessage(error)})`,
      missing: (error as NodeJS.ErrnoException).code === 'ENOENT'
    };
  }
  // The report was read but is not usable, so quarantine it.
  await quarantineReport(reportID, 'not usable');
  return {error: `Report ${reportID} is not usable`};
};
// Returns whether a getReport result is an error (rather than a usable report).
// A type predicate is used instead of `if (report.error)` because UsableReport
// inherits [key: string]: unknown from Report, making report.error type unknown
// and preventing TypeScript from narrowing based on truthiness.
export const isReportError = (
  r: UsableReport | {error: string; missing?: boolean}
): r is {error: string; missing?: boolean} => {
  return typeof (r as any).error === 'string';
};
// Adds issue IDs to the standard instances of a report object, in place, and alerts a
// manager about any rules that could not be classified into an issue. Operates on an
// already-obtained report; a caller that has one only by identifier (e.g. one already
// stored) should read it with getReport first, while a caller that has a report object
// directly (e.g. one just received and not yet stored) can annotate it before ever
// writing it.
export const annotateReportObject = async (report: UsableReport): Promise<void> => {
  const unclassifiableRules = new Set<string>();
  // For each standard instance of each of its test acts (all outcomes, including cantTell —
  // classification maps rules to issues regardless of outcome):
  for (const {act, instance} of getTestActInstances(report)) {
    const {ruleID} = instance;
    // Classify its rule.
    const issueID = getIssue(act.which!, ruleID);
    // If the rule was classifiable:
    if (issueID) {
      // Add the issue ID to the instance.
      instance.issueID = issueID;
    }
    // Otherwise, i.e. if it was not classifiable:
    else {
      // Add it to the set of unclassifiable rules.
      unclassifiableRules.add(`${act.which!}:${ruleID}`);
      // Remove any existing issue ID from the instance.
      delete instance.issueID;
    }
  }
  const issuelessRules = Array.from(unclassifiableRules).sort();
  // Update the issueless rules in the report.
  report.jobData.issuelessRules = issuelessRules;
  // If any rules were unclassifiable:
  if (issuelessRules.length) {
    // Alert a manager about them.
    await sendAlert(
      'Kilotest: unclassified rules violated',
      `Report ${report.id}: Violated rules in no issues:\n${issuelessRules.join('\n')}`
    );
  }
};
// Returns the size of a report, or null if the report does not exist.
export const getReportStats = async (reportID: string) => {
  let reportStat;
  try {
    reportStat = await fs.stat(path.join(reportsPath(), `${reportID}.json`));
  }
  catch {
    return null;
  }
  const reportSize = reportStat.size;
  return {reportSize};
};
// Returns the completion time of a report. This, not the time stamp in the job ID nor the
// file system time of the report file, is the time of a report. The date is invalid if the
// report has no valid completion time.
export const getReportEndTime = (report: {jobData?: {endTime?: string}}): Date => new Date(
  `20${report.jobData?.endTime}Z`
);

// Returns the page identifier of a report, or an empty string if it has none (as is true of a
// report from before the site/page migration that has been restored without being migrated).
export const getReportPageID = (report: unknown): string => {
  const pageID = (report as {sources?: {pageID?: unknown}}).sources?.pageID;
  return typeof pageID === 'string' ? pageID : '';
};
// Maximum length, in characters, of a prevention reason in a report extract.
export const preventionReasonMaxLength = 300;
// Returns the reasons why rule engines were prevented from testing, by rule-engine
// identifier, according to a report. Reasons come from many sources (rule engines,
// browsers, remote services) and may be non-strings, multi-line stack traces, or
// fragments of HTML, so each is converted to a string, its whitespace is collapsed, and
// it is truncated to the maximum length. Reasons are not made HTML-safe here; a
// consumer that renders them as HTML must do that. Preventions of the tests of
// individual Testaro rules are recorded elsewhere in a report and are not included.
export const getPreventions = (report: {jobData?: {preventions?: unknown}}): Record<string, string> => {
  const rawPreventions = report.jobData?.preventions;
  const preventions: Record<string, string> = {};
  // If the report has a preventions object:
  if (typeof rawPreventions === 'object' && rawPreventions !== null) {
    // For each prevention in it:
    for (const [ruleEngineID, rawReason] of Object.entries(rawPreventions)) {
      const reasonString = typeof rawReason === 'string' ? rawReason : JSON.stringify(rawReason) ?? '';
      const reason = normalizeSpace(reasonString);
      // Add the rule engine and the normalized reason to the result.
      preventions[ruleEngineID] = reason.length > preventionReasonMaxLength
        ? `${reason.slice(0, preventionReasonMaxLength - 1)}…`
        : reason;
    }
  }
  return preventions;
};
// Returns the identifiers of the rules whose individual tests were prevented, according to a report, in alphabetical order, by identifier of a rule engine whose test act records them in its rulePreventions property (in practice, only testaro, whose act otherwise continues with its other rules). An engine whose whole act was prevented is not included, because its prevention is recorded in the report preventions instead.
export const getRulePreventions = (report: UsableReport): Record<string, string[]> => {
  const preventedEngineIDs = Object.keys(getPreventions(report));
  const rulePreventions: Record<string, Set<string>> = {};
  // For each test act of a rule engine that was not prevented:
  for (const act of getTestActs(report).filter(act => !preventedEngineIDs.includes(act.which!))) {
    const actRulePreventions = act.data?.rulePreventions;
    // If the act records any preventions of individual rule tests:
    if (typeof actRulePreventions === 'object' && actRulePreventions !== null) {
      // Add their rule identifiers to the result.
      for (const ruleID of Object.keys(actRulePreventions)) {
        (rulePreventions[act.which!] ??= new Set()).add(ruleID);
      }
    }
  }
  return Object.fromEntries(
    Object.entries(rulePreventions).map(([engineID, ruleIDs]) => [engineID, Array.from(ruleIDs).sort()])
  );
};
// Returns an extract of an available report, or an error object if the report cannot
// be used. An extract exists to expose a report in listings, so it shares getReport's
// usability bar: a report too defective to expose must produce no extract. A report
// without a page identifier also produces no extract, because its page is unknown, but
// it is not quarantined, because rerunning the site/page migration gives it one.
export const getReportExtract = async (reportID: string): Promise<ReportExtract | {error: string}> => {
  const report = await getReport(reportID);
  // If the report is not usable:
  if (isReportError(report)) {
    // Return the reason.
    return report;
  }
  const pageID = getReportPageID(report);
  // If the report has no page identifier:
  if (!pageID) {
    // Return this.
    return {error: `Report ${reportID} has no page identifier`};
  }
  const {target, jobData} = report;
  const {what: description, url} = target;
  // Return an extract of it. Usability has already guaranteed these properties,
  // including a valid completion time.
  return {
    id: reportID,
    pageID,
    description,
    url,
    reportTime: getReportEndTime({jobData}).toISOString(),
    ruleEngineIDs: Array.from(new Set(getTestActs(report).map(act => act.which!))).sort(),
    preventions: getPreventions(report),
    rulePreventions: getRulePreventions(report)
  };
};
// The modification time and size of a file, used to decide whether data cached from it are current.
type FileStamp = {mtimeMs: number; size: number};
// Returns the stamp of a file, or a stamp equal to no other stamp if the file cannot be inspected.
const getFileStamp = (filePath: string): Promise<FileStamp> => fs
.stat(filePath)
.then(({mtimeMs, size}) => ({mtimeMs, size}), () => ({mtimeMs: NaN, size: NaN}));
// Returns whether two file stamps are equal.
const isSameStamp = (a: FileStamp, b: FileStamp): boolean => a.mtimeMs === b.mtimeMs && a.size === b.size;
// Cache of report extracts, keyed by report file path. Each entry records the modification
// time and size of the file when it was extracted, so an entry is reused only while the file
// is unchanged. Reports are mutable (e.g., reannotation rewrites all of them) and may be
// written, hidden, or deleted by any process, so the cache is validated against the files
// before every use rather than invalidated by the code that changes them.
const reportExtractCache = new Map<string, {stamp: FileStamp, extract: ReportExtract}>();
// Returns extracts of all available reports, ordered by page description and completion time.
export const getReportExtracts = async (onlyLatest: boolean = false): Promise<ReportExtract[]> => {
  const reportsDir = reportsPath();
  // Get the names and paths of the available report files.
  const reportFileNames = await readdirOrCreate(reportsDir, 'Reports directory');
  const reportFilePaths = reportFileNames.map(fileName => path.join(reportsDir, fileName));
  const reportFilePathSet = new Set(reportFilePaths);
  // Remove from the cache any report that is no longer available (e.g., hidden or deleted).
  for (const cachedPath of reportExtractCache.keys()) {
    if (!reportFilePathSet.has(cachedPath)) {
      reportExtractCache.delete(cachedPath);
    }
  }
  // Get the current stamps of the report files. A file that disappeared after the directory
  // was read gets a stamp that matches no cache entry, so it is reread, which fails and
  // removes it from the cache.
  const reportStamps = await Promise.all(reportFilePaths.map(getFileStamp));
  // Initialize an array of extracts.
  const extracts: ReportExtract[] = [];
  // For each report file:
  for (const [index, reportFileName] of reportFileNames.entries()) {
    const filePath = reportFilePaths[index]!;
    const stamp = reportStamps[index]!;
    const cached = reportExtractCache.get(filePath);
    // If its cached extract is current:
    if (cached && isSameStamp(cached.stamp, stamp)) {
      // Add a copy of the cached extract to the array.
      extracts.push({...cached.extract});
      continue;
    }
    // Otherwise, get a new extract of it. The stat precedes the read, so a change between
    // them leaves a stale modification time in the cache and causes a reread next time.
    const extract = await getReportExtract(reportFileName.slice(0, -5));
    // If this succeeded:
    if (!('error' in extract)) {
      // Cache it and add a copy of it to the array.
      reportExtractCache.set(filePath, {stamp, extract});
      extracts.push({...extract});
    }
    // Otherwise, i.e. if it failed:
    else {
      // Forget any outdated extract of it.
      reportExtractCache.delete(filePath);
    }
  }
  // Sort the extracts by page description and, secondarily, completion time.
  objectSort(extracts, 'reportTime', 'alpha');
  objectSort(extracts, 'description', 'alpha');
  // Get the latest extract about each page. Extracts about one page may have different
  // descriptions, so the latest is found by page identifier, not by adjacency; among
  // extracts with equal completion times, the last in the sorted order is the latest.
  const latestExtracts = new Map<string, ReportExtract>();
  for (const extract of extracts) {
    const latest = latestExtracts.get(extract.pageID);
    if (!latest || extract.reportTime >= latest.reportTime) {
      latestExtracts.set(extract.pageID, extract);
    }
  }
  // For each extract:
  for (const extract of extracts) {
    // If it is superseded:
    if (latestExtracts.get(extract.pageID) !== extract) {
      // Mark it as such.
      extract.superseded = true;
    }
  }
  // Return the array, excluding extracts of superseded reports if so specified.
  return onlyLatest ? extracts.filter(extract => !extract.superseded) : extracts;
};
// Returns extracts of all available reports about a page, from oldest to latest, or none if
// the page identifier is empty.
export const getPageReportExtracts = async (pageID: string): Promise<ReportExtract[]> => {
  const reportExtracts = await getReportExtracts();
  const pageExtracts = reportExtracts.filter(extract => pageID && extract.pageID === pageID);
  objectSort(pageExtracts, 'reportTime', 'alpha');
  return pageExtracts;
};
// Returns the violation data of a report and whether any of its instances, of any outcome, needs reannotation, because its rule is unclassified or its issue differs from the issue of its rule in the current classification.
const getReportViolations = (
  report: UsableReport
): {violations: ReportViolations; needsAttention: boolean} => {
  type MutableOutcomeViolations = {violators: Set<string>; count: number; unlocatedCount: number};
  const violations: Record<string, Record<string, {
    failed: MutableOutcomeViolations; cantTell: MutableOutcomeViolations;
  }>> = {};
  let needsAttention = false;
  // For each standard instance of each test act of the report:
  for (const {act, instance} of getTestActInstances(report)) {
    const engineID = act.which!;
    const {ruleID, catalogIndex, count, issueID} = instance;
    const ruleClass = getRuleClass(engineID, ruleID);
    // If its rule is unclassified or its annotation is out of date:
    if (!ruleClass || ruleClass.issueID !== issueID) {
      // Record this.
      needsAttention = true;
      continue;
    }
    // Otherwise, add the instance to the data on its rule and outcome.
    const ruleData = (violations[engineID] ??= {})[ruleClass.ruleKey] ??= {
      failed: {violators: new Set(), count: 0, unlocatedCount: 0},
      cantTell: {violators: new Set(), count: 0, unlocatedCount: 0}
    };
    const outcomeData = ruleData[instance.outcome === 'cantTell' ? 'cantTell' : 'failed'];
    const instanceCount = count ?? 1;
    outcomeData.count += instanceCount;
    // If the instance has a catalog index:
    if (catalogIndex !== undefined && catalogIndex !== null && catalogIndex !== '') {
      // Add it to the violators.
      outcomeData.violators.add(String(catalogIndex));
    }
    // Otherwise, i.e. if the instance has no catalog index:
    else {
      // Add its count to the unlocated count.
      outcomeData.unlocatedCount += instanceCount;
    }
  }
  return {violations, needsAttention};
};
// Error message returned while any latest report needs reannotation.
export const reannotationNeededMessage = 'These data are not currently available, because some reports have not yet been updated to the current classification of rules into issues';
// Cache of the violation data of latest reports, keyed by report file path and validated like the report-extract cache. The rule classification changes only when Kilotest restarts, which empties the cache, so whether a report needs reannotation is also cached.
const violationDataCache = new Map<string, {
  stamp: FileStamp; violations: ReportViolations; needsAttention: boolean;
}>();
// Returns the extract and violation data of the latest report about each page, or an error object if any of those reports cannot be read or needs reannotation. In the latter case, a manager is alerted. A consumer that infers from these data that a rule was passed relies on the assumptions in docs/decisions/012-rule-test-coverage.md about the jobs that Kilotest creates. If excludeExemplars is true, reports about pages of the exemplar site are excluded, for aggregations in which deliberately defective pages would masquerade as organic findings (see docs/decisions/013-exemplar-pages.md).
export const getViolationData = async (
  options: {excludeExemplars?: boolean} = {}
): Promise<ViolationData[] | {error: string}> => {
  let extracts = await getReportExtracts(true);
  // If the reports about exemplar pages are to be excluded:
  if (options.excludeExemplars) {
    // Dynamically imported, because registry.ts statically imports this module.
    const {getExemplarPageIDs, getRegistry} = await import('./registry.ts');
    const exemplarPageIDs = getExemplarPageIDs(await getRegistry());
    extracts = extracts.filter(({pageID}) => !exemplarPageIDs.has(pageID));
  }
  const reportFilePaths = extracts.map(({id}) => getReportPath(id));
  const reportFilePathSet = new Set(reportFilePaths);
  // Remove from the cache any report that is no longer a latest available report.
  for (const cachedPath of violationDataCache.keys()) {
    if (!reportFilePathSet.has(cachedPath)) {
      violationDataCache.delete(cachedPath);
    }
  }
  const reportStamps = await Promise.all(reportFilePaths.map(getFileStamp));
  const data: ViolationData[] = [];
  let needsAttention = false;
  // For each latest report:
  for (const [index, extract] of extracts.entries()) {
    const filePath = reportFilePaths[index]!;
    const stamp = reportStamps[index]!;
    let cached = violationDataCache.get(filePath);
    // If it has no current cached violation data:
    if (!cached || !isSameStamp(cached.stamp, stamp)) {
      // Get the report.
      const report = await getReport(extract.id);
      // If this failed:
      if (isReportError(report)) {
        // Forget any outdated data on it and return the reason.
        violationDataCache.delete(filePath);
        return report;
      }
      // Otherwise, cache its violation data. The stat precedes the read, so a change between
      // them leaves a stale stamp in the cache and causes a reread next time.
      cached = {stamp, ...getReportViolations(report)};
      violationDataCache.set(filePath, cached);
    }
    needsAttention ||= cached.needsAttention;
    data.push({extract, violations: cached.violations});
  }
  // If any latest report needs reannotation:
  if (needsAttention) {
    // Alert a manager and return an error.
    await sendAlert(
      'Kilotest: reannotation needed',
      'Some latest reports contain violations of unclassified rules or issue annotations that differ from the current rule classification. Use the reannotation form to identify and update them.'
    );
    return {error: reannotationNeededMessage};
  }
  return data;
};
// Returns the non-negative-integer value of an environment variable, or a default if the
// variable is unset, empty, or not a non-negative integer. Read at call time, not cached,
// so a variable set (e.g. in .env) after this module first loads still takes effect. Used
// by the "inbox full" caps below (test requests, tutorial comments, feature requests),
// which different Kilotest deployments' maintainers may reasonably want sized differently.
// A value of 0 means no limit, mirroring how these caps are checked (never reached).
export const getEnvMax = (name: string, defaultValue: number): number => {
  const raw = process.env[name];
  if (!raw) {
    return defaultValue;
  }
  const parsed = Number(raw);
  return Number.isInteger(parsed) && parsed >= 0 ? parsed : defaultValue;
};
// Returns a cap for display in an alert message: the cap itself, or "no limit" if the
// cap is 0.
export const describeMax = (max: number): string => max === 0 ? 'no limit' : String(max);
// Milliseconds between polls in awaitJob, and the maximum total milliseconds awaitJob
// waits before giving up. Both are read at call time (not cached), via environment
// variables, so tests can shrink them well below the real ~2-to-4-minute wait a
// production caller experiences; AWAIT_JOB_TIMEOUT_MS deliberately exceeds the
// documented "2 to 4 minutes" a caller is told to expect, leaving margin
// so a job that is genuinely still running is not mistaken for one that never will
// finish.
const awaitJobPollMs = () => getEnvMax('AWAIT_JOB_POLL_MS', 2000);
const awaitJobTimeoutMs = () => getEnvMax('AWAIT_JOB_TIMEOUT_MS', 5 * 60 * 1000);
// Result of awaitJob.
export type AwaitJobResult = 'completed' | 'failed' | 'timedOut' | 'notFound';
// Waits for a job created by submitTestRequest or approveTestRequest (or, in principle, any job in db/jobs/queue or
// db/jobs/claimed identified the same way) to leave the queue/claimed pipeline, by
// polling for the outcome Kilotest already records for it: a completed report at
// timeStamp-jobID.json (see index.ts's worker/report handler, which is the sole writer
// of that file), or the job's own file having moved to db/jobs/failed (see
// index.ts's processJobRequest and worker/report handler, which are the only
// code that reclassifies a job as failed). Returns 'notFound' immediately, without
// polling, if the identifier names neither a completed report nor a job anywhere in the
// queue/claimed/failed pipeline, since there is then nothing to wait for. No progress
// notifications are emitted during the wait; this is a pure bounded poll.
export const awaitJob = async (reportID: string): Promise<AwaitJobResult> => {
  const jobFileName = `${reportID}.json`;
  const pollMs = awaitJobPollMs();
  const timeoutMs = awaitJobTimeoutMs();
  const deadline = Date.now() + timeoutMs;
  // Returns the job's outcome if it is now determinable, or null if it is still pending.
  const checkOutcome = async (): Promise<AwaitJobResult | null> => {
    if (await getReportStats(reportID)) {
      return 'completed';
    }
    const jobNames = await getJobNames();
    // Whether a file is the job's or one of its shards' (see docs/decisions/016-sharding.md).
    const isOfJob = (fileName: string) => fileName === jobFileName
    || getParentJobID(fileName.replace(/\.json$/, '')) === reportID;
    const isOfShard = (fileName: string) => fileName !== jobFileName && isOfJob(fileName);
    // A job fails when it or any of its shards fails, or when its report, as merged from its shards' reports, is unusable.
    if (
      jobNames.failed.some(isOfJob)
      || (await readdirOrCreate(unusableReportsPath(), 'Unusable-reports directory')).some(isOfJob)
    ) {
      return 'failed';
    }
    if (
      [...jobNames.queue, ...jobNames.claimed].some(isOfJob)
      || (await readdirOrCreate(reportShardsPath(), 'Report-shards directory')).some(isOfShard)
    ) {
      return null;
    }
    // The identifier names neither a report nor a job anywhere in the pipeline.
    return 'notFound';
  };
  // If the job is not yet determinable, poll until it is or the deadline passes.
  let outcome = await checkOutcome();
  while (outcome === null && Date.now() < deadline) {
    await new Promise(resolve => setTimeout(resolve, pollMs));
    outcome = await checkOutcome();
  }
  return outcome ?? 'timedOut';
};

// METRICS FUNCTIONS

// Name of the cookie that excludes a browser's requests from usage metrics.
export const metricsExclusionCookieName = 'kilotestExclude';
// Returns the value that the metrics-exclusion cookie must have to be honored: a SHA-256
// hash of AUTH_CODE, not AUTH_CODE itself, so the secret is never placed in a long-lived
// browser cookie, and not a fixed value, since Kilotest's source is public and a fixed
// value would let anyone read it and exclude themselves from metrics at no cost.
export const getExclusionCookieValue = (): string =>
  crypto.createHash('sha256').update(process.env.AUTH_CODE ?? '').digest('hex');
// Concurrency lock for the `metrics.json` file.
const metricsLock = createLock();
// Returns the usage metrics, creating the file with zeroed counts if it does not yet exist.
export const getMetrics = async (): Promise<Metrics> => {
  let metricsJSON: string;
  try {
    metricsJSON = await fs.readFile(metricsPath(), 'utf8');
  }
  catch(error: unknown) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      const metrics: Metrics = {
        since: getNowStamp(), pageViews: {}, mcpToolCalls: {}, apiOperations: {}, managerActivity: {}
      };
      await fs.writeFile(metricsPath(), getJSON(metrics));
      return metrics;
    }
    throw new Error(`Metrics file not readable (${errorMessage(error)})`, {cause: error});
  }
  let metrics: Partial<Metrics>;
  try {
    metrics = JSON.parse(metricsJSON) as Partial<Metrics>;
  }
  catch(error: unknown) {
    throw new Error(`Metrics file not JSON (${errorMessage(error)})`, {cause: error});
  }
  // Backfill any category absent from a file written before that category existed,
  // so an older metrics.json (e.g. from before a schema change) remains readable.
  return {
    since: metrics.since ?? getNowStamp(),
    pageViews: metrics.pageViews ?? {},
    mcpToolCalls: metrics.mcpToolCalls ?? {},
    apiOperations: metrics.apiOperations ?? {},
    managerActivity: metrics.managerActivity ?? {}
  };
};
// Records an occurrence of a named event (a web page view, an MCP tool call, or an API
// operation call) in the usage metrics, creating the category and name if not yet present.
export function recordMetric(
  category: 'pageViews' | 'mcpToolCalls' | 'apiOperations', name: string
): Promise<void>;
// Records an outcome of a manager-page visit or submission (a distinct category from
// pageViews, so a spike in failed authCode attempts against a manager page is visible
// as a signal of suspected abuse, rather than being folded into ordinary page views).
export function recordMetric(
  category: 'managerActivity', name: string, outcome: 'ok' | 'error'
): Promise<void>;
export function recordMetric(
  category: 'pageViews' | 'mcpToolCalls' | 'apiOperations' | 'managerActivity',
  name: string,
  outcome?: 'ok' | 'error'
): Promise<void> {
  return metricsLock(async (): Promise<void> => {
    const metrics = await getMetrics();
    if (category === 'managerActivity') {
      const entry = metrics.managerActivity[name] ??= {ok: 0, error: 0};
      entry[outcome!]++;
    }
    else {
      metrics[category][name] = (metrics[category][name] ?? 0) + 1;
    }
    await fs.writeFile(metricsPath(), getJSON(metrics));
  });
}
// Resets all usage metrics to empty and since to now.
export const clearMetrics = (): Promise<Metrics> => metricsLock(async (): Promise<Metrics> => {
  const metrics: Metrics = {
    since: getNowStamp(), pageViews: {}, mcpToolCalls: {}, apiOperations: {}, managerActivity: {}
  };
  await fs.writeFile(metricsPath(), getJSON(metrics));
  return metrics;
});
