/** Which agent CLI produced a session. */
export type Tool = "claude-code" | "codex";

/**
 * One session that belongs to the project being submitted.
 *
 * `cwd` is always read from inside the session's records, never decoded from a
 * directory name — see the note in `claude.ts` for why that distinction matters.
 */
export interface SessionRef {
  tool: Tool;
  /** Absolute path to the .jsonl on disk. */
  file: string;
  sessionId: string;
  /** Working directory the session ran in, as recorded by the tool. */
  cwd: string;
  /** Which resolved root this session matched (main worktree or a linked one). */
  root: string;
  sizeBytes: number;
}

/** A resolved project: the main worktree plus every linked worktree git knows about. */
export interface Project {
  /** The main worktree. Correct even when resolution ran from inside a linked worktree. */
  mainRoot: string;
  /** Every worktree path, mainRoot first. This is the match set. */
  roots: string[];
}

/**
 * Typed failures. T1 does not render these — it returns them and T7 owns the
 * user-facing text, so the wording lives in one place.
 */
export type ProjectError = {
  kind: "NotAGitRepo";
  cwd: string;
  detail: string;
};

export type ResolveResult =
  | { ok: true; project: Project }
  | { ok: false; error: ProjectError };

export type FindResult =
  | { ok: true; project: Project; sessions: SessionRef[] }
  | { ok: false; error: ProjectError };
