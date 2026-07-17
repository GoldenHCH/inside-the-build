import { nonEmptyString, readAllRecords } from "../sessions/jsonl.js";
import type { SessionRef } from "../sessions/types.js";
import { readProvenance } from "./provenance.js";
import type { ExtractEvent, ExtractionOutcome } from "./types.js";

/**
 * Extract signal from a Codex session.
 *
 * Verified on every real rollout on this machine — `.type`/`.payload.type` distributions
 * counted, not guessed. (66 rollouts when these were counted; the corpus has since grown
 * to 68, which is the figure `provenance.ts` and HANDOFF.md cite. Same corpus, measured
 * at different times.) Codex logs conversation content on two parallel tracks:
 *
 *   response_item  →  raw API items: message (role+content blocks, incl. a "developer"
 *                      role we don't want), reasoning, function_call / function_call_output,
 *                      custom_tool_call / custom_tool_call_output, web_search_call,
 *                      tool_search_call / tool_search_output.
 *   event_msg      →  a curated event log: user_message / agent_message (each carrying
 *                      a plain-string `.message` — no role-filtering or block-parsing
 *                      needed), plus lifecycle bookkeeping (token_count, task_started/
 *                      complete, thread_*, item_completed, context_compacted, ...) and
 *                      agent_reasoning (the thinking-equivalent).
 *
 * This extractor takes text exclusively from `event_msg` (clean, pre-filtered) and tool
 * invocations exclusively from `response_item`'s four "_call" payload types — the two
 * tracks don't overlap, so there's no double-counting to guard against.
 *
 * `custom_tool_call` matters here specifically: this product ships as an MCP server, so
 * a candidate's own MCP tool calls surface as `custom_tool_call`, not `function_call`.
 * Missing it would mean silently dropping tool usage for the exact kind of tool this
 * product itself is.
 *
 * No uuid/parentUuid: confirmed by grepping a real rollout for every uuid/parent/
 * id-suffixed key and finding nothing beyond `call_id` (which pairs a call to its own
 * output, not turns to each other). Codex sessions are a flat, file-ordered sequence.
 */
export function extractCodexSession(session: SessionRef): ExtractionOutcome {
  const records = readAllRecords(session.file);
  const events: ExtractEvent[] = [];

  records.forEach((record, seq) => {
    if (typeof record !== "object" || record === null) return;
    const envelope = record as { type?: unknown; timestamp?: unknown; payload?: unknown };

    if (typeof envelope.payload !== "object" || envelope.payload === null) return;
    const payload = envelope.payload as Record<string, unknown>;
    const timestamp = nonEmptyString(envelope.timestamp);
    const base = {
      tool: "codex" as const,
      sessionId: session.sessionId,
      seq,
      ...(timestamp !== undefined ? { timestamp } : {}),
    };

    if (envelope.type === "event_msg") {
      if (payload.type === "user_message") {
        const text = nonEmptyString(payload.message);
        if (text !== undefined) events.push({ ...base, kind: "prompt", text });
      } else if (payload.type === "agent_message") {
        const text = nonEmptyString(payload.message);
        if (text !== undefined) events.push({ ...base, kind: "assistant_text", text });
      }
      // token_count, task_started/complete, thread_*, item_completed, mcp_tool_call_end,
      // exec_command_end, patch_apply_end, web_search_end, agent_reasoning, ...: results
      // and lifecycle bookkeeping, not content. Skip.
    } else if (envelope.type === "response_item") {
      const toolName = codexToolName(payload);
      if (toolName !== undefined) events.push({ ...base, kind: "tool_use", toolName });
      // "message" (raw role+content item — we take text from event_msg instead),
      // "reasoning", and the "_output" counterparts of the four call types: skip.
    }
    // turn_context, session_meta, world_state, compacted: session-level state, not
    // conversation content. Skip.
  });

  return { events, recordCount: records.length, ...readProvenance(records) };
}

/**
 * The four `response_item` payload types that represent "a tool was invoked", and how
 * to name each one. `function_call` and `custom_tool_call` carry an explicit `.name`;
 * `web_search_call` and `tool_search_call` don't (verified: `{action,status,type}` and
 * `{arguments,call_id,execution,status,type}` respectively) — those get a fixed label
 * derived from what they are, since the payload type itself IS the tool identity.
 */
function codexToolName(payload: Record<string, unknown>): string | undefined {
  switch (payload.type) {
    case "function_call":
    case "custom_tool_call":
      return nonEmptyString(payload.name);
    case "web_search_call":
      return "web_search";
    case "tool_search_call":
      return "tool_search";
    default:
      return undefined;
  }
}
