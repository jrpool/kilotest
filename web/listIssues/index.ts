/*
  index.ts
  List the issues in a report.
*/

// IMPORTS

import {
  getPageReportExtracts,
  getReportPageID,
  getReport,
  getTestActInstances,
  isReportError,
  isReportID,
  objectSort,
  populateTemplate
} from '../../util.ts';
import type {UsableReport} from '../../util.ts';
import {
  getAgoString,
  getIssueFactsLines,
  getPageDataStrings,
  getPageFactsLines,
  getEngineIDs,
  getEngineNamesString,
  getWeightName
} from '../util.ts';
import type {ResultsSummary} from '../util.ts';
import {getRegistry} from '../../registry.ts';
import {issues as issueSpecs} from 'testaro-issues';

// FUNCTIONS

// Returns data on the issues reported by a report.
const getIssuesData = (report: UsableReport): ResultsSummary & Record<string, any> => {
  // Initialize the temporary data.
  const temp = {
    issues: {} as Record<string, any>,
    reporters: new Set<string>(),
    violators: new Set<string>()
  };
  // Initialize the final data.
  const final: ResultsSummary & Record<string, any> = {
    reporters: [],
    reporterList: '',
    reporterCount: 0,
    engineCount: 0,
    testedEngineCount: 0,
    violationCount: 0,
    violatorCount: 0,
    issues: {
      4: [],
      3: [],
      2: [],
      1: []
    },
    issueCount: 0
  };
  // For each violating standard instance of each test act:
  getTestActInstances(report, {violationsOnly: true}).forEach(({act, instance}) => {
    const {catalogIndex, issueID} = instance;
    const which = act.which!;
    // If it identifies a non-ignorable issue:
    if (issueID && issueID !== 'ignorable') {
      const issueClassification = issueSpecs[issueID];
      // If the issue has a current weighted classification:
      if (issueClassification && [1, 2, 3, 4].includes(issueClassification.weight)) {
        const {summary, wcag, weight, why} = issueClassification;
        // Initialize the temporary data on the issue if necessary.
        temp.issues[issueID] ??= {
          issueID,
          summary,
          wcag,
          why,
          weight,
          reporters: new Set(),
          reporterList: '',
          violationCount: 0,
          violators: new Set()
        };
        // Ensure the rule engine is in the temporary data.
        temp.issues[issueID].reporters.add(which);
        temp.reporters.add(which);
        // Increment the violation counts.
        temp.issues[issueID].violationCount++;
        final.violationCount++;
        // If the instance has a catalog index:
        if (catalogIndex) {
          // Ensure the violator is in the temporary data.
          temp.issues[issueID].violators.add(catalogIndex);
          temp.violators.add(String(catalogIndex));
        }
      }
    }
  });
  // Finish populating the final data.
  const {calledIDs, preventedIDs} = getEngineIDs(report);
  final.engineCount = calledIDs.length;
  final.testedEngineCount = calledIDs.length - preventedIDs.length;
  final.reporterList = getEngineNamesString(temp.reporters);
  final.reporterCount = temp.reporters.size;
  final.violatorCount = temp.violators.size;
  Object.values(temp.issues).forEach(issue => {
    const {issueID, summary, wcag, why, weight} = issue;
    const finalIssue: Record<string, any> = {
      issueID,
      summary,
      wcag,
      why,
      weight
    };
    finalIssue.reporterList = getEngineNamesString(issue.reporters);
    finalIssue.reporterCount = issue.reporters.size;
    finalIssue.violationCount = issue.violationCount;
    finalIssue.violatorCount = issue.violators.size;
    final.issues[issue.weight].push(finalIssue);
  });
  final.issueCount = Object.keys(temp.issues).length;
  // For each weight:
  [4, 3, 2, 1].forEach(weight => {
    // Sort its issues in the final data alphabetically by reporter names.
    objectSort(final.issues[weight], 'reporterList', 'alpha');
    // Sort the issues again in descending reporter-count order, making this the primary order.
    objectSort(final.issues[weight], 'reporterCount', 'numericDown');
  });
  // Return the data.
  return final;
};
// Returns data and HTML lines about the history of the reports about the page of a report.
const getHistory = async (
  reportID: string, pageID: string, margin: string = ''
): Promise<{isLatest: boolean, lines: string[]}> => {
  // Get extracts of all reports about the page, from oldest to latest.
  const pageExtracts = await getPageReportExtracts(pageID);
  // The report's own extract may be absent if the report was quarantined between the
  // report read and the extract listing, so an empty list means "not latest".
  const lastExtract = pageExtracts[pageExtracts.length - 1];
  const isLatest = lastExtract !== undefined && lastExtract.id === reportID;
  // Initialize the history.
  const history = {
    isLatest,
    lines: [] as string[]
  };
  // For each report about the page, from oldest to latest:
  pageExtracts.forEach((extract, index) => {
    // Get whether it is this report.
    const isThis = extract.id === reportID;
    // Get the tags that identify its position and whether it is this report.
    const tags = [
      index === 0 ? 'oldest' : '',
      index === pageExtracts.length - 1 ? 'latest' : '',
      isThis ? 'this report' : ''
    ]
    .filter(tag => tag);
    // Get a string containing the applicable tags.
    const tagString = tags.length ? ` (${tags.join('; ')})` : '';
    const label = `${getAgoString(new Date(extract.reportTime))} ago${tagString}`;
    let content;
    if (isThis) {
      content = label;
    }
    else {
      const href = `/listIssues.html/${extract.id}`;
      content = `<a href="${href}">${label}</a>`;
    }
    // Add a list item describing the report, linked if not this report, to the history.
    history.lines.push(`${margin}<li>${content}</li>`);
  });
  // Initialize the lines with a list of the reports, or a statement that there is only one.
  const lines = history.lines.length > 1
  ? [`${margin}<ol class="links">`, ...history.lines, `${margin}</ol>`]
  : [`${margin}<p>This is the only available report about the page.</p>`];
  // If this report is the latest about the page:
  if (isLatest) {
    // Add a link to the form for requesting a retest to the lines.
    lines.push(
      `${margin}<p class="links"><a href="/requestRetestForm.html/${reportID}">Request a retest</a></p>`
    );
  }
  // Replace the bare list items with the assembled section lines.
  history.lines = lines;
  // Return the history.
  return history;
};
// Adds parameters to a query for the answer page.
const populateQuery = async (
  reportID: string, query: Record<string, any>, addressKey: string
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
  // Otherwise, i.e. if it succeeded, get fact descriptions for the target.
  const pageInfo = getPageDataStrings(report, await getRegistry(), addressKey);
  // If this failed:
  if (pageInfo.error !== undefined) {
    // Populate the query with the reason.
    query.error = pageInfo.error;
    // Stop populating the query.
    return;
  }
  // Otherwise, i.e. if it succeeded, get data on the issues.
  const issuesData = getIssuesData(report);
  const {testInfo, description} = pageInfo;
  // Add target data to the query.
  query.target = description;
  query.testInfo = testInfo;
  const margin = ' '.repeat(6);
  const history = await getHistory(reportID, getReportPageID(report), ' '.repeat(8));
  // Add a warning if the report is not the latest about the page.
  query.oldWarn = history.isLatest
  ? ''
  : '<p class="warn"><strong>Warning: This report is not the latest about the page.</strong> See history below.</p>';
  // Add the page-facts list to the query.
  query.pageFacts = getPageFactsLines(pageInfo, issuesData, margin).join('\n');
  // Add the history of reports about the page to the query.
  query.history = history.lines.join('\n');
  const {issues} = issuesData;
  // Add a summary of the issues to the query.
  query.highestCount = issues[4].length;
  query.highCount = issues[3].length;
  query.lowCount = issues[2].length;
  query.lowestCount = issues[1].length;
  // For each weight:
  [4, 3, 2, 1].forEach(weight => {
    const weightName = getWeightName(weight);
    const weightIssues = issues[weight];
    // If any reported issues have the weight:
    if (weightIssues.length) {
      // Initialize lines for the weight details query property.
      const detailsLines: string[] = [];
      // For each issue with the weight:
      weightIssues.forEach((issueData: any) => {
        const weightIssueCount = weightIssues.length;
        // Add the issue count to the query.
        query[`${weightName}Count`] = weightIssueCount;
        const {issueID, summary} = issueData;
        // Add the start of a list item to the lines.
        detailsLines.push(`${margin}  <li>`);
        // Add a heading summarizing the issue to the lines.
        detailsLines.push(`${margin}    <h3>${summary}</h3>`);
        // Add the issue facts to the lines.
        detailsLines.push(
          ...getIssueFactsLines(report, issueID, `${margin}    `, 'pseudoTopLevel')
        );
        // Add a violations link to the lines.
        const whereQuestionString = 'Where was the issue found?';
        const labelString = `The ${description} page exhibits the ${summary} issue. Where was the issue found?`;
        const href = `href="/listViolators.html/${issueID}/${reportID}"`;
        const label = `aria-label="${labelString}"`;
        const whereLink = `<a ${href} ${label}>${whereQuestionString}</a>`;
        detailsLines.push(`${margin}    <p class="links">${whereLink}</p>`);
        // Add the end of the list item to the lines.
        detailsLines.push(`${margin}  </li>`);
      });
      // Add the weight details lines to the query.
      query[`${weightName}Details`] = detailsLines.join('\n');
    }
    // Otherwise, i.e. if no reported issues have the weight:
    else {
      query[`${weightName}Details`] = `${margin}  <li>None</li>`;
    }
  });
};
// Returns a page answering the target-issues question. The dispatcher passes
// the requesting client's address key so the full-report link can be signed
// for it; a caller that has no client passes none.
export const answer = async (
  pageArgs: string, _search?: string, _method?: string, addressKey = ''
) => {
  const reportID = pageArgs;
  const query: Record<string, any> = {};
  // Create a query to replace the placeholders.
  await populateQuery(reportID, query, addressKey);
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
  // Otherwise, i.e. if they were not obtained, report this.
  return {
    status: 'error',
    message: 'Report facts not obtained'
  };
};
