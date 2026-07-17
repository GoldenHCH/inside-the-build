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

export interface SessionExtract {
  session: SessionRef;
  events: ExtractEvent[];
  rawBytes: number;
  /** Sum of the utf8 byte length of every event's `text`/`toolName`. */
  extractBytes: number;
}

export interface ExtractSummary {
  sessions: SessionExtract[];
  totalRawBytes: number;
  totalExtractBytes: number;
  /** `totalExtractBytes / totalRawBytes`, or 0 when there were no raw bytes at all. */
  ratio: number;
}
