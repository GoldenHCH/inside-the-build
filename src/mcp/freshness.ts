import { statSync } from "node:fs";
import { extractSession } from "../extract/index.js";
import type { SessionRef } from "../sessions/types.js";

/**
 * A session with more genuine prompts than this wasn't just started to invoke this
 * tool — the candidate has been using it for a while first.
 *
 * This counts extracted `kind: "prompt"` events (the same signal the artifact itself is
 * built from — see `extractClaudeSession`'s `isGenuineUserRecord`), NOT raw JSONL
 * records. Raw record count was the original metric here and was wrong: measured live on
 * a real, genuinely-fresh session (`submit my takehome` as the literal first message,
 * nothing else), Claude Code had already written 22 non-conversational bookkeeping
 * records — `mode`, `permission-mode`, `file-history-snapshot`, `last-prompt`,
 * `ai-title`, `attachment` — before the tool even ran, none of which reflect prior work.
 * That false-rejected a real fresh session as stale. Filtered to genuine prompts, that
 * same session measured 2 (the request, plus one `[Request interrupted by user]` from a
 * retry) — real prior-work sessions on this machine measured 5+ under the same metric.
 * Limit of 3 leaves room for one such retry/interruption without opening the door to an
 * actual prior conversation.
 */
export const FRESHNESS_PROMPT_LIMIT = 3;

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
 *
 * Present-but-unmatched is deliberately NOT a fallback trigger. If Claude Code told us
 * the session id and it isn't in the discovered set (the transcript hasn't been flushed
 * to disk yet is the observed real-world case — verified live, not hypothetical: it
 * false-rejected a genuinely fresh session as stale), the mtime heuristic has no way to
 * tell "our own not-yet-visible file" apart from "some other real work session in this
 * project that happens to be newest." Guessing wrong in either direction is bad: it can
 * drop a candidate's real work from the artifact, or reject a fresh session as stale.
 * Treating it as unidentified is the safe default already established below (fresh by
 * default when self can't be determined).
 */
export function identifySelfSession(
  sessions: SessionRef[],
  env: NodeJS.ProcessEnv = process.env,
): SessionRef | undefined {
  if (sessions.length === 0) return undefined;

  const wantedId = env.CLAUDE_CODE_SESSION_ID;
  if (wantedId !== undefined) {
    return sessions.find((s) => s.tool === "claude-code" && s.sessionId === wantedId);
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
  promptCount: number;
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
  limit: number = FRESHNESS_PROMPT_LIMIT,
): FreshnessCheck {
  const self = identifySelfSession(sessions, env);
  if (self === undefined) return { fresh: true, self: undefined, promptCount: 0 };

  const promptCount = extractSession(self).events.filter((e) => e.kind === "prompt").length;
  return { fresh: promptCount <= limit, self, promptCount };
}

/** Remove the invoking session from the set handed to extraction — it's the submission action, not part of the work being submitted. */
export function excludeSelf(sessions: SessionRef[], self: SessionRef | undefined): SessionRef[] {
  if (self === undefined) return sessions;
  return sessions.filter((s) => !(s.tool === self.tool && s.file === self.file));
}
