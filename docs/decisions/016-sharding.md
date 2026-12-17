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
- How to partition test acts among shards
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

Sharding adds processing cost and risk of artifact shift between parts of a report, so sharding will be performed only when immediate approval for testing has been granted, only when at least 2 workers have requested jobs within the last 10 minutes, and only when a job contains a valid `shardStarts` property.

### How to partition test acts among shards

Given that the usual worker count is 2 and no investigation of same-host multiple-worker deployment has been conducted, when a job is sharded there will be 2 shards.

In previous reports the elapsed time of the `testaro` act has typically been about half of the total elapsed time, so the test acts will be partitioned so that one shard contains the `testaro` act and the other shard contains the other test acts.

### How to perform sharding

Sharding, when it occurs, will comply with the `shardStarts` property of the job. The value of `shardStarts` will be an array of distinct IDs of rule engines having test acts in the job. If that value is valid, the job will be sharded into as many shards as the length of the value, beginning with the specified test acts. The shards will be indexed in the `shardStarts` order, and the test acts within each shard will be in the order in which they appear in the parent job.

### What IDs and file names to assign to shards

The ID and file-name base of each shard will be the ID of its parent job suffixed with `-<m>of<n>`, where `<m>` is a 1-based integer index and `<n>` is the shard count.

### What properties to add to job shards and report shards

No additional properties will be added to job shards or report shards.

### Where to locate queued, claimed, and completed shards

- Queued shards will be in `db/jobs/queue`, like unsharded jobs.
- Claimed shards will be moved to `db/jobs/claimed`, like unsharded jobs.
- When a report shard is received, its job will be deleted from `db/jobs/claimed` and the report will be initially saved in `db/reportShards`.

### What causes shards to be merged

When a report shard is saved in `db/reportShards`, then:

- If all of its sibling shards are already there, it and its siblings will be merged into a report, the report will be saved in `db/reports`, all of its shards will be deleted, and any client waiting for a response to an `awaitTest` request will get a response.
- If any of its sibling shards is not there, no further action will be taken.

### How to handle missing shards

Whenever a worker requests a job, the modification dates of the report shards in `db/reportShards` will be examined. If the modification date of any report shard is older than 10 minutes ago, that report shard will be moved to `db/orphanReportShards`. Since no unsharded job has taken longer than 9.5 minutes to complete, it is unlikely that any report shard would take longer than 10 minutes. It is similarly unlikely that a sibling report shard would arrive after one has been orphaned, but, if it did, it would, as specified above, be initially saved in `db/reportShards` and, after about 10 minutes, moved to `db/orphanReportShards` as well.

Whenever any report shard is moved to `db/orphanReportShards`, an alert will be sent to the manager.

A manager form will be added to merge orphaned report shards. The form will require the parent job ID. On submission of the form, Kilotest will merge whatever shards of the specified report then exist in `db/orphanedReportShards`, will save the report in `db/reports`, and will delete those orphaned report shards. A manager who wants to merge some but not all of the report shards of a parent job can delete the unwanted shards from `db/orphanedReportShards` via shell commands before submitting the form.

### How to merge shard data

In general, all report properties other than the items of `acts` will be those from the report shard with the greatest index.

The value of the `sources.worker` property will be an array of worker names, in shard order, with an empty string in case of a shard missing from the report, instead of a single worker name.

The value of the `jobData.elapsedSeconds` property will be an array of integers, in shard order, with `null` in the case of a missing shard, instead of a single integer.

The catalog of the report shard with the greatest index will become the initial catalog of the report. For each standard instance in each prior report shard that has a `catalogIndex` property:

- If the referenced catalog item has the same `tagName` and `pathID` as any existing catalog item in the report, the `catalogIndex` value will become the index of that existing catalog item, if not already that index.
- Otherwise, the referenced catalog item will be added to the catalog with the same index as in the report shard if that index is available, or otherwise with an index one greater than the greatest existing index.

## Confirmation

To be added.

## Consequences

To be added.

## Implementation

To be added.
