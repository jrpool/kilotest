/*
  generate-lhm.ts
  Regenerates the description and tool entries (description, inputSchema, outputSchema,
  annotations) of lhm.plugin.json from the single sources of truth: content.ts for prose and
  the tool registrations of mcp.ts for descriptions, schemas, and annotations, and (re)writes a
  "_generated" warning property so editors of the raw JSON see that those fields are
  overwritten on the next generation. version has its own generator, update-versions.ts, which
  copies it from package.json. Every remaining property (author, cloudEndpoint, homepage,
  identifier, name, prompts, resources, tags, and each tool's execution block) has no
  generator anywhere in the repository, so it is left untouched here and is meant to be
  edited by hand. The tools are listed in the order of their registration in mcp.ts, and a
  newly registered tool receives the execution block that every existing tool has.
*/

// IMPORTS

import fs from 'node:fs';
import path from 'node:path';
import {z} from 'zod';
import {createMCPServer} from '../mcp.ts';
import {collectionDescription} from '../content.ts';

// TYPES

// The parts of a tool registered by mcp.ts that this script reads. The MCP SDK stores each input schema as a Zod object, even if mcp.ts registered it as a shape.
type RegisteredTool = {
  description: string;
  inputSchema: z.ZodTypeAny;
  outputSchema?: z.ZodTypeAny;
  annotations: unknown;
};

// CONSTANTS

const outputPath = path.join(import.meta.dirname, '..', 'lhm.plugin.json');
const jsonSchemaOptions = {target: 'draft-7' as const, unrepresentable: 'any' as const};
// Edit warning (disregarded on publication per https://market.lobehub.com/s/publish-mcp/references/manifest.md).
const generatedWarning = 'Do not edit the _generated, version, description, or tools property. They are automatically generated from content.ts, mcp.ts (with the schemas that it registers, from api/schemas.ts and mcpSchemas.ts), scripts/generate-lhm.ts, and scripts/update-versions.ts.';

// FUNCTIONS

// Builds the lhm.plugin.json inputSchema for a tool: like outputSchema below, but LobeHub’sexisting input schemas never carry additionalProperties, so that key is dropped.
const buildInputSchema = (schema: z.ZodTypeAny): Record<string, unknown> => {
  const generated = z.toJSONSchema(schema, jsonSchemaOptions) as Record<string, unknown>;
  delete generated.additionalProperties;
  const {$schema, ...withoutSchemaKeyword} = generated;
  return {...withoutSchemaKeyword, $schema};
};
// Builds the lhm.plugin.json outputSchema for a tool, reordering keys to match the file’s existing convention ($schema placed just before additionalProperties and definitions).
const buildOutputSchema = (schema: z.ZodTypeAny): Record<string, unknown> => {
  const generated = z.toJSONSchema(schema, jsonSchemaOptions) as Record<string, unknown>;
  const {$schema, additionalProperties, definitions, ...rest} = generated;
  return {
    ...rest,
    ...($schema !== undefined ? {$schema} : {}),
    ...(additionalProperties !== undefined ? {additionalProperties} : {}),
    ...(definitions !== undefined ? {definitions} : {})
  };
};

// EXECUTION

const server = createMCPServer();
const registeredTools = (server as unknown as {_registeredTools: Record<string, RegisteredTool>})._registeredTools;
const parsedManifest = JSON.parse(fs.readFileSync(outputPath, 'utf8'));
// Places "_generated" first regardless of where (or whether) it already appears, so it is the first thing a reader of the raw JSON sees. The explicit reassignment after the spread is required even though "_generated" is already a key: were the input file's own (possibly stale) "_generated" value to spread in after it, the spread’s last-write-wins rule would silently keep that stale value in place, even though the key's position stays first either way. Reassigning the other keys below does not move their position, since they already exist on this object.
const manifest = {_generated: generatedWarning, ...parsedManifest};
manifest._generated = generatedWarning;
manifest.description = collectionDescription;
// The execution properties of the tools already in the manifest, by tool name.
const executions = new Map<string, unknown>(
  manifest.tools.map((tool: {name: string; execution: unknown}) => [tool.name, tool.execution])
);
// Lists the tools in the order of their registration in mcp.ts, so that a newly registered tool is added. A new tool gets the execution property that every existing tool has.
manifest.tools = Object.entries(registeredTools).map(([name, registered]) => {
  return {
    name,
    description: registered.description,
    inputSchema: buildInputSchema(registered.inputSchema),
    ...(registered.outputSchema ? {outputSchema: buildOutputSchema(registered.outputSchema)} : {}),
    annotations: registered.annotations,
    execution: executions.get(name) ?? {taskSupport: 'forbidden'}
  };
});
fs.writeFileSync(outputPath, `${JSON.stringify(manifest, null, 2)}\n`);
console.log(`Wrote ${outputPath}`);
