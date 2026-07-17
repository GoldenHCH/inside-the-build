import type { SessionRef, Tool } from "../sessions/types.js";

/**
 * One piece of human-legible signal pulled out of a session: something the candidate
 * typed, something the agent said back in reply, or a tool the agent invoked.
 *
 * Deliberately NOT included: tool results, file contents pasted into the conversation,
 * and extended-reasoning ("thinking") blocks. Measured on real data: those are 96%+ of
 * a session's raw bytes and none of them are what a human reads to judge how someone
 * directed an agent — that lives in the prompts, the replies, and which tools ran.
 */
export interface ExtractEvent {
  tool: Tool;
  sessionId: string;
  /**
   * Position within the source file, 0-based. The only ordering guarantee for Codex,
   * which has no DAG (see below) — and the tiebreaker for Claude Code when timestamps
   * are absent or coincide.
   */
  seq: number;
  timestamp?: string;
  kind: "prompt" | "assistant_text" | "tool_use";
  /** Set when kind is "prompt" or "assistant_text". */
  text?: string;
  /** Set when kind is "tool_use". */
  toolName?: string;
  /**
   * Claude Code only. Codex sessions carry no equivalent linking field anywhere in
   * their record shape (verified: grepped a real rollout for uuid/parent/id-suffixed
   * keys and found nothing) — a Codex session's only ordering is file sequence, which
   * `seq` already captures. Do not synthesize a DAG for Codex; representing "we don't
   * know" as "no branches" would be a confident-looking lie about something we can't see.
   */
  uuid?: string;
  parentUuid?: string | null;
}

/** What a per-tool extractor (`extractClaudeSession`/`extractCodexSession`) returns. */
export interface ExtractionOutcome {
  events: ExtractEvent[];
  /** `readAllRecords(file).length` — see `SessionExtract.recordCount`. */
  recordCount: number;
  /**
   * The version of the tool that *produced this session* — Claude Code's `version`,
   * Codex's `payload.cli_version`. Read from the records, never from the installed
   * binary: measured on this machine, real sessions carry 11 distinct Claude Code
   * versions and 12 distinct Codex versions, and a Codex rollout reporting
   * `0.133.0-alpha.1` sat next to an installed `0.144.5`. Stamping what's installed now
   * would describe the reader's machine, not the work.
   *
   * Undefined when no record carries it: 145/149 real Claude Code sessions have it
   * (97.3%), 68/68 Codex (100%).
   */
  toolVersion?: string;
  /**
   * The latest timestamp on any record — when the candidate last touched this session.
   *
   * Taken as the max over all records rather than off the last record, because the last
   * record is not reliable: measured across every real session on this machine, only
   * 101/149 (67.8%) of Claude Code sessions carry a timestamp on their final record,
   * versus 68/68 Codex. (A 3-session sample suggested Claude Code *never* did; it drew
   * three of the 32%.) A `tail -1` rule would therefore look correct two thirds of the
   * time and silently return nothing for the rest.
   *
   * Free to compute: both extractors already hold every record via `readAllRecords`, so
   * this needs no tail-reader and no second pass. Undefined only when a session carries
   * no timestamp anywhere — 1 of 149 real Claude Code sessions, 0 of 68 Codex.
   */
  lastActivity?: string;
}

export interface SessionExtract {
  session: SessionRef;
  events: ExtractEvent[];
  rawBytes: number;
  /** Sum of the utf8 byte length of every event's `text`/`toolName`. */
  extractBytes: number;
  /** See `ExtractionOutcome.toolVersion` — the version that produced this session. */
  toolVersion?: string;
  /** See `ExtractionOutcome.lastActivity` — max timestamp across the session's records. */
  lastActivity?: string;
  /**
   * Raw parsed records from the session file, BEFORE content filtering (isMeta/origin/
   * thinking/tool-result exclusions etc.) — i.e. `readAllRecords(file).length`, not
   * `events.length`. Zero here despite non-trivial `rawBytes` means the file changed
   * between discovery and extraction (a TOCTOU race) — NOT format drift, which
   * `UnparseableSessionsError` in `src/errors.ts` explains is unreachable here because
   * discovery and extraction share one parser. Zero `events` with a healthy
   * `recordCount` just means nothing in a well-formed file happened to be extractable
   * signal, which is legitimate. The two are different failure classes — see
   * `src/errors.ts`'s `detectUnparseableSessions`.
   */
  recordCount: number;
}

export interface ExtractSummary {
  sessions: SessionExtract[];
  totalRawBytes: number;
  totalExtractBytes: number;
  /** `totalExtractBytes / totalRawBytes`, or 0 when there were no raw bytes at all. */
  ratio: number;
}
