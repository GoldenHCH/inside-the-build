import { statSync } from "node:fs";
import { readAllRecords } from "../sessions/jsonl.js";
import type { SessionRef } from "../sessions/types.js";

/**
 * A session with more records than this wasn't just started to invoke this tool — the
 * candidate has been using it for a while first. Deliberately small and generous: a
 * genuinely fresh "submit my take-home" turn is a handful of records (a prompt or two,
 * a reply, the tool call itself), nowhere near this.
 */
export const FRESHNESS_RECORD_LIMIT = 10;

/**
 * Which of `sessions` is the one currently invoking this tool?
 *
 * Verified live on this machine: Claude Code sets `CLAUDE_CODE_SESSION_ID` in an MCP
 * server's own environment (confirmed present in a real shell launched by Claude Code,
 * and confirmed to match a real transcript filename via `find` — not just a doc claim).
 * Documented as landing in Claude Code v2.1.154; this machine runs 2.1.209.
 *
 * No equivalent exists for Codex — checked; there's an open upstream feature request
 * for exactly this (`CODEX_SESSION_ID`), and the community workaround is the same
 * fallback used here: identify "self" as whichever session file was modified most
 * recently. That holds up because the live session is actively being appended to as
 * the conversation happens — by the time this tool runs, its own invocation was just
 * written as a record, so its mtime should lead every other session by a wide margin.
 *
 * The fallback also serves as a safety net for Claude Code if the env var is ever
 * absent (an older version, or some other invocation path this hasn't been tested
 * against) — same reasoning applies either way.
 */
export function identifySelfSession(
  sessions: SessionRef[],
  env: NodeJS.ProcessEnv = process.env,
): SessionRef | undefined {
  if (sessions.length === 0) return undefined;

  const wantedId = env.CLAUDE_CODE_SESSION_ID;
  if (wantedId !== undefined) {
    const match = sessions.find((s) => s.tool === "claude-code" && s.sessionId === wantedId);
    if (match !== undefined) return match;
  }

  let newest: { session: SessionRef; mtimeMs: number } | undefined;
  for (const session of sessions) {
    let mtimeMs: number;
    try {
      mtimeMs = statSync(session.file).mtimeMs;
    } catch {
      continue;
    }
    if (newest === undefined || mtimeMs > newest.mtimeMs) newest = { session, mtimeMs };
  }
  return newest?.session;
}

export interface FreshnessCheck {
  fresh: boolean;
  self: SessionRef | undefined;
  recordCount: number;
}

/**
 * Is the session invoking this tool fresh?
 *
 * If self can't be identified at all, there's nothing to measure staleness against, so
 * this reports fresh by default: an empty result isn't a loaded-context risk. That
 * happens two ways — `sessions` is empty (nothing under the resolved root, including the
 * invocation itself), or every `statSync` in the mtime fallback threw, which is the
 * file-vanished race `errors.ts` documents. Note the second case also means `excludeSelf`
 * has nothing to remove, so the invoking session gets extracted into the artifact.
 */
export function checkFreshness(
  sessions: SessionRef[],
  env: NodeJS.ProcessEnv = process.env,
  limit: number = FRESHNESS_RECORD_LIMIT,
): FreshnessCheck {
  const self = identifySelfSession(sessions, env);
  if (self === undefined) return { fresh: true, self: undefined, recordCount: 0 };

  const recordCount = readAllRecords(self.file).length;
  return { fresh: recordCount <= limit, self, recordCount };
}

/** Remove the invoking session from the set handed to extraction — it's the submission action, not part of the work being submitted. */
export function excludeSelf(sessions: SessionRef[], self: SessionRef | undefined): SessionRef[] {
  if (self === undefined) return sessions;
  return sessions.filter((s) => !(s.tool === self.tool && s.file === self.file));
}
