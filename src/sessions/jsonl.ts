import { closeSync, openSync, readFileSync, readSync } from "node:fs";
import { StringDecoder } from "node:string_decoder";

const CHUNK_BYTES = 64 * 1024;

/**
 * How far into a file we're willing to look for the record we want.
 *
 * Measured on real data: Claude Code puts the first non-null `cwd` at record index
 * 2-5 (never 0-1, never absent across 30 sampled sessions); Codex puts `payload.cwd`
 * on record 0. So the answer is always near the top, and 1MB is generous slack.
 *
 * The cap is the point: sessions reach 22MB, and 96% of those bytes are tool output.
 * Reading a whole file just to decide we don't want it would make listing sessions
 * cost hundreds of megabytes of I/O.
 */
const DEFAULT_MAX_HEAD_BYTES = 1024 * 1024;

/**
 * Scan the head of a JSONL file and return the first record `pick` accepts.
 *
 * Malformed or truncated lines are skipped rather than thrown — a session that was
 * still being written when we read it should degrade to "no match", not crash the run.
 */
export function findInHead<T>(
  file: string,
  pick: (record: unknown) => T | undefined,
  maxBytes: number = DEFAULT_MAX_HEAD_BYTES,
): T | undefined {
  let fd: number;
  try {
    fd = openSync(file, "r");
  } catch {
    return undefined;
  }

  try {
    // StringDecoder, not Buffer#toString: a chunk boundary can land mid-codepoint,
    // and a mangled character would corrupt the line it split AND the next one.
    const decoder = new StringDecoder("utf8");
    const buf = Buffer.allocUnsafe(CHUNK_BYTES);
    let carry = "";
    let read = 0;

    while (read < maxBytes) {
      const want = Math.min(CHUNK_BYTES, maxBytes - read);
      const n = readSync(fd, buf, 0, want, read);
      if (n === 0) break;
      read += n;

      carry += decoder.write(buf.subarray(0, n));

      let nl = carry.indexOf("\n");
      while (nl !== -1) {
        const hit = tryPick(carry.slice(0, nl), pick);
        if (hit !== undefined) return hit;
        carry = carry.slice(nl + 1);
        nl = carry.indexOf("\n");
      }
    }

    // A final record with no trailing newline, or a file smaller than one chunk.
    carry += decoder.end();
    return tryPick(carry, pick);
  } finally {
    closeSync(fd);
  }
}

function tryPick<T>(
  line: string,
  pick: (record: unknown) => T | undefined,
): T | undefined {
  const record = parseLine(line);
  return record === undefined ? undefined : pick(record);
}

/** Parse one JSONL line, or `undefined` for a blank or malformed one. */
export function parseLine(line: string): unknown | undefined {
  const trimmed = line.trim();
  if (trimmed === "") return undefined;
  try {
    return JSON.parse(trimmed);
  } catch {
    return undefined;
  }
}

/**
 * Every parsed record in a JSONL file, in file order. Unlike `findInHead`, this reads
 * the whole file — appropriate for extraction, which genuinely needs every record, but
 * wrong for the membership checks in `claude.ts`/`codex.ts` that only need to know
 * whether a session belongs to the project (hence `findInHead`'s bounded scan there).
 *
 * Malformed lines are dropped rather than thrown on, same tolerance as `findInHead`: a
 * session still being written when we read it should degrade gracefully, not crash a
 * run over one bad line.
 */
export function readAllRecords(file: string): unknown[] {
  let content: string;
  try {
    content = readFileSync(file, "utf8");
  } catch {
    return [];
  }

  const records: unknown[] = [];
  for (const line of content.split("\n")) {
    const record = parseLine(line);
    if (record !== undefined) records.push(record);
  }
  return records;
}

/** Narrow an unknown field to a non-blank string. */
export function nonEmptyString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() !== "" ? value : undefined;
}
