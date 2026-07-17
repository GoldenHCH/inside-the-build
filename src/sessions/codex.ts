import { existsSync, readdirSync, statSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { findInHead, nonEmptyString } from "./jsonl.js";
import { isUnderAnyRoot } from "./resolve.js";
import type { SessionRef } from "./types.js";

export function codexSessionsDir(): string {
  return path.join(os.homedir(), ".codex", "sessions");
}

/** `rollout-2026-05-03T21-12-13-019df0f8-d90a-7fd0-b092-77fbead69a85.jsonl` */
const ROLLOUT_UUID =
  /([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;

/**
 * Find every Codex session recorded under one of `roots`.
 *
 * Codex stores sessions on a completely different axis from Claude Code: date-partitioned
 * as `~/.codex/sessions/YYYY/MM/DD/rollout-<ts>-<uuid>.jsonl`, with no project boundary on
 * disk at all. `session_index.jsonl` carries only {id, thread_name, updated_at} — no cwd —
 * so it can't do the filtering either.
 *
 * That leaves one option: read each rollout's meta record for `payload.cwd`. It's a
 * bounded head read per file and it never leaves the candidate's machine, but it does mean
 * touching sessions from unrelated projects in order to establish they're unrelated.
 */
export function findCodexSessions(
  roots: string[],
  sessionsDir: string = codexSessionsDir(),
): SessionRef[] {
  if (!existsSync(sessionsDir)) return [];

  const found: SessionRef[] = [];

  for (const file of walkJsonl(sessionsDir)) {
    const meta = readRolloutMeta(file);
    if (meta === undefined) continue;

    const root = isUnderAnyRoot(meta.cwd, roots);
    if (root === undefined) continue;

    let sizeBytes: number;
    try {
      sizeBytes = statSync(file).size;
    } catch {
      continue;
    }

    found.push({
      tool: "codex",
      file,
      sessionId: meta.id ?? sessionIdFromFilename(file),
      cwd: meta.cwd,
      root,
      sizeBytes,
    });
  }

  return found;
}

function* walkJsonl(dir: string): Generator<string> {
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) yield* walkJsonl(full);
    else if (entry.isFile() && entry.name.endsWith(".jsonl")) yield full;
  }
}

/**
 * Codex's meta record carries `payload.cwd` on record 0 — the exact inverse of Claude
 * Code, where record 0's `cwd` is always null. Two tools, two opposite rules; the naive
 * "read record 0" works here and returns nothing there.
 *
 * We still scan rather than hard-indexing record 0, because a bounded scan costs the same
 * and survives a layout change.
 */
function readRolloutMeta(file: string): { cwd: string; id?: string } | undefined {
  return findInHead(file, (record) => {
    if (typeof record !== "object" || record === null) return undefined;
    const payload = (record as { payload?: unknown }).payload;
    if (typeof payload !== "object" || payload === null) return undefined;

    const cwd = nonEmptyString((payload as { cwd?: unknown }).cwd);
    if (cwd === undefined) return undefined;

    const id = nonEmptyString((payload as { id?: unknown }).id);
    return id === undefined ? { cwd } : { cwd, id };
  });
}

function sessionIdFromFilename(file: string): string {
  const stem = path.basename(file, ".jsonl");
  return ROLLOUT_UUID.exec(stem)?.[1] ?? stem;
}
