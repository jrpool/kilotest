# Kilotest

[![npm version](https://img.shields.io/npm/v/@jrpool/kilotest?label=npm)](https://www.npmjs.com/package/@jrpool/kilotest)
[![license](https://img.shields.io/github/license/jrpool/kilotest?label=license)](LICENSE)
[![MCP Registry](https://img.shields.io/badge/MCP_Registry-active-success)](https://registry.modelcontextprotocol.io/v0/servers?search=kilotest)
[![GitHub stars](https://img.shields.io/github/stars/jrpool/kilotest?label=stars)](https://github.com/jrpool/kilotest/stargazers)
[![Indexed on TensorBlock MCP Index](https://mcp-index.tensorblock.co/v1/servers/github-jrpool-kilotest-f518ba36/badge.svg)](https://tensorblock.co/mcp/servers/github-jrpool-kilotest-f518ba36)
[![mcptry](https://mcptry.com/badge/io.github.jrpool/kilotest)](https://mcptry.com/servers/io.github.jrpool/kilotest)
[![SealKeeper Service SEAL](https://api.sealkeeper.run/v1/agents/HCFS-LZg1xY73zOW-p_w9G8Shaq-hSsD512Q235VE2c/badge.svg)](https://sealkeeper.run/agents/kilotest.com/kilotest-com)

Ensemble testing of web front-end quality: accessibility, usability, and W3C standards, including HTML, CSS, WCAG, and ARIA. Offers a web UI, an API, and a no-authentication remote MCP server.

## Features

This application uses an ensemble of [12 rule engines](https://github.com/YRA-Tech/testaro#dependencies) to test web pages for front-end quality (i.e. accessibility, usability, and W3C standards, including HTML, CSS, WCAG, and ARIA).

The testing paradigm employed by Kilotest is discussed in these papers:

- [How to run a thousand accessibility tests](https://medium.com/cvs-health-tech-blog/how-to-run-a-thousand-accessibility-tests-63692ad120c3)
- [Testaro: Efficient Ensemble Testing for Web Accessibility](https://arxiv.org/abs/2309.10167)
- [Accessibility Metatesting: Comparing Nine Testing Tools](https://arxiv.org/abs/2304.07591)

Kilotest acts as a web server for human users, an API for programmatic access, and a remote MCP server (streamable HTTP, no authentication) for LLMs on AI platforms.

Testing for Kilotest is performed by one or more workers (testing agents) that obtain jobs from Kilotest, perform them, and send reports of the results back to Kilotest. Those workers are instances of the [Testaro](https://www.npmjs.com/package/testaro) package. Thus, the pages that Kilotest tests need not be on the public Internet. They need only be reachable by the Testaro workers that do the testing for Kilotest. So, one or more Testaro workers running inside a private intranet can test internal pages, as well as any external ones reachable from inside the intranet.

An active production instance of Kilotest may require multiple Testaro workers to handle the load, because testing one web page typically takes 2 to 4 minutes and workers test only one page at a time.

## Getting started locally with 1 worker

### Installation

In the steps below, hosts `T` and `K` may be the same host or two different hosts. Host `T` can be a Debian stable, Ubuntu LTS, Windows, or macOS host. Host `K` can be any server host that can run the latest LTS version of Node.js. If hosts `T` and `K` differ, then they must be open to `https` traffic and host `K` must permit `https` requests from host `T`.

1. Clone the [Testaro project](https://github.com/YRA-Tech/testaro) into a new directory on host `T`.
1. In that directory, install the Testaro dependencies: `npm install`.
1. Update the Testaro dependencies and rebuild: `npm run deps`.
1. Clone the Kilotest repository into a new directory on host `K`.
1. In that directory, install the Kilotest dependencies: `npm install`.
1. Copy the `env.testaro` file from the `kilotest` directory to `.env` in the `testaro` directory and replace the `__placeholder__` values in `.env` with actual values.
1. Copy the `env.example` file in the `kilotest` directory to a new `.env` file in the same directory and replace the `__placeholder__` values in `.env` with actual values. `TESTARO_WORKERS` is a JSON object mapping each Testaro worker's ID to an object with its `secret` and its `name`; the ID and secret for a worker must match the `NETWATCH_URL_WORKER_ID` and `NETWATCH_URL_AUTH` values in that worker's `.env`. A worker authenticates each request with an HTTP Basic `Authorization` header (`id:secret`, base64-encoded); as of this writing that header is not yet sent by the published Testaro package, so this scheme requires a matching update to Testaro's `netWatch.js` request code (only to send the header; no change to Testaro's handling of jobs or reports is needed). The ID is a credential and is never published; the `name` is written by Kilotest into a job's and report's `sources.worker` property, which Testaro does not read or alter. Testaro's `netWatch` adds the ID to the report as `sources.agent`, but Kilotest saves with each report the `sources` of its job instead of those of the report, so any property that a worker adds to `sources` is discarded. Reports saved before Kilotest discarded `sources.agent` can be cleaned with `node scripts/strip-report-agents.ts`. Choose a `name` that is safe to appear in every report Kilotest serves. `ALLOW_INTERNAL_TARGETS` controls whether this deployment can be induced to test pages at private, loopback, or link-local addresses; see [`SERVICE.md`](docs/SERVICE.md#testing-target-restrictions) before changing it from its default.

### Usage

1. In the `testaro` directory, make Testaro start listening for jobs: `node call netWatch true nn true`, where `nn` is the number of seconds to wait between checks for new jobs. Note that Kilotest promises nearly immediate review and, on approval, immediate execution of requests for tests and retests with immediate review (`reviewImmediately` set to `true`), with typical total elapsed time 2 to 4 minutes. That promise implies a promise to keep `nn` small. A reasonable value is between 10 and 20.
1. In the `kilotest` directory, start the Kilotest service: `node index`.

### Contributing

Contributions are welcome! You can use GitHub issues to initiate discussions and propose changes. If you want to contribute code, please fork the repository and create a pull request.

## Making Kilotest a service

See the [`SERVICE.md`](docs/SERVICE.md) file for instructions on how to make Kilotest a service.

## Using the Kilotest API and MCP server

Kilotest is not only a web application but also an API and an MCP server. AI platforms and models can use Kilotest via those interfaces.

The public URL for models using the MCP server at `kilotest.com` is `https://kilotest.com/mcp`. The MCP tools have the same names as the API endpoints, but their results are designed for models rather than REST clients: compact structured content with a Markdown text rendering, identifiers named after the parameters that they feed, and suggested next calls. [ADR 015](docs/decisions/015-mcp-views.md) explains the design. The MCP server is registered at several registries. See [AI-TOOLS.md](docs/AI-TOOLS.md#External-features) for details.

There is additional documentation at:

- [Tutorial: Kilotest and AI](https://kilotest.com/tutorialAI.html)
- [AI-TOOLS.md](docs/AI-TOOLS.md): how Kilotest implements the MCP protocol
- [Summary of Kilotest capabilities](https://kilotest.com/capability.md)
- [llms.txt](llms.txt): basic documentation for LLMs
- [llms-full.txt](llms-full.txt): comprehensive documentation for LLMs
- [lhm.plugin.json](lhm.plugin.json): documentation for registration with the LobeHub MCP Market

## Maintenance

These are the routine steps for maintaining Kilotest as currently deployed.

### No API changes

When you make a change in a feature branch **without** any API or tool contract change:

1. Stage, commit, and optionally push all changes.
2. Execute `npm run prePR -- <level>` (`major`, `minor`, or `patch`).
3. Submit a pull request.
4. When all checks succeed, squash-merge to `main` and delete the feature branch on GitHub.
5. Execute `npm run postPR` (with interactive browser authentication).
6. Wait until `npmjs.com` has processed the publication.
7. Use `git pull`, `npm ci --omit=dev`, and `pm2 restart kilotest` (but **not** `npm audit fix`) to deploy the revised `main` branch on the public server. The `--omit=dev` option keeps the development dependencies, none of which the service uses at run time, and their installation scripts off the server.

### API or tool contract changes

The REST API and the MCP tools have distinct contracts: the MCP tools convert API responses into results of their own and accept some parameters that the API does not (see [ADR 015](docs/decisions/015-mcp-views.md)). A contract change is a change to either contract: names of endpoints or tools, parameters, schemas, shapes of responses or results, or paths. Steps marked “API” or “MCP” below apply only to a change of that contract.

When you **make an API or tool contract change** in a feature branch:

1. MCP: Update the in-band documentation, which MCP clients read first: in `mcp.ts`, the descriptions of the changed tools and the `getOverview` text (`kilotestOverview`); in `mcpSchemas.ts` and `api/schemas.ts`, the descriptions of changed parameters and result fields.
2. MCP: If the name or the input parameters of a tool change incompatibly, add an entry to `legacyMCPCalls` in `mcp.ts`, because the ChatGPT app directory keeps advertising the previous contract until OpenAI rechecks the server.
3. `llms.txt`: Update entries in the “API” and “MCP Server” sections as needed. The initial paragraph is generated, so do not edit it.
4. `llms-full.txt`: Update the “API” and “MCP server” sections and other descriptions as needed. The initial paragraph is generated, so do not edit it.
5. `capability.md` and `README.md`: Update their prose to describe the changed behavior.
6. MCP: Update `docs/openai-plugin/skills/kilotest-overview/SKILL.md` and the `tools_triggered` fields of the test cases in `docs/openai-plugin/plugin.json`. If either file changes, increase the `version` of `plugin.json` and rewrite its `release_notes`.
7. Stage, commit, and optionally push all changes.
8. Execute `npm run prePR -- <level>` (`major`, `minor`, or `patch`). It regenerates `openapi.yaml`, `openapi-3.0.yaml`, `lhm.plugin.json`, and the version of `server.json`, among other things.
9. Submit a pull request.
10. When all checks succeed, squash-merge to `main` and delete the feature branch on GitHub.
11. Execute `npm run postPR` (with interactive browser authentication). It publishes the package to npm and `lhm.plugin.json` to the LobeHub MCP Market (`npm run publish:lhm`), among other things.
12. Wait until `npmjs.com` has processed the publication.
13. Use `git pull`, `npm ci --omit=dev`, and `pm2 restart kilotest` (but **not** `npm audit fix`) to deploy the revised `main` branch on the public server (see step 7 of “No API changes” about `--omit=dev`).
14. API: In [RapidAPI Studio](https://rapidapi.com/studio/api_91f2ce07-2572-48bd-a34d-ff01ed6cd039/publish/general), update the existing version of the API at `Hub Listing` → `Definitions` → `CI/CD` → `Import OpenAPI` by uploading the regenerated `openapi-3.0.yaml`; this replaces any configuration edited in Studio. Do not create a new version, unless the change is incompatible (for example, a removed or renamed endpoint or parameter) and earlier versions must remain available. In that case, create it with the versions dropdown → **Manage Versions**, set it Active and Current, and expect subscribers to switch to it themselves. RapidAPI version names are independent of the npm version in the document’s `info.version`.
15. MCP: Visit the [Claude directory](https://claude.ai/directory/manage/kilotest?tab=edit), edit any changed entries, and submit the changes.
16. MCP: Update the OpenAI plugin in the [plugin submission portal](https://platform.openai.com/plugins):
    - If the tools of the deployed MCP server changed: open the plugin, select **MCPs**, choose the connected server, and under **Issues** select **Rescan**. No new package is needed. (OpenAI also rescans the server daily.)
    - If any file in `docs/openai-plugin` changed: check that step 6 increased the `version` in `plugin.json` (to a version ID much smaller than the NPM package version). Create a ZIP of the contents of `docs/openai-plugin`, excluding `.DS_Store` files (for example, `cd docs/openai-plugin && zip -r ../../kilotest-plugin.zip . -x '*.DS_Store'`). Select the “Metadata & Skills” tab, activate the “Upload new version” button, verify that the correct version appears as a Draft, activate the “Submit for review” button, and complete and submit the attestation form. The “In review” status of the submitted version will appear.
17. Confirm the definition changes at [SealKeeper](https://sealkeeper.run/me/item/kilotest.com/kilotest-com).

If any step fails, see the details in `docs/AI-TOOLS.md` for troubleshooting instructions.
