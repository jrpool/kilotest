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

Sharding adds processing cost and risk of artifact shift between parts of a report, so sharding will be performed only when valuable (immediate approval for testing has been granted), only when possible (at least 2 workers have requested jobs within the last 10 minutes), and only when authorized (the job contains a valid `shardStarts` property).

### How to perform sharding

Sharding, when it occurs, will comply with the `shardStarts` property of the job. The value of `shardStarts` will be an array of distinct IDs of rule engines having test acts in the job. If that value is valid, the job will be sharded into as many shards as the length of the value, beginning with the respective test acts named in the `shardStarts` array. The shards will be indexed in the `shardStarts` order, and the test acts within each shard will be in the order in which they appear in the parent job.

### What IDs and file names to assign to shards

The ID and file-name base of each shard will be the ID of its parent job suffixed with `-<m>of<n>`, where `<m>` is a 1-based integer index and `<n>` is the shard count.

### What properties to add to job shards and report shards

No properties will be added to job shards or report shards.

### Where to locate queued, claimed, and completed shards

- Queued job shards will be in `db/jobs/queue`, like unsharded jobs.
- When assigned to workers, job shards will be moved to `db/jobs/claimed`, like unsharded jobs.
- When a report shard is received, its job shard will be deleted from `db/jobs/claimed` and the report will be initially saved in `db/reportShards` if usable, or in `db/unusableReports` (with an alert sent to the manager) if not.

### What causes shards to be merged

When a report shard is saved in `db/reportShards`, then:

- If all of its sibling shards are already there, it and its siblings will be merged into a report, the report will be saved in `db/reports`, all of its report shards will be deleted, and any client waiting for a response to an `awaitTest` request for that job will get a response.
- If any of its sibling shards is not there, no further action will be taken.

### How to handle missing shards

Whenever a worker requests a job, the modification dates of the report shards in `db/reportShards` will be examined. If the modification date of any report shard is older than 10 minutes ago, that report shard will be considered orphaned and moved to `db/orphanReportShards`. Since no unsharded job has taken longer than 9.5 minutes to complete and report shards should be completed faster than unsharded reports, it is unlikely that any report shard would take longer than 10 minutes. It is similarly unlikely that a sibling report shard would arrive after one has been orphaned, but, if it did, it would, be handled with the already specified processes, namely be initially saved in `db/reportShards` and, after about 10 minutes, be discovered to have been orphaned and moved to `db/orphanReportShards`.

Whenever any set of 1 or more sibling report shards is moved to `db/orphanReportShards`, an alert will be sent to the manager.

A manager form will be added to merge orphaned report shards. The form will require the parent job ID. On submission of the form, Kilotest will merge whatever shards of the specified report then exist in `db/orphanedReportShards`, will save the report in `db/reports`, and will delete those orphaned report shards. A manager who wants to merge some but not all of the report shards of a parent job can delete the unwanted shards from `db/orphanedReportShards` via shell commands before submitting the form.

### How to merge shard catalogs

The catalogs of the report shards of a parent job will be merged into a unified catalog. The unified catalog will be the union of the catalog items of the report shards.

For the union, any two or more items will be considered the same if their `tagName` and `pathID` properties are both equal. In that case, the surviving item will be the one from the shard with the greatest index.

The insertion order and index order of the items in the unified catalog will be the `pathID` order.

The magnitudes and proximities of catalog indexes are considered unreliable predictors of any relationships within the DOM, so no attempt will be made to preserve catalog indexes from shards in the unified index. Instead, after the union is created, the indexes will be reassigned sequentially from 0. A dictionary of reassignments of catalog indexes will be maintained during the creation of the unified catalog so that `catalogIndex` values of standard instances can be efficiently revised.

### How to merge other shard data

Except as specified below, all report properties other than the items of `acts` will be those from the report shard with the greatest index. Typically, there will be 2 shards because there are currently 2 Testaro workers, and the empirically most latency-reducing partition is one with the `testaro` act in one shard and all other test acts in the other. In the typical shardable job, the `testaro` shard will precede the all-other-acts shard.

The `acts` array items in the merged report will be concatenations of the `acts` arrays of the report shards, in shard index order. If any report shard is missing, the `acts` array of its job will be used in lieu of the `acts` array of the missing report shard, and each such act will also be assigned the properties:

- `data.prevented = true`
- `data.error = "Shard missing"`
- `result.standardResult.prevented = true`

The following property values will, in merged reports, be arrays of their respective values in the report shards, in shard index order, with `null` as the array item for any missing report shard:

- `sources.worker`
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

The following property values will have the same structure as in unsharded reports, with their items or properties copied from the respective shards:

- `jobData.toolTimes`
- `jobData.preventions`
- `jobData.catalogData.tools`
