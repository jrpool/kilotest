---
date: 2026-12-17
status: proposed
---

# Sharding

## Context and problem

Kilotest offers immediate review of test requests from MCP clients. This service would be more useful if immediately started jobs were completed faster. Typically, two Testaro workers are deployed at once, and jobs would be completed faster if they were sharded so that each worker processes part of each job.

## Considered options

Options were considered to answer these questions:

- When to shard
- How to perform sharding
- What IDs and file names to assign to shards
- What properties to add to job shards and report shards
- Where to locate queued, claimed, and completed shards
- What causes shards to be merged
- How to handle missing shards
- How to merge shard data

## Trials

Initially implemented options answered the above questions with substantial new infrastructure, particularly for handling missing shards. The added complexity was judged disproportionate, given the anticipated rarity of missing shards. It was decided to design a solution that would emphasize simplicity and minimal departure from the existing file structure.

## Decision

### When to shard

Sharding adds processing cost and risk of artifact shift between parts of a report, so sharding will be performed only when valuable (immediate approval for testing has been granted), only when possible (at least 2 workers have requested jobs within the last 10 minutes), only when authorized (the job contains a `shardStarts` property and that property is valid).

### How to perform sharding

Sharding, when it occurs, will comply with the `shardStarts` property of the job, if the property exists and is valid. The value of `shardStarts` must be a subsequence of at least 1 of the IDs of rule engines having test acts in the job, with no change in their order, and the first item in `shardStarts` must be the ID of the rule engine of a test act other than the first test act in the job.

If `shardStarts` is valid, the job will be sharded into one more shard than the length of the value. The shards will contain subarrays of `acts`, the subarrays starting with act 0 and the test acts whose `which` values are the IDs in `shardStarts`.

### What IDs and file names to assign to shards

The ID and file-name base of each shard will be the ID of its parent job suffixed with `-<m>of<n>`, where `<m>` is a 1-based integer index and `<n>` is the shard count.

Any function that validates job or report IDs will be revised, if necessary, to allow IDs in this format.

### What properties to add to job shards and report shards

Some subproperties will be added to the `sources` property of each job and each report, whether sharded or not:

- `requestTimeStamp`: when the request for a test was submitted
- `reviewImmediately`: whether the test was requested with immediate review
- `interface`: `web`, `api`, or `mcp`
- `approvalTimeStamp`: when the request for a test was approved
- `assignmentTimeStamp`: when the job was assigned to a Testaro worker (replacing `claimTime`)

The existing higher-granularity `startTime`, `endTime`, and `elapsedSeconds` properties will be usable for precise analysis of the impact of sharding.

For auditability and minimal impact on the interface contracts, a `sources.shards` property will be added to merged reports. It will have an array value, with one object item per shard. The object items will have these subproperties:

- `id`
- `assignmentTimeStamp`
- `sources.worker`
- `jobData.tmpDir`
- `jobData.startTime`
- `jobData.endTime`
- `jobData.elapsedSeconds`
- `jobData.visitLatency`
- `jobData.logCount`
- `jobData.logSize`
- `jobData.errorLogCount`
- `jobData.errorLogSize`
- `jobData.prohibitedCount`
- `jobData.visitRejectionCount`
- `jobData.aborted`
- `jobData.abortedAct`
- `jobData.abortTime`
- `jobData.abortMessage`
- `jobData.presses`
- `jobData.amountRead`
- `jobData.catalogData.elementCount`
- `jobData.catalogData.entryCount`
- `jobData.catalogData.checkpoints.0.elementCount`
- `jobData.catalogData.checkpoints.0.entryCount`
- `jobData.catalogData.text.count`
- `jobData.catalogData.text.countPercent`
- `jobData.catalogData.text.linkableCount`
- `jobData.catalogData.text.linkablePercent`

### Where to locate queued, claimed, completed, invalid, failed, and missing shards

Normal operation:

- Queued job shards will be in `db/jobs/queue`, like unsharded jobs.
- When assigned to workers, job shards will be moved to `db/jobs/claimed`, like unsharded jobs.
- When a report shard is received from a Testaro worker, the corresponding shard job will be deleted from `db/jobs/claimed` and the set of report shards for that parent job already in the `db/reportShards` directory will be checked. If the received report shards completes the job, the report shards of the job will be merged into a report and processed like an unsharded report. Otherwise the received report will be saved in `db/reportShards`.

Exceptions:

A check for sharded job failures will be performed whenever a report or a job request is received from a Testaro worker, immediately **after** the request has been handled. The check will classify a sharded job as a failure if:

- `shardStarts` is invalid.
- Any shard of the job is in `db/jobs/failed` or `db/unusableReports`.
- Any shard of the job is in `db/reportShards` and has a modification time earlier than 15 minutes ago. (Since shards will be queued consecutively and no unsharded job has taken more than 9.5 minutes, this time limit should suffice even when the same worker consecutively processes all the shards of a job.)

If the check finds any sharded job failed, all shard reports for that job in `db/reportShards` will be moved to `db/unusableReports`, all shard jobs corresponding to them will be deleted, and all other shard jobs with that same parent will be moved from `db/jobs/queue` or `db/jobs/claimed` to `db/jobs/failed`.

For consistency, unsharded reports received from Testaro workers will be saved in `db/unusableReports` instead of being discarded.

A manager may edit reports in `db/unusableReports` to repair properties, if any, that have made them unusable, and may also copy or move shard jobs from `db/jobs/failed` to `db/unusableReports` to replace missing shard reports. After taking such measures, a manager may submit a `rescueReport` form, specifying the ID of a job or a parent job. If the referenced report or complete set of shard reports in `db/unusableReports` is then usable, the report will be moved to `db/reports`, or the shard reports will be merged into a report and deleted, and then the report will be saved in `db/reports`. Experience indicates that repairable failures will be rare.

Any saving in, or move to, `db/jobs/failed` or `db/unusableReports` will trigger a single alert to the manager, regardless of the count of files saved or moved.

### What causes shards to be merged

When a report shard is saved in `db/reportShards`, then:

- If all of its sibling shards are already there, it and its siblings will be merged into a report, the report will be saved in `db/reports`, all of its report shards will be deleted, and any client waiting for a response to an `awaitTest` request for that job will get a completion response.
- If any of its sibling shards is not in `db/reportShards`, no further action will be taken.

### How to handle `awaitTest` requests for sharded jobs

Sharding will be an implementation fact and not disclosed in any interface except in full JSON reports.

An API client waiting for an `awaitTest` response for a sharded job will receive a completion notification if and when a merged report from the job is saved in `db/reports` and will receive a failure notification if and when any shard from the job is saved in `hm=jobs/failed` or `db/unusableReports`.

### How to merge shard catalogs

The catalog of a merged report will begin as a copy of the catalog of the report shard with the greatest index.

The catalog items of all other report shards will be treated as follows:

- The `catalogIndex` properties of all standard instances referencing any catalog item with the same `pathID` as an item already in the merged catalog will be changed to the index of the latter item.
- All other catalog items will be appended to the merged catalog with new sequential indexes, and all `catalogIndex` values referencing them will be changed to the new indexes of those items.
- All `headingIndex` values in catalog items referencing heading items already in the merged catalog will be changed to the indexes of those heading items.

### How to merge other shard data

As a general rule:

- Report properties that are invariant across shards will be taken from the report shard with the greatest index.
- Report properties that vary from shard to shard will be derived semantically from the values of those properties in the shards: as their sums, means, maxima, earliest, or latest values, as appropriate.

Specifically:

- `assignmentTimeStamp` will be the earliest value.
- `jobData.aborted` will be `true` if any shard is aborted.

Except as specified below, all report properties other than the items of `acts` will be those from the report shard with the greatest index. Typically, there will be 2 shards because there are currently 2 Testaro workers, and the empirically most latency-reducing partition is one with the `testaro` act in one shard and all other test acts in the other. In the typical shardable job, the `testaro` shard will precede the all-other-acts shard.

The `acts` array items in the merged report will be concatenations of the `acts` arrays of the report shards, in shard index order, except as follows. If any report shard is missing, the `acts` array of its job will be used in lieu of the `acts` array of the missing report shard, and each such act will also be assigned the properties:

- `data.prevented = true`
- `data.error = "Shard missing"`
- `result.standardResult.prevented = true`

If any report shard is aborted, its acts that were prevented by the abortion will be assigned the properties:

- `data.prevented = true`
- `data.error = "Shard aborted"`
- `result.standardResult.prevented = true`

The following property values will derive their values from the acts and the catalog of the merged report:

- `jobData.toolTimes`
- `jobData.preventions`
- `jobData.catalogData`

### How to handle array values

Any function that reads one of the values that become arrays in merged reports must be revised. Depending on the purpose of the use of the value, the reading function will use the first, the last, the mean, the sum, or the maximum of the array items. For example, a function that gets the completion time of a job will use the maximum.
