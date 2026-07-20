import { describe, expect, test } from "bun:test";
import {
  lastActivityOf,
  readPluginVersion,
  renderFooter,
  skippedSessions,
  versionsFor,
  type FooterContext,
} from "../src/artifact/footer.js";
import { readProvenance, readTimestamp, readToolVersion } from "../src/extract/provenance.js";
import { renderArtifactPrompt } from "../src/artifact/render.js";
import type { ExtractEvent, ExtractSummary, SessionExtract } from "../src/extract/index.js";
import type { SessionRef } from "../src/sessions/types.js";

const CTX: FooterContext = { pluginVersion: "9.9.9", generatedAt: "2026-07-17T00:00:00Z" };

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

function extract(overrides: Partial<SessionExtract> = {}, sessionOverrides: Partial<SessionRef> = {}): SessionExtract {
  return {
    session: session(sessionOverrides),
    events: [{ tool: "claude-code", sessionId: "sess-1", seq: 0, kind: "prompt", text: "hi" } as ExtractEvent],
    rawBytes: 1000,
    extractBytes: 100,
    recordCount: 10,
    ...overrides,
  };
}

function summary(sessions: SessionExtract[]): ExtractSummary {
  const totalRawBytes = sessions.reduce((n, s) => n + s.rawBytes, 0);
  const totalExtractBytes = sessions.reduce((n, s) => n + s.extractBytes, 0);
  return {
    sessions,
    totalRawBytes,
    totalExtractBytes,
    ratio: totalRawBytes === 0 ? 0 : totalExtractBytes / totalRawBytes,
  };
}

describe("readToolVersion / readTimestamp", () => {
  test("Claude Code carries `version`; Codex carries `payload.cli_version`", () => {
    expect(readToolVersion({ version: "2.1.209" })).toBe("2.1.209");
    expect(readToolVersion({ payload: { cli_version: "0.143.0" } })).toBe("0.143.0");
    expect(readToolVersion({ type: "user" })).toBeUndefined();
  });

  test("a timestamp is read from the envelope or a Codex payload", () => {
    expect(readTimestamp({ timestamp: "2026-07-16T10:00:00Z" })).toBe("2026-07-16T10:00:00Z");
    expect(readTimestamp({ payload: { timestamp: "2026-07-16T11:00:00Z" } })).toBe("2026-07-16T11:00:00Z");
    expect(readTimestamp({})).toBeUndefined();
  });

  test("junk records don't throw", () => {
    for (const junk of [null, undefined, 42, "str", []]) {
      expect(readToolVersion(junk)).toBeUndefined();
      expect(readTimestamp(junk)).toBeUndefined();
    }
  });
});

describe("readProvenance", () => {
  /**
   * The measured reason this is a max and not `records[last].timestamp`: only 101/149
   * (67.8%) of real Claude Code sessions carry a timestamp on their final record, versus
   * 68/68 Codex. A tail-1 rule silently yields nothing for the other third.
   */
  test("lastActivity is the max over all records, not the last record's field", () => {
    const records = [
      { timestamp: "2026-07-16T10:00:00Z", version: "2.1.209" },
      { timestamp: "2026-07-16T12:00:00Z" },
      { type: "summary", sessionId: "x" }, // the real Claude Code trailer: no timestamp
    ];
    expect(readProvenance(records)).toEqual({ toolVersion: "2.1.209", lastActivity: "2026-07-16T12:00:00Z" });
  });

  test("out-of-order records still yield the true latest", () => {
    const records = [{ timestamp: "2026-07-16T12:00:00Z" }, { timestamp: "2026-07-16T09:00:00Z" }];
    expect(readProvenance(records).lastActivity).toBe("2026-07-16T12:00:00Z");
  });

  test("a session with no timestamps anywhere yields no lastActivity, not a crash", () => {
    // 1 of 149 real Claude Code sessions is like this.
    expect(readProvenance([{ type: "summary" }, { type: "queue-operation" }])).toEqual({});
  });

  test("the first version wins and later records don't clobber it", () => {
    expect(readProvenance([{ version: "2.1.100" }, { version: "2.1.209" }]).toolVersion).toBe("2.1.100");
  });
});

describe("skippedSessions", () => {
  /**
   * `renderSessionData` drops every session with no events. Without reporting that, the
   * artifact says "the sessions" while meaning "some of them".
   */
  test("splits skips into unparseable vs no-signal — different failure classes", () => {
    const s = summary([
      extract({ events: [] as ExtractEvent[], recordCount: 0 }, { sessionId: "drift" }), // parsed nothing
      extract({ events: [] as ExtractEvent[], recordCount: 40 }, { sessionId: "quiet" }), // parsed fine, no signal
      extract({}, { sessionId: "good" }),
    ]);
    expect(skippedSessions(s)).toEqual([
      { session: expect.objectContaining({ sessionId: "drift" }), reason: "unparseable" },
      { session: expect.objectContaining({ sessionId: "quiet" }), reason: "no-signal" },
    ]);
  });

  test("nothing skipped when every session has events", () => {
    expect(skippedSessions(summary([extract(), extract()]))).toEqual([]);
  });
});

describe("versionsFor / lastActivityOf", () => {
  test("distinct versions per tool, sorted — sessions genuinely vary", () => {
    const s = summary([
      extract({ toolVersion: "2.1.209" }, { sessionId: "a" }),
      extract({ toolVersion: "2.1.203" }, { sessionId: "b" }),
      extract({ toolVersion: "2.1.209" }, { sessionId: "c" }),
      extract({ toolVersion: "0.143.0" }, { sessionId: "d", tool: "codex" }),
    ]);
    expect(versionsFor(s, "claude-code")).toEqual(["2.1.203", "2.1.209"]);
    expect(versionsFor(s, "codex")).toEqual(["0.143.0"]);
  });

  test("latest activity across all sessions", () => {
    const s = summary([
      extract({ lastActivity: "2026-07-16T10:00:00Z" }, { sessionId: "a" }),
      extract({ lastActivity: "2026-07-16T22:00:00Z" }, { sessionId: "b" }),
      extract({}, { sessionId: "c" }), // no timestamps at all
    ]);
    expect(lastActivityOf(s)).toBe("2026-07-16T22:00:00Z");
  });

  test("no activity recorded anywhere is undefined, not a fake date", () => {
    expect(lastActivityOf(summary([extract()]))).toBeUndefined();
  });
});

describe("renderFooter", () => {
  const full = summary([
    extract(
      { toolVersion: "2.1.209", lastActivity: "2026-07-16T21:00:00Z", rawBytes: 20_000_000, extractBytes: 1_000_000 },
      { sessionId: "a" },
    ),
    extract({ toolVersion: "0.143.0", lastActivity: "2026-07-16T20:00:00Z" }, { sessionId: "b", tool: "codex" }),
  ]);

  test("carries every field T10 asks for", () => {
    const f = renderFooter(full, CTX);
    expect(f).toContain("takehome-sessions 9.9.9"); // plugin version
    expect(f).toContain("2026-07-17T00:00:00Z"); // generated at
    expect(f).toContain("claude-code 2.1.209"); // per-tool version
    expect(f).toContain("codex 0.143.0");
    expect(f).toContain("2 read"); // sessions found
    expect(f).toContain("0 skipped"); // sessions skipped
    expect(f).toContain("2026-07-16T21:00:00Z"); // last activity (the max)
    expect(f).toMatch(/from .* raw/); // extract size
  });

  test("names how many were skipped and why", () => {
    const s = summary([
      extract({}, { sessionId: "good" }),
      extract({ events: [] as ExtractEvent[], recordCount: 0 }, { sessionId: "drift" }),
      extract({ events: [] as ExtractEvent[], recordCount: 9 }, { sessionId: "quiet" }),
    ]);
    const f = renderFooter(s, CTX);
    expect(f).toContain("1 read");
    expect(f).toContain("2 skipped");
    expect(f).toContain("1 unparseable");
    expect(f).toContain("1 with no extractable signal");
  });

  test("a tool that wasn't used isn't mentioned at all", () => {
    const f = renderFooter(summary([extract({ toolVersion: "2.1.209" })]), CTX);
    expect(f).toContain("claude-code");
    expect(f).not.toContain("codex");
  });

  /** 4 of 149 real Claude Code sessions carry no `version`. Don't imply one was found. */
  test("says so when a used tool recorded no version", () => {
    expect(renderFooter(summary([extract({})]), CTX)).toContain("claude-code (version not recorded)");
  });

  test("says 'not recorded' rather than inventing a last-activity date", () => {
    expect(renderFooter(summary([extract({})]), CTX)).toContain("Last session activity: not recorded");
  });

  test("is subordinate to the summary: a rule, then small italic lines — no heading", () => {
    const f = renderFooter(full, CTX);
    expect(f.startsWith("---")).toBe(true);
    expect(f).not.toMatch(/^#{1,6}\s/m); // never competes with the artifact's own sections
  });

  test("no sessions at all still renders without dividing by zero", () => {
    const f = renderFooter(summary([]), CTX);
    expect(f).toContain("0 read");
    expect(f).toContain("(0.0%)");
  });

  /**
   * Decimal, matching every figure the project has already published: CLAUDE.md and
   * HANDOFF.md both cite the real AI-LMS project as 20.7 MB raw. Formatted 1024-based the
   * same bytes read as 19.77 MB, and the footer would look like it disagreed with the docs.
   */
  test("bytes are decimal so the footer agrees with the project's published figures", () => {
    const s = summary([extract({ rawBytes: 20_730_000, extractBytes: 1_194_000 })]);
    expect(renderFooter(s, CTX)).toContain("from 20.7 MB raw");
  });
});

describe("readPluginVersion", () => {
  test("reads this package's real version, not a placeholder", () => {
    expect(readPluginVersion()).toMatch(/^\d+\.\d+\.\d+/);
  });
});

describe("renderArtifactPrompt + footer", () => {
  const s = summary([extract({ toolVersion: "2.1.209", lastActivity: "2026-07-16T21:00:00Z" }, { sessionId: "x" })]);

  test("the prompt tells the agent to reproduce the footer verbatim", () => {
    const rendered = renderArtifactPrompt(s, CTX, "demo-inside-the-build.md");
    expect(rendered).toContain("## Required footer");
    expect(rendered).toContain("takehome-sessions 9.9.9");
    expect(rendered).toContain("character for character");
  });

  /** ~20k lines of session data follow; a requirement placed after them is one that's skipped. */
  test("the footer requirement comes before the session data, not after it", () => {
    const rendered = renderArtifactPrompt(s, CTX, "demo-inside-the-build.md");
    expect(rendered.indexOf("## Required footer")).toBeLessThan(rendered.indexOf("## Session data"));
  });
});
