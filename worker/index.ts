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
  getNowTime,
  getObject,
  getPreventions,
  getReportPath,
  isAllowedRedirectTarget,
  isAllowedReport,
  isReportID,
  jobsPath,
  readdirOrCreate,
  reportShardsPath,
  type UsableReport,
  unusableReportsPath,
  writeFileWhole
} from '../util.ts';
import {getReportDefects} from '../reportSchema.ts';
import {sendAlert} from '../alerts.ts';
import {checkBalancesForAlerts} from '../balances.ts';
import {getAbuseError, serveError} from '../requestKit.ts';
import {removeOrphans} from '../testRequests.ts';
import {getIdleActiveWorkerCount, recordJobRequest} from '../workerActivity.ts';
import {getShardID, mergeShardReports, parseShardID, partitionJob, type ShardableJob} from '../shard.ts';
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
const jobLock = createLock();
// Lock serializing the receipt of report shards, so that the reports of shards that arrive simultaneously are merged exactly once.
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
};

// CONSTANTS

// FUNCTIONS

// Reclassifies a job in a directory as failed, and then removes the registrations of any page left with no report or job (as a page whose first job fails is) and of any site left with no page.
const failJob = async (dirPath: string, jobFileName: string): Promise<void> => {
  await fs.rename(path.join(dirPath, jobFileName), path.join(failedPath(), jobFileName));
  await removeOrphans();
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
// Returns the published names of the Testaro workers. A worker without a name is omitted, since it cannot be authenticated.
export const getWorkerNames = (): string[] => Object.values(getWorkerCredentials())
.map(worker => (worker as {name?: unknown} | null)?.name)
.filter((name): name is string => typeof name === 'string' && name !== '');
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
// Processes a job request from a Testaro worker.
const processJobRequest = async (request: IncomingMessage, response: ServerResponse, workerName: string) => jobLock(async () => {
  // Record the request, which shows that the worker is active.
  recordJobRequest(workerName);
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
    // If its assignee is the worker:
    if (worker === workerName) {
      const messageEnd = `but has not completed job ${id}`;
      // Report this.
      await serveError({message: `${messageStart}${messageEnd}`}, response, false);
      // Reclassify the job as failed. No report was produced, so Kilotest has no
      // evidence about the cause of the abandonment, and a blind retry under
      // another browser type would be a guess; diagnosis belongs to the Kilotest
      // and Testaro logs.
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
      // Choose the first queued shard, so that the shards of a sharded job are performed together (see docs/decisions/016-sharding.md), or, if none is queued, the first queued job.
      const nextJobName = queuedJobNames.find(jobName => parseShardID(jobName.replace(/\.json$/, ''))) ?? queuedJobNames[0]!;
      // Get it.
      const nextJob = await getObject(path.join(queuePath(), nextJobName)) as ManagedJob;
      // If the job's target is no longer allowed, whether because its host now resolves
      // to a disallowed address or, more likely, because the host now redirects to one
      // (both possible if the target host was reconfigured, e.g. by an attacker, after
      // the request was accepted; a fetch-based check is used, rather than the cheaper
      // DNS-only isAllowedTarget, because this runs only when a job is actually queued,
      // which is rare, and a redirect introduced after acceptance is the likelier attack):
      if (!(await isAllowedRedirectTarget(nextJob.target.url))) {
        console.error(`ERROR: Queued job ${nextJob.id} is on a target this deployment does not allow`);
        // Alert a manager, since this indicates an attempted or accidental SSRF
        // rather than an ordinary usability problem with the target.
        await sendAlert(
          'Kilotest: queued job on disallowed target rejected',
          `Job ${nextJob.id} (${nextJob.target.what}) was never assigned to a worker because its target no longer resolves, directly or via a redirect, to an address this deployment allows (e.g. a private, loopback, or link-local address). The job was reclassified as failed.`
        );
        // Reclassify the job as failed, instead of assigning it or leaving it
        // queued. A rejection that is transient (e.g. an intermittent reset by
        // the edge protection of the target) is not retried automatically, since
        // Kilotest has no evidence that another attempt would fare differently.
        if (!nextJob.browserID) {
          await failDefectiveJob(queuePath(), nextJobName, nextJob);
        }
        else {
          await failJob(queuePath(), nextJobName);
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
        let assignedJob = nextJob;
        // If the job is the only queued job, is not a shard, specifies its shards, and another active worker is idle, shard it (see docs/decisions/016-sharding.md).
        if (
          queuedJobNames.length === 1
          && !parseShardID(nextJob.id)
          && nextJob.sources.shardStarts !== undefined
          && await getIdleActiveWorkerCount() >= 2
        ) {
          const [firstShard, ...otherShards] = partitionJob(nextJob as ManagedJob & ShardableJob);
          // Queue the shards after the first, in index order, to be assigned to the other workers.
          for (const shard of otherShards) {
            await writeFileWhole(path.join(queuePath(), `${shard.id}.json`), getJSON(shard));
          }
          console.log(`Job ${nextJob.id} (${nextJob.target.what}) was sharded into ${otherShards.length + 1} shards`);
          // Assign the first shard to the worker.
          assignedJob = firstShard!;
        }
        // Add the public worker name and the assignment time to the job, in properties Testaro does not read or alter.
        assignedJob.sources.worker = workerName;
        assignedJob.sources.assignmentTime = getNowTime();
        console.log(
          `Job ${assignedJob.id} (${assignedJob.target.what}) is being sent to the worker.`
        );
        // Assign the job to the worker.
        response.writeHead(200, {
          'content-type': 'application/json; charset=utf-8'
        });
        response.end(JSON.stringify(assignedJob));
        const messageEnd
        = `and job ${assignedJob.id} (${assignedJob.target.what}) was assigned to the worker`;
        console.log(`${messageStart}${messageEnd}`);
        // Save the job in the claimed-jobs directory.
        await writeFileWhole(
          path.join(claimedPath(), `${assignedJob.id}.json`), getJSON(assignedJob)
        );
        // Delete the queued job, whole or sharded, from the queue.
        await fs.unlink(path.join(queuePath(), nextJobName));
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
// Saves a report that Kilotest cannot use in the unusable-reports directory, for diagnosis, and returns the path of the saved file.
const saveUnusableReport = async (report: Partial<Report>, reportID: string): Promise<string> => {
  await fs.mkdir(unusableReportsPath(), {recursive: true});
  const reportPath = path.join(unusableReportsPath(), `${reportID}.json`);
  await writeFileWhole(reportPath, getJSON(report));
  return reportPath;
};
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
// Annotates and saves a usable report, checks the monetary balances, and alerts a manager if the report records any prevented test acts.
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
// Receives the usable report of a shard of a job (see docs/decisions/016-sharding.md): deletes the shard's job and, if the reports of all the other shards of the job are in the report-shards directory, merges them with this one into the report of the job, which is processed like an unsharded report, and deletes them; otherwise saves this one there.
const receiveReportShard = async (
  report: UsableReport, shardID: string, workerName: string, response: ServerResponse
): Promise<void> => {
  const {jobID, m, n} = parseShardID(shardID)!;
  await shardLock(async () => {
    await fs.unlink(path.join(claimedPath(), `${shardID}.json`));
    const heldNames = new Set(await readdirOrCreate(reportShardsPath(), 'Report-shards directory'));
    const siblingIDs = Array.from({length: n}, (_, index) => getShardID(jobID, index + 1, n))
    .filter(id => id !== shardID);
    // If the report of any other shard is missing, save this one to await it.
    if (siblingIDs.some(id => !heldNames.has(`${id}.json`))) {
      await writeFileWhole(path.join(reportShardsPath(), `${shardID}.json`), getJSON(report));
      console.log(`Testaro report ${shardID} (shard ${m} of ${n}) was received from worker ${workerName} and saved to await the other shards`);
      return;
    }
    // Otherwise, merge the reports of all the shards, in index order.
    const shards: UsableReport[] = [];
    for (let index = 1; index <= n; index++) {
      shards.push(index === m
        ? report
        : await getObject(path.join(reportShardsPath(), `${getShardID(jobID, index, n)}.json`)) as UsableReport);
    }
    const merged = mergeShardReports(shards, jobID) as UsableReport;
    const defects = getReportDefects(merged);
    // If the merged report is usable, process it like an unsharded report.
    if (!defects) {
      await saveReport(merged, jobID, String(merged.sources?.worker ?? workerName));
      console.log(`Testaro report ${jobID} was merged from ${n} shards`);
    }
    // Otherwise, save it for diagnosis and alert a manager.
    else {
      const savedPath = await saveUnusableReport(merged, jobID);
      await sendAlert(
        'Kilotest: unusable merged report',
        `The reports of the ${n} shards of job ${jobID} (${report.target.what}) were usable, but their merged report is not. It was saved for diagnosis in ${savedPath}. Defects of the report:\n${defects}`
      );
    }
    // Delete the reports of the other shards.
    for (const id of siblingIDs) {
      await fs.unlink(path.join(reportShardsPath(), `${id}.json`));
    }
  });
  // Acknowledge receipt.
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
      // If the job was actually assigned to this worker:
      if (typeof claimedJob === 'object' && claimedJob !== null && (claimedJob as {sources?: {worker?: string}}).sources?.worker === workerName) {
        // Get any deviations of the report from the schema of the parts of a report that Kilotest reads.
        const reportDefects = getReportDefects(reportObj);
        // If the report is on a target this deployment allows (a redirect during
        // navigation, possibly via DNS rebinding, can take a worker to a target that
        // was disallowed even though the originally submitted URL passed that check
        // at submission time):
        if (!(await isAllowedReport(reportObj))) {
          console.error(`ERROR: Report ${id} from worker ${workerName} is on a disallowed target`);
          // Save the report for diagnosis, never for publication.
          const savedPath = await saveUnusableReport(reportObj, id);
          // Alert a manager, since this indicates an attempted or accidental SSRF
          // rather than an ordinary usability problem with the report.
          await sendAlert(
            'Kilotest: report on disallowed target rejected',
            `Job ${id} from worker ${workerName} resulted in a visit to a target this deployment does not allow (e.g. a private, loopback, or link-local address), possibly via a redirect. The report was saved for diagnosis in ${savedPath} and the job was reclassified as failed.`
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
          // Save the report for diagnosis.
          const savedPath = await saveUnusableReport(reportObj, id);
          // Alert a manager, since the requester will get no report.
          await sendAlert(
            'Kilotest: aborted job failed',
            `Job ${id} (${description}) from worker ${workerName} was aborted (${abortMessage}). The report was saved for diagnosis in ${savedPath} and the job was reclassified as failed.`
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
          // If the report is of a shard, hold it or merge it with the held reports of the other shards of its job.
          if (parseShardID(id)) {
            await receiveReportShard(usableReport, id, workerName, response);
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
          // Save the report for diagnosis.
          const savedPath = await saveUnusableReport(reportObj, id);
          // Alert a manager, since an assigned job should never produce an unusable report.
          await sendAlert(
            'Kilotest: unusable report received',
            `Job ${id} from worker ${workerName} produced a report that Kilotest cannot use. The report was saved for diagnosis in ${savedPath} and the job was reclassified as failed. Defects of the report:\n${reportDefects}`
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
