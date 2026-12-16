/*
  shard.ts
  Divides jobs into shards and merges the reports of the shards of a job into one report. A sharded job is a job whose test acts are divided among jobs (shards) that Testaro workers can perform simultaneously. Sharding is on when the SHARD_JOBS environment variable is true. The ID of a shard is the ID of its job (the ID of the report that the merger produces) followed by a hyphen and the shard's 1-based index, as in 261216T1545-ftt-2; the job itself has no file of its own while its shards are being performed. Each shard report has its own catalog, built from its own load of the page, and its standard instances cite elements by index in that catalog. Merging unites the catalogs, treating entries with the same XPath (pathID) and tag name as the same element, gives an entry a new index when its index is already taken by a different element, and changes the catalog indexes of the standard instances that cite a moved entry.
*/

// IMPORTS

/* c8 ignore start */
// c8 intermittently reports import lines as uncovered due to a range-merge
// artifact in its remapping of Node's type-stripped source.
import type {Act, Catalog, Report} from './reportSchema.ts';
/* c8 ignore stop */

// TYPES

// Job-data properties that describe the duration of a shard and are recorded per shard.
const shardDurationKeys = ['elapsedSeconds', 'visitLatency'] as const;
// Data on a shard of a merged report.
export type ShardData = {
  // ID of the shard report.
  id: string;
} & Partial<Record<typeof shardDurationKeys[number], unknown>>;
// Statistics of a merger, added to the merged report as jobData.shardMerge.
export type ShardMergeData = {
  // The shards, in merger order.
  shards: ShardData[];
  // Count of entries of later shards that matched (by XPath and tag name) entries already in the merged catalog.
  matchedCount: number;
  // Count of those matched entries whose texts differed, which may mean that an insertion or deletion made different elements share an XPath.
  textMismatchCount: number;
  // Count of entries of later shards whose indexes were taken by different elements and were therefore given new indexes.
  remappedCount: number;
};
// Options of a merger.
export type ShardMergeOptions = {
  // ID of the merged report.
  id: string;
};
// The identification of a shard, recorded in the sources of its job and report.
export type ShardSource = {
  // ID of the job that the shard belongs to.
  jobID: string;
  // 1-based index of the shard.
  index: number;
  // Count of the shards of the job.
  count: number;
};
// The properties of a job that sharding reads or alters; the others pass through untouched.
export type ShardableJob = {
  id: string;
  acts: {type?: unknown; which?: unknown}[];
  sources?: Record<string, unknown>;
} & Record<string, unknown>;

// FUNCTIONS

// Returns whether sharding is on.
export const shardsEnabled = (): boolean => process.env.SHARD_JOBS === 'true';

// Returns the ID of a shard of a job.
export const getShardID = (jobID: string, index: number): string => `${jobID}-${index}`;

// Returns the job ID and index of a shard ID, or null if the ID is not a shard ID. The job ID is not validated here.
export const parseShardID = (id: string): {jobID: string; index: number} | null => {
  const match = /^(.+)-([1-9])$/.exec(id);
  return match && /^\d{6}T\d{4}-[a-z0-9]{3}$/.test(match[1]!)
    ? {jobID: match[1]!, index: Number(match[2])}
    : null;
};

// Returns the ID of the job that a job or shard ID belongs to: the job ID of a shard ID, or the ID itself.
export const getLogicalJobID = (id: string): string => parseShardID(id)?.jobID ?? id;

// Returns the shard source of a job or report, or null if it is not a shard.
export const getShardSource = (jobOrReport: {sources?: unknown}): ShardSource | null => {
  const shard = (jobOrReport.sources as {shard?: Partial<ShardSource>} | undefined)?.shard;
  return shard
    && typeof shard.jobID === 'string'
    && typeof shard.index === 'number'
    && typeof shard.count === 'number'
    ? shard as ShardSource
    : null;
};

// Returns the shards of a job, or an empty array if the job cannot be sharded. A job can be sharded if all its acts are test acts and it has both a testaro act and another test act. The first shard has the acts other than testaro acts, so that it has the most rule engines and its catalog entries are kept in the merger; the second has the testaro acts, which take about as long as all the others.
export const getShardJobs = (job: ShardableJob): ShardableJob[] => {
  const {acts} = job;
  if (!acts.every(act => act.type === 'test')) {
    return [];
  }
  const actGroups = [
    acts.filter(act => act.which !== 'testaro'),
    acts.filter(act => act.which === 'testaro')
  ];
  if (actGroups.some(group => !group.length)) {
    return [];
  }
  return actGroups.map((groupActs, groupIndex) => {
    const index = groupIndex + 1;
    const shard: ShardSource = {jobID: job.id, index, count: actGroups.length};
    return {
      ...structuredClone(job),
      id: getShardID(job.id, index),
      acts: structuredClone(groupActs),
      sources: {...job.sources, shard}
    };
  });
};

// Returns the identity of a catalog entry: elements with the same XPath and tag name are treated as the same element.
const getEntryIdentity = (entry: {pathID: string; tagName: string}): string => `${entry.tagName}\n${entry.pathID}`;

// Returns a number from an unknown value, or 0 if it is not a finite number.
const getNumber = (value: unknown): number => typeof value === 'number' && Number.isFinite(value) ? value : 0;

// Returns the checkpoints of a report, which Kilotest's schema does not declare.
const getCheckpoints = (report: Report): Record<string, unknown>[] => {
  const {checkpoints} = report as {checkpoints?: unknown};
  return Array.isArray(checkpoints) ? checkpoints as Record<string, unknown>[] : [];
};

// Returns the description of a reason why reports cannot be merged, or an empty string if they can be.
export const getMergeObstacle = (shards: Report[]): string => {
  if (shards.length < 2) {
    return 'Fewer than 2 shard reports';
  }
  const [base] = shards as [Report, ...Report[]];
  for (const shard of shards) {
    if (shard.target.url !== base.target.url) {
      return `Shard ${shard.id} has target ${shard.target.url}, not ${base.target.url}`;
    }
    // A shard with more than 1 checkpoint has page states reached by interaction, whose catalogs differ from shard to shard.
    if (getCheckpoints(shard).length > 1) {
      return `Shard ${shard.id} has more than 1 checkpoint`;
    }
  }
  return '';
};

// Merges the catalogs of the shard reports and returns the merged catalog, the remapping of the catalog indexes of each shard, and statistics. Entries of the first shard keep their indexes. An entry of a later shard keeps its index if it matches an entry already at that index or the index is free; it takes the index of a matching entry at another index if one exists; otherwise it gets the next unused index.
export const mergeCatalogs = (shards: Report[]): {
  catalog: Catalog;
  remappings: Map<string, string>[];
  stats: Omit<ShardMergeData, 'shards'>;
} => {
  const catalog: Catalog = {};
  // Index of the first merged-catalog entry with each identity.
  const identityIndexes = new Map<string, string>();
  const remappings: Map<string, string>[] = [];
  const stats = {matchedCount: 0, textMismatchCount: 0, remappedCount: 0};
  // Get the first index that no shard uses and that is not less than any shard's element count, so that a new index cannot collide with an index that any shard assigned.
  let nextIndex = Math.max(
    0,
    ...shards.flatMap(shard => Object.keys(shard.catalog).map(index => Number(index) + 1)),
    ...shards.map(shard => getNumber(
      (shard.jobData as {catalogData?: {elementCount?: unknown}}).catalogData?.elementCount
    ))
  );
  // For each shard:
  shards.forEach((shard, shardIndex) => {
    const remapping = new Map<string, string>();
    remappings.push(remapping);
    // For each of its catalog entries:
    for (const [index, entry] of Object.entries(shard.catalog)) {
      const identity = getEntryIdentity(entry);
      const matchIndex = identityIndexes.get(identity);
      // If the entry is in the first shard, or matches no entry already in the merged catalog:
      if (shardIndex === 0 || matchIndex === undefined) {
        // If its index is free:
        if (!catalog[index]) {
          // Add it to the merged catalog with its index.
          catalog[index] = entry;
          if (matchIndex === undefined) {
            identityIndexes.set(identity, index);
          }
        }
        // Otherwise, i.e. if a different element has its index:
        else {
          // Add it to the merged catalog with a new index and record the remapping.
          const newIndex = String(nextIndex++);
          catalog[newIndex] = entry;
          identityIndexes.set(identity, newIndex);
          remapping.set(index, newIndex);
          stats.remappedCount++;
        }
      }
      // Otherwise, i.e. if it matches an entry already in the merged catalog:
      else {
        // Keep the existing entry and record the match.
        stats.matchedCount++;
        if ((entry.text ?? '') !== (catalog[matchIndex]?.text ?? '')) {
          stats.textMismatchCount++;
        }
        // If the existing entry has a different index, record the remapping.
        if (matchIndex !== index) {
          remapping.set(index, matchIndex);
        }
      }
    }
  });
  return {catalog, remappings, stats};
};

// Returns the catalog data of a merged report, computed as Testaro computes it for an unsharded report.
const getCatalogData = (report: Report, elementCount: number): Record<string, unknown> => {
  const entries = Object.values(report.catalog);
  const entryCount = entries.length;
  const textCount = entries.filter(entry => entry.text).length;
  const linkableCount = entries.filter(entry => entry.textLinkable).length;
  const checkpoints: Record<string, {elementCount: unknown; entryCount: number}> = {};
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

// Returns the job data of a merged report, combining the job data of the shards.
const mergeJobData = (shards: Report[], actOffsets: number[]): Report['jobData'] => {
  const jobDatas = shards.map(shard => shard.jobData as Record<string, unknown>);
  // Start with the job data of the first shard, so that properties not combined below keep its values.
  const jobData: Record<string, unknown> = {...jobDatas[0]};
  // The merged job spans the earliest start to the latest end.
  const startTimes = jobDatas.map(data => String(data.startTime ?? '')).filter(time => time);
  if (startTimes.length) {
    jobData.startTime = startTimes.sort()[0];
  }
  jobData.endTime = jobDatas.map(data => String(data.endTime ?? '')).sort().at(-1);
  // Durations belong to the shards, which are recorded in jobData.shardMerge, not to the merged job.
  for (const key of shardDurationKeys) {
    delete jobData[key];
  }
  // Counts are summed.
  for (const key of [
    'logCount', 'logSize', 'errorLogCount', 'errorLogSize', 'prohibitedCount', 'visitRejectionCount', 'presses', 'amountRead'
  ]) {
    jobData[key] = jobDatas.reduce((sum, data) => sum + getNumber(data[key]), 0);
  }
  // Tool-keyed properties are united; each tool is in only one shard.
  for (const key of ['toolTimes', 'preventions']) {
    jobData[key] = Object.assign({}, ...jobDatas.map(data => data[key] ?? {}));
  }
  jobData.issuelessRules = [
    ...new Set(jobDatas.flatMap(data => Array.isArray(data.issuelessRules) ? data.issuelessRules : []))
  ];
  // The merged job is aborted if any shard was, with the abortion data of the first aborted shard and its aborted act renumbered.
  const abortedIndex = jobDatas.findIndex(data => data.aborted);
  jobData.aborted = abortedIndex > -1;
  if (abortedIndex > -1) {
    const abortedData = jobDatas[abortedIndex]!;
    jobData.abortedAct = typeof abortedData.abortedAct === 'number'
      ? abortedData.abortedAct + actOffsets[abortedIndex]!
      : abortedData.abortedAct;
    jobData.abortTime = abortedData.abortTime;
    jobData.abortMessage = abortedData.abortMessage;
  }
  return jobData as Report['jobData'];
};

// Returns a report merged from shard reports. The acts of the shards are concatenated in shard order. Where shards have entries for the same element, the entry of the earliest shard is kept, so the shard with the most tools should be first. Throws an error if the reports cannot be merged.
export const mergeShardReports = (shards: Report[], options: ShardMergeOptions): Report => {
  const obstacle = getMergeObstacle(shards);
  if (obstacle) {
    throw new Error(`Shard reports cannot be merged: ${obstacle}`);
  }
  const [base] = shards as [Report, ...Report[]];
  const {catalog, remappings, stats} = mergeCatalogs(shards);
  // Concatenate the acts, copying each test act's instances with their catalog indexes remapped.
  const acts: Act[] = [];
  const actOffsets: number[] = [];
  shards.forEach((shard, shardIndex) => {
    actOffsets.push(acts.length);
    const remapping = remappings[shardIndex]!;
    for (const act of shard.acts) {
      const instances = act.result?.standardResult?.instances;
      if (instances && remapping.size) {
        acts.push({
          ...act,
          result: {
            ...act.result,
            standardResult: {
              ...act.result!.standardResult,
              instances: instances.map(instance => {
                const newIndex = instance.catalogIndex === undefined
                  ? undefined
                  : remapping.get(String(instance.catalogIndex));
                return newIndex === undefined ? instance : {...instance, catalogIndex: newIndex};
              })
            }
          }
        });
      }
      else {
        acts.push(act);
      }
    }
  });
  const report: Report = {
    ...base,
    id: options.id,
    acts,
    catalog,
    jobData: mergeJobData(shards, actOffsets)
  };
  // Give the merged report the earliest creation and execution time stamps of the shards.
  for (const key of ['creationTimeStamp', 'executionTimeStamp']) {
    const stamps = shards
    .map(shard => (shard as Record<string, unknown>)[key])
    .filter((stamp): stamp is string => typeof stamp === 'string' && stamp !== '');
    if (stamps.length) {
      (report as Record<string, unknown>)[key] = stamps.sort()[0];
    }
  }
  // Make the checkpoint of the merged report list all its test acts.
  const [checkpoint] = getCheckpoints(base);
  if (checkpoint) {
    (report as {checkpoints?: unknown}).checkpoints = [{
      ...checkpoint,
      testActs: acts.flatMap((act, index) => act.type === 'test' ? [index] : [])
    }];
  }
  const elementCount = Math.max(...shards.map(shard => getNumber(
    (shard.jobData as {catalogData?: {elementCount?: unknown}}).catalogData?.elementCount
  )));
  const jobData = report.jobData as Record<string, unknown>;
  jobData.catalogData = getCatalogData(report, elementCount);
  jobData.shardMerge = {
    shards: shards.map(shard => {
      const shardData: ShardData = {id: shard.id};
      for (const key of shardDurationKeys) {
        const value = (shard.jobData as Record<string, unknown>)[key];
        if (value !== undefined) {
          shardData[key] = value;
        }
      }
      return shardData;
    }),
    ...stats
  } satisfies ShardMergeData;
  return report;
};
