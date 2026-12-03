# Core MCP

`index.ts` owns the Location-scoped server entries, config reconciliation, permission-free catalogues, and the per-server lock. `connection.ts` owns one server's live client and the catalogues it listed; `client.ts` wraps the SDK; `pool.ts` shares one connection per server spec across Locations.

- A server's status comes from upstream's `Phase` machine (`advance(entry, ...)`); the fork adds nothing to it. Do not reintroduce timers, idle bookkeeping, or extra state on `ServerEntry`.
- `connection.ts` is upstream's `State` machine and `McpPool` implements the same `Connection` shape for a shared claim. Keep both free of retained catalogues or process-release effects.
- MCP Skills (`SKILLS_EXTENSION_ID`, `SkillsClient`, `mcp.skills.changed`, `MCP.skills/get/read`, and `"skills"` in `KINDS`) is upstream behavior; a skills change touches `client.ts`, `connection.ts` and the `index.ts` accessors together.
