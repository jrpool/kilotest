/*
  reportSchema.ts
  Defines the parts of a Testaro report that Kilotest reads. The schema validates each report that a worker submits, and the types derived from it describe reports throughout Kilotest, so that Kilotest does not depend on the testaro package for them. Objects are loose: properties that Kilotest does not read are allowed, kept, and typed as unknown.
*/

// IMPORTS

/* c8 ignore start */
// c8 intermittently reports import lines as uncovered due to a range-merge
// artifact in its remapping of Node's type-stripped source.
import {getReportEndTime, ruleEngines} from './util.ts';
import {z} from 'zod';
/* c8 ignore stop */

// SCHEMAS

// A standardized instance of a violation (outcome failed or absent) or possible violation (outcome cantTell) of a rule.
export const standardInstanceSchema = z.looseObject({
  ruleID: z.string(),
  what: z.string(),
  // Testaro declares this a number, but its qualWeb instances may have null or no value.
  ordinalSeverity: z.number().nullish(),
  outcome: z.enum(['failed', 'cantTell']).optional(),
  count: z.number().optional(),
  catalogIndex: z.union([z.string(), z.number()]).optional(),
  pathID: z.string().optional()
});
// An entry in the catalog of the elements of the tested page.
export const catalogEntrySchema = z.looseObject({
  tagName: z.string(),
  pathID: z.string(),
  id: z.string().optional(),
  startTag: z.string().optional(),
  text: z.string().optional(),
  textLinkable: z.boolean().optional(),
  boxID: z.string().optional()
});
// The catalog of the elements of the tested page, by catalog index.
export const catalogSchema = z.record(z.string(), catalogEntrySchema);
// An act of a job; a test act (type test) names its rule engine in which.
export const actSchema = z.looseObject({
  type: z.string(),
  which: z.string().optional(),
  what: z.string().optional(),
  actualURL: z.string().optional(),
  data: z.record(z.string(), z.unknown()).optional(),
  result: z.looseObject({
    standardResult: z.looseObject({
      prevented: z.boolean().optional(),
      instances: z.array(standardInstanceSchema).optional()
    }).optional()
  }).optional()
})
.refine(act => act.type !== 'test' || Object.keys(ruleEngines).includes(act.which ?? ''), {
  message: 'A test act names no known rule engine'
});
// A report of a job.
export const reportSchema = z.looseObject({
  id: z.string(),
  target: z.looseObject({
    what: z.string(),
    url: z.string()
  }),
  browserID: z.string().optional(),
  device: z.looseObject({
    id: z.string(),
    windowOptions: z.record(z.string(), z.unknown()).optional()
  }).optional(),
  sources: z.record(z.string(), z.unknown()).optional(),
  acts: z.array(actSchema),
  catalog: catalogSchema,
  jobData: z.looseObject({
    endTime: z.string(),
    aborted: z.boolean().optional(),
    abortMessage: z.string().optional(),
    preventions: z.record(z.string(), z.unknown()).optional(),
    issuelessRules: z.array(z.string()).optional()
  })
})
.refine(report => !isNaN(getReportEndTime(report).getTime()), {
  message: 'The job end time is invalid',
  path: ['jobData', 'endTime']
});

// FUNCTIONS

// Maximum length, in characters, of a description of the defects of a report.
const reportDefectsMaxLength = 1000;
// Returns a description of the ways in which a report deviates from the schema, truncated if long, or an empty string if it conforms.
export const getReportDefects = (report: unknown): string => {
  const validation = reportSchema.safeParse(report);
  return validation.success ? '' : z.prettifyError(validation.error).slice(0, reportDefectsMaxLength);
};

// TYPES

export type StandardInstance = z.infer<typeof standardInstanceSchema>;
export type Catalog = z.infer<typeof catalogSchema>;
export type Act = z.infer<typeof actSchema>;
export type Report = z.infer<typeof reportSchema>;
