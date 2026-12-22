/*
  workerActivity.ts
  Tracks when each Testaro worker last requested a job, so that Kilotest can tell how many workers are active and, from the claimed jobs, how many of those are idle, and therefore whether sharding a job can make it finish sooner (see docs/decisions/016-sharding.md), and alerts a manager whenever a worker has requested no job for 10 minutes, since it may have stopped operating or connecting to Kilotest, possibly while performing a job. The record is kept in memory only, so after a restart no worker counts as active until it requests a job, and jobs are not sharded until then; the silence of a worker that has not requested a job since the restart is measured from the restart.
*/

// IMPORTS

import {sendAlert} from './alerts.ts';
import {getJobNames, getObject, jobsPath} from './util.ts';
import path from 'node:path';

// CONSTANTS

// Times of the latest job requests, by worker name.
const latestRequestTimes = new Map<string, number>();
// Names of the workers about whose silence a manager has been alerted since their latest job requests.
const silenceAlertedWorkers = new Set<string>();
// Time from which the silence of a worker that has not requested a job is measured.
let monitoringStartTime = Date.now();
// Period within which a worker that has requested a job counts as active.
const activityWindowMs = 10 * 60 * 1000;
// Period between checks for silent workers.
const silenceCheckIntervalMs = 60 * 1000;

// FUNCTIONS

// Records a job request by a worker.
export const recordJobRequest = (workerName: string, now = Date.now()): void => {
  latestRequestTimes.set(workerName, now);
  // Permit a later alert about the silence of the worker.
  silenceAlertedWorkers.delete(workerName);
};
// Returns the names of the workers that have requested jobs within the activity window.
const getActiveWorkerNames = (now: number): string[] => [...latestRequestTimes.entries()]
.filter(([, time]) => now - time <= activityWindowMs)
.map(([workerName]) => workerName);
// Returns the count of workers that have requested jobs within the activity window.
export const getActiveWorkerCount = (now = Date.now()): number => getActiveWorkerNames(now).length;
// Returns the names of the workers to which claimed jobs or job shards are assigned, i.e. the workers currently performing jobs. A worker whose claimed job is abandoned counts as busy until it requests a job again, when the job is reclassified as failed.
export const getBusyWorkerNames = async (): Promise<Set<string>> => {
  const busyWorkerNames = new Set<string>();
  for (const jobName of (await getJobNames()).claimed) {
    let job: unknown;
    try {
      job = await getObject(path.join(jobsPath(), 'claimed', jobName));
    }
    catch (error: unknown) {
      // A claimed-job file can disappear after the directory listing, when its report is received; its worker is then not busy with it.
      if (error instanceof Error && (error.cause as NodeJS.ErrnoException | undefined)?.code === 'ENOENT') {
        continue;
      }
      throw error;
    }
    const worker = (job as {sources?: {worker?: unknown}} | null)?.sources?.worker;
    if (typeof worker === 'string') {
      busyWorkerNames.add(worker);
    }
  }
  return busyWorkerNames;
};
// Returns the count of workers that have requested jobs within the activity window and are not currently performing jobs.
export const getIdleActiveWorkerCount = async (now = Date.now()): Promise<number> => {
  const busyWorkerNames = await getBusyWorkerNames();
  return getActiveWorkerNames(now).filter(workerName => !busyWorkerNames.has(workerName)).length;
};
// Alerts a manager about each of the named workers that has requested no job within the activity window, unless a manager has already been alerted about it since its latest job request.
export const alertOnSilentWorkers = async (workerNames: string[], now = Date.now()): Promise<void> => {
  for (const workerName of workerNames) {
    const latestTime = latestRequestTimes.get(workerName);
    // If the worker has newly become silent:
    if (now - (latestTime ?? monitoringStartTime) > activityWindowMs && !silenceAlertedWorkers.has(workerName)) {
      // Prevent any later alert about it until it requests a job again.
      silenceAlertedWorkers.add(workerName);
      const since = latestTime === undefined
        ? `since Kilotest started at ${new Date(monitoringStartTime).toISOString()}`
        : `since ${new Date(latestTime).toISOString()}`;
      // Alert a manager.
      await sendAlert(
        'Kilotest: Testaro worker silent',
        `Testaro worker ${workerName} has requested no job ${since}, more than 10 minutes ago. It may have stopped operating or connecting to Kilotest, possibly while performing a job. No further alert about this worker will be sent until it requests a job again.`
      );
    }
  }
};
// Starts checking periodically for silent workers among those named by a function, and returns the timer, which does not keep the process alive.
export const startSilenceMonitor = (
  getWorkerNames: () => string[], intervalMs = silenceCheckIntervalMs
): NodeJS.Timeout => setInterval(() => {
  void alertOnSilentWorkers(getWorkerNames());
}, intervalMs).unref();
// Forgets all job requests and silence alerts, as a restart does.
export const forgetJobRequests = (now = Date.now()): void => {
  latestRequestTimes.clear();
  silenceAlertedWorkers.clear();
  monitoringStartTime = now;
};
