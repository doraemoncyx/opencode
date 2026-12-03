# Core CodeMode Host

Host side of `@opencode/codemode`: the `execute` tool, the catalog, and the model-facing instructions.

- The advertised sandbox surface and the "call direct tools directly" guidance are not in this package: the user-level plugin `~/.config/opencode/plugins/fork-hints.js` appends them in the session `context`, `compaction`, and `generate` hooks. Change the plugin when that text needs to change, and do not add it back to `instructions.ts` or the `execute` description.
