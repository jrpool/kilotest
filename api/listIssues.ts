/*
  listIssues.ts
  Returns details about one report and basics about all the issues in it.
*/

// IMPORTS

import {z} from 'zod';
import {
  compareIssuePriority,
  getIssueSpec,
  getReportBasics,
  getResponseMetadata,
  getRuleEngineFacts,
  getRuleEnginesFacts,
  getToolsFacts,
  getThisHost
} from './util.ts';
import {
  getAgoDays,
  getPageReportExtracts,
  getReportPageID,
  getReport,
  getReportStats,
  getTestActInstances,
  getTestActs,
  isReportError,
  objectSort
} from '../util.ts';
import {listIssuesResponseSchema} from './schemas.ts';

// TYPES

// The response content defined by the response schema.
type ResponseContent = z.infer<typeof listIssuesResponseSchema>['response content'];
// One entry of the history of reports about the page.
type ReportHistoryEntry = NonNullable<ResponseContent['history of reports about the page']>[number];
// The basics about one issue in the report.
type IssueBasics = NonNullable<ResponseContent['basics about all issues reported in the report']>[number];

// FUNCTIONS

// Returns the response body.
export const response = async (args: string[]) => {
  const [reportID = ''] = args;
  const thisHost = getThisHost();
  // Get the report.
  const report = await getReport(reportID);
  // Get the basics about the report (which may be only an error message).
  const reportBasics = isReportError(report) ? report : await getReportBasics(reportID);
  // Initialize the response content.
  const responseContent: ResponseContent = {
    'basics about the report': reportBasics,
    'history of reports about the page': null,
    'details about the report': null,
    'how to request that the page be retested': null,
    'how a web user can request that the page be retested': null,
    'how to get the full report in JSON': null,
    'how a web user can get the full report in JSON': null,
    'basics about all issues reported in the report': null
  };
  // If the report was retrieved:
  if (!isReportError(report)) {
    // If its basics were computed:
    if (!('error' in reportBasics)) {
      const {
        strict = null,
        standard = null,
        device = {id: 'default'},
        browserID = null
      } = report;
      // Get extracts of all reports about the page, from oldest to latest.
      const pageExtracts = await getPageReportExtracts(getReportPageID(report));
      const lastIndex = pageExtracts.length - 1;
      // Add the history of reports about the page to the response content.
      responseContent['history of reports about the page'] = pageExtracts.map((extract, index): ReportHistoryEntry => {
        const extractID = extract.id;
        return {
          identifier: extractID,
          'completion date and time': extract.reportTime,
          'days since the report was completed': getAgoDays(new Date(extract.reportTime)),
          'whether it is the oldest report about the page': index === 0,
          'whether it is the latest report about the page': index === lastIndex,
          'whether it is the report described in this response': extractID === reportID,
          'how to get details about the report': {
            method: 'GET',
            URL: `${thisHost}/api/listIssues/${extractID}`
          },
          'web users can get details about the report at': `${thisHost}/listIssues.html/${extractID}`
        };
      });
      // Get details about the job definition.
      const jobDefinitionDetails = {
        'whether the job prohibited redirection': strict,
        'whether the native results of rule engines are reported': ['also', 'no'].includes(standard as string),
        'whether standardized results are reported': ['also', 'only'].includes(standard as string),
        'device emulated by the job': device,
        'browser type used by the job': browserID
      };
      // Initialize data about the test results.
      const ruleEngineIDs: Set<string> = new Set();
      const reporterIDs: Set<string> = new Set();
      const violatorIndexes: Set<string> = new Set();
      const issuesData: Record<string, {
        id: string;
        summary: string;
        weight: number;
        why: string;
        reporterIDs: Set<string>;
      }> = {};
      // For each test act in the report:
      getTestActs(report).forEach(act => {
        // Ensure its rule engine is in the results data.
        ruleEngineIDs.add(act.which!);
      });
      // For each violating standard instance of each test act:
      getTestActInstances(report, {violationsOnly: true}).forEach(({act, instance}) => {
        const {catalogIndex, issueID} = instance;
        // Get the specification of its issue.
        const issueSpec = issueID ? getIssueSpec(issueID) : null;
        // If the instance has a non-ignorable and fully classified issue:
        if (issueSpec) {
          const {summary, weight, why} = issueSpec;
          // Ensure the rule-engine ID is in the reporters data.
          reporterIDs.add(act.which!);
          // If the instance has a catalog index:
          if (catalogIndex) {
            // Ensure the index of the violator is in the results data.
            violatorIndexes.add(String(catalogIndex));
          }
          // Ensure the data about the issue are in the results data.
          issuesData[issueID!] ??= {
            id: issueID!,
            summary,
            weight,
            why,
            reporterIDs: new Set()
          };
          // Ensure the reporter ID is in the data about the issue.
          issuesData[issueID!]!.reporterIDs.add(act.which!);
        }
      });
      const {preventions} = report.jobData;
      // Get the details about the rule engines that could not test the page.
      const preventionFacts = Object.entries(preventions ?? {}).map(([ruleEngineID, reason]) => ({
        'name': getRuleEngineFacts(ruleEngineID).name,
        'reason for failure': reason
      }));
      const sortedPreventionFacts = objectSort(preventionFacts, 'name', 'alpha');
      // Initialize the counts of issues by weight.
      const weightCounts = [0, 0, 0, 0];
      // For each issue:
      Object.values(issuesData).forEach(issueData => {
        // Increment the count of issues with its weight.
        weightCounts[issueData.weight - 1]!++;
      });
      // Get details about the test results.
      const resultDetails = {
        'rule engines that tried to test the page': getRuleEnginesFacts(ruleEngineIDs),
        'rule engines that could not test the page': sortedPreventionFacts,
        'names of rule engines that reported rule violations': getRuleEnginesFacts(reporterIDs)
        .map(facts => facts.name),
        'counts of issues by priority': {
          'highest': weightCounts[3]!,
          'high': weightCounts[2]!,
          'low': weightCounts[1]!,
          'lowest': weightCounts[0]!
        },
        'number of elements reported as violators': violatorIndexes.size
      };
      // Get the size of the report.
      const reportStats = await getReportStats(reportID);
      // If this succeeded:
      if (reportStats) {
        const {reportSize} = reportStats;
        // Add instructions for getting the full report to the response content.
        responseContent['how to get the full report in JSON'] = {
          'size of the report in bytes': reportSize,
          method: 'GET',
          URL: `${thisHost}/api/getReport/${reportID}`
        };
        // Add instructions for web users to get the full report to the response content.
        responseContent['how a web user can get the full report in JSON'] = {
          URL: `${thisHost}/fullReport.json/${reportID}`
        };
      }
      // Add the details about the job and test results to the response content.
      responseContent['details about the report'] = {
        'job definition': jobDefinitionDetails,
        'test results': resultDetails
      };
      // If the report has been superseded:
      if (reportBasics['whether a later report about the same page exists']) {
        // Add information about requesting a retest to the response content.
        responseContent['how to request that the page be retested'] = {
          notice: 'A later report about the same page already exists (see the history of reports about the page). The listIssues output about the latest report includes instructions for requesting a retest.'
        };
      }
      // Otherwise, i.e. if the report has not been superseded:
      else {
        // Add instructions for a retest request to the response content.
        responseContent['how to request that the page be retested'] = {
          method: 'POST',
          URL: `${thisHost}/api/requestRetest/${reportID}`,
          'request body': {
            reason: '20- to 100-character reason why the page should be retested'
          },
          'how to check whether the request has been fulfilled':
          'use this listIssues tool to determine whether the history of reports about the page includes a later report (typical wait time: 2 to 4 minutes after immediate approval, or 1 hour to 1 day under review by management)'
        };
        // Add instructions for a web user to request a retest.
        responseContent['how a web user can request that the page be retested'] = {
          URL: `${thisHost}/requestRetestForm.html/${reportID}`
        };
      }
      // Sort the data about issues by priority, highest first, and then by summary, so that a reader who stops early, or a client that truncates the list, loses the least important issues.
      const sortedIssuesData = Object.values(issuesData).sort(compareIssuePriority);
      // Get the basics about the issues.
      const issuesBasics = sortedIssuesData.map((issueData): IssueBasics => {
        const {id, summary, weight, why, reporterIDs} = issueData;
        return {
          identifier: id,
          summary,
          priority: ['lowest', 'low', 'high', 'highest'][weight - 1] as 'lowest' | 'low' | 'high' | 'highest',
          'impact on a user': why,
          'rule engines with any violations belonging to the issue': getRuleEnginesFacts(reporterIDs)
          .map(ruleEnginesFact => ruleEnginesFact.name),
          'how to get details about the issue': {
            method: 'GET',
            URL: `${thisHost}/api/listViolators/${id}/${reportID}`
          },
          'web users can get details about the issue at': `${thisHost}/listViolators.html/${id}/${reportID}`
        };
      });
      // Add the basics about the issues to the response content.
      responseContent['basics about all issues reported in the report'] = issuesBasics;
    }
  }
  // Get the identifier of the first site of the page, if known, to identify the closest ancestor request: the listing of the tested pages of that site, or else the listing of the tested sites.
  const siteID = 'error' in reportBasics ? undefined : reportBasics['tested web page'].sites[0]?.identifier;
  const ancestor = siteID ? {
    'tool name': 'listPages',
    description: 'Provide basics about the tested pages of one site.',
    method: 'GET',
    URL: `${thisHost}/api/listPages/${siteID}`,
    webURL: `${thisHost}/listPages.html/${siteID}`
  } : {
    'tool name': 'listSites',
    description: 'Provide basics about all tested sites.',
    method: 'GET',
    URL: `${thisHost}/api/listSites`,
    webURL: `${thisHost}/listSites.html`
  };
  const {webURL, ...ancestorRequest} = ancestor;
  // Create a response body.
  const body = {
    'tool collection': getToolsFacts(),
    'tool name': 'listIssues',
    'this request': {
      description: 'Provide details about one report, including basics about the issues reported in it. The reportID parameter identifies the report that I want details about. It was in the response to my earlier listPages request, or in the history of reports about the page in an earlier listIssues response.',
      method: 'GET',
      URL: `${thisHost}/api/listIssues/${reportID}`,
      'closest ancestor request': ancestorRequest
    },
    'URLs of similar requests for web users': {
      'this request': `${thisHost}/listIssues.html/${reportID}`,
      'closest ancestor request': webURL
    },
    'response metadata': getResponseMetadata(),
    'response content': responseContent
  };
  // Return it.
  return body;
};
