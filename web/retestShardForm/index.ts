/*
  index.ts
  Serves a form for retesting the failed shards of a sharded job, or the whole job (see docs/decisions/016-sharding.md).
*/

// IMPORTS

import {
  errorMessage,
  getJSON,
  getNowTime,
  getObject,
  htmlSafe,
  isValidAuthCode,
  populateTemplate,
  readdirOrCreate,
  reportShardsPath,
  unusableReportsPath,
  writeFileWhole
} from '../../util.ts';
import {getRegistry} from '../../registry.ts';
import {parseShardID} from '../../shard.ts';
import {createJob} from '../../testRequests.ts';
import type {JobOrigin} from '../../testRequests.ts';
import {claimedPath, failedPath, queuePath} from '../../worker/index.ts';
import fs from 'node:fs/promises';
import path from 'node:path';

// TYPES

// A sharded job with at least one report shard awaiting the others and at least one failed shard.
type RetestableJob = {
  jobID: string;
  n: number;
  // Indexes of its shards with reports in the report-shards directory.
  reported: number[];
  // Indexes of its shards with jobs in the failed-jobs directory.
  failed: number[];
};

// FUNCTIONS

// Returns the shard IDs, by job ID, of the shard files in a directory.
const getShardFiles = async (dirPath: string, label: string): Promise<Map<string, {n: number; indexes: number[]}>> => {
  const shardFiles = new Map<string, {n: number; indexes: number[]}>();
  for (const fileName of (await readdirOrCreate(dirPath, label)).sort()) {
    const shard = parseShardID(fileName.replace(/\.json$/, ''));
    if (shard) {
      const files = shardFiles.get(shard.jobID) ?? {n: shard.n, indexes: []};
      files.indexes.push(shard.m);
      shardFiles.set(shard.jobID, files);
    }
  }
  return shardFiles;
};
// Returns the retestable jobs, in ID order.
const getRetestableJobs = async (): Promise<RetestableJob[]> => {
  const reported = await getShardFiles(reportShardsPath(), 'Report-shards directory');
  const failed = await getShardFiles(failedPath(), 'Failed-jobs directory');
  return [...reported.entries()]
  .filter(([jobID]) => failed.has(jobID))
  .map(([jobID, {n, indexes}]) => ({jobID, n, reported: indexes, failed: failed.get(jobID)!.indexes}))
  .sort((a, b) => a.jobID.localeCompare(b.jobID));
};
// Returns the path of a shard file in a directory.
const shardPath = (dirPath: string, job: RetestableJob, m: number) => path.join(dirPath, `${job.jobID}-${m}of${job.n}.json`);
// Requeues the failed shards of a job, in index order, recording the intervention.
const retestShards = async (job: RetestableJob): Promise<string> => {
  const time = getNowTime();
  for (const m of job.failed) {
    const shardJob = await getObject(shardPath(failedPath(), job, m)) as {sources: Record<string, unknown>};
    shardJob.sources.intervention = {action: 'retestShards', time};
    // Write the job to the queue before removing it from the failed-jobs directory, so that a failure cannot lose it.
    await writeFileWhole(shardPath(queuePath(), job, m), getJSON(shardJob));
    await fs.unlink(shardPath(failedPath(), job, m));
  }
  return `Requeued shard${job.failed.length === 1 ? '' : 's'} ${job.failed.join(', ')} of job ${job.jobID}.`;
};
// Creates a new job to retest a whole job, with the request facts of its report shards, and discards the job's shards that are claimed or awaiting merger.
const retestJob = async (job: RetestableJob): Promise<string> => {
  const report = await getObject(shardPath(reportShardsPath(), job, job.reported[0]!)) as {
    sources: Record<string, any>;
  };
  const {sources} = report;
  const registry = await getRegistry();
  const page = registry.pages[sources.pageID];
  // If the page is no longer registered, the job cannot be retested.
  if (!page) {
    throw new Error(`page ${sources.pageID} is not registered`);
  }
  const siteID = page.sites[0]!;
  const origin: JobOrigin = {
    reason: sources.reason,
    requestTime: sources.requestTime,
    reviewImmediately: sources.reviewImmediately,
    // The retest is a manager's intervention (immediate only permits sharding); the provenance of the original approval is preserved, not overwritten by the intervention.
    approvedImmediately: sources.approvedImmediately ?? null,
    interface: sources.interface,
    approvalTime: sources.approvalTime,
    immediate: true,
    intervention: {action: 'retestJob', time: getNowTime(), jobID: job.jobID}
  };
  // Discard the old job's shards: claimed ones as failed, and reported ones as unusable.
  for (let m = 1; m <= job.n; m++) {
    await fs.rename(shardPath(claimedPath(), job, m), shardPath(failedPath(), job, m)).catch(() => {});
  }
  await fs.mkdir(unusableReportsPath(), {recursive: true});
  for (const m of job.reported) {
    await fs.rename(shardPath(reportShardsPath(), job, m), shardPath(unusableReportsPath(), job, m));
  }
  const newJobID = await createJob({
    siteID, siteName: registry.sites[siteID]!, pageID: sources.pageID, pageName: page.name, url: page.url
  }, origin);
  return `Created job ${newJobID} to retest job ${job.jobID}.`;
};
// Returns a form for retesting the failed shards of a sharded job, or the whole job. A GET request never processes a submission; only a POST request (the form's own submission) does.
export const answer = async (_: any, search: string, method: string) => {
  const searchParams = new URLSearchParams(search);
  const authCode = searchParams.get('authCode');
  const jobID = searchParams.get('job');
  const wholeJob = searchParams.has('wholeJob');
  let notice = '';
  let status = '';
  // If the form has been submitted with a job selected:
  if (method === 'POST' && jobID) {
    // If the authorization code is invalid:
    if (!isValidAuthCode(authCode)) {
      // Report the error, deliberately vague so as not to confirm to an attacker that the
      // authorization code specifically (as opposed to some other part of the request) is
      // what was wrong.
      return {status: 'error', message: 'Invalid request'};
    }
    const job = (await getRetestableJobs()).find(retestable => retestable.jobID === jobID);
    // If the job is not retestable (any more):
    if (!job) {
      notice = `Nothing was retested, because job ${jobID} has no report shard awaiting merger and failed shard. It may have been retested since the form was displayed.`;
    }
    else {
      try {
        status = await (wholeJob ? retestJob(job) : retestShards(job));
      }
      catch (error: unknown) {
        return {status: 'error', message: `Retesting job ${jobID} failed (${errorMessage(error)})`};
      }
    }
  }
  const jobs = await getRetestableJobs();
  const margin = ' '.repeat(10);
  const lines: string[] = [];
  // For each retestable job:
  for (const job of jobs) {
    const report = await getObject(shardPath(reportShardsPath(), job, job.reported[0]!)) as {
      target: {what: string; url: string};
    };
    const {what, url} = report.target;
    // Add a line about it, with a radio button.
    lines.push(
      `${margin}<p><label><input type="radio" name="job" value="${job.jobID}" required> <code>${job.jobID}</code>: “${htmlSafe(what)}” at <code>${htmlSafe(url)}</code>; reported shards ${job.reported.join(', ')} and failed shards ${job.failed.join(', ')} of ${job.n}</label></p>`
    );
  }
  const query: Record<string, string> = {
    jobs: lines.join('\n'),
    // Any message about an error is located at the top of the page, has the error class, which makes it conspicuous, and is focused, so that it is announced when the page is loaded.
    notice: notice
      ? `      <p role="alert" class="error" tabindex="-1" autofocus>${htmlSafe(notice)}</p>`
      : status ? `      <p role="status"><strong>${htmlSafe(status)}</strong></p>` : '',
    intro: jobs.length ? 'Choose a sharded job to retest.' : 'There are no sharded jobs to retest.',
    disabled: jobs.length ? '' : 'disabled'
  };
  return {
    status: 'ok',
    answerPage: await populateTemplate(import.meta.dirname, query)
  };
};
