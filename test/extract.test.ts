import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { rmSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";

import { extractClaudeSession } from "../src/extract/claude.js";
import { extractCodexSession } from "../src/extract/codex.js";
import { extractSessions } from "../src/extract/index.js";
import type { SessionRef } from "../src/sessions/types.js";
import { makeTmpDir, writeJsonlFile } from "./fixtures.js";

let tmp: string;

beforeAll(() => {
  tmp = makeTmpDir("t4-extract-");
});

afterAll(() => {
  rmSync(tmp, { recursive: true, force: true });
});

function claudeSessionRef(file: string, sessionId = "sess-1"): SessionRef {
  return {
    tool: "claude-code",
    file,
    sessionId,
    cwd: "/take-home",
    root: "/take-home",
    sizeBytes: statSync(file).size,
  };
}

function codexSessionRef(file: string, sessionId = "019df0f8-d90a"): SessionRef {
  return {
    tool: "codex",
    file,
    sessionId,
    cwd: "/take-home",
    root: "/take-home",
    sizeBytes: statSync(file).size,
  };
}

describe("extractClaudeSession", () => {
  test("plain-string user content is a prompt", () => {
    const file = writeJsonlFile(tmp, "cc-1.jsonl", [
      { type: "user", message: { role: "user", content: "add a null check" }, uuid: "u1" },
    ]);
    const events = extractClaudeSession(claudeSessionRef(file));
    expect(events).toEqual([
      expect.objectContaining({ kind: "prompt", text: "add a null check" }),
    ]);
  });

  test("a text block inside a user content array is a prompt", () => {
    const file = writeJsonlFile(tmp, "cc-2.jsonl", [
      {
        type: "user",
        message: { role: "user", content: [{ type: "text", text: "try the other approach" }] },
      },
    ]);
    const events = extractClaudeSession(claudeSessionRef(file));
    expect(events.map((e) => e.text)).toEqual(["try the other approach"]);
  });

  test("a tool_result-only user record produces no event", () => {
    // Verified on real data: tool_result and text never coexist in one array — this is
    // the homogeneous-tool_result-only case, which is 90% of `type:user` records.
    const file = writeJsonlFile(tmp, "cc-3.jsonl", [
      {
        type: "user",
        message: {
          role: "user",
          content: [{ type: "tool_result", tool_use_id: "t1", content: "file contents..." }],
        },
      },
    ]);
    expect(extractClaudeSession(claudeSessionRef(file))).toEqual([]);
  });

  test("isMeta user records are excluded even when they carry text", () => {
    const file = writeJsonlFile(tmp, "cc-4.jsonl", [
      { type: "user", isMeta: true, message: { role: "user", content: "<system-reminder>...</system-reminder>" } },
    ]);
    expect(extractClaudeSession(claudeSessionRef(file))).toEqual([]);
  });

  test("origin.kind:task-notification is excluded even though it's plain-string content", () => {
    // Found on real data: a subagent's completion report is auto-injected as a
    // type:user record with plain STRING content (not isMeta, not a tool_result array),
    // which the original "string content = always genuine" rule let straight through.
    const file = writeJsonlFile(tmp, "cc-9.jsonl", [
      {
        type: "user",
        origin: { kind: "task-notification" },
        message: { role: "user", content: "<task-notification>\n<task-id>abc</task-id>\n</task-notification>" },
      },
    ]);
    expect(extractClaudeSession(claudeSessionRef(file))).toEqual([]);
  });

  test("origin.kind:human is a genuine prompt", () => {
    const file = writeJsonlFile(tmp, "cc-10.jsonl", [
      { type: "user", origin: { kind: "human" }, message: { role: "user", content: "fix the off-by-one" } },
    ]);
    const events = extractClaudeSession(claudeSessionRef(file));
    expect(events.map((e) => e.text)).toEqual(["fix the off-by-one"]);
  });

  test("no origin field at all is still a genuine prompt (the common, older-format case)", () => {
    const file = writeJsonlFile(tmp, "cc-11.jsonl", [
      { type: "user", message: { role: "user", content: "add a test for this" } },
    ]);
    const events = extractClaudeSession(claudeSessionRef(file));
    expect(events.map((e) => e.text)).toEqual(["add a test for this"]);
  });

  test("assistant text and tool_use blocks are both extracted; thinking is not", () => {
    const file = writeJsonlFile(tmp, "cc-5.jsonl", [
      {
        type: "assistant",
        message: {
          role: "assistant",
          content: [
            { type: "thinking", thinking: "let me consider the tradeoffs here at length..." },
            { type: "text", text: "I'll check the auth middleware first." },
            { type: "tool_use", id: "x1", name: "Bash", input: { command: "grep -r auth" } },
          ],
        },
      },
    ]);
    const events = extractClaudeSession(claudeSessionRef(file));
    expect(events).toEqual([
      expect.objectContaining({ kind: "assistant_text", text: "I'll check the auth middleware first." }),
      expect.objectContaining({ kind: "tool_use", toolName: "Bash" }),
    ]);
  });

  test("uuid and parentUuid pass through unchanged", () => {
    const file = writeJsonlFile(tmp, "cc-6.jsonl", [
      {
        type: "assistant",
        uuid: "child-uuid",
        parentUuid: "parent-uuid",
        timestamp: "2026-07-16T12:00:00.000Z",
        message: { role: "assistant", content: [{ type: "text", text: "ok" }] },
      },
    ]);
    const [event] = extractClaudeSession(claudeSessionRef(file));
    expect(event?.uuid).toBe("child-uuid");
    expect(event?.parentUuid).toBe("parent-uuid");
    expect(event?.timestamp).toBe("2026-07-16T12:00:00.000Z");
  });

  test("a malformed line is skipped, not thrown on", () => {
    const file = path.join(tmp, "cc-7.jsonl");
    const good = JSON.stringify({
      type: "assistant",
      message: { role: "assistant", content: [{ type: "text", text: "still here" }] },
    });
    writeFileSync(file, `{not valid json\n${good}\n`);
    const events = extractClaudeSession(claudeSessionRef(file));
    expect(events.map((e) => e.text)).toEqual(["still here"]);
  });

  test("a correction stays legible: the reply it corrects is preserved alongside it", () => {
    // The cross-model finding this task implements: dropping assistant text makes a
    // correction unreadable, because you can no longer see what was being corrected.
    const file = writeJsonlFile(tmp, "cc-8.jsonl", [
      {
        type: "assistant",
        uuid: "a1",
        parentUuid: null,
        message: { role: "assistant", content: [{ type: "text", text: "I'll use approach A for the auth check." }] },
      },
      {
        type: "user",
        uuid: "u2",
        parentUuid: "a1",
        message: { role: "user", content: "No, that's wrong — use approach B instead." },
      },
    ]);
    const events = extractClaudeSession(claudeSessionRef(file));
    expect(events.map((e) => ({ kind: e.kind, text: e.text }))).toEqual([
      { kind: "assistant_text", text: "I'll use approach A for the auth check." },
      { kind: "prompt", text: "No, that's wrong — use approach B instead." },
    ]);
    // In file order, so a reader sees the reply immediately before the correction to it.
    expect(events[0]?.seq).toBeLessThan(events[1]?.seq ?? Infinity);
  });
});

describe("extractCodexSession", () => {
  test("user_message and agent_message are prompt/assistant_text", () => {
    const file = writeJsonlFile(tmp, "cx-1.jsonl", [
      { type: "event_msg", timestamp: "t1", payload: { type: "user_message", message: "fix the off-by-one" } },
      { type: "event_msg", timestamp: "t2", payload: { type: "agent_message", message: "found it, one sec" } },
    ]);
    const events = extractCodexSession(codexSessionRef(file));
    expect(events).toEqual([
      expect.objectContaining({ kind: "prompt", text: "fix the off-by-one" }),
      expect.objectContaining({ kind: "assistant_text", text: "found it, one sec" }),
    ]);
  });

  test("function_call and custom_tool_call are tool_use via their name field", () => {
    // custom_tool_call matters specifically because this product ships as an MCP server
    // — a candidate's own MCP tool calls surface exactly this way, not as function_call.
    const file = writeJsonlFile(tmp, "cx-2.jsonl", [
      { type: "response_item", payload: { type: "function_call", name: "shell", call_id: "c1" } },
      { type: "response_item", payload: { type: "custom_tool_call", name: "takehome_submit", call_id: "c2" } },
    ]);
    const events = extractCodexSession(codexSessionRef(file));
    expect(events.map((e) => e.toolName)).toEqual(["shell", "takehome_submit"]);
  });

  test("web_search_call and tool_search_call get fixed labels (they carry no .name)", () => {
    const file = writeJsonlFile(tmp, "cx-3.jsonl", [
      { type: "response_item", payload: { type: "web_search_call", action: "search", status: "completed" } },
      { type: "response_item", payload: { type: "tool_search_call", arguments: "{}", call_id: "c3", execution: {} } },
    ]);
    const events = extractCodexSession(codexSessionRef(file));
    expect(events.map((e) => e.toolName)).toEqual(["web_search", "tool_search"]);
  });

  test("raw messages, reasoning, and every _output/_end result are excluded", () => {
    const file = writeJsonlFile(tmp, "cx-4.jsonl", [
      { type: "response_item", payload: { type: "message", role: "user", content: [{ type: "input_text", text: "hi" }] } },
      { type: "response_item", payload: { type: "reasoning", summary: [], encrypted_content: "..." } },
      { type: "response_item", payload: { type: "function_call_output", call_id: "c1", output: "..." } },
      { type: "response_item", payload: { type: "custom_tool_call_output", call_id: "c2", output: "..." } },
      { type: "response_item", payload: { type: "tool_search_output", call_id: "c3", output: "..." } },
      { type: "event_msg", payload: { type: "token_count", input_tokens: 10 } },
      { type: "event_msg", payload: { type: "task_started" } },
      { type: "event_msg", payload: { type: "task_complete" } },
      { type: "event_msg", payload: { type: "thread_settings_applied" } },
      { type: "event_msg", payload: { type: "item_completed" } },
      { type: "event_msg", payload: { type: "mcp_tool_call_end", call_id: "c2", result: "...", duration: 1 } },
      { type: "event_msg", payload: { type: "exec_command_end", call_id: "c1" } },
      { type: "event_msg", payload: { type: "patch_apply_end", call_id: "c4" } },
      { type: "event_msg", payload: { type: "web_search_end", call_id: "c5" } },
      { type: "event_msg", payload: { type: "agent_reasoning", text: "thinking about it..." } },
    ]);
    expect(extractCodexSession(codexSessionRef(file))).toEqual([]);
  });

  test("session-level records (turn_context, session_meta, world_state, compacted) produce no events", () => {
    const file = writeJsonlFile(tmp, "cx-5.jsonl", [
      { type: "session_meta", payload: { id: "s1", cwd: "/take-home" } },
      { type: "turn_context", payload: {} },
      { type: "world_state", payload: {} },
      { type: "compacted", payload: {} },
    ]);
    expect(extractCodexSession(codexSessionRef(file))).toEqual([]);
  });

  test("no uuid/parentUuid is ever attached — Codex has no DAG", () => {
    const file = writeJsonlFile(tmp, "cx-6.jsonl", [
      { type: "event_msg", payload: { type: "user_message", message: "hello" } },
    ]);
    const [event] = extractCodexSession(codexSessionRef(file));
    expect(event?.uuid).toBeUndefined();
    expect(event?.parentUuid).toBeUndefined();
  });

  test("a malformed line is skipped, not thrown on", () => {
    const file = path.join(tmp, "cx-7.jsonl");
    const good = JSON.stringify({ type: "event_msg", payload: { type: "user_message", message: "survived" } });
    writeFileSync(file, `not json at all\n${good}\n`);
    const events = extractCodexSession(codexSessionRef(file));
    expect(events.map((e) => e.text)).toEqual(["survived"]);
  });
});

describe("extractSessions", () => {
  test("computes raw/extract bytes and ratio across a mixed set of sessions", () => {
    const ccFile = writeJsonlFile(tmp, "sum-cc.jsonl", [
      { type: "user", message: { role: "user", content: "abcde" } }, // 5 bytes
    ]);
    const cxFile = writeJsonlFile(tmp, "sum-cx.jsonl", [
      { type: "event_msg", payload: { type: "agent_message", message: "abc" } }, // 3 bytes
    ]);

    const summary = extractSessions([claudeSessionRef(ccFile), codexSessionRef(cxFile)]);

    expect(summary.totalExtractBytes).toBe(8); // 5 + 3
    expect(summary.totalRawBytes).toBe(statSync(ccFile).size + statSync(cxFile).size);
    expect(summary.ratio).toBeCloseTo(8 / summary.totalRawBytes, 10);
    expect(summary.sessions.length).toBe(2);
  });

  test("ratio is 0, not NaN or Infinity, when there are no raw bytes", () => {
    const summary = extractSessions([]);
    expect(summary.totalRawBytes).toBe(0);
    expect(summary.totalExtractBytes).toBe(0);
    expect(summary.ratio).toBe(0);
  });
});
