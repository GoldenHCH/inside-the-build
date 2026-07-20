import { describe, expect, test } from "bun:test";
import { formatEvent, formatSession, renderArtifactPrompt, renderSessionData } from "../src/artifact/render.js";
import {
  ARTIFACT_INSTRUCTIONS,
  artifactFileName,
  NO_SESSIONS_INSTRUCTIONS,
} from "../src/artifact/prompt.js";
import type { ExtractEvent, ExtractSummary, SessionExtract } from "../src/extract/index.js";
import type { SessionRef } from "../src/sessions/types.js";

/** Pinned so the rendered prompt is a pure function of its inputs in tests. */
const CTX = { pluginVersion: "9.9.9", generatedAt: "2026-07-17T00:00:00Z" };

/** The artifact filename `renderArtifactPrompt` now requires — a fixed value in tests. */
const FILE = "demo-inside-the-build.md";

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

function extract(events: ExtractEvent[], sessionOverrides: Partial<SessionRef> = {}): SessionExtract {
  return { session: session(sessionOverrides), events, rawBytes: 1000, extractBytes: 100, recordCount: 10 };
}

function summary(sessions: SessionExtract[]): ExtractSummary {
  const totalRawBytes = sessions.reduce((n, s) => n + s.rawBytes, 0);
  const totalExtractBytes = sessions.reduce((n, s) => n + s.extractBytes, 0);
  return { sessions, totalRawBytes, totalExtractBytes, ratio: totalRawBytes === 0 ? 0 : totalExtractBytes / totalRawBytes };
}

describe("ARTIFACT_INSTRUCTIONS", () => {
  test("names all 4 required sections in order", () => {
    const positions = ["### 1. Summary", "### 2. Follow-up Questions", "### 3. Timeline", "### 4. Receipts"].map(
      (heading) => ARTIFACT_INSTRUCTIONS.indexOf(heading),
    );
    for (const p of positions) expect(p).toBeGreaterThan(-1);
    expect(positions).toEqual([...positions].sort((a, b) => a - b)); // strictly ascending = in order
  });

  test("carries the T11 reframe: no evaluative language, describe don't judge", () => {
    expect(ARTIFACT_INSTRUCTIONS).toContain("not evaluate, score, rate, or judge");
    expect(ARTIFACT_INSTRUCTIONS).toContain("strong");
    expect(ARTIFACT_INSTRUCTIONS).toContain("weak");
  });

  test("carries the grounding rule", () => {
    expect(ARTIFACT_INSTRUCTIONS.toLowerCase()).toContain("verbatim");
  });
});

describe("artifactFileName", () => {
  test("derives <repo>-inside-the-build.md, slugifying spaces in the repo name", () => {
    expect(artifactFileName("Sample Project")).toBe("Sample-Project-inside-the-build.md");
    expect(artifactFileName("my-repo")).toBe("my-repo-inside-the-build.md");
  });

  test("falls back to 'takehome' when the repo name is empty or all-unsafe", () => {
    expect(artifactFileName("")).toBe("takehome-inside-the-build.md");
    expect(artifactFileName("@@@")).toBe("takehome-inside-the-build.md");
  });
});

describe("NO_SESSIONS_INSTRUCTIONS", () => {
  test("tells the agent not to fabricate a report", () => {
    expect(NO_SESSIONS_INSTRUCTIONS).toContain("Do not write a process artifact and do not invent one");
  });
});

describe("formatEvent", () => {
  test("renders each kind with its 1-based index", () => {
    expect(formatEvent({ tool: "claude-code", sessionId: "s", seq: 0, kind: "prompt", text: "fix the bug" }, 3)).toBe(
      '[3] candidate: "fix the bug"',
    );
    expect(
      formatEvent({ tool: "claude-code", sessionId: "s", seq: 1, kind: "assistant_text", text: "on it" }, 4),
    ).toBe('[4] agent: "on it"');
    expect(
      formatEvent({ tool: "claude-code", sessionId: "s", seq: 2, kind: "tool_use", toolName: "Bash" }, 5),
    ).toBe("[5] tool_use: Bash");
  });

  test("truncates with an ellipsis when maxLen is given", () => {
    const long = "a".repeat(200);
    const rendered = formatEvent({ tool: "claude-code", sessionId: "s", seq: 0, kind: "prompt", text: long }, 1, {
      maxLen: 10,
    });
    expect(rendered).toBe(`[1] candidate: "${"a".repeat(10)}…"`);
  });

  test("keeps full text when maxLen is omitted — required for verbatim citations", () => {
    const long = "a".repeat(200);
    const rendered = formatEvent({ tool: "claude-code", sessionId: "s", seq: 0, kind: "prompt", text: long }, 1);
    expect(rendered).toBe(`[1] candidate: "${long}"`);
  });
});

describe("formatSession / renderSessionData", () => {
  test("header names the tool and session id; events numbered 1..N", () => {
    const s = extract(
      [
        { tool: "claude-code", sessionId: "abc", seq: 0, kind: "prompt", text: "one" },
        { tool: "claude-code", sessionId: "abc", seq: 2, kind: "assistant_text", text: "two" }, // gap in seq
      ],
      { sessionId: "abc" },
    );
    const rendered = formatSession(s);
    expect(rendered).toContain("## Session: claude-code / abc");
    expect(rendered).toContain('[1] candidate: "one"');
    expect(rendered).toContain('[2] agent: "two"'); // renumbered 1,2 -- NOT the raw seq gap (0, 2)
  });

  test("skips sessions with zero events", () => {
    const withEvents = extract([{ tool: "claude-code", sessionId: "a", seq: 0, kind: "prompt", text: "hi" }], {
      sessionId: "a",
    });
    const empty = extract([], { sessionId: "b" });
    const rendered = renderSessionData(summary([withEvents, empty]));
    expect(rendered).toContain("Session: claude-code / a");
    expect(rendered).not.toContain("Session: claude-code / b");
  });
});

describe("renderArtifactPrompt", () => {
  test("non-empty extraction: instructions + session data, in that order", () => {
    const s = extract([{ tool: "claude-code", sessionId: "x", seq: 0, kind: "prompt", text: "hello" }], {
      sessionId: "x",
    });
    const rendered = renderArtifactPrompt(summary([s]), CTX, FILE);
    expect(rendered).toContain(ARTIFACT_INSTRUCTIONS.trim());
    expect(rendered.indexOf("Take-home process artifact")).toBeLessThan(rendered.indexOf("## Session data"));
    expect(rendered.indexOf("## Session data")).toBeLessThan(rendered.indexOf("Session: claude-code / x"));
  });

  test("success prompt tells the agent to save to the named file, before the session data", () => {
    const s = extract([{ tool: "claude-code", sessionId: "x", seq: 0, kind: "prompt", text: "hello" }], {
      sessionId: "x",
    });
    const rendered = renderArtifactPrompt(summary([s]), CTX, "myrepo-inside-the-build.md");
    expect(rendered).toContain("## Where to save this document");
    expect(rendered).toContain("myrepo-inside-the-build.md");
    // The save instruction has to land before ~20k lines of session data, or it gets skipped.
    expect(rendered.indexOf("## Where to save this document")).toBeLessThan(rendered.indexOf("## Session data"));
  });

  test("the no-signal branches never tell the agent to save a file", () => {
    const noSessions = renderArtifactPrompt(summary([]), CTX, FILE);
    const nothingToDescribe = renderArtifactPrompt(summary([extract([], { sessionId: "a" })]), CTX, FILE);
    for (const rendered of [noSessions, nothingToDescribe]) {
      expect(rendered).not.toContain("## Where to save this document");
      // ...and they still tell the agent not to fabricate one instead.
      expect(rendered).toContain("Do not write a process artifact and do not invent one");
    }
  });

  test("empty extraction (no sessions): the no-fabrication instructions, verbatim, nothing else", () => {
    expect(renderArtifactPrompt(summary([]), CTX, FILE)).toBe(NO_SESSIONS_INSTRUCTIONS);
  });

  /**
   * D3: "no sessions found" and "sessions found, none usable" are identical to the
   * renderer and opposite to a person. Conflating them tells a candidate whose 25 sessions
   * all failed to parse to go check they're in the right directory — and lets total format
   * drift read as "did no work".
   */
  test("sessions present but zero events each is NOT the no-sessions path", () => {
    const empty = extract([], { sessionId: "a" });
    const rendered = renderArtifactPrompt(summary([empty]), CTX, FILE);
    expect(rendered).not.toBe(NO_SESSIONS_INSTRUCTIONS);
    expect(rendered).toContain("sessions found, nothing to describe");
    expect(rendered).toContain("Do not write a process artifact and do not invent one");
  });

  test("an unparseable session is named as a tool fault, not as the candidate's doing", () => {
    const drift = { ...extract([], { sessionId: "a" }), recordCount: 0 };
    const rendered = renderArtifactPrompt(summary([drift]), CTX, FILE);
    expect(rendered).toContain("could not be parsed at all");
    expect(rendered).toContain("NOT evidence the candidate did no work");
  });

  /** A session that parsed fine but held no signal was read fine — don't claim otherwise. */
  test("a no-signal session is described as parsed-but-empty, not unreadable", () => {
    const quiet = { ...extract([], { sessionId: "a" }), recordCount: 12 };
    const rendered = renderArtifactPrompt(summary([quiet]), CTX, FILE);
    expect(rendered).toContain("parsed cleanly but contained no prompts");
    expect(rendered).not.toContain("could not be parsed at all");
  });

  test("a correction stays legible end to end: both sides of it survive into the rendered prompt, in order, untruncated", () => {
    const longReply = `I'll use approach A for the auth check. ${"reasoning ".repeat(20)}`;
    const s = extract(
      [
        { tool: "claude-code", sessionId: "c", seq: 0, kind: "assistant_text", text: longReply },
        {
          tool: "claude-code",
          sessionId: "c",
          seq: 1,
          kind: "prompt",
          text: "No, that's wrong — use approach B instead.",
        },
      ],
      { sessionId: "c" },
    );
    const rendered = renderArtifactPrompt(summary([s]), CTX, FILE);
    expect(rendered).toContain(longReply); // full text, not truncated — a citation needs to match verbatim
    expect(rendered).toContain("No, that's wrong — use approach B instead.");
    expect(rendered.indexOf(longReply)).toBeLessThan(
      rendered.indexOf("No, that's wrong — use approach B instead."),
    );
  });
});
