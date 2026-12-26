/*
  immediateApprovals.ts
  Keeps the record of the immediate approvals of test requests in the preceding 24 hours, whose entries referral rules 8 and 9 count (see docs/decisions/018-request-referral-rules.md). The record is kept in a file rather than in memory, so that a restart does not reset the counts, and it is not backed up, because it is useful only for 24 hours. Immediate approvals are made only by submitTestRequest, under testRequestsLock, so a caller of addImmediateApproval must hold that lock.
*/

// IMPORTS

import fs from 'node:fs/promises';
import {errorMessage, getJSON, immediateApprovalsPath, writeFileWhole} from './util.ts';

// TYPES

// An immediate approval: when it was made (ISO 8601, second precision), and the identifiers of the page to be tested and of the site under which the test was requested.
export type ImmediateApproval = {
  time: string;
  pageID: string;
  siteID: string;
};

// CONSTANTS

// Period for which an immediate approval is recorded.
const retentionMs = 24 * 60 * 60 * 1000;

// FUNCTIONS

// Returns the immediate approvals made within the retention period before a time, or none if the record does not exist. Throws if the record exists but cannot be read or parsed, because treating it as empty would let the next addition overwrite it and reset the counts.
export const getImmediateApprovals = async (now = Date.now()): Promise<ImmediateApproval[]> => {
  let approvalsJSON: string;
  try {
    approvalsJSON = await fs.readFile(immediateApprovalsPath(), 'utf8');
  }
  catch (error: unknown) {
    // If the record does not exist:
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return [];
    }
    throw new Error(`Immediate-approvals file not readable (${errorMessage(error)})`, {cause: error});
  }
  let approvals: ImmediateApproval[];
  try {
    approvals = JSON.parse(approvalsJSON);
  }
  catch (error: unknown) {
    throw new Error('Immediate-approvals file not JSON', {cause: error});
  }
  return approvals.filter(approval => now - Date.parse(approval.time) <= retentionMs);
};
// Adds an immediate approval to the record, removing the approvals made more than the retention period before a time, so that the record remains small.
export const addImmediateApproval = async (approval: ImmediateApproval, now = Date.now()): Promise<void> => {
  const approvals = await getImmediateApprovals(now);
  approvals.push(approval);
  await writeFileWhole(immediateApprovalsPath(), getJSON(approvals));
};
