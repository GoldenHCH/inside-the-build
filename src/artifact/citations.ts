import type { ExtractEvent, ExtractSummary, SessionExtract } from "../extract/index.js";

/**
 * Citation verification: does a receipt point at a real event, and is the quote real?
 *
 * This is the deterministic half of T8. It answers "is this citation *resolvable* and is
 * the quote *verbatim*" — questions with a right answer. It deliberately does NOT answer
 * "does the quote support the claim", which needs a judge model (see evals/). A citation
 * that resolves to a real-but-unrelated event passes everything here; that gap is the
 * whole reason the eval layer exists.
 *
 * ## What it is measured to do (real AI-LMS project, 675 quoted events)
 *
 * `formatEvent` renders `[N] candidate: "text"` without escaping inner quotes, so the
 * format cannot self-delimit: 45.3% of real events contain a `"` and 18.8% contain a line
 * *ending* in `"`. Delimiting entries by the citation-open landmark and closing each quote
 * at its last `"` handles that. Measured end to end:
 *
 * - fabricated text appended to a real quote: caught 547/547 clean, 127/127 hazard events
 * - a real one-line excerpt: verifies 526/526, no false failures
 * - citations recovered per session: 25/25
 *
 * ## What it still cannot do
 *
 * - **Cherry-picking.** A verbatim fragment lifted out of context passes every check here.
 *   Only a judge model can see that; it is the eval layer's job, and the T8 spec says so.
 * - **Over-read on trailing prose.** The last citation's quote runs to the last `"` before
 *   EOF, so trailing prose containing a `"` gets absorbed and the citation fails. That is
 *   a loud, visible failure, chosen over the silent under-check the alternative produced.
 * - **A receipt with two quoted spans on one line** reads as one span from first to last
 *   `"`. The format is genuinely ambiguous there; the prompt asks for one span per receipt.
 */

/** A citation as *written* in the artifact — not yet resolved against the extract. */
export interface Citation {
  /** The bracketed `[N]`: 1-based, per-session, contiguous. NOT `ExtractEvent.seq`. */
  index: number;
  /** Tool name as written, e.g. `claude-code`. */
  tool: string;
  /** Session id as written. May be a *prefix* of the real id — see `resolveSession`. */
  sessionId: string;
  /** The quoted text, exactly as written, inner newlines preserved. */
  quote: string;
  /** 1-based line number where this citation starts, for human-readable failures. */
  line: number;
}

export type CitationIssue =
  /** No session in the extract has this (tool, sessionId). The citation is unresolvable. */
  | { kind: "unknown-session"; citation: Citation }
  /** The written id prefixes more than one session — the citation is not checkable as written. */
  | { kind: "ambiguous-session"; citation: Citation; matches: string[] }
  /** The session resolved, but it has no event at `[N]`. */
  | { kind: "index-out-of-range"; citation: Citation; eventCount: number }
  /** An empty quote cites nothing. `"".includes("")` is true, so this needs its own gate. */
  | { kind: "empty-quote"; citation: Citation }
  /** The opening `"` never closed before the next citation or EOF — the receipt is malformed. */
  | { kind: "unterminated-quote"; citation: Citation }
  /** The event exists but the quote does not appear verbatim anywhere in its text. */
  | { kind: "quote-mismatch"; citation: Citation; actual: string };

export interface CitationReport {
  citations: Citation[];
  issues: CitationIssue[];
  /** True when at least one citation was found and none had an issue. */
  ok: boolean;
}

/**
 * Opens a citation: `- **[5]** (claude-code, 3c195e51): "`. The quote itself is consumed
 * separately, because it may not end on this line.
 */
const CITATION_OPEN = /^[ \t]*[-*][ \t]+\*\*\[(\d+)\]\*\*[ \t]*\(([^,)]+),[ \t]*([^)]+)\)[ \t]*:[ \t]*"/;

const RECEIPTS_HEADING = /^#{1,6}\s.*\breceipts\b/i;

/**
 * Walk the Receipts section, yielding each citation.
 *
 * Two decisions here, both forced by measurements on the real AI-LMS project rather than
 * by taste:
 *
 * 1. **A scanner, not one regex over a slice.** Quoted text is full markdown — 9% of real
 *    quoted events contain a `^#` heading — so consuming quotes line by line is the only
 *    way a heading inside a quote doesn't look like document structure.
 *
 * 2. **No heading ends the region; we scan to EOF.** This looks lax and is the opposite.
 *    18.8% of real events contain a line ending in `"`, which closes a quote early under
 *    any end-of-line rule; the leftover text then gets read as document lines, and a
 *    heading among it aborted the scan — silently dropping every later citation (measured:
 *    10 of 25 lost). A verifier that quietly stops checking is worse than no verifier. The
 *    citation-open pattern is distinctive enough to find on its own, and the prompt puts
 *    Receipts last, so scanning on costs nothing real: at worst a citation-shaped line in
 *    a later section also gets verified, which is harmless.
 *
 * Multi-line quotes are the common case, not an edge case: 222 of 675 quoted events (33%)
 * span more than one line, because `renderArtifactPrompt` passes no `maxLen`.
 */
function scanReceipts(lines: string[]): {
  citations: Citation[];
  malformed: Citation[];
  start: number;
  end: number;
} {
  const start = lines.findIndex((l) => RECEIPTS_HEADING.test(l));
  if (start === -1) return { citations: [], malformed: [], start: -1, end: -1 };

  const citations: Citation[] = [];
  const malformed: Citation[] = [];

  // Entry boundaries first. A citation-open line is the one landmark in this format that
  // quoted text cannot plausibly counterfeit, so it — not quotes, not headings — is what
  // splits receipts into entries.
  const opens: number[] = [];
  for (let i = start + 1; i < lines.length; i += 1) {
    if (CITATION_OPEN.test(lines[i] ?? "")) opens.push(i);
  }

  for (let k = 0; k < opens.length; k += 1) {
    const from = opens[k] as number;
    const to = k + 1 < opens.length ? (opens[k + 1] as number) : lines.length;
    const m = CITATION_OPEN.exec(lines[from] ?? "");
    if (!m) continue;

    const block = [(lines[from] ?? "").slice(m[0].length), ...lines.slice(from + 1, to)].join("\n");

    // The quote ends at the LAST `"` in the entry, not the first one at end-of-line.
    // Measured: 18.8% of real events contain a line ending in `"`, and a first-close rule
    // silently truncated the quote there — verifying a real prefix while the rest of the
    // citation went unchecked (126 of 127 fabrications waved through). Closing last is
    // correct whenever the entry is well-formed, because the true close is the final
    // quote before the next citation. Trailing prose after it is discarded, unless that
    // prose itself contains a `"` — in which case the quote over-reads and the citation
    // fails loudly. Loud and wrong beats quiet and wrong.
    const end = block.lastIndexOf('"');
    const base = {
      index: Number(m[1]),
      tool: (m[2] ?? "").trim(),
      sessionId: (m[3] ?? "").trim(),
      line: from + 1,
    };

    if (end === -1) {
      // Opened a quote and never closed it before the next citation or EOF. Reported, not
      // dropped: staying quiet would let a claim with unparseable evidence read as verified.
      malformed.push({ ...base, quote: block.trimEnd() });
      continue;
    }
    citations.push({ ...base, quote: block.slice(0, end) });
  }

  return { citations, malformed, start, end: lines.length };
}

/**
 * Everything from the Receipts heading to the end of the artifact.
 *
 * Matched loosely on the word "Receipts" in a heading rather than the exact
 * `### 4. Receipts` the prompt asks for: the artifact is written by a language model, and
 * pinning the verifier to an exact heading would make it fail on a document that is
 * substantively correct but renumbered its headings. Runs to EOF rather than to the next
 * heading — see `scanReceipts` for why stopping early silently lost real citations.
 */
export function extractReceiptsSection(artifact: string): string {
  const lines = artifact.split("\n");
  const { start, end } = scanReceipts(lines);
  if (start === -1) return "";
  return lines.slice(start + 1, end).join("\n");
}

/** Every well-formed citation in the Receipts section, in document order. */
export function parseCitations(artifact: string): Citation[] {
  return scanReceipts(artifact.split("\n")).citations;
}

/**
 * Citations plus the entries that opened a quote and never closed it. Callers that only
 * want the good ones use `parseCitations`; `verifyCitations` needs both, because a
 * malformed receipt is a finding, not a rounding error.
 */
export function parseReceipts(artifact: string): { citations: Citation[]; malformed: Citation[] } {
  const { citations, malformed } = scanReceipts(artifact.split("\n"));
  return { citations, malformed };
}

/**
 * Find the session a citation names.
 *
 * Accepts a *prefix* of the session id, not just the full one, because the prompt's own
 * worked example is a prefix — it shows `(claude-code, 3c195e51)` while the session header
 * above it renders the full `3c195e51-8f39-42fc-8a8f-b24faf742434`. An agent following the
 * example writes the short form; an agent copying the header writes the long one. Both are
 * correct per the instructions, so both must resolve. Requiring exact equality would fail
 * citations that did exactly what they were told.
 *
 * A prefix matching several sessions is reported as ambiguous rather than silently taking
 * the first: the point of the index is to be exact.
 */
export function resolveSession(
  summary: ExtractSummary,
  tool: string,
  sessionId: string,
): { session: SessionExtract } | { matches: string[] } {
  // A blank id names no session, and `"anything".startsWith("")` is true — so without
  // this gate a receipt written `(claude-code, )` binds to whichever session happens to
  // be the only one of that tool and verifies clean. Same degeneracy the empty-quote
  // check guards against, on the other half of the reference. The whole point of the
  // (tool, sessionId) pair is that it is checkable; an empty one is not.
  if (sessionId.trim() === "") return { matches: [] };

  const candidates = summary.sessions.filter(
    (s) => s.session.tool === tool && (s.session.sessionId === sessionId || s.session.sessionId.startsWith(sessionId)),
  );
  // An exact hit wins outright — a full id is unambiguous even if it prefixes another.
  const exact = candidates.find((s) => s.session.sessionId === sessionId);
  if (exact) return { session: exact };
  const only = candidates[0];
  if (candidates.length === 1 && only) return { session: only };
  return { matches: candidates.map((s) => s.session.sessionId) };
}

/**
 * The text a citation to `event` must quote verbatim.
 *
 * `tool_use` events render as `[5] tool_use: Bash` — there is no quoted text in the
 * source at all, so the only honest thing a receipt can quote is the tool name.
 * Returning it here means a citation to a tool_use is checkable rather than exempt.
 */
export function quotableText(event: ExtractEvent): string {
  return event.kind === "tool_use" ? (event.toolName ?? "") : (event.text ?? "");
}

/**
 * Check every citation in `artifact` against the extract it was written from.
 *
 * Each citation is checked independently and every failure is collected — a report
 * naming one broken citation out of nine would make the caller re-run to find the rest.
 */
export function verifyCitations(artifact: string, summary: ExtractSummary): CitationReport {
  const { citations, malformed } = parseReceipts(artifact);
  const issues: CitationIssue[] = malformed.map((citation) => ({ kind: "unterminated-quote", citation }));

  for (const citation of citations) {
    const resolved = resolveSession(summary, citation.tool, citation.sessionId);
    if ("matches" in resolved) {
      issues.push(
        resolved.matches.length === 0
          ? { kind: "unknown-session", citation }
          : { kind: "ambiguous-session", citation, matches: resolved.matches },
      );
      continue;
    }

    const { events } = resolved.session;
    // `[N]` is 1-based and contiguous per session: formatSession renders index i+1 for
    // events[i], so N maps to events[N-1]. seq is the raw file position and has gaps.
    const event = citation.index >= 1 ? events[citation.index - 1] : undefined;
    if (!event) {
      issues.push({ kind: "index-out-of-range", citation, eventCount: events.length });
      continue;
    }

    // Verbatim *substring*, not equality. Measured on the real AI-LMS project, event text
    // runs p50 282 / p90 3,149 / max 49,323 chars, and 23.7% exceed 1,000 — a receipt
    // quoting a whole event is not a thing anyone writes, so equality would fail ~69% of
    // honest citations. This is also what the prompt's own grounding rule asks for
    // ("copied verbatim *from* the session data"). The cost is that a cherry-picked
    // fragment still passes; catching that needs a judge model, which is the eval layer.
    const actual = quotableText(event);
    if (citation.quote.trim() === "") {
      issues.push({ kind: "empty-quote", citation });
    } else if (!actual.includes(citation.quote)) {
      issues.push({ kind: "quote-mismatch", citation, actual });
    }
  }

  return { citations, issues, ok: citations.length > 0 && issues.length === 0 };
}

/**
 * A middle-elided preview. Real event text reaches 49,323 chars; a failure message that
 * dumps one whole is unreadable, and the head alone often looks identical to the quote.
 */
function preview(text: string, maxLen = 160): string {
  if (text.length <= maxLen) return JSON.stringify(text);
  const half = Math.floor((maxLen - 1) / 2);
  return `${JSON.stringify(text.slice(0, half))} … ${JSON.stringify(text.slice(-half))} (${text.length} chars)`;
}

/** One line per issue, in the artifact's own terms, for a human reading a failure. */
export function describeCitationIssue(issue: CitationIssue): string {
  const { citation } = issue;
  const at = `line ${citation.line}: [${citation.index}] (${citation.tool}, ${citation.sessionId})`;
  switch (issue.kind) {
    case "unknown-session":
      return `${at} — no such session in the extract.`;
    case "ambiguous-session":
      return `${at} — session id is ambiguous, matches ${issue.matches.length}: ${issue.matches.join(", ")}.`;
    case "index-out-of-range":
      return `${at} — that session has ${issue.eventCount} event(s), so [${citation.index}] does not exist.`;
    case "empty-quote":
      return `${at} — the quote is empty, so it cites nothing.`;
    case "unterminated-quote":
      return `${at} — the quote opens but never closes, so the receipt can't be checked.\n  read so far: ${preview(citation.quote)}`;
    case "quote-mismatch":
      return `${at} — quote does not appear verbatim in that event.\n  cited:  ${preview(citation.quote)}\n  actual: ${preview(issue.actual)}`;
  }
}
