import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

/**
 * Pure fixture builders shared across test files. No module-level state — each caller
 * builds its own tmp dir and passes it through, so tests can construct independent
 * scenarios (a normal project, a project whose root IS the home directory, etc.)
 * without sharing directories they'd have to be careful not to collide on.
 */

export function git(cwd: string, args: string[]): void {
  execFileSync("git", ["-C", cwd, ...args], { stdio: "ignore" });
}

/**
 * A fresh, realpath-resolved tmp directory.
 *
 * realpath matters here, not just hygiene: on macOS `os.tmpdir()` is under `/var`,
 * which is a symlink to `/private/var`. git reports the canonical form, so a fixture
 * holding the symlinked form would compare against a different string for the same
 * directory — the exact bug `canonical()` in `resolve.ts` exists to absorb in
 * production. Tests need the same starting point production code will see.
 */
export function makeTmpDir(prefix: string): string {
  return realpathSync.native(mkdtempSync(path.join(os.tmpdir(), prefix)));
}

/** `git init` + minimal config + one commit, so the directory is a real repo. */
export function initGitRepo(dir: string): void {
  mkdirSync(dir, { recursive: true });
  git(dir, ["init", "-q"]);
  git(dir, ["config", "user.email", "t@example.com"]);
  git(dir, ["config", "user.name", "T"]);
  writeFileSync(path.join(dir, "README.md"), "take home\n");
  git(dir, ["add", "-A"]);
  git(dir, ["commit", "-qm", "init"]);
}

/** A linked worktree under `repo`, mirroring Claude Code's `.claude/worktrees` layout. */
export function addWorktree(repo: string, worktreeDir: string): void {
  git(repo, ["worktree", "add", "-q", "--detach", worktreeDir]);
}

/** Write `records` as JSONL, one object per line. Returns the file path written. */
export function writeJsonlFile(dir: string, filename: string, records: unknown[]): string {
  mkdirSync(dir, { recursive: true });
  const file = path.join(dir, filename);
  writeFileSync(file, records.map((r) => JSON.stringify(r)).join("\n") + "\n");
  return file;
}

/**
 * Mirrors the real Claude Code shape: `cwd` is null on records 0-1 and lands at 2.
 * `dirName` is deliberately allowed to disagree with `cwd` — that's the whole point of
 * the "never decode the directory name" rule this product depends on. Carries genuine
 * `message.content` (not just enough for cwd-detection) so this same fixture also
 * produces real extractable events for T4/T5/T6 tests, not only T1/T3's membership
 * checks.
 */
export function writeClaudeSession(
  projectsDir: string,
  dirName: string,
  sessionId: string,
  cwd: string,
): string {
  return writeJsonlFile(path.join(projectsDir, dirName), `${sessionId}.jsonl`, [
    { type: "summary", cwd: null, sessionId },
    { type: "queue-operation", cwd: null, sessionId },
    {
      type: "user",
      cwd,
      sessionId,
      uuid: "u1",
      timestamp: "2026-07-16T00:00:00Z",
      message: { role: "user", content: "add a null check to the auth handler" },
    },
    {
      type: "assistant",
      cwd,
      sessionId,
      uuid: "u2",
      parentUuid: "u1",
      message: {
        role: "assistant",
        content: [{ type: "text", text: "I'll check the auth middleware first." }],
      },
    },
  ]);
}

/** Mirrors the real Codex shape: `payload.cwd` on record 0, date-partitioned path. */
export function writeCodexRollout(
  sessionsDir: string,
  datePath: string,
  uuid: string,
  cwd: string,
): string {
  return writeJsonlFile(path.join(sessionsDir, datePath), `rollout-2026-05-03T21-12-13-${uuid}.jsonl`, [
    {
      timestamp: "2026-05-03T21:12:13Z",
      type: "session_meta",
      payload: { id: uuid, cwd, cli_version: "0.143.0", originator: "cli" },
    },
    { timestamp: "2026-05-03T21:12:20Z", type: "event", payload: {} },
  ]);
}
