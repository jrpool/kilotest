/*
  index.ts
  Lists the violators of an issue in a report.
*/

// IMPORTS

import {
  getReport,
  getTestActInstances,
  isReportError,
  isReportID,
  populateTemplate
} from '../../util.ts';
import {getLinkSegment} from '../signedLinks.ts';
import {
  getIssueFactsLines,
  getPageDataStrings,
  getPageFactsLines,
  getPathID,
  getReportData,
  getTextFragmentHref,
  getViolatorFactsLines
} from '../util.ts';
import {getRegistry} from '../../registry.ts';
import {issues as issueSpecs} from 'testaro-issues';

// FUNCTIONS

// Adds parameters to a query for the answer page.
const populateQuery = async (
  issueID: string,
  reportID: string,
  query: Record<string, any>,
  addressKey: string
) => {
  // A syntactically invalid report identifier can name no report, so fail
  // without touching the file system.
  if (!isReportID(reportID)) {
    // Populate the query with the reason.
    query.error = 'Invalid report ID';
    // Stop populating the query.
    return;
  }
  // Get the report.
  const report = await getReport(reportID);
  // If this failed:
  if (isReportError(report)) {
    // Populate the query with the reason.
    query.error = report.error;
    // If the report file is gone rather than defective, mark the error so the
    // dispatcher can answer 410 Gone.
    if (report.missing) {
      query.statusCode = 410;
    }
    // Stop populating the query.
    return;
  }
  // Otherwise, i.e. if it succeeded, get descriptions of the page facts.
  const pageDataStrings = getPageDataStrings(report, await getRegistry(), addressKey);
  // If this failed:
  if (pageDataStrings.error !== undefined) {
    // Populate the query with the reason.
    query.error = pageDataStrings.error;
    // Stop populating the query.
    return;
  }
  // Otherwise, i.e. if it succeeded, add the issue summary to the query.
  query.issue = issueSpecs[issueID]?.summary;
  // If adding the issue summary failed:
  if (!query.issue) {
    // Populate the query with the reason.
    query.error = 'Issue not found';
    // Stop populating the query.
    return;
  }
  const {testInfo, url, description} = pageDataStrings;
  // Add page facts to the query.
  query.target = description;
  query.testInfo = testInfo;
  query.pageFacts = getPageFactsLines(
    pageDataStrings, getReportData(report), ' '.repeat(6)
  ).join('\n');
  // Add the issue facts to the query.
  query.issueFacts = getIssueFactsLines(report, issueID, ' '.repeat(6)).join('\n');
  // Initialize the violator data.
  let violators: any = {};
  const {catalog} = report;
  const testActInstances = getTestActInstances(report, {violationsOnly: true, issueID});
  // For each violating standard instance of the issue:
  testActInstances.forEach(({instance}) => {
    const pathID = instance.pathID || '/html';
    const catalogIndex = String(instance.catalogIndex || '0');
    // Initialize the violator data if necessary.
    violators[catalogIndex] ??= {
      pathID: getPathID(catalog, catalogIndex, pathID)
    };
  });
  // Convert the violator data to an array.
  violators = Object.entries(violators).map((entry: [string, any]) => ({
    catalogIndex: entry[0],
    ...entry[1]
  }));
  // Sort the violators in XPath order.
  violators.sort((a: any, b: any) => a.pathID.localeCompare(b.pathID));
  // Initialize the lines.
  const lines: string[] = [];
  const margin = ' '.repeat(6);
  let takeMeAdviceNeeded = false;
  // For each violator:
  violators.forEach((violator: any, index: number) => {
    const {catalogIndex} = violator;
    // Add a heading to the lines.
    lines.push(`${margin}<li><h3>Element ${catalogIndex}</h3>`);
    // Add the violator facts to the lines.
    lines.push(...getViolatorFactsLines(report, issueID, catalogIndex, `${margin}  `, 'pseudoTopLevel'));
    if (catalogIndex) {
      const catalogItem = catalog[catalogIndex];
      if (catalogItem?.textLinkable) {
        takeMeAdviceNeeded = true;
        const href = getTextFragmentHref(catalogItem.text as string, url);
        const label = `Take me to element ${catalogIndex} on the page (in a new tab)`;
        const takeMeLink = `<a href="${href}" target="_blank" aria-label="${label}">Take me there</a>`;
        lines.push(`${margin}  <p class="links">${takeMeLink}</p>`);
      }
    }
    // The link's final segment proves, to the diagnoses-page gate, that this
    // page issued the link for the requesting address (see ADR 017).
    const segment = getLinkSegment(
      addressKey, `listDiagnoses/${issueID}/${reportID}/${catalogIndex}`
    );
    const href = `/listDiagnoses.html/${issueID}/${reportID}/${catalogIndex}/${segment}`;
    const questionString = 'What diagnoses were reported';
    const labelString = `${questionString} for violator ${index + 1}?`;
    lines.push(
      `${margin}  <p class="links"><a href="${href}" rel="nofollow" aria-label="${labelString}">${questionString}?</a></p>`
    );
    lines.push(`${margin}</li>`);
  });
  // Add the lines to the query.
  query.violators = lines.join('\n');
  query.takeMeThere = '';
  // If any lines contain text-fragment links:
  if (takeMeAdviceNeeded) {
    // Include advice about them in the answer.
    query.takeMeThere = '<p><q>Take me there</q> links will open the page and try to scroll to the element and highlight it. This does not always succeed.</p>';
  }
};
// Returns a page answering the violators question. The dispatcher passes the
// requesting client's address key so the diagnoses links can be signed for it;
// a caller that has no client passes none.
export const answer = async (
  pageArgs: string, _search?: string, _method?: string, addressKey = ''
) => {
  const [issueID, reportID] = pageArgs.split('/') as [string, string];
  const query: Record<string, any> = {};
  // Create a query to replace the placeholders.
  await populateQuery(issueID, reportID, query, addressKey);
  // If this failed:
  if (query.error) {
    // Return the error.
    return {
      status: 'error',
      message: query.error,
      statusCode: query.statusCode
    };
  }
  // Otherwise, if it succeeded and the report facts were obtained:
  if (query.testInfo) {
    // Get the populated template.
    const answerPage = await populateTemplate(import.meta.dirname, query);
    // Return the populated page.
    return {
      status: 'ok',
      answerPage
    };
  }
  // Otherwise, i.e. if the report facts were not obtained, report this.
  return {
    status: 'error',
    message: 'Report facts not obtained'
  };
};
