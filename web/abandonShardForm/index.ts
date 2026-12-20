/*
  index.ts
  Serves a form for abandoning report shards that await the reports of the other shards of their jobs (see docs/decisions/016-sharding.md).
*/

// IMPORTS

import {
  errorMessage,
  getObject,
  htmlSafe,
  isValidAuthCode,
  populateTemplate,
  readdirOrCreate,
  reportShardsPath,
  unusableReportsPath
} from '../../util.ts';
import {getDateTimeString} from '../util.ts';
import {parseShardID} from '../../shard.ts';
import {removeOrphans} from '../../testRequests.ts';
import fs from 'node:fs/promises';
import path from 'node:path';

// FUNCTIONS

// Returns the IDs of the report shards awaiting the reports of the other shards of their jobs, in ID order.
const getReportShardIDs = async (): Promise<string[]> => (await readdirOrCreate(reportShardsPath(), 'Report-shards directory'))
.map(fileName => fileName.replace(/\.json$/, ''))
.filter(id => parseShardID(id))
.sort();
// Returns a form for abandoning report shards. A GET request never processes a submission; only a POST request (the form's own submission) does.
export const answer = async (_: any, search: string, method: string) => {
  const searchParams = new URLSearchParams(search);
  const authCode = searchParams.get('authCode');
  const shardIDs = searchParams.getAll('shard');
  let notice = '';
  let status = '';
  // If the form has been submitted with any shards selected:
  if (method === 'POST' && shardIDs.length) {
    // If the authorization code is invalid:
    if (!isValidAuthCode(authCode)) {
      // Report the error, deliberately vague so as not to confirm to an attacker that the
      // authorization code specifically (as opposed to some other part of the request) is
      // what was wrong.
      return {status: 'error', message: 'Invalid request'};
    }
    const available = await getReportShardIDs();
    const unavailableID = shardIDs.find(id => !available.includes(id));
    // If any selected shard is no longer awaiting merger:
    if (unavailableID) {
      notice = `Nothing was abandoned, because report shard ${unavailableID} is not awaiting merger. It may have been merged or abandoned since the form was displayed.`;
    }
    else {
      try {
        await fs.mkdir(unusableReportsPath(), {recursive: true});
        // Move the selected report shards to the unusable-reports directory.
        for (const id of shardIDs) {
          await fs.rename(path.join(reportShardsPath(), `${id}.json`), path.join(unusableReportsPath(), `${id}.json`));
        }
        // Remove any registration left without a report, job, or report shard.
        await removeOrphans();
      }
      catch (error: unknown) {
        return {status: 'error', message: `Abandoning report shards failed (${errorMessage(error)})`};
      }
      status = `Abandoned ${shardIDs.length} report shard${shardIDs.length === 1 ? '' : 's'}: ${shardIDs.join(', ')}.`;
    }
  }
  const ids = await getReportShardIDs();
  const margin = ' '.repeat(10);
  const lines: string[] = [];
  // For each report shard awaiting merger:
  for (const id of ids) {
    const filePath = path.join(reportShardsPath(), `${id}.json`);
    const report = await getObject(filePath) as {target: {what: string; url: string}};
    const when = getDateTimeString((await fs.stat(filePath)).mtime);
    // Add a line about it, with a checkbox.
    lines.push(
      `${margin}<p><label><input type="checkbox" name="shard" value="${id}"> <code>${id}</code>: “${htmlSafe(report.target.what)}” at <code>${htmlSafe(report.target.url)}</code>, received ${when}</label></p>`
    );
  }
  const query: Record<string, string> = {
    shards: lines.join('\n'),
    notice: notice
      ? `      <p role="alert" class="error" tabindex="-1" autofocus>${htmlSafe(notice)}</p>`
      : status ? `      <p role="status"><strong>${htmlSafe(status)}</strong></p>` : '',
    intro: ids.length ? 'Choose the report shards to abandon.' : 'There are no report shards to abandon.',
    disabled: ids.length ? '' : 'disabled'
  };
  return {
    status: 'ok',
    answerPage: await populateTemplate(import.meta.dirname, query)
  };
};
