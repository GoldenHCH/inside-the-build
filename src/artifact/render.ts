import type { ExtractEvent, ExtractSummary, SessionExtract } from "../extract/index.js";
import { renderFooter, skippedSessions, type FooterContext } from "./footer.js";
import {
  ARTIFACT_INSTRUCTIONS,
  footerInstructions,
  NO_SESSIONS_INSTRUCTIONS,
  nothingToDescribeInstructions,
  outputInstructions,
} from "./prompt.js";

export interface FormatOptions {
  /** Truncate text to this many chars (with an ellipsis). Omit for full, untruncated text. */
  maxLen?: number;
}

function truncate(text: string, maxLen: number | undefined): string {
  if (maxLen === undefined) return text;
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length > maxLen ? `${flat.slice(0, maxLen)}…` : flat;
}

/**
 * One line describing a single extracted event, prefixed with its 1-based position
 * within its session — NOT `event.seq` (the raw file position, which has gaps wherever
 * a tool_result/thinking/lifecycle record was skipped during extraction). A clean,
 * contiguous 1, 2, 3... is what makes "cite it by index" usable for both the writing
 * agent and a later verifier: no truncated text, no arbitrary-looking gaps.
 *
 * `maxLen` omitted renders the full text — required for the real artifact prompt, since
 * a citation quoting truncated text wouldn't verbatim-match anything. `cli.ts`'s debug
 * view passes a small `maxLen` for terminal readability.
 */
export function formatEvent(event: ExtractEvent, index: number, opts: FormatOptions = {}): string {
  switch (event.kind) {
    case "prompt":
      return `[${index}] candidate: "${truncate(event.text ?? "", opts.maxLen)}"`;
    case "assistant_text":
      return `[${index}] agent: "${truncate(event.text ?? "", opts.maxLen)}"`;
    case "tool_use":
      return `[${index}] tool_use: ${event.toolName ?? ""}`;
  }
}

/** One session's block: a header naming the tool and session id, then every event numbered 1..N. */
export function formatSession(extract: SessionExtract, opts: FormatOptions = {}): string {
  const header = `## Session: ${extract.session.tool} / ${extract.session.sessionId}`;
  const lines = extract.events.map((e, i) => formatEvent(e, i + 1, opts));
  return [header, "", ...lines].join("\n");
}

/** Every session's block with at least one event, in the order `extractSessions` returned them. */
export function renderSessionData(summary: ExtractSummary, opts: FormatOptions = {}): string {
  return summary.sessions
    .filter((s) => s.events.length > 0)
    .map((s) => formatSession(s, opts))
    .join("\n\n");
}

/**
 * The complete text handed to the writing agent. Full, untruncated session data — a
 * citation quoting a chopped-off "…" would fail the grounding rule's verbatim
 * requirement, so unlike the CLI's debug view, nothing here is length-limited.
 *
 * Three outcomes, deliberately not two. "Nothing to render" splits into a candidate with
 * no prior work and a candidate whose every session failed to parse; they are identical
 * to this function and opposite to a human, so they get different instructions. Collapsing
 * them would let total format drift read as "did no work" — see
 * `nothingToDescribeInstructions`. Either way the agent is told plainly not to invent a
 * report from nothing.
 *
 * The footer instruction sits before the session data, not after it: the data runs to
 * ~20k lines on a real project, and a requirement buried past that is a requirement the
 * writing agent will skip. The save-to-file instruction (`outputInstructions`) sits there
 * for the same reason — it's what turns a printed reply into an artifact on disk.
 *
 * `fileName` is only used on the success path; the two "nothing to describe" branches must
 * NOT tell the agent to save anything, since they already tell it not to fabricate a report.
 */
export function renderArtifactPrompt(
  summary: ExtractSummary,
  ctx: FooterContext,
  fileName: string,
): string {
  const withEvents = summary.sessions.filter((s) => s.events.length > 0);
  if (withEvents.length === 0) {
    if (summary.sessions.length === 0) return NO_SESSIONS_INSTRUCTIONS;
    const skipped = skippedSessions(summary);
    return nothingToDescribeInstructions(
      {
        found: summary.sessions.length,
        unparseable: skipped.filter((s) => s.reason === "unparseable").length,
        noSignal: skipped.filter((s) => s.reason === "no-signal").length,
      },
      renderFooter(summary, ctx),
    );
  }

  const footer = footerInstructions(renderFooter(summary, ctx));
  return `${ARTIFACT_INSTRUCTIONS}\n${outputInstructions(fileName)}\n${footer}\n## Session data\n\n${renderSessionData(summary)}\n`;
}
