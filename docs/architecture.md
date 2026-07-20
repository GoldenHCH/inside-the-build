# Architecture and maintenance invariants

Inside the Build is a plain Node.js ESM package with a local stdio MCP server. Bun is used
for development and tests only.

## Pipeline

1. `resolveProject` resolves the main Git worktree and linked worktrees.
2. Claude Code and Codex discovery locate session files by recorded working directory.
3. The freshness check identifies and removes the session invoking `submit_takehome`.
4. Extractors keep human prompts, visible assistant text, and tool names.
5. The renderer builds instructions plus indexed source events and a diagnostic footer.
6. The candidate's agent writes `<repository>-inside-the-build.md`.

The MCP tool and prompt are both named `submit_takehome` and run the same pipeline.

## Maintenance invariants

- Do not decode Claude Code project-directory names back into filesystem paths; that encoding
  is lossy. Read the recorded `cwd`.
- Preserve spaces and use NUL-delimited Git worktree output. Never whitespace-split paths.
- Resolve symlinks before comparing paths, including the macOS `/var` to `/private/var`
  boundary.
- Keep the home-directory guard and apply it to every trusted worktree root.
- Keep the session cap fail-closed and show the matched sessions in the error.
- Do not make Claude Code discovery recursive without an explicit `subagents/` exclusion and
  provenance tests. Subagent instructions are not human prompts.
- When `origin` exists on a Claude user record, only `origin.kind === "human"` is a human
  prompt.
- Do not add tool results, command output, file contents, or hidden reasoning to extraction
  without a public privacy review and documentation update.
- Runtime code in `src/` must remain compatible with plain Node.js 20+.
- Changes to discovery, extraction, prompt construction, or report claims require tests and
  updates to [Data flow and privacy](data-flow-and-privacy.md) and
  [Known limitations](limitations.md).

## Public boundaries

The package exposes the `inside-the-build` MCP executable and keeps the former
`takehome-mcp` and `takehome-sessions` names as beta compatibility aliases. The source
modules are not a stable library API during `0.x`.

