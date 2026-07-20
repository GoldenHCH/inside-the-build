import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { mkdirSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import path from "node:path";

import { checkFreshness, excludeSelf, FRESHNESS_PROMPT_LIMIT, identifySelfSession } from "../src/mcp/freshness.js";
import { createServer, TOOL_NAME } from "../src/mcp/server.js";
import type { SessionRef } from "../src/sessions/types.js";
import { initGitRepo, makeTmpDir, writeClaudeSession, writeJsonlFile } from "./fixtures.js";

function ref(overrides: Partial<SessionRef>): SessionRef {
  return {
    tool: "claude-code",
    file: "/nonexistent",
    sessionId: "s1",
    cwd: "/take-home",
    root: "/take-home",
    sizeBytes: 0,
    ...overrides,
  };
}

describe("identifySelfSession", () => {
  test("returns undefined for an empty session list", () => {
    expect(identifySelfSession([], {})).toBeUndefined();
  });

  test("matches CLAUDE_CODE_SESSION_ID exactly when present", () => {
    const sessions = [ref({ sessionId: "a" }), ref({ sessionId: "b" }), ref({ sessionId: "c" })];
    const self = identifySelfSession(sessions, { CLAUDE_CODE_SESSION_ID: "b" });
    expect(self?.sessionId).toBe("b");
  });

  test("does not match a codex session by id, even if the string happens to match", () => {
    // The env var only identifies Claude Code sessions -- a Codex SessionRef sharing
    // the same sessionId string is a coincidence, not a match.
    const sessions = [ref({ tool: "codex", sessionId: "shared-id" })];
    expect(identifySelfSession(sessions, { CLAUDE_CODE_SESSION_ID: "shared-id" })).toBeUndefined();
  });
});

describe("identifySelfSession — mtime fallback (no env var, e.g. Codex)", () => {
  let tmp: string;

  beforeAll(() => {
    tmp = makeTmpDir("t5-mtime-");
  });

  afterAll(() => {
    rmSync(tmp, { recursive: true, force: true });
  });

  test("falls back to the most recently modified file", () => {
    const older = path.join(tmp, "older.jsonl");
    const newer = path.join(tmp, "newer.jsonl");
    writeFileSync(older, "{}\n");
    // Ensure a real, unambiguous mtime gap rather than relying on same-tick writes.
    utimesSync(older, new Date(Date.now() - 60_000), new Date(Date.now() - 60_000));
    writeFileSync(newer, "{}\n");

    const sessions = [ref({ tool: "codex", sessionId: "old", file: older }), ref({ tool: "codex", sessionId: "new", file: newer })];
    const self = identifySelfSession(sessions, {});
    expect(self?.sessionId).toBe("new");
  });
});

describe("checkFreshness / excludeSelf", () => {
  let tmp: string;

  beforeAll(() => {
    tmp = makeTmpDir("t5-freshness-");
  });

  afterAll(() => {
    rmSync(tmp, { recursive: true, force: true });
  });

  test("fresh when the self session has few genuine prompts", () => {
    const file = writeClaudeSession(tmp, "-proj", "self-1", "/take-home");
    const sessions = [ref({ sessionId: "self-1", file })];
    const check = checkFreshness(sessions, { CLAUDE_CODE_SESSION_ID: "self-1" });
    expect(check.fresh).toBe(true);
    expect(check.self?.sessionId).toBe("self-1");
  });

  test("fresh despite a large raw record count, when it's all non-conversational bookkeeping", () => {
    // Real bug, real data: a genuinely fresh session (one prompt, as the literal first
    // message) had already accumulated 22 records of Claude Code's own `mode` /
    // `permission-mode` / `file-history-snapshot` / `last-prompt` / `ai-title` /
    // `attachment` bookkeeping before the tool even ran. None of that is prior work.
    const records = [
      { type: "mode" },
      { type: "permission-mode" },
      { type: "file-history-snapshot" },
      { type: "user", message: { role: "user", content: "submit my takehome" } },
      ...Array.from({ length: 4 }, () => ({ type: "attachment" })),
      { type: "last-prompt" },
      { type: "ai-title" },
    ];
    const file = writeJsonlFile(tmp, "bookkeeping-heavy.jsonl", records);

    const sessions = [ref({ sessionId: "self-bookkeeping", file })];
    const check = checkFreshness(sessions, { CLAUDE_CODE_SESSION_ID: "self-bookkeeping" });
    expect(check.fresh).toBe(true);
    expect(check.promptCount).toBe(1);
  });

  test("not fresh when the self session already has many genuine prompts", () => {
    const records = Array.from({ length: FRESHNESS_PROMPT_LIMIT + 5 }, (_, i) => ({
      type: "user",
      message: { role: "user", content: `turn ${i}` },
    }));
    const file = writeJsonlFile(tmp, "stale.jsonl", records);

    const sessions = [ref({ sessionId: "self-2", file })];
    const check = checkFreshness(sessions, { CLAUDE_CODE_SESSION_ID: "self-2" });
    expect(check.fresh).toBe(false);
    expect(check.promptCount).toBeGreaterThan(FRESHNESS_PROMPT_LIMIT);
  });

  test("fresh by default when no self session can be identified (empty list)", () => {
    expect(checkFreshness([], {})).toEqual({ fresh: true, self: undefined, promptCount: 0 });
  });

  test("excludeSelf removes exactly the self session and nothing else", () => {
    const a = ref({ sessionId: "a", file: "/a.jsonl" });
    const b = ref({ sessionId: "b", file: "/b.jsonl" });
    expect(excludeSelf([a, b], a)).toEqual([b]);
  });

  test("excludeSelf is a no-op when self is undefined", () => {
    const a = ref({ sessionId: "a" });
    expect(excludeSelf([a], undefined)).toEqual([a]);
  });
});

describe("MCP server — submit_takehome (real protocol, InMemoryTransport)", () => {
  let tmp: string;
  let repo: string;
  let originalCwd: string;
  let originalEnv: string | undefined;

  beforeEach(() => {
    tmp = makeTmpDir("t5-server-");
    repo = path.join(tmp, "take-home");
    initGitRepo(repo);
    originalCwd = process.cwd();
    originalEnv = process.env.CLAUDE_CODE_SESSION_ID;
  });

  afterEach(() => {
    process.chdir(originalCwd);
    if (originalEnv === undefined) delete process.env.CLAUDE_CODE_SESSION_ID;
    else process.env.CLAUDE_CODE_SESSION_ID = originalEnv;
    rmSync(tmp, { recursive: true, force: true });
  });

  async function connectedClient(opts?: Parameters<typeof createServer>[0]): Promise<Client> {
    const server = createServer(opts);
    const [serverTransport, clientTransport] = InMemoryTransport.createLinkedPair();
    await server.connect(serverTransport);
    const client = new Client({ name: "test-client", version: "0.0.0" });
    await client.connect(clientTransport);
    return client;
  }

  test("fresh self session: succeeds, excludes itself, extracts only prior work", async () => {
    const projectsDir = path.join(tmp, "claude-projects");
    const sessionsDir = path.join(tmp, "codex-sessions"); // left empty on purpose

    // Prior work: real content, NOT the session invoking the tool.
    writeClaudeSession(projectsDir, "-proj-a", "prior-work", repo);
    // The invoking session itself: small, so it reads as fresh.
    writeClaudeSession(projectsDir, "-proj-b", "self-session", repo);

    process.chdir(repo);
    process.env.CLAUDE_CODE_SESSION_ID = "self-session";

    const client = await connectedClient({ projectsDir, sessionsDir });
    const result = await client.callTool({ name: TOOL_NAME, arguments: {} });

    expect(result.isError).toBeFalsy();
    const content = result.content as Array<{ type: string; text: string }>;
    const rendered = content[0]?.text ?? "";
    expect(rendered).toContain("Take-home process artifact"); // the real instructions, not a stub
    expect(rendered).toContain("prior-work"); // surviving session's data is present
    expect(rendered).not.toContain("self-session"); // the invoking session was excluded
    // The artifact is named after the take-home's repo/folder and told to be saved to disk.
    expect(rendered).toContain("## Where to save this document");
    expect(rendered).toContain("take-home-inside-the-build.md");
  });

  /**
   * D3 (2026-07-17): this used to hard-stop the whole call if any session was
   * unparseable. T10's footer now discloses what was skipped on every artifact, so a
   * partial view is no longer a silent one — and refusing to emit anything because one
   * file lost a race cost a candidate their whole submission.
   */
  test("one unparseable session: still produces the artifact, and the footer flags the skip", async () => {
    const projectsDir = path.join(tmp, "claude-projects");
    const sessionsDir = path.join(tmp, "codex-sessions");

    writeClaudeSession(projectsDir, "-proj-a", "prior-work", repo);
    writeClaudeSession(projectsDir, "-proj-b", "self-session", repo);

    // A session healthy at discovery whose bytes parse to nothing — the TOCTOU race that
    // is the only real trigger for this (see errors.ts / T7).
    const broken = path.join(projectsDir, "-proj-c");
    mkdirSync(broken, { recursive: true });
    writeFileSync(path.join(broken, "broken.jsonl"), "x".repeat(400));

    process.chdir(repo);
    process.env.CLAUDE_CODE_SESSION_ID = "self-session";

    const client = await connectedClient({ projectsDir, sessionsDir });
    const result = await client.callTool({ name: TOOL_NAME, arguments: {} });

    expect(result.isError).toBeFalsy(); // proceeds — no hard stop
    const rendered = (result.content as Array<{ type: string; text: string }>)[0]?.text ?? "";
    expect(rendered).toContain("prior-work"); // the readable work still gets described
    expect(rendered).toContain("skipped"); // ...and the footer says something was not
  });

  test("stale self session: refuses with isError, tells the candidate to start fresh", async () => {
    const projectsDir = path.join(tmp, "claude-projects");
    const sessionsDir = path.join(tmp, "codex-sessions");

    const staleRecords = Array.from({ length: FRESHNESS_PROMPT_LIMIT + 5 }, (_, i) => ({
      type: "user",
      message: { role: "user", content: `turn ${i}` },
      cwd: repo,
    }));
    writeJsonlFile(path.join(projectsDir, "-proj"), "self-stale.jsonl", staleRecords);

    process.chdir(repo);
    process.env.CLAUDE_CODE_SESSION_ID = "self-stale";

    const client = await connectedClient({ projectsDir, sessionsDir });
    const result = await client.callTool({ name: TOOL_NAME, arguments: {} });

    expect(result.isError).toBe(true);
    const content = result.content as Array<{ type: string; text: string }>;
    expect(content[0]?.text).toContain("isn't fresh");
    expect(content[0]?.text).toContain("Start a NEW session");
  });

  test("NotAGitRepo cwd: tool call returns isError with the NotAGitRepo detail", async () => {
    const notARepo = path.join(tmp, "not-a-repo");
    mkdirSync(notARepo, { recursive: true });
    process.chdir(notARepo);

    const client = await connectedClient();
    const result = await client.callTool({ name: TOOL_NAME, arguments: {} });

    expect(result.isError).toBe(true);
    const content = result.content as Array<{ type: string; text: string }>;
    // T7: candidate-facing text, not the raw internal error kind or git stderr.
    expect(content[0]?.text).toContain("isn't a git repository");
    expect(content[0]?.text).not.toContain("NotAGitRepo");
    expect(content[0]?.text).not.toContain("fatal:");
  });
});

/**
 * A Prompt is the deterministic entry point: Claude Code and Codex both expose a
 * registered MCP prompt as an explicit, user-triggered slash command, so invoking it
 * always calls this server — unlike the Tool, which depends on the model recognizing it
 * from a conversation. Both surfaces share `runSubmission`; these tests exist to prove
 * the SHARING held, not to re-derive every case the tool tests above already cover.
 */
describe("MCP server — submit_takehome as a Prompt (real protocol, InMemoryTransport)", () => {
  let tmp: string;
  let repo: string;
  let originalCwd: string;
  let originalEnv: string | undefined;

  beforeEach(() => {
    tmp = makeTmpDir("t-prompt-server-");
    repo = path.join(tmp, "take-home");
    initGitRepo(repo);
    originalCwd = process.cwd();
    originalEnv = process.env.CLAUDE_CODE_SESSION_ID;
  });

  afterEach(() => {
    process.chdir(originalCwd);
    if (originalEnv === undefined) delete process.env.CLAUDE_CODE_SESSION_ID;
    else process.env.CLAUDE_CODE_SESSION_ID = originalEnv;
    rmSync(tmp, { recursive: true, force: true });
  });

  async function connectedClient(opts?: Parameters<typeof createServer>[0]): Promise<Client> {
    const server = createServer(opts);
    const [serverTransport, clientTransport] = InMemoryTransport.createLinkedPair();
    await server.connect(serverTransport);
    const client = new Client({ name: "test-client", version: "0.0.0" });
    await client.connect(clientTransport);
    return client;
  }

  test("is discoverable via prompts/list under the same name as the tool", async () => {
    const client = await connectedClient();
    const { prompts } = await client.listPrompts();
    expect(prompts.map((p) => p.name)).toContain(TOOL_NAME);
  });

  test("fresh self session: prompts/get returns the same rendered artifact as the tool", async () => {
    const projectsDir = path.join(tmp, "claude-projects");
    const sessionsDir = path.join(tmp, "codex-sessions");

    writeClaudeSession(projectsDir, "-proj-a", "prior-work", repo);
    writeClaudeSession(projectsDir, "-proj-b", "self-session", repo);

    process.chdir(repo);
    process.env.CLAUDE_CODE_SESSION_ID = "self-session";

    const client = await connectedClient({ projectsDir, sessionsDir });
    const result = await client.getPrompt({ name: TOOL_NAME, arguments: {} });

    // No `isError` on a prompt result — success is just messages, same as the SDK types
    // define. One user-role message: what invoking the prompt "said" gets replaced by
    // the actual instructions, the same role the model would see a human's turn as.
    expect(result.messages).toHaveLength(1);
    expect(result.messages[0]?.role).toBe("user");
    const content = result.messages[0]?.content as { type: string; text: string };
    expect(content.text).toContain("Take-home process artifact");
    expect(content.text).toContain("prior-work");
    expect(content.text).not.toContain("self-session");
  });

  test("NotAGitRepo cwd: prompts/get still returns a message, carrying the candidate-facing error text", async () => {
    const notARepo = path.join(tmp, "not-a-repo");
    mkdirSync(notARepo, { recursive: true });
    process.chdir(notARepo);

    const client = await connectedClient();
    const result = await client.getPrompt({ name: TOOL_NAME, arguments: {} });

    // A prompt result has no isError field to check — the failure has to be legible from
    // the message content alone, since that's all a prompt caller ever gets back.
    const content = result.messages[0]?.content as { type: string; text: string };
    expect(content.text).toContain("isn't a git repository");
    expect(content.text).not.toContain("NotAGitRepo");
  });
});
