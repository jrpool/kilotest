/*
  index.ts
  Serves a form for requeueing failed jobs.
*/

// IMPORTS

import {
  errorMessage,
  getJSON,
  getObject,
  htmlSafe,
  isValidAuthCode,
  populateTemplate,
  readdirOrCreate,
  writeFileWhole
} from '../../util.ts';
import {failedPath, queuePath} from '../../worker/index.ts';
import fs from 'node:fs/promises';
import path from 'node:path';

// FUNCTIONS

// Returns a form for requeueing failed jobs. A GET request never processes a
// submission, regardless of its query string; only a POST request (the form's own
// submission) does. A submission naming any job that is not in the failed-jobs
// directory when submitted requeues nothing and is answered with the form and a
// message.
export const answer = async (_: any, search: string, method: string) => {
  const searchParams = new URLSearchParams(search);
  const authCode = searchParams.get('authCode');
  const jobNames = searchParams.getAll('job');
  // Returns the identifiers of the jobs in the failed-jobs directory, or an error object if the directory cannot be read.
  const getFailedIDs = async (): Promise<string[] | {error: string}> => {
    try {
      const fileNames = await readdirOrCreate(failedPath(), 'Failed-jobs directory');
      const jobIDs: string[] = [];
      for (const fileName of fileNames.filter(name => name.endsWith('.json'))) {
        // Omit any late report that has replaced a failed job (see worker/index.ts), which has job data and is not a job to requeue.
        const failedObject = await getObject(path.join(failedPath(), fileName)).catch(() => ({})) as {jobData?: unknown};
        if (!failedObject.jobData) {
          jobIDs.push(fileName.slice(0, -5));
        }
      }
      return jobIDs.sort();
    }
    catch (error: unknown) {
      return {error: `The failed-jobs directory cannot be read (${errorMessage(error)})`};
    }
  };
  const initialFailedIDs = await getFailedIDs();
  // If the failed-jobs directory cannot be read:
  if (!Array.isArray(initialFailedIDs)) {
    // Return why.
    return {status: 'error', message: initialFailedIDs.error};
  }
  let failedIDs: string[] = initialFailedIDs;
  let notice = '';
  let requeueNotice = '';
  // If the form has been submitted and any jobs are to be requeued:
  if (method === 'POST' && jobNames.length) {
    // If the authorization code is invalid:
    if (!isValidAuthCode(authCode)) {
      // Report the error, deliberately vague so as not to confirm to an attacker that the
      // authorization code specifically (as opposed to some other part of the request) is
      // what was wrong.
      return {
        status: 'error',
        message: 'Invalid request'
      };
    }
    // Requeueability is checked again here, not only when the form is displayed, because
    // the failed jobs may have changed since then (e.g. if another manager has requeued
    // one), so that a job that was failed when displayed may no longer be.
    const unrequeueableID = jobNames.find(jobName => !failedIDs.includes(jobName));
    // If any job to be requeued is not failed:
    if (unrequeueableID !== undefined) {
      // Requeue none, and prepare to say why.
      notice = `Nothing was requeued, because job ${unrequeueableID} is not in the failed-jobs directory. It may have been requeued, or the failed jobs may have changed, since the form was displayed.`;
    }
    // Otherwise, i.e. if they are all failed:
    else {
      try {
        // For each job to be requeued:
        for (const jobName of jobNames) {
          const job = await getObject(path.join(failedPath(), `${jobName}.json`)) as {sources?: Record<string, unknown>};
          // Restore the job to its pre-assignment state by removing the name of its
          // former assignee, which assignment writes afresh.
          delete job.sources?.['worker'];
          // Remove also the time of its former assignment and the record of why it failed.
          delete (job as Record<string, unknown>).claimTime;
          delete (job as Record<string, unknown>).failure;
          // Write the job to the queue before any removal from the failed-jobs
          // directory, so a failure during the move cannot lose it.
          await writeFileWhole(path.join(queuePath(), `${jobName}.json`), getJSON(job));
          await fs.unlink(path.join(failedPath(), `${jobName}.json`));
        }
      }
      // If this failed:
      catch (error: unknown) {
        // Return why.
        return {
          status: 'error',
          message: `Requeueing failed jobs failed (${errorMessage(error)})`
        };
      }
      // Prepare to say what was requeued.
      requeueNotice = `Requeued ${jobNames.length} job${jobNames.length === 1 ? '' : 's'}: ${jobNames.join(', ')}.`;
      // List the remaining failed jobs.
      failedIDs = await getFailedIDs() as string[];
    }
  }
  const lines: string[] = [];
  const margin = ' '.repeat(8);
  // For each failed job:
  for (const jobID of failedIDs) {
    let job;
    try {
      job = await getObject(path.join(failedPath(), `${jobID}.json`));
    }
    catch (error: unknown) {
      return {status: 'error', message: `Failed job ${jobID} cannot be used (${errorMessage(error)})`};
    }
    const {browserID, target, sources} = job as {
      browserID?: string;
      target: {what: string; url: string};
      sources?: {siteName?: string; pageName?: string; worker?: string};
    };
    const {siteName, pageName, worker} = sources ?? {};
    const title = siteName && pageName ? `${siteName} ${pageName}` : target.what;
    const workerNote = worker ? `; last worker “${htmlSafe(worker)}”` : '';
    // Add a line about it, with a requeueing checkbox.
    lines.push(
      `${margin}<p><label><input type="checkbox" name="job" value="${jobID}"> <code>${jobID}</code>: “${htmlSafe(title)}” at <code>${htmlSafe(target.url)}</code>${workerNote}${browserID ? `; browser ${htmlSafe(browserID)}` : ''}</label></p>`
    );
  }
  const anyFailed = lines.length > 0;
  const query: Record<string, string> = {
    jobs: lines.join('\n'),
    // Any message about an error is located at the top of the page, has the error class, which makes it conspicuous, and is focused, so that it is announced when the page is loaded.
    notice: notice
      ? `      <p role="alert" class="error" tabindex="-1" autofocus>${htmlSafe(notice)}</p>`
      : requeueNotice ? `      <p role="status"><strong>${htmlSafe(requeueNotice)}</strong></p>` : '',
    intro: anyFailed ? 'Choose the failed jobs to requeue.' : 'There are no failed jobs to requeue.',
    disabled: anyFailed ? '' : 'disabled'
  };
  // Return the populated page.
  return {
    status: 'ok',
    answerPage: await populateTemplate(import.meta.dirname, query)
  };
};
