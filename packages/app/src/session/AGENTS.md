# Session UI

`session-identity-header.tsx` is upstream-owned. The fork's only delta is the second argument to `getProjectAvatarVariant`: it passes `project.worktree`, so two projects that share a folder name still get distinct colors. The function accepts `path` as an optional second parameter in `packages/ui/src/data-display/project-avatar/project-avatar.tsx`.

When merging `upstream/dev`, take upstream's `src`, `variant`, and `generated` props and `project()` reads verbatim, then add `, project()?.worktree` to the `variant` call. Do not go back to reading `props.project` there; upstream resolves the location's project through its own memo, and the old form conflicts on every sync.

`new-session/view.tsx` carries the same one-argument delta at its own avatar.
