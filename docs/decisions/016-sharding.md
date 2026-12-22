---
date: 2026-12-17
status: accepted
---

# Sharding

## Context and problem

Kilotest offers immediate review of test requests from MCP clients. This service would be more useful if immediately started jobs were completed faster. Typically, two Testaro workers are deployed at once, and jobs would be completed faster if they were sharded so that each worker processes part of each job.

## Trials

Initially implemented options involved substantial new infrastructure, particularly for handling missing shards. The added complexity was judged disproportionate, given the anticipated rarity of missing shards. It was decided to design a solution that would emphasize simplicity and minimal departure from the existing file structure.

## Decision

### When to shard

Sharding adds processing cost and risk of artifact shift between parts of a report, so sharding will be performed only when valuable (immediate approval for testing has been granted and no other job is queued), only when possible (at least 2 workers have requested jobs within the last 10 minutes and are currently idle), and only when authorized (the job contains a `sources.shardStarts` property).

The decision to shard a job will be made when the job is assigned to a worker, not when the job is created. A decision at creation would rest on the state of the workers at that time, which can change before the job is performed. For example, if an agent requests tests of 10 pages between job requests by the workers, all 10 jobs would be sharded, and if a worker then went out of service, the other worker would perform all the remaining shards, less efficiently than if the jobs were unsharded. When 2 jobs are queued and 2 workers are idle, assigning each job whole to a worker completes both about as soon as sharding them would, without the costs of sharding.

Therefore, every job will be queued whole. When a job is created, its `sources.shardStarts` property will be deleted unless immediate approval for testing has been granted, so the presence of that property will show that sharding the job is both valuable and authorized. When a worker requests a job, the oldest queued job will be sharded if and only if:

- it is not itself a job shard;
- it contains a `sources.shardStarts` property;
- it is the only queued job;
- at least 2 workers, including the requesting worker, have requested jobs within the last 10 minutes and have no claimed job or job shard.

If the job is sharded, its first shard will be assigned to the requesting worker and its other shards will be queued, in index order, in its place.

### How to partition a job into shards

The test acts will be partitioned into subarrays. The subarrays will begin with the first test act and the test acts whose `which` values are the strings in the `sources.shardStarts` array. Each subarray will be the test acts in a job shard.

### What the job template will contain

In the `job.json` file, the `testaro` test act will be first, `wave` second, and the other test acts will follow in their current order.

The file will contain a `sources.shardStarts` property with the value `['wave']`.

This structure will produce 2 shards, the first with a `testaro` test act and the second with all other test acts. That reflects the empirical fact that the `testaro` test act generally consumes about as much time as all others together.

### What IDs and file names to assign to shards

The file name of each shard will be the file name that the unsharded job would have had, with the base suffixed with `-<m>of<n>`, where `<m>` is a 1-based integer index and `<n>` is the shard count. That base will also be the `id` property of the job shard and report shard.

Any function that validates job or report IDs will be revised, if necessary, to allow IDs in this format.

### What properties to add to jobs

These subproperties will be added to the `sources` property of each job, whether sharded or not:

- `requestTime`: when the request for a test was submitted
- `reviewImmediately`: whether the test was requested with immediate review
- `interface`: `web`, `api`, or `mcp`
- `approvalTime`: when the request for a test was approved
- `assignmentTime`: when the job was assigned to a Testaro worker

The three `…Time` properties will be written in the ISO 8601 format with second precision.

For auditability and minimal impact on the interface contracts, a `sources.shards` property will be added to merged reports. It will have an array value, with one object item per shard. The object items will have these subproperties, nested as in the root-level report:

- `id`
- `sources.assignmentTime`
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

### Where to locate shards

Queued job shards will be in `db/jobs/queue`, together with unsharded queued jobs. When a worker requests a job, the first queued job shard, in the order of file names, will be assigned if any job shard is queued; otherwise the first queued job will be assigned. Thus, the queued shards of a job sharded at an assignment will be assigned next, so that its shards will be performed together, even if a job whose ID sorts before theirs is created in the same minute.

When assigned to workers, job shards will be moved to `db/jobs/claimed`, together with unsharded assigned jobs.

When a report shard is received from a Testaro worker, the corresponding job shard will be deleted from `db/jobs/claimed` and the set of report shards for that parent job already in the `db/reportShards` directory will be checked. If the received report shard completes the job, the report shards of the job will be merged into a report, which will be processed like an unsharded report. Otherwise, the received report will be saved in `db/reportShards`.

### How shards will be validated

A test will ensure that any `sources.shardStarts` property in `job.json` is valid. It is valid only if it is a non-empty array of strings that is a subsequence of the unique IDs of the `which` properties of the test acts that follow the first test act in the job.

Job shards and report shards will be checked at the same stages and in the same manners as unsharded jobs and reports. Upon discovery of invalidities, the shards will be disposed of, manager alerts will be dispatched, and orphan registry removal will be performed as for unsharded jobs and reports.

The disposition of jobs and reports found invalid (including aborted), whether sharded or not, will be changed, so that jobs and reports currently discarded will instead be saved for diagnosis in `db/jobs/failed` or `db/unusableReports`. This change will apply not only to invalid jobs but also to valid jobs that invalid reports are derived from.

When any registry cleanup is performed, `db/reportShards` will be included in the directories checked for blockers of orphan status.

### What manager forms will be added

A sharded job that produces both valid and invalid report shards will temporarily leave a page registered that cannot be newly tested or retested. The manager is responsible for attending to alerts and remediating such an error condition. Two new manager operations will facilitate such remediation.

#### Retest shards

A `retestShardForm` will be added to the manager operations:

- It will list descriptions of any sharded jobs that have at least one report shard in `db/reportShards` and also have at least one job shard in `db/jobs/failed`. Each such description will label a radio button.
- Each description will identify by index the valid report shards and the failed report shards.
- The form will also provide a checkbox, initially cleared, labeled with “Discard all shards and retest whole job”.

Submission of the form with a job selected and with the checkbox checked will generate a new job as approval of a test request would, to be sharded at its assignment if the conditions for sharding are then satisfied, and all shards of the job currently in `db/jobs/claimed` or `db/reportShards` will be moved to `db/jobs/failed` or `db/unusableReports`, respectively. Moving the claimed jobs to `db/jobs/failed` reflects an assumption that no more reports of shards of that job will be received. Were that assumption false, a report received in the future could be classified as an abuse suspect.

Submission of the form with a job selected and the checkbox cleared will move the shards of the job that are currently in `db/jobs/failed` to `db/jobs/queue`, in index order.

Either submission records the intervention in the `sources.intervention` property of each job or job shard that it enqueues, with the subproperties `action` (`retestShards` or `retestJob`), `time` (in the format of the other `…Time` properties) and, for `retestJob`, `jobID` (the ID of the job being retested). A job generated by `retestJob` keeps the `requestTime`, `reviewImmediately`, `interface` and `approvalTime` values of the job being retested and, since only an immediately approved job can have been sharded, counts as immediately approved. The intervention explains an abnormally long time from approval to completion.

The existing `requeueJobsForm` will be removed. It has not been used, and the retest form covers the requeueing of sharded jobs.

#### Abandon shards

An `abandonShardForm` will be added to the manager operations. It will list descriptions of any report shards currently in `db/reportShards`, with each such shard description labeling a checkbox.

Submission of the form will move all selected report shards to `db/unusableReports` and perform registry cleanup.

### How to handle `awaitTest` requests for sharded jobs

Sharding will be an implementation fact and not disclosed in any interface except in full JSON reports and manager web operations. Thus, disclosures of queued and in-progress jobs will refer to the parent jobs, not their shards.

An API client waiting for an `awaitTest` response for a sharded job will receive a completion notification if and when a merged report from the job is saved in `db/reports` and will receive a failure notification if and when any shard from the job is saved in `db/jobs/failed` or `db/unusableReports`.

### How to merge shard catalogs

The catalog of a merged report will begin as a copy of the catalog of the report shard with the greatest index.

The catalog items of all other report shards will be processed in insertion order as follows:

- An item that is already in the catalog of the merged report will replace the catalog item being processed if their `pathID` values are equal.
- Any other catalog item being processed will be appended to the merged catalog with a new sequential index, starting with the maximum of the element counts of all report shards.
- In each of these cases, all `catalogIndex` or `headingIndex` values referencing the replaced or appended item will be changed to the index of the replacing item or the new index of the item being processed.

### How to merge other shard data

As a general rule:

- Report properties that are invariant across shards will be taken from the report shard with the greatest index.
- Report properties that vary from shard to shard will be derived semantically from the values of those properties in the shards: as their sums, means, maxima, earliest, latest, or `&`-concatenated values, as appropriate. For example, `sources.assignmentTime` and `jobData.startTime` will be the earliest value, `jobData.endTime` will be the latest value, and `sources.worker` will be the concatenation of the values, delimited with `&`. A `sources.intervention` value will be taken from the shard with the greatest index that has one. Since any failed job shard prevents merging, no merged report will ever have non-default values for any of the `jobData` subproperties describing an aborted job.

The `acts` array items in the merged report will be concatenations of the `acts` arrays of the report shards, in shard index order.

The `jobData.toolTimes` and `jobData.preventions` values of the merged report will each be the union of the shards' values: one object with every property of the shards' objects. Since each rule engine is tested in only one shard, no property occurs in more than one shard.

The `jobData.catalogData` value of the merged report will be computed from its acts and catalog, as Testaro computes it for an unsharded report.

### Related work

The design of sharding has exposed a gap in alerting. If a Testaro worker stops operating or connecting to Kilotest while processing a job, the manager is not alerted. Without an alert, the manager could inadvertently fail to remediate the condition described above under “What manager forms will be added”.

The repair of this gap is not part of this decision. It has since been made: Kilotest alerts a manager whenever a worker has requested no job for 10 minutes (see the “Testaro worker silent” alert in [SERVICE.md](../SERVICE.md#when-alerts-are-sent)).
