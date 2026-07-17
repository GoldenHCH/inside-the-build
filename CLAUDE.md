# takehome-sessions

A plugin a candidate runs after finishing a take-home. Reads the Claude Code / Codex
sessions they produced while working, and emits a markdown process artifact they submit
alongside their code. No server, no database, no upload — the candidate carries the
artifact.

## Read this first

**`HANDOFF.md` is the source of truth for project state.** Read it before planning any
work. It carries what's done (T1–T7, T11), what's left (T8, T9, T10), the verified facts
about the session formats, and the open risks. Do not re-derive those facts — they were
measured against real data and the measurements are cited.

## The rule that matters here

**Verify against real data before asserting anything.** This machine has 145 real Claude
Code sessions and 66 real Codex rollouts. Every wrong claim in this build came from
reasoning about a surface instead of checking it; every finding backed by a measurement
held up. `HANDOFF.md` lists the specific wrong claims so you can expect the same trap.

Real-data target for end-to-end checks: `/Users/goldenhuang/Desktop/AI LMS`
→ 25 sessions (12 claude-code / 3 dirs, 13 codex / 3 date dirs), 20.7 MB raw, 5.76% extract.

## Commands

```
bun test                                   # 93 tests, must stay green
bunx tsc --noEmit                          # typecheck
bunx tsc                                   # build → dist/
node dist/cli.js "<path>" --prompt         # the artifact prompt, as the MCP tool renders it
bun run src/cli.ts "<path>" --extract      # extraction debug view
node dist/mcp/bin.js                       # the MCP server (stdio)
```

## Toolchain

bun for dev and tests; `tsc` builds ESM targeting **plain Node**, because candidates run
`npx` on whatever Node their agent CLI already installed. `tsconfig.json` pins
`types: ["node"]` so a bun-only API is a compile error rather than a runtime surprise on
someone else's machine. **Never let bun leak into `src/`.**

## Skill routing

When the user's request matches an available skill, invoke it via the Skill tool. When in
doubt, invoke the skill.

- Product ideas/brainstorming → invoke /office-hours
- Strategy/scope → invoke /plan-ceo-review
- Architecture → invoke /plan-eng-review
- Bugs/errors → invoke /investigate
- QA/testing site behavior → invoke /qa or /qa-only
- Code review/diff check → invoke /review
- Ship/deploy/PR → invoke /ship or /land-and-deploy
- Save progress → invoke /context-save
- Resume context → invoke /context-restore
