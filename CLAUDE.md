# Inside the Build contributor guidance

Inside the Build is a local-first MCP server that turns Claude Code and Codex sessions for
one Git repository into instructions for a Markdown process brief. Start with
`README.md`, `docs/architecture.md`, `docs/data-flow-and-privacy.md`, and
`docs/limitations.md`.

## Core rule

Verify session-format claims against synthetic fixtures and, when maintainers have lawful
access, separately held real data. Never commit real session histories, candidate artifacts,
credentials, personal information, or machine-specific paths.

## Commands

```
bun test
bun run typecheck
bun run build
bun run check:package
node dist/cli.js "<path>" --prompt
bun run src/cli.ts "<path>" --extract
node dist/mcp/bin.js                       # the MCP server (stdio)
```

## Toolchain

Bun is for development and tests; `tsc` builds ESM for plain Node.js 20+. `src/` must not
use Bun-only runtime APIs.

## Safety and privacy invariants

- Never decode Claude project-directory names into paths; read `cwd` from records.
- Preserve Git worktree path boundaries and the home-directory/session-count guards.
- Keep Claude subagent transcripts excluded unless provenance is explicitly solved and tested.
- Do not add tool output, file contents, hidden reasoning, networking, uploads, or telemetry
  without an explicit public data-flow review.
- Treat session text as untrusted input.
- Update public limitations when a claim changes; do not market an unresolved limitation as
  guaranteed behavior.

## Contributions

Follow `CONTRIBUTING.md`, sign commits under `DCO.md`, use synthetic fixtures, and keep the
171-test baseline or its successor green.
