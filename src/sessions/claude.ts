import { existsSync, readdirSync, statSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { findInHead, nonEmptyString } from "./jsonl.js";
import { isUnderAnyRoot } from "./resolve.js";
import type { SessionRef } from "./types.js";

export function claudeProjectsDir(): string {
  return path.join(os.homedir(), ".claude", "projects");
}

/**
 * Find every Claude Code session recorded under one of `roots`.
 *
 * The critical rule: NEVER decode the project directory name back into a path.
 * Claude Code encodes the cwd by collapsing `/`, ` ` and `-` all into `-`, which is
 * lossy and not reversible. Verified on real data:
 *
 *   -Users-example-Projects-Sample-Project  →  /Users/example/Projects/Sample Project
 *
 * That one directory name is equally consistent with `/Users/…/Sample-Project` and
 * `/Users/…/Sample/Project`. The `cwd` recorded inside the session is the only ground truth.
 *
 * That encoding is also why one project spans several directories: worktrees live at
 * `<repo>/.claude/worktrees/<name>` and each gets its own dir. A real project on this
 * test corpus spans 3 dirs / 12 sessions, so reading only the obvious directory returns 9
 * of 12 with no error — the exact silent-partial failure this module exists to prevent.
 */
export function findClaudeSessions(
  roots: string[],
  projectsDir: string = claudeProjectsDir(),
): SessionRef[] {
  if (!existsSync(projectsDir)) return [];

  const found: SessionRef[] = [];

  for (const entry of readdirSync(projectsDir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const dir = path.join(projectsDir, entry.name);

    let files: string[];
    try {
      files = readdirSync(dir);
    } catch {
      continue;
    }

    for (const name of files) {
      if (!name.endsWith(".jsonl")) continue;
      const file = path.join(dir, name);

      const cwd = readSessionCwd(file);
      if (cwd === undefined) continue;

      const root = isUnderAnyRoot(cwd, roots);
      if (root === undefined) continue;

      let sizeBytes: number;
      try {
        sizeBytes = statSync(file).size;
      } catch {
        continue;
      }

      found.push({
        tool: "claude-code",
        file,
        sessionId: path.basename(name, ".jsonl"),
        cwd,
        root,
        sizeBytes,
      });
    }
  }

  return found;
}

/**
 * The first non-null `cwd` in the session.
 *
 * `cwd` is null on record 0 and 1 of every Claude Code session (30/30 sampled) and lands
 * at index 2-5, so "read the first record" returns null 100% of the time. Scan forward.
 * Codex is the exact inverse — see `codex.ts`.
 */
function readSessionCwd(file: string): string | undefined {
  return findInHead(file, (record) => {
    if (typeof record !== "object" || record === null) return undefined;
    return nonEmptyString((record as { cwd?: unknown }).cwd);
  });
}
