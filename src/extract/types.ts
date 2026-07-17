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
}

export interface SessionExtract {
  session: SessionRef;
  events: ExtractEvent[];
  rawBytes: number;
  /** Sum of the utf8 byte length of every event's `text`/`toolName`. */
  extractBytes: number;
  /**
   * Raw parsed records from the session file, BEFORE content filtering (isMeta/origin/
   * thinking/tool-result exclusions etc.) — i.e. `readAllRecords(file).length`, not
   * `events.length`. Zero here despite non-trivial `rawBytes` means the file couldn't
   * be parsed as JSONL at all (format drift); zero `events` with a healthy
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
