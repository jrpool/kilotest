# LLM comparison data

Collected from 28 November to 2 December 2026 via the Kilotest MCP server. Each run answers this user prompt:

> I want to know whether the home page of the International Paralympic Committee is accessible to users with disabilities. Does Kilotest answer this question? If so, what does it report?

## Contents

- `NN-<model>[-<context>][-<effort>].md`: one file per model run. The file name encodes the attributes recorded for the run: the model, the context size where it is recorded (as in `context`, in lower case), and the effort label where it exists (as in `effort`, in lower case). YAML front matter carries the structured metadata; the body is the response, verbatim except for a generated `# Response` heading (present only where the original body had no top-level heading) and heading-level and whitespace/list-spacing corrections made for conformity to Markdown lint rules.
- `runs.csv`: the same metadata, one row per run, for spreadsheets and scripting.
- `prompt.md`: the user prompt given to every model.
- `analyses.md`: analyses of the data.

## Field definitions

- `model`: canonical model name, taken from the model list in `index.html`.
- `platform`: the platform on which the run was made (Hugging Face, Devin, Claude Code, GitHub Copilot, Gemini, Vibe, ChatGPT, Grok, or Manus), as supplied by the data collector.
- `reported_as`: the original section header from `data.txt`, unaltered. Known typographical errors in headers (e.g. `Grok 4.5 {a.k.a. Grok)`, `LLama-3.1-BB-Instruct`) were corrected only in `model`.
- `effort`: the reasoning-effort label exactly as the source platform writes it.
- `reasoning_effort`: the label mapped onto one standardized scale: `none, minimal, low, medium, high, extra, max, xhigh`. Platform synonyms mapped: `No (Reasoning) Effort`->none, `Low (Reasoning) Effort`/`Low Thinking Level`/`Low Effort Level`->low, `Medium Reasoning Effort`->medium, `High (Reasoning) Effort`/`High Thinking Level`/`High Effort Level`->high, `Extra (Effort)`->extra, `Max (Reasoning) Effort`->max, `XHigh Reasoning Effort`->xhigh, `Think off`->none. Labels with no confident cross-platform equivalent (`Think on`, `Think`, `Fast`) are left unmapped here and kept in `effort`.
- `context` / `context_tokens`: the context-window variant named in the header, and the same as a number of tokens.
- `prompt_variant`: how the Kilotest server was invoked: `kilotest prefix`, `mcp server suffix`, or `none`.
- `mode`: `chat` for runs made in a chat mode (Gemini 4 Hydrogen).
- `cost_usd`: recorded only where a header states a price.

## Ordering

Runs are numbered in the alphabetical order of the model list in `index.html`; within a model, the original order of `data.txt` is kept.

Corrected headers:

- Grok 4.5 (a.k.a. Grok) Fast -> Grok 4.5
- LLama-3.1-BB-Instruct -> LLama-3.1-8B-Instruct

## Configuration

All runs on the Hugging Face platform were made with the system-prompt disabled and with the cheapest provider mode. For Ergo, this was called “Cheapest Selection Mode”.
