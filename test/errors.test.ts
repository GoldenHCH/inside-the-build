import { describe, expect, test } from "bun:test";
import { describeError, detectUnparseableSessions, MIN_BYTES_TO_EXPECT_CONTENT } from "../src/errors.js";
import type { ExtractSummary, SessionExtract } from "../src/extract/index.js";
import type { SessionRef } from "../src/sessions/types.js";

function session(overrides: Partial<SessionRef> = {}): SessionRef {
  return {
    tool: "claude-code",
    file: "/nonexistent.jsonl",
    sessionId: "sess-1",
    cwd: "/take-home",
    root: "/take-home",
    sizeBytes: 1000,
    ...overrides,
  };
}

function extract(overrides: Partial<SessionExtract> = {}): SessionExtract {
  return {
    session: session(),
    events: [],
    rawBytes: 1000,
    extractBytes: 0,
    recordCount: 5,
    ...overrides,
  };
}

function summary(sessions: SessionExtract[]): ExtractSummary {
  return {
    sessions,
    totalRawBytes: sessions.reduce((n, s) => n + s.rawBytes, 0),
    totalExtractBytes: sessions.reduce((n, s) => n + s.extractBytes, 0),
    ratio: 0,
  };
}

describe("describeError", () => {
  test("NotAGitRepo: clean candidate-facing text, no raw git stderr or internal kind", () => {
    const message = describeError({
      kind: "NotAGitRepo",
      cwd: "/tmp",
      detail: "Command failed: git -C /tmp worktree list --porcelain\nfatal: not a git repository",
    });
    expect(message).toContain("isn't a git repository");
    expect(message).not.toContain("fatal:");
    expect(message).not.toContain("NotAGitRepo");
    expect(message).not.toContain("porcelain");
  });

  test("RootTooBroad: passes through the existing T3 detail unchanged", () => {
    const detail = "Resolved project root '/Users/x' is your home directory...";
    expect(describeError({ kind: "RootTooBroad", cwd: "/Users/x", root: "/Users/x", detail })).toBe(detail);
  });

  test("TooManySessions: passes through the existing T3 detail unchanged", () => {
    const detail = "Found 101 sessions under '/proj', which exceeds the safety cap of 100...";
    expect(
      describeError({
        kind: "TooManySessions",
        cwd: "/proj",
        root: "/proj",
        sessionCount: 101,
        cap: 100,
        sessions: [],
        detail,
      }),
    ).toBe(detail);
  });

  test("UnparseableSessions: names the affected sessions and doesn't blame the candidate", () => {
    const message = describeError({
      kind: "UnparseableSessions",
      sessions: [session({ tool: "codex", sessionId: "abc-123" })],
    });
    expect(message).toContain("codex/abc-123");
    expect(message).toContain("not something you did");
  });

  test("NotFresh: states the record count and tells them to start a new session", () => {
    const message = describeError({ kind: "NotFresh", recordCount: 42 });
    expect(message).toContain("42");
    expect(message).toContain("Start a NEW session");
  });

  test("every kind produces genuinely distinct text", () => {
    const messages = [
      describeError({ kind: "NotAGitRepo", cwd: "/a", detail: "x" }),
      describeError({ kind: "RootTooBroad", cwd: "/a", root: "/a", detail: "y" }),
      describeError({ kind: "TooManySessions", cwd: "/a", root: "/a", sessionCount: 1, cap: 1, sessions: [], detail: "z" }),
      describeError({ kind: "UnparseableSessions", sessions: [] }),
      describeError({ kind: "NotFresh", recordCount: 1 }),
    ];
    expect(new Set(messages).size).toBe(messages.length);
  });
});

describe("detectUnparseableSessions", () => {
  test("flags a session with real bytes but zero parsed records — format drift", () => {
    const bad = extract({ rawBytes: MIN_BYTES_TO_EXPECT_CONTENT + 1, recordCount: 0 });
    expect(detectUnparseableSessions(summary([bad]))).toEqual([bad.session]);
  });

  test("does NOT flag a session that parsed fine but legitimately extracted zero events", () => {
    // e.g. an entirely task-notification/subagent session — parsing succeeded
    // (recordCount > 0), extraction's own content rules just found nothing to keep.
    const legit = extract({ rawBytes: 5000, recordCount: 8, events: [] });
    expect(detectUnparseableSessions(summary([legit]))).toEqual([]);
  });

  test("does NOT flag a trivially small session with zero records", () => {
    const tiny = extract({ rawBytes: MIN_BYTES_TO_EXPECT_CONTENT - 1, recordCount: 0 });
    expect(detectUnparseableSessions(summary([tiny]))).toEqual([]);
  });

  test("in a mixed set, flags only the genuinely unparseable ones", () => {
    const good = extract({ session: session({ sessionId: "good" }), rawBytes: 5000, recordCount: 10 });
    const bad = extract({ session: session({ sessionId: "bad" }), rawBytes: 5000, recordCount: 0 });
    const result = detectUnparseableSessions(summary([good, bad]));
    expect(result.map((s) => s.sessionId)).toEqual(["bad"]);
  });

  test("empty summary: nothing flagged", () => {
    expect(detectUnparseableSessions(summary([]))).toEqual([]);
  });
});
