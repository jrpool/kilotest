/*
  workerActivity.ts
  Tracks when each Testaro worker last requested a job, so that Kilotest can tell how many workers are active and therefore whether sharding a job can make it finish sooner (see docs/decisions/016-sharding.md). The record is kept in memory only, so after a restart no worker counts as active until it requests a job, and jobs are not sharded until then.
*/

// CONSTANTS

// Times of the latest job requests, by worker name.
const latestRequestTimes = new Map<string, number>();
// Period within which a worker that has requested a job counts as active.
const activityWindowMs = 10 * 60 * 1000;

// FUNCTIONS

// Records a job request by a worker.
export const recordJobRequest = (workerName: string, now = Date.now()): void => {
  latestRequestTimes.set(workerName, now);
};
// Returns the count of workers that have requested jobs within the activity window.
export const getActiveWorkerCount = (now = Date.now()): number => [...latestRequestTimes.values()]
.filter(time => now - time <= activityWindowMs)
.length;
// Forgets all job requests, as a restart does.
export const forgetJobRequests = (): void => {
  latestRequestTimes.clear();
};
