/*
  index.ts
  Dispatches requests of the Testaro worker interface: job assignment and report
  acquisition, plus the job lifecycle they drive.
*/

// IMPORTS

/* c8 ignore start */
// c8 intermittently reports import lines as uncovered due to a range-merge
// artifact in its remapping of Node's type-stripped source.
import {
  annotateReportObject,
  createLock,
  errorMessage,
  getJobNames,
  getJSON,
  getObject,
  getPreventions,
  getEnvMax,
  getReportPath,
  isAllowedRedirectTarget,
  isAllowedReport,
  isReportID,
  jobsPath,
  type UsableReport,
  writeFileWhole
} from '../util.ts';
import {getReportDefects} from '../reportSchema.ts';
import {sendAlert} from '../alerts.ts';
import {checkBalancesForAlerts} from '../balances.ts';
import {getAbuseError, serveError} from '../requestKit.ts';
import {removeOrphans} from '../testRequests.ts';
import {getLogicalJobID, getShardSource, mergeShardReports, parseShardID} from '../shard.ts';
import fs from 'node:fs/promises';
import type {IncomingMessage, ServerResponse} from 'node:http';
import path from 'node:path';
import type {Report} from '../reportSchema.ts';
/* c8 ignore stop */

// CONSTANTS

// Paths of the job-state directories.
export const queuePath = () => path.join(jobsPath(), 'queue');
export const claimedPath = () => path.join(jobsPath(), 'claimed');
export const failedPath = () => path.join(jobsPath(), 'failed');
// Paths of the directories of the jobs and reports of shards whose reports are held until the reports of all shards of their job have been received (see shard.ts).
export const heldPath = () => path.join(jobsPath(), 'held');
export const shardReportsPath = () => path.join(jobsPath(), 'shardReports');
const jobLock = createLock();
// Lock serializing the holding, merging, and failing of shards, so that the reports of shards that arrive simultaneously are merged exactly once.
const shardLock = createLock();

// TYPES

// The properties of a job that Kilotest reads or alters between its creation and
// its completion or failure; its other properties are Testaro's and pass through
// untouched.
type ManagedJob = {
  id: string;
  browserID?: string;
  target: {what: string; url: string};
  sources: {worker?: string} & Record<string, unknown>;
  // When the job was assigned to a worker (ISO 8601), recorded in the claimed job only, not sent to the worker.
  claimTime?: string;
  // Why the job failed, recorded in a failed job only when it failed by exceeding the time limit.
  failure?: 'timeLimit';
};
// Maximum number of minutes that a claimed job may remain claimed before it is failed (configurable via JOB_TIME_LIMIT_MINUTES; 0 means no limit).
const jobTimeLimitMinutes = () => getEnvMax('JOB_TIME_LIMIT_MINUTES', 10);

// CONSTANTS

// FUNCTIONS

// Returns the names of the files in a directory that belong to the shards of a job.
const getShardFileNames = async (dirPath: string, jobID: string): Promise<string[]> => (
  await fs.readdir(dirPath).catch(() => [] as string[])
).filter(fileName => parseShardID(fileName.replace(/\.json$/, ''))?.jobID === jobID);
// Returns whether an object is a report rather than a job: a report has job data. The failed-jobs directory can contain reports: late reports of jobs that exceeded the time limit, and parked reports of shards whose jobs have failed shards.
const isReportObject = (object: unknown): boolean => !!(object as {jobData?: unknown} | null)?.jobData;
// Returns the names of the files in the failed-jobs directory that are jobs, not reports, of the shards of a job.
const getFailedShardJobNames = async (jobID: string): Promise<string[]> => {
  const jobNames: string[] = [];
  for (const fileName of await getShardFileNames(failedPath(), jobID)) {
    if (!isReportObject(await getObject(path.join(failedPath(), fileName)))) {
      jobNames.push(fileName);
    }
  }
  return jobNames;
};
// Parks the held reports of the shards of a job in the failed-jobs directory, since the job has a failed shard and therefore cannot be merged unless a manager requeues the failed shard. Each parked report replaces its shard's job there. The reports are kept, so that a requeued shard need not cause the other shards to be performed again.
const parkHeldShardReports = async (jobID: string): Promise<void> => shardLock(async () => {
  for (const fileName of await getShardFileNames(shardReportsPath(), jobID)) {
    await writeFileWhole(
      path.join(failedPath(), fileName), await fs.readFile(path.join(shardReportsPath(), fileName), 'utf8')
    );
    await fs.unlink(path.join(heldPath(), fileName)).catch(() => {});
    await fs.unlink(path.join(shardReportsPath(), fileName));
  }
});
// Reclassifies a job in a directory as failed, and then removes the registrations of any page left with no report or job (as a page whose first job fails is) and of any site left with no page. If the job is a shard, the held reports of the other shards of its job are parked with it. Its queued and claimed shards are left alone; their reports are parked when they are received.
const failJob = async (dirPath: string, jobFileName: string): Promise<void> => {
  await fs.rename(path.join(dirPath, jobFileName), path.join(failedPath(), jobFileName));
  const shard = parseShardID(jobFileName.replace(/\.json$/, ''));
  if (shard) {
    await parkHeldShardReports(shard.jobID);
  }
  await removeOrphans();
};
// Requeues a failed job, restoring it to its pre-assignment state. If the job is a shard, the parked reports of the other shards of its job are restored to the held state, so that the reports of all shards are merged when the requeued shard's report is received; restoration and requeueing are one transaction, so that no shard report can be received between them.
export const requeueFailedJob = async (jobName: string): Promise<void> => {
  const requeue = async () => {
    const job = await getObject(path.join(failedPath(), `${jobName}.json`)) as ManagedJob;
    // Remove the name of its former assignee, which assignment writes afresh, the time of its assignment, and the record of why it failed.
    delete job.sources?.worker;
    delete job.claimTime;
    delete job.failure;
    const shard = parseShardID(jobName);
    // If the job is a shard, restore the parked reports of the other shards of its job.
    if (shard) {
      for (const fileName of await getShardFileNames(failedPath(), shard.jobID)) {
        const content = await fs.readFile(path.join(failedPath(), fileName), 'utf8');
        if (isReportObject(JSON.parse(content))) {
          await fs.mkdir(shardReportsPath(), {recursive: true});
          await fs.mkdir(heldPath(), {recursive: true});
          await writeFileWhole(path.join(shardReportsPath(), fileName), content);
          // The held record of the shard is its report, which has the properties of its job that listings read.
          await writeFileWhole(path.join(heldPath(), fileName), content);
          await fs.unlink(path.join(failedPath(), fileName));
        }
      }
    }
    // Write the job to the queue before removing it from the failed-jobs directory, so that a failure during the move cannot lose it.
    await writeFileWhole(path.join(queuePath(), `${jobName}.json`), getJSON(job));
    await fs.unlink(path.join(failedPath(), `${jobName}.json`));
  };
  await (parseShardID(jobName) ? shardLock(requeue) : requeue());
};
// Reclassifies a defective job — one with no browser type, although every job is
// created as a modified copy of job.json, which specifies one — as failed, and
// alerts the maintainer by email, since the defect indicates corruption that
// should never occur.
const failDefectiveJob = async (dirPath: string, jobFileName: string, job: ManagedJob): Promise<void> => {
  await sendAlert(
    'Kilotest: defective job failed',
    `Job ${job.id} (${job.target.what}) has no browser type, although every job is created as a modified copy of job.json, which specifies one. The job was reclassified as failed.`
  );
  await failJob(dirPath, jobFileName);
};
// Gets the ID and secret from a request's HTTP Basic Authorization header, or null if the header
// is absent or malformed.
const getBasicAuth = (request: IncomingMessage) => {
  const header = request.headers['authorization'] || '';
  const match = header.match(/^Basic\s+(\S+)$/i);
  if (!match) {
    return null;
  }
  const decoded = Buffer.from(match[1]!, 'base64').toString('utf8');
  const sepIndex = decoded.indexOf(':');
  if (sepIndex === -1) {
    return null;
  }
  return {id: decoded.slice(0, sepIndex), secret: decoded.slice(sepIndex + 1)};
};
// Returns the credentials of the Testaro workers, by worker ID, from a JSON-object
// environment variable. Each worker ID maps to a secret (used only to authenticate the worker,
// never published) and a name (a non-secret label safe to publish, e.g. in report data and logs).
const getWorkerCredentials = () => {
  try {
    return JSON.parse(process.env.TESTARO_WORKERS || '{}');
  }
  catch (error) {
    console.error(`ERROR: TESTARO_WORKERS is not valid JSON (${errorMessage(error)})`);
    return {};
  }
};
// Gets the published name of a Testaro worker or null if not authenticated.
const getAuthorizedWorkerName = (request: IncomingMessage) => {
  const credentials = getBasicAuth(request);
  if (credentials) {
    const workerCredentials = getWorkerCredentials();
    const worker = workerCredentials[credentials.id];
    if (worker && worker.secret === credentials.secret && worker.name) {
      return worker.name;
    }
  }
  return null;
};
// Returns whether a claimed job has exceeded the time limit, measured from its claim time or, for a job claimed before claim times were recorded, from the modification time of its file.
const isOverTimeLimit = async (job: ManagedJob, jobFileName: string): Promise<boolean> => {
  const limitMinutes = jobTimeLimitMinutes();
  if (!limitMinutes) {
    return false;
  }
  let claimMs = job.claimTime ? Date.parse(job.claimTime) : NaN;
  if (Number.isNaN(claimMs)) {
    claimMs = (await fs.stat(path.join(claimedPath(), jobFileName))).mtimeMs;
  }
  return Date.now() - claimMs > limitMinutes * 60 * 1000;
};
// Fails a claimed job that has exceeded the time limit, recording why, and alerts a manager.
const failOverdueJob = async (job: ManagedJob, jobFileName: string): Promise<void> => {
  const limitMinutes = jobTimeLimitMinutes();
  console.error(`ERROR: Job ${job.id} exceeded the time limit of ${limitMinutes} minutes`);
  await sendAlert(
    'Kilotest: timed-out job failed',
    `Job ${job.id} (${job.target.what}) was claimed by worker ${job.sources.worker} and was not completed within ${limitMinutes} minutes. The job was reclassified as failed. If the worker later submits a usable report of it, the report will replace the failed job, for a manager to inspect.`
  );
  await writeFileWhole(path.join(claimedPath(), jobFileName), getJSON({...job, failure: 'timeLimit'}));
  await failJob(claimedPath(), jobFileName);
};
// Processes a job request from a Testaro worker.
const processJobRequest = async (request: IncomingMessage, response: ServerResponse, workerName: string) => jobLock(async () => {
  let clean = true;
  const messageStart = `Testaro worker ${workerName} requested a job, `;
  const jobNames = await getJobNames();
  const claimedJobNames = jobNames.claimed;
  // For each claimed job:
  for (const jobName of claimedJobNames) {
    // A claimed-job file can disappear between the directory listing above and this
    // read, because report submission (which deletes or reclassifies claimed jobs) is
    // not serialized by jobLock. That race is a normal, recoverable condition, so the
    // job is skipped rather than treated as defective; any other failure to read it
    // should never occur and is left to propagate.
    let job: unknown;
    try {
      job = await getObject(path.join(jobsPath(), 'claimed', jobName));
    }
    catch (error: unknown) {
      if (error instanceof Error && (error.cause as NodeJS.ErrnoException | undefined)?.code === 'ENOENT') {
        continue;
      }
      throw error;
    }
    const {id, sources} = job as {id: string, sources: {worker: string}};
    const {worker} = sources;
    // If the job has exceeded the time limit:
    if (await isOverTimeLimit(job as ManagedJob, jobName)) {
      // Fail it, recording why, so that a late report of it can still be received.
      await failOverdueJob(job as ManagedJob, jobName);
      // Check the next claimed job.
      continue;
    }
    // If its assignee is the worker:
    if (worker === workerName) {
      const messageEnd = `but has not completed job ${id}`;
      // Report this.
      await serveError({message: `${messageStart}${messageEnd}`}, response, false);
      // Reclassify the job as failed. No report was produced, so Kilotest has no
      // evidence about the cause of the abandonment, and a blind retry under
      // another browser type would be a guess; diagnosis belongs to the Kilotest
      // and Testaro logs and, if wanted, an explicit managerial requeue.
      if (!(job as ManagedJob).browserID) {
        await failDefectiveJob(claimedPath(), jobName, job as ManagedJob);
      }
      else {
        // Alert a manager, since an abandoned job indicates a failure that
        // produced no report and needs diagnosis and correction.
        await sendAlert(
          'Kilotest: abandoned job failed',
          `Job ${id} (${(job as ManagedJob).target.what}) was claimed by worker ${workerName}, which then requested a job again without ever submitting a report for it. The job was reclassified as failed.`
        );
        await failJob(claimedPath(), jobName);
      }
      clean = false;
      // Stop checking claimed jobs.
      break;
    }
  }
  // If no aborted-job error was found for the worker:
  if (clean) {
    const queuedJobNames = jobNames.queue;
    // If any jobs are queued:
    if (queuedJobNames.length) {
      const oldestJobName = queuedJobNames[0]!;
      // Get the first one.
      const firstJob = await getObject(path.join(queuePath(), oldestJobName)) as ManagedJob;
      // If the job's target is no longer allowed, whether because its host now resolves
      // to a disallowed address or, more likely, because the host now redirects to one
      // (both possible if the target host was reconfigured, e.g. by an attacker, after
      // the request was accepted; a fetch-based check is used, rather than the cheaper
      // DNS-only isAllowedTarget, because this runs only when a job is actually queued,
      // which is rare, and a redirect introduced after acceptance is the likelier attack):
      if (!(await isAllowedRedirectTarget(firstJob.target.url))) {
        console.error(`ERROR: Queued job ${firstJob.id} is on a target this deployment does not allow`);
        // Alert a manager, since this indicates an attempted or accidental SSRF
        // rather than an ordinary usability problem with the target.
        await sendAlert(
          'Kilotest: queued job on disallowed target rejected',
          `Job ${firstJob.id} (${firstJob.target.what}) was never assigned to a worker because its target no longer resolves, directly or via a redirect, to an address this deployment allows (e.g. a private, loopback, or link-local address). The job was reclassified as failed.`
        );
        // Reclassify the job as failed, instead of assigning it or leaving it
        // queued. A rejection that is transient (e.g. an intermittent reset by
        // the edge protection of the target) is not retried automatically, since
        // Kilotest has no evidence that another attempt would fare differently;
        // a manager can requeue the job once the cause is corrected.
        if (!firstJob.browserID) {
          await failDefectiveJob(queuePath(), oldestJobName, firstJob);
        }
        else {
          await failJob(queuePath(), oldestJobName);
        }
        // Respond as if no job were queued, rather than revealing anything about the rejected job.
        response.writeHead(200, {
          'content-type': 'application/json; charset=utf-8'
        });
        response.end(JSON.stringify({}));
        console.log(`${messageStart}but the queued job was on a disallowed target`);
      }
      // Otherwise, i.e. if the job's target is still allowed:
      else {
        // Add the public worker name to the job, in a property Testaro does not read or alter.
        firstJob.sources.worker = workerName;
        console.log(
          `Job ${firstJob.id} (${firstJob.target.what}) is being sent to the worker.`
        );
        // Assign the job to the worker.
        response.writeHead(200, {
          'content-type': 'application/json; charset=utf-8'
        });
        response.end(JSON.stringify(firstJob));
        const messageEnd
        = `and job ${firstJob.id} (${firstJob.target.what}) was assigned to the worker`;
        console.log(`${messageStart}${messageEnd}`);
        // Save the job in the claimed-jobs directory, with the time of its assignment.
        await writeFileWhole(
          path.join(claimedPath(), oldestJobName), getJSON({...firstJob, claimTime: new Date().toISOString()})
        );
        // Delete it from the queue.
        await fs.unlink(path.join(queuePath(), oldestJobName));
      }
    }
    // Otherwise, i.e. if no jobs are queued:
    else {
      response.writeHead(200, {
        'content-type': 'application/json; charset=utf-8'
      });
      // Send a no-jobs response to the worker.
      response.end(JSON.stringify({}));
      const messageEnd = 'but no job was in the queue';
      console.log(`${messageStart}${messageEnd}`);
    }
  }
});
// Alerts a manager if a report records any prevented test acts, since a
// prevention means an engine did not test the page and may indicate a
// correctable failure (e.g. edge protection blocking the engine, or an engine
// outage) rather than a property of the page.
const alertOnPreventions = async (
  report: UsableReport, reportID: string, workerName: string
): Promise<void> => {
  // Get the engines whose test acts were prevented, with their reasons.
  const preventions = Object.entries(getPreventions(report));
  // If any test act was prevented:
  if (preventions.length) {
    const details = preventions
    .map(([engineID, reason]) => `${engineID} (${reason || 'no reason given'})`)
    .join(', ');
    // Alert a manager.
    await sendAlert(
      'Kilotest: report with prevented test acts received',
      `Report ${reportID} (${report.target.what}, ${report.target.url}) from worker ${workerName} records ${preventions.length} prevented test act${preventions.length === 1 ? '' : 's'}: ${details}. The report was recorded.`
    );
  }
};
// Saves an annotated report, checks the monetary balances, alerts a manager about any prevented test acts, and returns nothing.
const saveReport = async (report: UsableReport, reportID: string, workerName: string): Promise<void> => {
  // Annotate the report before it is ever written, rather than writing it,
  // reading it back, annotating that copy, and writing it again: the read-back
  // could fail even though the just-written report is fine.
  await annotateReportObject(report);
  await writeFileWhole(getReportPath(reportID), getJSON(report));
  console.log(`Testaro report ${reportID} was annotated and saved`);
  // Check the monetary balances and send alerts if nearing exhaustion.
  await checkBalancesForAlerts(report);
  // Alert a manager if the report records any prevented test acts.
  await alertOnPreventions(report, reportID, workerName);
};
// Receives the usable report of a shard of a job (see shard.ts). If another shard of the job has failed, the report is parked in the failed-jobs directory, replacing its job, for use if a manager requeues the failed shard. Otherwise the report is held, with its job moved from the claimed to the held directory, and, if the reports of all shards of the job are then held, they are merged into the report of the job, which is saved, and the held jobs and reports are deleted. A merger that fails fails the job.
const receiveShardReport = async (
  report: UsableReport, shardID: string, workerName: string, response: ServerResponse
): Promise<void> => {
  const jobID = getLogicalJobID(shardID);
  const shardFileName = `${shardID}.json`;
  // Whether the report was parked because another shard of its job had failed, and whether a merger failed.
  let parked = false;
  let mergeFailed = false;
  await shardLock(async () => {
    // If another shard of the job has failed, park the report.
    if ((await getFailedShardJobNames(jobID)).length) {
      await writeFileWhole(path.join(failedPath(), shardFileName), getJSON(report));
      await fs.unlink(path.join(claimedPath(), shardFileName));
      parked = true;
      return;
    }
    // Hold the report and its job.
    await fs.mkdir(shardReportsPath(), {recursive: true});
    await fs.mkdir(heldPath(), {recursive: true});
    await writeFileWhole(path.join(shardReportsPath(), shardFileName), getJSON(report));
    await fs.rename(path.join(claimedPath(), shardFileName), path.join(heldPath(), shardFileName));
    console.log(`Testaro report ${shardID} of a shard of job ${jobID} was received from worker ${workerName} and held`);
    const shardCount = getShardSource(report)?.count ?? 0;
    const heldReportNames = await getShardFileNames(shardReportsPath(), jobID);
    // If the reports of all shards of the job are held:
    if (shardCount && heldReportNames.length >= shardCount) {
      const shardReports = await Promise.all(heldReportNames.map(
        async fileName => await getObject(path.join(shardReportsPath(), fileName)) as UsableReport
      ));
      // Order them by shard index, so that the shard with the most rule engines comes first.
      shardReports.sort((a, b) => (getShardSource(a)?.index ?? 0) - (getShardSource(b)?.index ?? 0));
      const workerNames = [...new Set(shardReports.map(shardReport => String(shardReport.sources?.worker ?? '')))];
      let mergedReport: UsableReport | null = null;
      let mergeError: string;
      try {
        mergedReport = mergeShardReports(shardReports, {id: jobID}) as UsableReport;
        // Give the merged report the sources of the job, without the shard identification, and the names of the workers of its shards.
        const jobSources: Record<string, unknown> = {...shardReports[0]!.sources};
        delete jobSources.shard;
        mergedReport.sources = {...jobSources, worker: workerNames.join(', ')};
        mergeError = getReportDefects(mergedReport);
      }
      catch (error: unknown) {
        mergeError = errorMessage(error);
      }
      // If the merger succeeded:
      if (mergedReport && !mergeError) {
        await saveReport(mergedReport, jobID, workerNames.join(', '));
        // Delete the held jobs and reports of the shards.
        for (const fileName of heldReportNames) {
          await fs.unlink(path.join(heldPath(), fileName)).catch(() => {});
          await fs.unlink(path.join(shardReportsPath(), fileName)).catch(() => {});
        }
        console.log(`Shard reports of job ${jobID} were merged, and the held shard jobs and reports were deleted`);
      }
      // Otherwise, i.e. if the merger failed:
      else {
        mergeFailed = true;
        console.error(`ERROR: Shard reports of job ${jobID} could not be merged (${mergeError})`);
        await sendAlert(
          'Kilotest: shard reports not merged',
          `The reports of the shards of job ${jobID} (${report.target.what}) could not be merged (${mergeError}). The shard reports were discarded and the shard jobs were reclassified as failed.`
        );
        for (const fileName of heldReportNames) {
          await fs.rename(path.join(heldPath(), fileName), path.join(failedPath(), fileName)).catch(() => {});
          await fs.unlink(path.join(shardReportsPath(), fileName)).catch(() => {});
        }
      }
    }
  });
  if (parked) {
    console.log(`Testaro report ${shardID} from worker ${workerName} was parked, because another shard of job ${jobID} has failed`);
  }
  // If a merger failed, remove any registration that the failure orphaned.
  if (mergeFailed) {
    await removeOrphans();
  }
  // Acknowledge receipt.
  response.setHeader('content-type', 'application/json; charset=utf-8');
  response.end(JSON.stringify({status: 'ok'}));
};
// Returns the failed job with an ID if it was assigned to a worker and failed by exceeding the time limit, or null otherwise.
const getOverdueJob = async (id: string, workerName: string): Promise<ManagedJob | null> => {
  let job: ManagedJob & {jobData?: unknown};
  try {
    job = await getObject(path.join(failedPath(), `${id}.json`)) as ManagedJob & {jobData?: unknown};
  }
  catch {
    return null;
  }
  // A failed job already replaced by a late report has job data and is not a job.
  return job.failure === 'timeLimit' && job.sources?.worker === workerName && !job.jobData ? job : null;
};
// Receives a report of a job that failed by exceeding the time limit. A report that would have been usable replaces the failed job in the failed-jobs directory, annotated, for a manager to inspect and, if appropriate, move to the reports directory; a manager is alerted either way. The failed job is otherwise left as it is.
const receiveLateReport = async (
  reportObj: Partial<Report>, job: ManagedJob, workerName: string, response: ServerResponse
): Promise<void> => {
  const id = job.id;
  // Get why the report is unusable, if it is.
  let defect = '';
  if (!(await isAllowedReport(reportObj))) {
    defect = 'it is on a target this deployment does not allow';
  }
  else if (reportObj.jobData?.aborted) {
    defect = `its job was aborted (${reportObj.jobData.abortMessage || 'no reason given'})`;
  }
  else {
    const reportDefects = getReportDefects(reportObj);
    if (reportDefects) {
      defect = `it does not conform to the report schema:\n${reportDefects}`;
    }
  }
  // If the report is unusable:
  if (defect) {
    console.error(`ERROR: Late report ${id} from worker ${workerName} was discarded because ${defect}`);
    await sendAlert(
      'Kilotest: late report discarded',
      `Worker ${workerName} submitted a report of job ${id} (${job.target.what}) after the job had failed by exceeding the time limit. The report was discarded because ${defect}.`
    );
    await serveError({message: `ERROR: Late report ${id} is not usable`}, response, false);
    return;
  }
  // Otherwise, replace the failed job with the report, with the sources of the job, annotated.
  const usableReport = reportObj as UsableReport;
  usableReport.sources = {...job.sources, worker: workerName};
  await annotateReportObject(usableReport);
  await writeFileWhole(path.join(failedPath(), `${id}.json`), getJSON(usableReport));
  console.log(`Late report ${id} from worker ${workerName} replaced its failed job`);
  await sendAlert(
    'Kilotest: late report received',
    `Worker ${workerName} submitted a report of job ${id} (${job.target.what}) after the job had failed by exceeding the time limit. The report replaced the failed job in the failed-jobs directory (jobs/failed/${id}.json). Inspect it and, if it is sound, move it to the reports directory.`
  );
  response.setHeader('content-type', 'application/json; charset=utf-8');
  response.end(JSON.stringify({status: 'ok'}));
};
// Handles a POST request to the worker interface: /worker/job requests a job
// assignment and /worker/report submits a report.
export const handleWorkerRequest = async (
  request: IncomingMessage,
  response: ServerResponse,
  pathTail: string,
  postData: unknown
): Promise<void> => {
  // Authenticate the worker and get its public name.
  const workerName = getAuthorizedWorkerName(request);
  // If this failed:
  if (!workerName) {
    // Report this.
    await serveError(
      {message: 'ERROR: Unauthorized worker request'}, response, false, 401
    );
    return;
  }
  // Get the requested service from the path.
  const service = pathTail;
  // If the service is job assignment:
  if (service === 'job') {
    // Process the job request as a transaction.
    await processJobRequest(request, response, workerName);
  }
  // Otherwise, if it is report acquisition:
  else if (service === 'report') {
    const {report} = postData as {report?: Report};
    const reportObj: Partial<Report> = report ?? {};
    const {id, target} = reportObj;
    const {what: description, url} = (target ?? {}) as Partial<NonNullable<Report['target']>>;
    // If the request is syntactically valid:
    if (id && (isReportID(id) || parseShardID(id)) && description && url) {
      // Get the job the report is from. A missing claimed-job file (the job was
      // never claimed, or was already completed) is a normal outcome, handled below
      // as if the job were not assigned to this worker; any other failure to read it
      // should never occur and is left to propagate.
      let claimedJob: unknown = null;
      try {
        claimedJob = await getObject(path.join(claimedPath(), `${id}.json`));
      }
      catch (error: unknown) {
        if (!(error instanceof Error && (error.cause as NodeJS.ErrnoException | undefined)?.code === 'ENOENT')) {
          throw error;
        }
      }
      // Whether the job is claimed by this worker, and, if not, the job if it was assigned to this worker but failed by exceeding the time limit.
      const isAssigned = typeof claimedJob === 'object' && claimedJob !== null && (claimedJob as {sources?: {worker?: string}}).sources?.worker === workerName;
      const overdueJob = isAssigned ? null : await getOverdueJob(id, workerName);
      // If the job was actually assigned to this worker:
      if (isAssigned) {
        // Get any deviations of the report from the schema of the parts of a report that Kilotest reads.
        const reportDefects = getReportDefects(reportObj);
        // If the report is on a target this deployment allows (a redirect during
        // navigation, possibly via DNS rebinding, can take a worker to a target that
        // was disallowed even though the originally submitted URL passed that check
        // at submission time):
        if (!(await isAllowedReport(reportObj))) {
          console.error(`ERROR: Report ${id} from worker ${workerName} is on a disallowed target`);
          // Alert a manager, since this indicates an attempted or accidental SSRF
          // rather than an ordinary usability problem with the report.
          await sendAlert(
            'Kilotest: report on disallowed target rejected',
            `Job ${id} from worker ${workerName} resulted in a visit to a target this deployment does not allow (e.g. a private, loopback, or link-local address), possibly via a redirect. The report was discarded and the job was reclassified as failed.`
          );
          // The job is reclassified as failed without a retry under another
          // browser type, because its browser already navigated to the
          // disallowed target, and a retry would repeat that navigation.
          // Reclassify the job as failed, instead of recording the disallowed report or
          // leaving the job claimed indefinitely.
          await failJob(claimedPath(), `${id}.json`);
          // Report the error.
          await serveError({message: `ERROR: Report ${id} is on a disallowed target`}, response, false);
        }
        // Otherwise, if the report is from an aborted job, whose test acts have no results, so that, if saved, it would be indistinguishable from a report of a page with no violations:
        else if (reportObj.jobData?.aborted) {
          const abortMessage = reportObj.jobData.abortMessage || 'no reason given';
          console.error(`ERROR: Report ${id} from worker ${workerName} is from an aborted job (${abortMessage})`);
          // Alert a manager, since the requester will get no report.
          await sendAlert(
            'Kilotest: aborted job failed',
            `Job ${id} (${description}) from worker ${workerName} was aborted (${abortMessage}). The report was discarded and the job was reclassified as failed.`
          );
          // The job is reclassified as failed without a retry under another browser
          // type, because Testaro aborts a job only when the job is invalid or when
          // launching a browser and visiting the target have failed after its own
          // retries under every browser type, so a retry would repeat them.
          await failJob(claimedPath(), `${id}.json`);
          // Report the error.
          await serveError({message: `ERROR: Report ${id} is from an aborted job`}, response, false);
        }
        // Otherwise, if the report conforms to the schema of the parts of a report that Kilotest reads (as any report of an assigned job should):
        else if (!reportDefects) {
          console.log(`Testaro report ${id} was received from worker ${workerName}`);
          // The conforming report becomes usable once annotated, which adds issue
          // identifiers to its instances, so it is typed as usable for annotation.
          const usableReport = reportObj as UsableReport;
          // Replace the sources of the report with those of the job, which Kilotest wrote, with the public worker name, discarding any property that the worker added, such as sources.agent, which Testaro's netWatch sets to the worker ID, a credential that must not be published.
          usableReport.sources = {...(claimedJob as ManagedJob).sources, worker: workerName};
          // If the report is of a shard, hold it and, if it completes its job, merge it with the held reports of the other shards.
          if (parseShardID(id)) {
            await receiveShardReport(usableReport, id, workerName, response);
            return;
          }
          // Annotate and save the report.
          await saveReport(usableReport, id, workerName);
          // Delete the job.
          await fs.unlink(path.join(claimedPath(), `${id}.json`));
          console.log(`Completed job ${id} deleted`);
          // Acknowledge receipt.
          response.setHeader('content-type', 'application/json; charset=utf-8');
          response.end(JSON.stringify({status: 'ok'}));
          console.log(
            `Testaro report ${id} was received from Testaro worker ${workerName}`
          );
        }
        // Otherwise, i.e. if the report is not usable by Kilotest:
        else {
          console.error(`ERROR: Report ${id} from worker ${workerName} is not usable (${reportDefects})`);
          // Alert a manager, since an assigned job should never produce an unusable report.
          await sendAlert(
            'Kilotest: unusable report received',
            `Job ${id} from worker ${workerName} produced a report that Kilotest cannot use. The job was reclassified as failed instead of being recorded. Defects of the report:\n${reportDefects}`
          );
          // The job is reclassified as failed without a retry under another browser
          // type, because a report that deviates from the schema is structurally
          // defective rather than a browser-specific failure, so a retry would
          // reproduce the same defects. (Failures that are browser-specific abort
          // the job in Testaro and are handled above.)
          if (!(claimedJob as ManagedJob).browserID) {
            await failDefectiveJob(claimedPath(), `${id}.json`, claimedJob as ManagedJob);
          }
          else {
            await failJob(claimedPath(), `${id}.json`);
          }
          // Report the error.
          await serveError({message: `ERROR: Report ${id} is not usable`}, response, false);
        }
      }
      // Otherwise, if the job was assigned to this worker but failed by exceeding the time limit:
      else if (overdueJob) {
        await receiveLateReport(reportObj, overdueJob, workerName, response);
      }
      // Otherwise, i.e. if the job was not assigned to this worker:
      else {
        await serveError(
          getAbuseError(
            request,
            `Worker ${workerName} submitted a report for job ${id}, which was not currently assigned to it`
          ),
          response,
          false
        );
      }
    }
    // Otherwise, i.e. if the request is syntactically invalid:
    else {
      await serveError({message: 'ERROR: Request invalid'}, response, false);
    }
  }
};
