import { nonEmptyString, readAllRecords } from "../sessions/jsonl.js";
import type { SessionRef } from "../sessions/types.js";
import { readProvenance } from "./provenance.js";
import type { ExtractEvent, ExtractionOutcome } from "./types.js";

/**
 * Extract signal from a Claude Code session.
 *
 * Verified on real data (a real project's sessions, block types counted not guessed):
 *
 *   type:user content array   → 418 tool_result-only arrays, 57 text (48 plain string +
 *                                9 array-with-text). tool_result and text never occur
 *                                in the SAME array — each user record is homogeneous.
 *   type:assistant content    → 419 tool_use, 231 thinking, 227 text.
 *
 * So: a `user` record's content is either a plain string (always genuine typed input —
 * tool results are never shipped as a bare string) or an array of blocks, in which case
 * only `type:"text"` blocks are ours; `tool_result` blocks are dropped as tool output.
 * An `assistant` record's `text` blocks are the reply the candidate actually read;
 * `tool_use` blocks name what ran; `thinking` blocks are extended reasoning the
 * candidate never saw and are excluded — at 231 occurrences in that sample, keeping
 * them would have meaningfully undermined the whole point of extracting only signal.
 *
 * `isMeta` user records are system-injected (reminders, tool-result plumbing) rather
 * than something the candidate typed, and are skipped — same exclusion T1's own byte
 * measurements already applied when computing the "prompts are ~3.4%" figure.
 *
 * `isMeta` isn't the only such marker, and trusting "string content = genuine input" on
 * its own was wrong: a real session on this machine had `type:"user"` records whose
 * string content was a `<task-notification>...` block — a subagent reporting back to
 * the main thread, auto-injected, not the candidate typing anything. Those carry
 * `origin: {kind: "task-notification"}` instead of `origin: {kind: "human"}`. Swept the
 * full corpus (2,923 real `type:user` records) to calibrate against real values rather
 * than this one example: `origin.kind` is `human` (71), `task-notification` (13), or the
 * field is absent entirely (2,839 — the common case, an older format that predates it).
 * So the rule is allowlist-shaped, not denylist-shaped: when `origin` is present, only
 * `kind === "human"` passes. A denylist of known-bad kinds would silently miss whatever
 * non-human kind gets introduced next.
 */
export function extractClaudeSession(session: SessionRef): ExtractionOutcome {
  const records = readAllRecords(session.file);
  const events: ExtractEvent[] = [];

  records.forEach((record, seq) => {
    if (typeof record !== "object" || record === null) return;
    const r = record as Record<string, unknown>;

    const timestamp = nonEmptyString(r.timestamp);
    const uuid = nonEmptyString(r.uuid);
    const parentUuid =
      typeof r.parentUuid === "string" ? r.parentUuid : r.parentUuid === null ? null : undefined;

    if (r.type === "user" && isGenuineUserRecord(r)) {
      for (const text of userPromptTexts(r.message)) {
        events.push({
          tool: "claude-code",
          sessionId: session.sessionId,
          seq,
          kind: "prompt",
          text,
          ...(timestamp !== undefined ? { timestamp } : {}),
          ...(uuid !== undefined ? { uuid } : {}),
          ...(parentUuid !== undefined ? { parentUuid } : {}),
        });
      }
    } else if (r.type === "assistant") {
      for (const block of assistantContentBlocks(r.message)) {
        const base = {
          tool: "claude-code" as const,
          sessionId: session.sessionId,
          seq,
          ...(timestamp !== undefined ? { timestamp } : {}),
          ...(uuid !== undefined ? { uuid } : {}),
          ...(parentUuid !== undefined ? { parentUuid } : {}),
        };

        if (block.type === "text") {
          const text = nonEmptyString(block.text);
          if (text !== undefined) events.push({ ...base, kind: "assistant_text", text });
        } else if (block.type === "tool_use") {
          const toolName = nonEmptyString(block.name);
          if (toolName !== undefined) events.push({ ...base, kind: "tool_use", toolName });
        }
        // "thinking" and anything else: not part of the reply the candidate saw, skip.
      }
    }
  });

  return { events, recordCount: records.length, ...readProvenance(records) };
}

/** Is this `type:user` record something the candidate actually typed? */
function isGenuineUserRecord(r: Record<string, unknown>): boolean {
  if (r.isMeta === true) return false;

  const origin = r.origin;
  if (typeof origin === "object" && origin !== null) {
    const kind = (origin as { kind?: unknown }).kind;
    if (typeof kind === "string" && kind !== "human") return false;
  }

  return true;
}

/** A user record's genuine typed text — never a tool_result, whichever shape it's in. */
function userPromptTexts(message: unknown): string[] {
  if (typeof message !== "object" || message === null) return [];
  const content = (message as { content?: unknown }).content;

  if (typeof content === "string") {
    const text = nonEmptyString(content);
    return text === undefined ? [] : [text];
  }

  if (Array.isArray(content)) {
    const texts: string[] = [];
    for (const block of content) {
      if (typeof block !== "object" || block === null) continue;
      const b = block as { type?: unknown; text?: unknown };
      if (b.type !== "text") continue; // tool_result and anything else: not ours
      const text = nonEmptyString(b.text);
      if (text !== undefined) texts.push(text);
    }
    return texts;
  }

  return [];
}

interface AssistantBlock {
  type?: unknown;
  text?: unknown;
  name?: unknown;
}

function assistantContentBlocks(message: unknown): AssistantBlock[] {
  if (typeof message !== "object" || message === null) return [];
  const content = (message as { content?: unknown }).content;
  if (!Array.isArray(content)) return [];
  return content.filter(
    (b): b is AssistantBlock => typeof b === "object" && b !== null,
  );
}
