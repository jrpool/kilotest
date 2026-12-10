/*
  strip-report-agents.ts
  Deletes the sources.agent property from reports. Testaro's netWatch sets that property to the ID of the worker, which is a credential that must not be published. Kilotest now discards it when it receives a report, but reports saved earlier contain it. Every other property is left untouched.

  Usage:
    node scripts/strip-report-agents.ts [--dry-run] [reportsDir]

  reportsDir defaults to db/reports. Run it once per report directory (reports, hiddenReports, unusableReports). With --dry-run, the changes are listed but no file is written.
*/

// IMPORTS

import fs from 'node:fs';
import path from 'node:path';

// CONSTANTS

const DRY_RUN = process.argv.includes('--dry-run');
const reportsDir = process.argv.find((arg, index) => index > 1 && !arg.startsWith('--'))
?? path.join(import.meta.dirname, '..', 'db', 'reports');

// FUNCTIONS

// Serializes an object exactly as Kilotest writes reports (util.getJSON).
const getJSON = (object: unknown): string => `${JSON.stringify(object, null, 2)}\n`;

// OPERATION

const fileNames = fs.readdirSync(reportsDir).filter(name => name.endsWith('.json'));
if (!fileNames.length) {
  console.log(`No report files found in ${reportsDir}`);
  process.exit(0);
}
let revised = 0;
let skipped = 0;
for (const fileName of fileNames) {
  const filePath = path.join(reportsDir, fileName);
  let report;
  try {
    report = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  }
  catch (error) {
    console.log(`${fileName}: SKIPPED (unreadable or not JSON: ${(error as Error).message})`);
    skipped++;
    continue;
  }
  const {sources} = report;
  if (!(typeof sources === 'object' && sources !== null && 'agent' in sources)) {
    skipped++;
    continue;
  }
  delete sources.agent;
  revised++;
  console.log(`${fileName}:${DRY_RUN ? ' (dry run)' : ''} deleted sources.agent`);
  if (!DRY_RUN) {
    fs.writeFileSync(filePath, getJSON(report));
  }
}
console.log(`Done: ${revised} report(s) ${DRY_RUN ? 'would be ' : ''}revised, ${skipped} skipped.`);
