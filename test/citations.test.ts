import { describe, expect, test } from "bun:test";
import {
  describeCitationIssue,
  extractReceiptsSection,
  parseCitations,
  quotableText,
  resolveSession,
  verifyCitations,
} from "../src/artifact/citations.js";
import { renderArtifactPrompt } from "../src/artifact/render.js";
import type { ExtractEvent, ExtractSummary, SessionExtract } from "../src/extract/index.js";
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

function extract(events: ExtractEvent[], sessionOverrides: Partial<SessionRef> = {}): SessionExtract {
  return { session: session(sessionOverrides), events, rawBytes: 1000, extractBytes: 100, recordCount: 10 };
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

function ev(overrides: Partial<ExtractEvent> = {}): ExtractEvent {
  return { tool: "claude-code", sessionId: "sess-1", seq: 0, kind: "prompt", text: "hello", ...overrides };
}

/** A receipts section wrapped in enough document to look like a real artifact. */
function artifactWith(receipts: string): string {
  return `# Take-home process artifact\n\n### 1. Summary\n\nSomething happened.\n\n### 4. Receipts\n\n${receipts}\n`;
}

describe("extractReceiptsSection", () => {
  test("starts at the Receipts heading, not before it", () => {
    const doc = `### 3. Timeline\n\nprose above\n\n### 4. Receipts\n\n- **[1]** (claude-code, a): "x"\n`;
    const section = extractReceiptsSection(doc);
    expect(section).toContain('- **[1]** (claude-code, a): "x"');
    expect(section).not.toContain("prose above");
  });

  test("runs to EOF when Receipts is the last section", () => {
    expect(extractReceiptsSection(artifactWith('- **[1]** (claude-code, a): "x"'))).toContain("[1]");
  });

  test("tolerates a renumbered heading — the artifact is model-written", () => {
    expect(extractReceiptsSection(`## Receipts\n\n- **[2]** (codex, b): "y"\n`)).toContain("[2]");
  });

  test("no Receipts heading at all yields an empty section, not a throw", () => {
    expect(extractReceiptsSection("# Artifact\n\nno receipts here\n")).toBe("");
  });
});

describe("parseCitations", () => {
  test("parses index, tool, session id and quote from a single-line citation", () => {
    const [c] = parseCitations(artifactWith('- **[5]** (claude-code, 3c195e51): "the exact text"'));
    expect(c).toMatchObject({ index: 5, tool: "claude-code", sessionId: "3c195e51", quote: "the exact text" });
  });

  /**
   * The case a line-anchored regex gets wrong. Measured on the real AI-LMS project:
   * 222 of 675 quoted events (33%) span more than one line.
   */
  test("parses a multi-line quote — 33% of real quoted events span lines", () => {
    const quote = "first line\n\n## a heading inside the quote\n\n- a list item";
    const [c] = parseCitations(artifactWith(`- **[1]** (claude-code, abc): "${quote}"`));
    expect(c.quote).toBe(quote);
  });

  /**
   * The hazard that made a first-close rule wave through 126 of 127 fabrications on real
   * data: 18.8% of real events contain a line *ending* in `"`. Closing at the entry's last
   * `"` reads the whole span instead of truncating at the embedded one.
   */
  test("a quote containing a line that ends in a quote is read whole, not truncated", () => {
    const quote = 'he said "stop"\nand then "go"';
    const [c] = parseCitations(artifactWith(`- **[1]** (claude-code, abc): "${quote}"`));
    expect(c.quote).toBe(quote);
  });

  test("trailing prose after the last citation is discarded, not absorbed", () => {
    const cites = parseCitations(
      artifactWith(['- **[1]** (claude-code, a): "the quote"', "", "Some closing prose with no quote mark."].join("\n")),
    );
    expect(cites[0].quote).toBe("the quote");
  });

  test("parses several citations in document order", () => {
    const cites = parseCitations(
      artifactWith(['- **[1]** (claude-code, a): "one"', '- **[2]** (codex, b): "two"'].join("\n")),
    );
    expect(cites.map((c) => c.index)).toEqual([1, 2]);
    expect(cites.map((c) => c.tool)).toEqual(["claude-code", "codex"]);
  });

  test("ignores prose and malformed entries in the section", () => {
    const cites = parseCitations(
      artifactWith(['Some prose about the work.', '- a plain bullet, not a citation', '- **[3]** (codex, c): "real"'].join("\n")),
    );
    expect(cites).toHaveLength(1);
    expect(cites[0].index).toBe(3);
  });

  /**
   * The bug real data caught and fixtures missed. 18.8% of real events contain a line
   * ending in `"`, which closes the quote early; the leftover text is then read as
   * document lines, and a `#` heading in it used to abort the scan — silently dropping
   * every later citation (10 of 25 lost on the real AI-LMS project). Under-checking has
   * to be loud, never silent.
   */
  test("a heading in leftover text does not abort the scan and lose later citations", () => {
    const cites = parseCitations(
      artifactWith(
        [
          '- **[1]** (claude-code, a): "he said "stop" here',
          "",
          "## a heading in the leftover text",
          "",
          '- **[2]** (claude-code, b): "second"',
          '- **[3]** (claude-code, c): "third"',
        ].join("\n"),
      ),
    );
    expect(cites.map((c) => c.index)).toContain(2);
    expect(cites.map((c) => c.index)).toContain(3);
  });

  test("citations outside the Receipts section are not parsed", () => {
    const doc = `### 3. Timeline\n\n- **[9]** (claude-code, z): "in the timeline"\n\n### 4. Receipts\n\n- **[1]** (claude-code, a): "in receipts"\n`;
    const cites = parseCitations(doc);
    expect(cites).toHaveLength(1);
    expect(cites[0].quote).toBe("in receipts");
  });

  test("reports a line number pointing into the artifact, not the sliced section", () => {
    const [c] = parseCitations(artifactWith('- **[1]** (claude-code, a): "x"'));
    const lines = artifactWith('- **[1]** (claude-code, a): "x"').split("\n");
    expect(lines[c.line - 1]).toContain("**[1]**");
  });
});

describe("resolveSession", () => {
  const s = summary([
    extract([ev()], { sessionId: "3c195e51-8f39-42fc-8a8f-b24faf742434" }),
    extract([ev()], { sessionId: "9999aaaa-0000-0000-0000-000000000000", tool: "codex" }),
  ]);

  test("resolves a full session id", () => {
    const r = resolveSession(s, "claude-code", "3c195e51-8f39-42fc-8a8f-b24faf742434");
    expect("session" in r && r.session.session.sessionId).toBe("3c195e51-8f39-42fc-8a8f-b24faf742434");
  });

  /**
   * The prompt's own worked example cites `(claude-code, 3c195e51)` — an 8-char prefix —
   * while the session header renders the full uuid. Both forms follow the instructions,
   * so both must resolve or the verifier fails citations that did as they were told.
   */
  test("resolves an id prefix, because the prompt's example is a prefix", () => {
    const r = resolveSession(s, "claude-code", "3c195e51");
    expect("session" in r && r.session.session.sessionId).toBe("3c195e51-8f39-42fc-8a8f-b24faf742434");
  });

  test("does not cross tools: a codex id under claude-code is unknown", () => {
    expect(resolveSession(s, "claude-code", "9999aaaa")).toEqual({ matches: [] });
  });

  test("unknown id yields no matches", () => {
    expect(resolveSession(s, "claude-code", "deadbeef")).toEqual({ matches: [] });
  });

  /**
   * `"abc".startsWith("")` is true, so without an explicit gate a blank id binds to
   * whichever session is the only one of that tool — a receipt naming no session at all
   * verified clean. Found by review; the same degeneracy `empty-quote` already guards.
   */
  test("a blank id names no session and never resolves", () => {
    expect(resolveSession(s, "claude-code", "")).toEqual({ matches: [] });
    expect(resolveSession(s, "claude-code", "   ")).toEqual({ matches: [] });
  });

  test("a prefix hitting two sessions is ambiguous, not silently the first", () => {
    const ambiguous = summary([
      extract([ev()], { sessionId: "abc111" }),
      extract([ev()], { sessionId: "abc222" }),
    ]);
    const r = resolveSession(ambiguous, "claude-code", "abc");
    expect("matches" in r && r.matches).toEqual(["abc111", "abc222"]);
  });

  test("an exact id wins even when it also prefixes another session", () => {
    const s2 = summary([extract([ev()], { sessionId: "abc" }), extract([ev()], { sessionId: "abcdef" })]);
    const r = resolveSession(s2, "claude-code", "abc");
    expect("session" in r && r.session.session.sessionId).toBe("abc");
  });
});

describe("quotableText", () => {
  test("prompt and assistant_text quote their text", () => {
    expect(quotableText(ev({ kind: "prompt", text: "p" }))).toBe("p");
    expect(quotableText(ev({ kind: "assistant_text", text: "a" }))).toBe("a");
  });

  test("tool_use has no quoted text in the source, so its tool name is what's quotable", () => {
    expect(quotableText(ev({ kind: "tool_use", toolName: "Bash", text: undefined }))).toBe("Bash");
  });
});

describe("verifyCitations", () => {
  const s = summary([
    extract(
      [
        ev({ seq: 0, kind: "prompt", text: "add a null check to the auth handler" }),
        ev({ seq: 5, kind: "assistant_text", text: "I'll check the auth middleware first." }),
        ev({ seq: 9, kind: "tool_use", toolName: "Bash", text: undefined }),
      ],
      { sessionId: "3c195e51-8f39-42fc-8a8f-b24faf742434" },
    ),
  ]);

  test("a correct citation passes", () => {
    const report = verifyCitations(
      artifactWith('- **[1]** (claude-code, 3c195e51): "add a null check to the auth handler"'),
      s,
    );
    expect(report.issues).toEqual([]);
    expect(report.ok).toBe(true);
  });

  /**
   * The regression this index exists to prevent: `[N]` is the per-session render position,
   * never `seq`. Here seq is 0, 5, 9 — citing [2] must resolve to the seq-5 event.
   */
  test("[N] indexes render position, not the raw seq (which has gaps)", () => {
    const report = verifyCitations(
      artifactWith('- **[2]** (claude-code, 3c195e51): "I\'ll check the auth middleware first."'),
      s,
    );
    expect(report.ok).toBe(true);
  });

  test("a paraphrase is caught as a quote mismatch", () => {
    const report = verifyCitations(
      artifactWith('- **[1]** (claude-code, 3c195e51): "add a null check to auth"'),
      s,
    );
    expect(report.ok).toBe(false);
    expect(report.issues[0]).toMatchObject({ kind: "quote-mismatch" });
  });

  /**
   * Why substring and not equality (D2, decided on measurement): real event text runs
   * p50 282 / p90 3,149 / max 49,323 chars, and 23.7% exceed 1,000. Receipts quote the
   * span that makes the point. Equality would fail ~69% of honest citations.
   */
  test("a verbatim excerpt of a long event passes — receipts quote a span, not the whole event", () => {
    const report = verifyCitations(artifactWith('- **[1]** (claude-code, 3c195e51): "null check"'), s);
    expect(report.ok).toBe(true);
  });

  test("a reordered excerpt is still a mismatch — substring is not fuzzy matching", () => {
    const report = verifyCitations(artifactWith('- **[1]** (claude-code, 3c195e51): "check null"'), s);
    expect(report.issues[0]).toMatchObject({ kind: "quote-mismatch" });
  });

  test("an excerpt with tidied-up whitespace is a mismatch — character for character", () => {
    const report = verifyCitations(artifactWith('- **[1]** (claude-code, 3c195e51): "add a  null check"'), s);
    expect(report.issues[0]).toMatchObject({ kind: "quote-mismatch" });
  });

  /** `"".includes("")` is true, so an empty quote would pass substring semantics silently. */
  test("an empty quote cites nothing and is caught", () => {
    const report = verifyCitations(artifactWith('- **[1]** (claude-code, 3c195e51): ""'), s);
    expect(report.ok).toBe(false);
    expect(report.issues[0]).toMatchObject({ kind: "empty-quote" });
  });

  test("an index past the end of the session is caught", () => {
    const report = verifyCitations(artifactWith('- **[99]** (claude-code, 3c195e51): "whatever"'), s);
    expect(report.issues[0]).toMatchObject({ kind: "index-out-of-range", eventCount: 3 });
  });

  test("index 0 is out of range — the index is 1-based", () => {
    const report = verifyCitations(artifactWith('- **[0]** (claude-code, 3c195e51): "whatever"'), s);
    expect(report.issues[0]).toMatchObject({ kind: "index-out-of-range" });
  });

  test("a citation to a session that isn't in the extract is caught", () => {
    const report = verifyCitations(artifactWith('- **[1]** (claude-code, ffffffff): "add a null check"'), s);
    expect(report.issues[0]).toMatchObject({ kind: "unknown-session" });
  });

  /** A receipt naming no session cites nothing — it must not bind to the only session. */
  test("a citation with a blank session id does not verify", () => {
    const report = verifyCitations(
      artifactWith('- **[1]** (claude-code,  ): "add a null check to the auth handler"'),
      s,
    );
    expect(report.ok).toBe(false);
    expect(report.issues[0]).toMatchObject({ kind: "unknown-session" });
  });

  /** An ambiguous prefix must be reported through verifyCitations, not silently resolved. */
  test("an ambiguous prefix is reported, not resolved to the first match", () => {
    const amb = summary([
      extract([ev({ text: "shared text" })], { sessionId: "abc111" }),
      extract([ev({ text: "shared text" })], { sessionId: "abc222" }),
    ]);
    const report = verifyCitations(artifactWith('- **[1]** (claude-code, abc): "shared text"'), amb);
    expect(report.ok).toBe(false);
    expect(report.issues[0]).toMatchObject({ kind: "ambiguous-session", matches: ["abc111", "abc222"] });
    expect(describeCitationIssue(report.issues[0])).toContain("ambiguous");
  });

  test("a tool_use citation verifies against the tool name", () => {
    expect(verifyCitations(artifactWith('- **[3]** (claude-code, 3c195e51): "Bash"'), s).ok).toBe(true);
    expect(verifyCitations(artifactWith('- **[3]** (claude-code, 3c195e51): "Grep"'), s).issues[0]).toMatchObject({
      kind: "quote-mismatch",
    });
  });

  test("every broken citation is reported, not just the first", () => {
    const report = verifyCitations(
      artifactWith(
        [
          '- **[1]** (claude-code, 3c195e51): "add a null check to the auth handler"',
          '- **[99]** (claude-code, 3c195e51): "nope"',
          '- **[1]** (claude-code, ffffffff): "nope"',
        ].join("\n"),
      ),
      s,
    );
    expect(report.issues.map((i) => i.kind)).toEqual(["index-out-of-range", "unknown-session"]);
  });

  /**
   * An unterminated receipt must be *reported*, not skipped. Skipping it would let a
   * claim whose evidence is unparseable read exactly like a claim that checked out.
   */
  test("a receipt whose quote never closes is reported, and later citations still verify", () => {
    const report = verifyCitations(
      artifactWith(
        [
          '- **[1]** (claude-code, 3c195e51): "this quote never closes',
          '- **[2]** (claude-code, 3c195e51): "I\'ll check the auth middleware first."',
        ].join("\n"),
      ),
      s,
    );
    expect(report.issues.map((i) => i.kind)).toEqual(["unterminated-quote"]);
    expect(report.ok).toBe(false);
    expect(report.citations.map((c) => c.index)).toEqual([2]); // [2] survived, and passed
    expect(describeCitationIssue(report.issues[0])).toContain("never closes");
  });

  test("an artifact with no citations is not ok — silence is not proof", () => {
    const report = verifyCitations("# Artifact\n\n### 4. Receipts\n\nNone.\n", s);
    expect(report.citations).toEqual([]);
    expect(report.ok).toBe(false);
  });

  /**
   * Closes the loop between T6's renderer and T8's verifier: quote text straight out of
   * what renderArtifactPrompt actually produced. If the two ever disagree about what
   * "verbatim" means, this fails.
   */
  test("round-trip: a quote copied from the rendered prompt verifies", () => {
    const text = "No, that's wrong — use approach B instead.\n\nUse the middleware, not the handler.";
    const round = summary([extract([ev({ kind: "prompt", text })], { sessionId: "abc123" })]);
    const rendered = renderArtifactPrompt(round, { pluginVersion: "9.9.9", generatedAt: "2026-07-17T00:00:00Z" }, "demo-inside-the-build.md");
    expect(rendered).toContain(text); // T6 renders it untruncated...

    const report = verifyCitations(artifactWith(`- **[1]** (claude-code, abc123): "${text}"`), round);
    expect(report.ok).toBe(true); // ...and T8 accepts a verbatim copy of it.
  });
});

describe("describeCitationIssue", () => {
  const s = summary([extract([ev({ text: "real text" })], { sessionId: "abc123" })]);

  test("a quote mismatch shows both the cited and the actual text", () => {
    const report = verifyCitations(artifactWith('- **[1]** (claude-code, abc123): "wrong text"'), s);
    const described = describeCitationIssue(report.issues[0]);
    expect(described).toContain("does not appear verbatim");
    expect(described).toContain("wrong text");
    expect(described).toContain("real text");
  });

  /** Event text reaches 49,323 chars on real data — a failure message must stay readable. */
  test("a huge event is elided in the message, not dumped whole", () => {
    const huge = "x".repeat(50_000);
    const big = summary([extract([ev({ text: huge })], { sessionId: "big123" })]);
    const report = verifyCitations(artifactWith('- **[1]** (claude-code, big123): "not in there"'), big);
    const described = describeCitationIssue(report.issues[0]);
    expect(described).toContain("50000 chars");
    expect(described.length).toBeLessThan(600);
  });

  test("an unresolvable citation says so in the artifact's own terms", () => {
    const report = verifyCitations(artifactWith('- **[1]** (claude-code, zzz): "x"'), s);
    expect(describeCitationIssue(report.issues[0])).toContain("no such session");
  });
});
