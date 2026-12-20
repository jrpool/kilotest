/*
  shard.ts
  Divides jobs into shards, which Testaro workers can perform simultaneously, and merges the reports of the shards of a job into the report of the job (see docs/decisions/016-sharding.md). The ID of a shard is the ID of its job followed by -<m>of<n>, where m is the 1-based index of the shard and n is the count of shards.
*/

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
