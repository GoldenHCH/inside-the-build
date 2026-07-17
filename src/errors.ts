import type { ExtractSummary } from "./extract/index.js";
import type { ProjectError, SessionRef } from "./sessions/types.js";

/**
 * A session whose file had real bytes at discovery but produced zero parseable records
 * at extraction time.
 *
 * Narrower than "format drift" broadly — worth being precise about, since a first draft
 * of this check assumed it would catch any incompatible schema change, and a real
 * end-to-end test proved that wrong. T1's own session discovery (`findInHead`) and
 * extraction's full-file read (`readAllRecords`) call the exact same `parseLine`. If a
 * session was ever discovered — meaning `findInHead` found `cwd` in some record — that
 * same record is guaranteed to also parse during extraction, so `recordCount` can never
 * legitimately be 0 for a session that reached this stage. The one real, reachable case
 * is the file *changing* between the two passes: corrupted, truncated, or replaced in
 * the gap between T1 recording it and extraction reading it moments later (a TOCTOU
 * race, not a schema change).
 *
 * A true schema-wide format change (Claude Code/Codex restructuring their JSONL) would
 * most likely break `cwd` detection too, for every session at once — which surfaces as
 * "zero sessions found," indistinguishable today from a candidate who genuinely has no
 * prior work. That's a real, known gap, left alone rather than papered over with a
 * fragile heuristic (e.g. guessing at encoded project directory names, which T1
 * deliberately never does).
 */
export interface UnparseableSessionsError {
  kind: "UnparseableSessions";
  sessions: SessionRef[];
}

/** The invoking session already had activity before this tool was called. */
export interface NotFreshError {
  kind: "NotFresh";
  promptCount: number;
}

/**
 * Every reason a submission is reported as failed or degraded.
 *
 * Not all of these stop the tool any more: since D3, `UnparseableSessions` no longer
 * fails the call — `server.ts` proceeds and the footer discloses what was skipped, and
 * `cli.ts` prints it as a warning. It stays in this union because it is still a thing a
 * person must be told about, just not a refusal.
 *
 * Nor is this the only place candidate-facing wording lives: `RootTooBroad` and
 * `TooManySessions` carry `detail` strings written for a candidate at their construction
 * sites (`resolve.ts`, `sessions/index.ts`) and `describeError` passes them through. What
 * `describeError` does own is the wording for everything whose raw detail is unfit to
 * show — see its own comment.
 */
export type SubmissionError = ProjectError | UnparseableSessionsError | NotFreshError;

/**
 * A well-formed real session, however small, exceeds this easily. A `rawBytes` above it
 * combined with `recordCount === 0` means the file changed after discovery — see
 * `UnparseableSessionsError`.
 */
export const MIN_BYTES_TO_EXPECT_CONTENT = 200;

/** Sessions healthy at discovery but unparseable by extraction time — see `UnparseableSessionsError`. */
export function detectUnparseableSessions(summary: ExtractSummary): SessionRef[] {
  return summary.sessions
    .filter((s) => s.rawBytes > MIN_BYTES_TO_EXPECT_CONTENT && s.recordCount === 0)
    .map((s) => s.session);
}

/**
 * The candidate-facing text for a failure. `RootTooBroad`/`TooManySessions`'s `detail`
 * is already written directly for a candidate to read (T3) and passes through
 * unchanged; `NotAGitRepo`'s is NOT — it's raw `git` stderr (`err.message` from
 * `resolve.ts`), which is exactly the kind of internal detail this function exists to
 * keep away from a candidate, so it's replaced here rather than passed through.
 */
export function describeError(error: SubmissionError): string {
  switch (error.kind) {
    case "NotAGitRepo":
      return (
        "This directory isn't a git repository, so there's no project to read " +
        "sessions from. Make sure you're running this from the root of your " +
        "take-home project."
      );
    case "RootTooBroad":
    case "TooManySessions":
      return error.detail;
    case "UnparseableSessions":
      return (
        "Found session data, but it couldn't be read by the time this ran — it may " +
        `have changed while this tool was working. Affected: ` +
        `${error.sessions.map((s) => `${s.tool}/${s.sessionId}`).join(", ")}. ` +
        "This is usually a timing issue, not something you did — try running the " +
        "tool again."
      );
    case "NotFresh":
      return (
        `This session already has ${error.promptCount} prior prompts exchanged — ` +
        "it isn't fresh. Start a NEW session in this directory and invoke the tool " +
        "as the first thing you do in it, before anything else."
      );
  }
}
