import { nonEmptyString } from "../sessions/jsonl.js";

/**
 * Who produced a session, and when it was last touched — pulled from records the
 * extractors already hold.
 *
 * Both facts feed T10's diagnostic footer, and both are read from the session's own
 * records rather than from the machine reading them. That is the whole point: the footer
 * describes the work, not the reader's laptop.
 */

/** The tool version recorded *in the session*: Claude Code `version`, Codex `payload.cli_version`. */
export function readToolVersion(record: unknown): string | undefined {
  if (typeof record !== "object" || record === null) return undefined;
  const r = record as { version?: unknown; payload?: unknown };
  const claude = nonEmptyString(r.version);
  if (claude !== undefined) return claude;
  if (typeof r.payload === "object" && r.payload !== null) {
    return nonEmptyString((r.payload as { cli_version?: unknown }).cli_version);
  }
  return undefined;
}

/** A record's timestamp, from either the envelope or a Codex payload. */
export function readTimestamp(record: unknown): string | undefined {
  if (typeof record !== "object" || record === null) return undefined;
  const r = record as { timestamp?: unknown; payload?: unknown };
  const top = nonEmptyString(r.timestamp);
  if (top !== undefined) return top;
  if (typeof r.payload === "object" && r.payload !== null) {
    return nonEmptyString((r.payload as { timestamp?: unknown }).timestamp);
  }
  return undefined;
}

/**
 * The first tool version any record admits to, and the latest timestamp any record
 * carries.
 *
 * `lastActivity` is a max over every record, not the last record's field. Measured over
 * every real session on this machine: only 101/149 (67.8%) of Claude Code sessions carry
 * a timestamp on their final record, against 68/68 for Codex — so a `tail -1` rule works
 * two thirds of the time for one tool and silently yields nothing for the rest. (The
 * 3-session sample that suggested Claude Code *never* stamps its last record drew three
 * of the 32%.) Scanning what we already read is exact, and costs nothing extra.
 *
 * ISO-8601 timestamps compare correctly as strings when they share an offset; real data
 * is Zulu throughout. `max` is also robust to records being out of order, which
 * last-record-wins is not.
 */
export function readProvenance(records: unknown[]): { toolVersion?: string; lastActivity?: string } {
  let toolVersion: string | undefined;
  let lastActivity: string | undefined;

  for (const record of records) {
    if (toolVersion === undefined) toolVersion = readToolVersion(record);
    const ts = readTimestamp(record);
    if (ts !== undefined && (lastActivity === undefined || ts > lastActivity)) lastActivity = ts;
  }

  return {
    ...(toolVersion !== undefined ? { toolVersion } : {}),
    ...(lastActivity !== undefined ? { lastActivity } : {}),
  };
}
