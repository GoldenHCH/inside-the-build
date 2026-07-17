#!/usr/bin/env node
import path from "node:path";
import { findSessions } from "./sessions/index.js";

/**
 * Debug entry point for T1. Not the product surface — that's the MCP server (T5).
 * This exists so session selection can be eyeballed against real data, because the
 * failure it guards against (under-reporting) is invisible in the finished artifact.
 */
function main(): number {
  const args = process.argv.slice(2);
  const json = args.includes("--json");
  const target = args.find((a) => !a.startsWith("--")) ?? process.cwd();

  const result = findSessions(target);

  if (!result.ok) {
    if (json) {
      console.log(JSON.stringify({ ok: false, error: result.error }, null, 2));
    } else {
      console.error(`${result.error.kind}: ${target}`);
      console.error(`  ${result.error.detail.trim()}`);
    }
    return 1;
  }

  const { project, sessions } = result;

  // Per-tool, because the two tools shard on different axes and a combined count hides
  // that: Claude Code dirs are per-project (worktrees split them), Codex dirs are
  // per-date. "6 dirs" would mean nothing; "3 project dirs" is the number that matters.
  const of = (tool: string) => sessions.filter((s) => s.tool === tool);
  const dirsOf = (tool: string) =>
    new Set(of(tool).map((s) => path.dirname(s.file))).size;

  if (json) {
    console.log(
      JSON.stringify(
        {
          ok: true,
          project,
          sessions,
          counts: {
            "claude-code": { sessions: of("claude-code").length, dirs: dirsOf("claude-code") },
            codex: { sessions: of("codex").length, dirs: dirsOf("codex") },
          },
        },
        null,
        2,
      ),
    );
    return 0;
  }

  const totalBytes = sessions.reduce((n, s) => n + s.sizeBytes, 0);

  console.log(`main root   ${project.mainRoot}`);
  for (const root of project.roots.slice(1)) console.log(`  worktree  ${root}`);
  console.log("");
  console.log(`sessions    ${sessions.length}`);
  console.log(
    `  claude-code  ${String(of("claude-code").length).padStart(3)}  across ${dirsOf("claude-code")} project dir(s)`,
  );
  console.log(
    `  codex        ${String(of("codex").length).padStart(3)}  across ${dirsOf("codex")} date dir(s)`,
  );
  console.log(`raw on disk ${(totalBytes / 1024 / 1024).toFixed(1)} MB`);

  if (sessions.length > 0) {
    console.log("");
    for (const s of sessions) {
      console.log(
        `  ${s.tool.padEnd(11)} ${(s.sizeBytes / 1024).toFixed(0).padStart(6)} KB  ${s.sessionId}`,
      );
      console.log(`  ${" ".repeat(11)} ${" ".repeat(9)}  ${s.cwd}`);
    }
  }

  return 0;
}

process.exit(main());
