# Core CodeMode Host

Host side of `@opencode/codemode`: the `execute` tool, the catalog, and the model-facing instructions. The sandbox never learns the host's native tool names, so every remedy that names one lives here.

- The same mistake surfaces as two different diagnostics: `UnknownTool` for `tools.webfetch(...)` and `ExecutionFailure` carrying `Unknown identifier 'webfetch'` for a bare call. `failureHints` in `tool.ts` must rescue both; a fix in one path alone leaves the common case unhelped.
- The advertised sandbox surface and the "call direct tools directly" guidance are not in this package: the user-level plugin `~/.config/opencode/plugins/fork-hints.js` appends them in the session `context`, `compaction`, and `generate` hooks. Change the plugin when that text needs to change, and do not add it back to `instructions.ts` or the `execute` description.
