/*
  shard.ts
  Divides jobs into shards, which Testaro workers can perform simultaneously, and merges the reports of the shards of a job into the report of the job (see docs/decisions/016-sharding.md). The ID of a shard is the ID of its job followed by -<m>of<n>, where m is the 1-based index of the shard and n is the count of shards.
*/

// IMPORTS

/* c8 ignore start */
// c8 intermittently reports import lines as uncovered due to a range-merge
// artifact in its remapping of Node's type-stripped source.
import type {Act, Catalog, Report} from './reportSchema.ts';
/* c8 ignore stop */

// TYPES

// The parts of a shard ID.
export type ShardIDParts = {
  jobID: string;
  m: number;
  n: number;
};
// The properties of a job that sharding reads or alters; the others are copied unchanged.
export type ShardableJob = {
  id: string;
  acts: {type?: unknown; which?: unknown}[];
  sources?: {shardStarts?: unknown} & Record<string, unknown>;
} & Record<string, unknown>;

// FUNCTIONS

// Returns the ID of shard m of the n shards of a job.
export const getShardID = (jobID: string, m: number, n: number): string => `${jobID}-${m}of${n}`;

// Returns the parts of a shard ID, or null if the ID is not a shard ID.
export const parseShardID = (id: string): ShardIDParts | null => {
  const match = /^(\d{6}T\d{4}-[a-z0-9]{3})-([1-9]\d*)of([1-9]\d*)$/.exec(id);
  if (!match) {
    return null;
  }
  const m = Number(match[2]);
  const n = Number(match[3]);
  return n > 1 && m <= n ? {jobID: match[1]!, m, n} : null;
};

// Returns the ID of the job that a job or shard ID belongs to: the job ID of a shard ID, or the ID itself.
export const getParentJobID = (id: string): string => parseShardID(id)?.jobID ?? id;

// Returns the indexes of the acts at which the shards of a job begin, after the first, or null if the job's sources.shardStarts property is invalid. It is valid only if it is a non-empty array of strings that is a subsequence of the distinct rule engines of the test acts after the first test act.
const getShardBoundaries = (job: ShardableJob): number[] | null => {
  const shardStarts = job.sources?.shardStarts;
  if (!Array.isArray(shardStarts) || !shardStarts.length) {
    return null;
  }
  const testActIndexes = job.acts.flatMap((act, index) => act.type === 'test' ? [index] : []);
  const boundaries: number[] = [];
  let earliest = (testActIndexes[0] ?? job.acts.length) + 1;
  for (const engine of shardStarts) {
    // Find the first test act of the engine after the previous boundary.
    const index = testActIndexes.find(actIndex => actIndex >= earliest && job.acts[actIndex]!.which === engine);
    // If there is none, or the engine also has a test act at or before the previous boundary:
    if (
      index === undefined
      || testActIndexes.some(actIndex => actIndex < index && job.acts[actIndex]!.which === engine)
    ) {
      return null;
    }
    boundaries.push(index);
    earliest = index + 1;
  }
  return boundaries;
};

// Returns whether a job's sources.shardStarts property is valid.
export const isValidShardStarts = (job: ShardableJob): boolean => getShardBoundaries(job) !== null;

// Returns the shards of a job: one more than the length of its valid sources.shardStarts property, each with a copy of the job's other properties, its own ID, and the acts from its boundary to the next. Throws an error if the property is invalid.
export const partitionJob = <J extends ShardableJob>(job: J): J[] => {
  const boundaries = getShardBoundaries(job);
  if (!boundaries) {
    throw new Error(`Job ${job.id} has an invalid sources.shardStarts property`);
  }
  const starts = [0, ...boundaries];
  const n = starts.length;
  return starts.map((start, index) => ({
    ...structuredClone(job),
    id: getShardID(job.id, index + 1, n),
    acts: structuredClone(job.acts.slice(start, starts[index + 1]))
  }));
};

// Returns a number from an unknown value, or 0 if it is not a finite number.
const getNumber = (value: unknown): number => typeof value === 'number' && Number.isFinite(value) ? value : 0;

// Returns the job data of a report as a record.
const getJobData = (report: Report): Record<string, any> => report.jobData as Record<string, any>;

// Returns the checkpoints of a report, which Kilotest's schema does not declare.
const getCheckpoints = (report: Report): Record<string, any>[] => {
  const {checkpoints} = report as {checkpoints?: unknown};
  return Array.isArray(checkpoints) ? checkpoints : [];
};

// Job-data properties of each shard recorded in the sources.shards property of a merged report.
const shardJobDataKeys = [
  'tmpDir', 'startTime', 'endTime', 'elapsedSeconds', 'visitLatency', 'logCount', 'logSize', 'errorLogCount',
  'errorLogSize', 'prohibitedCount', 'visitRejectionCount', 'aborted', 'abortedAct', 'abortTime', 'abortMessage',
  'presses', 'amountRead'
];
// Job-data counts that a merged report sums over its shards.
const summedJobDataKeys = [
  'logCount', 'logSize', 'errorLogCount', 'errorLogSize', 'prohibitedCount', 'visitRejectionCount', 'presses', 'amountRead'
];
// Job-data durations whose maximum over the shards a merged report records, since the shards run simultaneously.
const maximalJobDataKeys = ['elapsedSeconds', 'visitLatency'];

// Returns the record of a shard in the sources.shards property of a merged report.
const getShardRecord = (shard: Report): Record<string, unknown> => {
  const jobData = getJobData(shard);
  const sources = (shard.sources ?? {}) as Record<string, unknown>;
  const recordJobData: Record<string, unknown> = {};
  for (const key of shardJobDataKeys) {
    if (key in jobData) {
      recordJobData[key] = jobData[key];
    }
  }
  const {elementCount, entryCount, checkpoints, text} = jobData.catalogData ?? {};
  recordJobData.catalogData = {
    elementCount,
    entryCount,
    checkpoints: {'0': {elementCount: checkpoints?.['0']?.elementCount, entryCount: checkpoints?.['0']?.entryCount}},
    text: {
      count: text?.count,
      countPercent: text?.countPercent,
      linkableCount: text?.linkableCount,
      linkablePercent: text?.linkablePercent
    }
  };
  return {
    id: shard.id,
    sources: {assignmentTime: sources.assignmentTime ?? null, worker: sources.worker ?? null},
    jobData: recordJobData
  };
};

// Returns the catalog data of a merged report, computed as Testaro computes it for an unsharded report.
const getCatalogData = (report: Report, elementCount: number): Record<string, unknown> => {
  const entries = Object.values(report.catalog);
  const entryCount = entries.length;
  const textCount = entries.filter(entry => entry.text).length;
  const linkableCount = entries.filter(entry => entry.textLinkable).length;
  const checkpoints: Record<string, unknown> = {};
  getCheckpoints(report).forEach(checkpoint => {
    checkpoints[String(checkpoint.index)] = {
      elementCount: checkpoint.elementCount,
      entryCount: entries.filter(entry => (entry as {checkpoint?: unknown}).checkpoint === checkpoint.index).length
    };
  });
  const tools: Record<string, {instanceCount: number; catalogCount: number; catalogPercent: number | null}> = {};
  for (const act of report.acts) {
    if (act.type === 'test' && act.which) {
      const toolData = tools[act.which] ??= {instanceCount: 0, catalogCount: 0, catalogPercent: null};
      for (const instance of act.result?.standardResult?.instances ?? []) {
        toolData.instanceCount++;
        if (instance.catalogIndex !== undefined && instance.catalogIndex !== '') {
          toolData.catalogCount++;
        }
      }
      if (toolData.instanceCount) {
        toolData.catalogPercent = Math.round(100 * toolData.catalogCount / toolData.instanceCount);
      }
    }
  }
  return {
    elementCount,
    entryCount,
    checkpoints,
    text: {
      count: textCount,
      countPercent: Math.round(100 * textCount / entryCount),
      linkableCount,
      linkablePercent: Math.round(100 * linkableCount / textCount)
    },
    tools
  };
};

// Returns the report of a job merged from the reports of all its shards, in index order. The shard with the greatest index is the base: its catalog keeps its indexes, and the merged report takes its properties except where ADR 016 specifies otherwise.
export const mergeShardReports = (shards: Report[], jobID: string): Report => {
  const base = shards.at(-1)!;
  const elementCount = Math.max(...shards.map(shard => getNumber(getJobData(shard).catalogData?.elementCount)));
  // Merge the catalogs, starting with the base catalog.
  const catalog: Catalog = structuredClone(base.catalog);
  const pathIndexes = new Map(Object.entries(catalog).map(([index, entry]) => [entry.pathID, index]));
  let nextIndex = Math.max(elementCount, ...Object.keys(catalog).map(index => Number(index) + 1));
  // Reassignments of the catalog indexes of each shard other than the base.
  const reassignments = shards.slice(0, -1).map(shard => {
    const reassignment = new Map<string, string>();
    const appended: string[] = [];
    // For each catalog entry of the shard, in insertion order:
    for (const [index, entry] of Object.entries(shard.catalog)) {
      const existingIndex = pathIndexes.get(entry.pathID);
      // If the merged catalog has an entry with the same path, use it in place of this one.
      if (existingIndex !== undefined) {
        reassignment.set(index, existingIndex);
      }
      // Otherwise, append this one with a new index.
      else {
        const newIndex = String(nextIndex++);
        catalog[newIndex] = structuredClone(entry);
        pathIndexes.set(entry.pathID, newIndex);
        reassignment.set(index, newIndex);
        appended.push(newIndex);
      }
    }
    // Change the heading indexes of the appended entries to the merged catalog's, or remove one whose heading the shard's catalog lacks.
    for (const newIndex of appended) {
      const entry = catalog[newIndex] as Record<string, unknown>;
      if (entry.headingIndex) {
        entry.headingIndex = reassignment.get(String(entry.headingIndex)) ?? '';
      }
    }
    return reassignment;
  });
  // Concatenate the acts, changing the catalog indexes of the instances of the shards other than the base.
  const acts: Act[] = shards.flatMap((shard, shardIndex) => shard.acts.map(act => {
    const reassignment = reassignments[shardIndex];
    const instances = act.result?.standardResult?.instances;
    if (!reassignment || !instances) {
      return structuredClone(act);
    }
    const copy = structuredClone(act);
    copy.result!.standardResult!.instances = instances.map(instance => {
      const newIndex = instance.catalogIndex === undefined ? undefined : reassignment.get(String(instance.catalogIndex));
      return newIndex === undefined ? {...instance} : {...instance, catalogIndex: newIndex};
    });
    return copy;
  }));
  // Derive the sources.
  const shardSources = shards.map(shard => (shard.sources ?? {}) as Record<string, any>);
  const assignmentTimes = shardSources.map(sources => sources.assignmentTime).filter(time => typeof time === 'string').sort();
  const intervention = shardSources.map(sources => sources.intervention).filter(value => value !== undefined).at(-1);
  const sources: Record<string, unknown> = {
    ...structuredClone(base.sources),
    worker: shardSources.map(sources => sources.worker ?? '').join('&'),
    assignmentTime: assignmentTimes[0] ?? null,
    ...(intervention === undefined ? {} : {intervention}),
    shards: shards.map(getShardRecord)
  };
  // Derive the job data.
  const jobDatas = shards.map(getJobData);
  const jobData: Record<string, any> = structuredClone(getJobData(base));
  const startTimes = jobDatas.map(data => data.startTime).filter(time => typeof time === 'string').sort();
  if (startTimes.length) {
    jobData.startTime = startTimes[0];
  }
  // Every usable report has an end time, which the schema requires.
  jobData.endTime = jobDatas.map(data => String(data.endTime)).sort().at(-1);
  for (const key of summedJobDataKeys) {
    jobData[key] = jobDatas.reduce((sum, data) => sum + getNumber(data[key]), 0);
  }
  for (const key of maximalJobDataKeys) {
    jobData[key] = Math.max(...jobDatas.map(data => getNumber(data[key])));
  }
  jobData.toolTimes = Object.assign({}, ...jobDatas.map(data => data.toolTimes ?? {}));
  jobData.preventions = Object.assign({}, ...jobDatas.map(data => data.preventions ?? {}));
  const report = {...structuredClone(base), id: jobID, sources, acts, catalog, jobData} as Report;
  // Make the first checkpoint list the merged test acts.
  const [checkpoint] = getCheckpoints(report);
  if (checkpoint) {
    checkpoint.elementCount = elementCount;
    checkpoint.testActs = acts.flatMap((act, index) => act.type === 'test' ? [index] : []);
  }
  jobData.catalogData = getCatalogData(report, elementCount);
  return report;
};
