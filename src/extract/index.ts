import type { SessionRef } from "../sessions/types.js";
import { extractClaudeSession } from "./claude.js";
import { extractCodexSession } from "./codex.js";
import type { ExtractionOutcome, ExtractSummary, SessionExtract } from "./types.js";

export { extractClaudeSession } from "./claude.js";
export { extractCodexSession } from "./codex.js";
export { readProvenance, readTimestamp, readToolVersion } from "./provenance.js";
export type {
  ExtractEvent,
  ExtractionOutcome,
  ExtractSummary,
  SessionExtract,
} from "./types.js";

/** Dispatch to the right extractor for whichever tool produced this session. */
export function extractSession(session: SessionRef): ExtractionOutcome {
  return session.tool === "claude-code"
    ? extractClaudeSession(session)
    : extractCodexSession(session);
}

/**
 * Extract every session, and report how much the extraction actually shrank things —
 * the number this whole layer exists to hit. Reviewed measurement on a real 12-session
 * project: prompts + assistant text + tool names came to ~3.4% of raw bytes. This is
 * the same computation run for real, on whatever sessions T1/T3 handed us, so it can be
 * checked against that figure instead of taken on faith.
 */
export function extractSessions(sessions: SessionRef[]): ExtractSummary {
  const perSession: SessionExtract[] = sessions.map((session) => {
    const { events, recordCount, toolVersion, lastActivity } = extractSession(session);
    const extractBytes = events.reduce(
      (n, e) => n + byteLength(e.text) + byteLength(e.toolName),
      0,
    );
    return {
      session,
      events,
      rawBytes: session.sizeBytes,
      extractBytes,
      recordCount,
      ...(toolVersion !== undefined ? { toolVersion } : {}),
      ...(lastActivity !== undefined ? { lastActivity } : {}),
    };
  });

  const totalRawBytes = perSession.reduce((n, s) => n + s.rawBytes, 0);
  const totalExtractBytes = perSession.reduce((n, s) => n + s.extractBytes, 0);

  return {
    sessions: perSession,
    totalRawBytes,
    totalExtractBytes,
    ratio: totalRawBytes === 0 ? 0 : totalExtractBytes / totalRawBytes,
  };
}

function byteLength(s: string | undefined): number {
  return s === undefined ? 0 : Buffer.byteLength(s, "utf8");
}
