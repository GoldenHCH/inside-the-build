#!/usr/bin/env node
import path from "node:path";
import { footerContext } from "./artifact/footer.js";
import { formatEvent, renderArtifactPrompt } from "./artifact/render.js";
import { describeError, detectUnparseableSessions } from "./errors.js";
import { extractSessions } from "./extract/index.js";
import { findSessions } from "./sessions/index.js";
import type { SessionRef } from "./sessions/types.js";

/**
 * Debug entry point for T1/T3/T4/T6. Not the product surface — that's the MCP server
 * (T5). This exists so session selection, extraction, and the rendered artifact prompt
 * can be eyeballed against real data, because the failures they guard against
 * (under-reporting, a correction becoming unreadable without the reply it's responding
 * to, a citation that can't be traced) are invisible in the finished artifact.
 */
function main(): number {
  const args = process.argv.slice(2);
  const json = args.includes("--json");
  const extract = args.includes("--extract");
  const showPrompt = args.includes("--prompt");
  const target = args.find((a) => !a.startsWith("--")) ?? process.cwd();

  const result = findSessions(target);

  if (!result.ok) {
    if (json) {
      console.log(JSON.stringify({ ok: false, error: result.error }, null, 2));
      return 1;
    }

    console.error(`${result.error.kind}: ${target}`);
    // TooManySessions carries the list on purpose — a bare refusal tells a human
    // nothing they can act on. Show what would have been swept in before the reason.
    if (result.error.kind === "TooManySessions" && result.error.sessions.length > 0) {
      console.error("");
      printSessionList(result.error.sessions, console.error);
      console.error("");
    }
    // Same describeError() the real MCP server uses — this debug view should show
    // exactly what a candidate would see, not the raw mechanical detail underneath.
    console.error(`  ${describeError(result.error)}`);
    return 1;
  }

  const { project, sessions } = result;

  // --prompt shows exactly what the MCP tool would hand the writing agent — the real
  // artifact of T6 — and nothing else, since wrapping it in the usual summary would
  // bury the thing being checked. Mirrors the real tool's contract exactly, including
  // the UnparseableSessions hard-stop, rather than a debug-only softened version.
  if (showPrompt) {
    const promptExtraction = extractSessions(sessions);
    const unparseable = detectUnparseableSessions(promptExtraction);
    if (unparseable.length > 0) {
      const message = describeError({ kind: "UnparseableSessions", sessions: unparseable });
      if (json) console.log(JSON.stringify({ ok: false, error: message }, null, 2));
      else console.error(message);
      return 1;
    }

    const rendered = renderArtifactPrompt(promptExtraction, footerContext());
    console.log(json ? JSON.stringify({ prompt: rendered }, null, 2) : rendered);
    return 0;
  }

  // Per-tool, because the two tools shard on different axes and a combined count hides
  // that: Claude Code dirs are per-project (worktrees split them), Codex dirs are
  // per-date. "6 dirs" would mean nothing; "3 project dirs" is the number that matters.
  const of = (tool: string) => sessions.filter((s) => s.tool === tool);
  const dirsOf = (tool: string) =>
    new Set(of(tool).map((s) => path.dirname(s.file))).size;

  const extraction = extract ? extractSessions(sessions) : undefined;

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
          ...(extraction !== undefined ? { extraction } : {}),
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
    printSessionList(sessions);
  }

  if (extraction !== undefined) {
    console.log("");
    console.log(
      `extract     ${(extraction.totalExtractBytes / 1024).toFixed(1)} KB of ` +
        `${(extraction.totalRawBytes / 1024 / 1024).toFixed(1)} MB raw ` +
        `(${(extraction.ratio * 100).toFixed(2)}%)`,
    );

    const unparseable = detectUnparseableSessions(extraction);
    if (unparseable.length > 0) {
      console.log("");
      console.log(`⚠ ${describeError({ kind: "UnparseableSessions", sessions: unparseable })}`);
    }

    for (const s of extraction.sessions) {
      if (s.events.length === 0) continue;
      console.log("");
      console.log(`  ${s.session.tool}  ${s.session.sessionId}`);
      s.events.forEach((e, i) => console.log(`    ${formatEvent(e, i + 1, { maxLen: 100 })}`));
    }
  }

  return 0;
}

/** Shared by the success path and the TooManySessions refusal — same list, same shape. */
function printSessionList(
  sessions: SessionRef[],
  print: (line: string) => void = console.log,
): void {
  for (const s of sessions) {
    print(`  ${s.tool.padEnd(11)} ${(s.sizeBytes / 1024).toFixed(0).padStart(6)} KB  ${s.sessionId}`);
    print(`  ${" ".repeat(11)} ${" ".repeat(9)}  ${s.cwd}`);
  }
}

process.exit(main());
