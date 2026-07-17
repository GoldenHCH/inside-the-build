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
 * Typed failures. This layer does not render these — it returns them and T7 owns the
 * user-facing text, so the wording lives in one place.
 */
export type ProjectError =
  | {
      kind: "NotAGitRepo";
      cwd: string;
      detail: string;
    }
  | {
      /**
       * The resolved root is the user's home directory, or higher — e.g. a dotfiles
       * manager (yadm) that git-inits $HOME, or `/Users` itself git-init'd by accident.
       * Refused unconditionally and before any session enumeration: treating "my whole
       * computer" as "this take-home" is the wrong semantic regardless of how many
       * sessions happen to be under it, and the check is cheap enough to always run
       * first.
       */
      kind: "RootTooBroad";
      cwd: string;
      root: string;
      detail: string;
    }
  | {
      /**
       * The root is legitimate but swept in more sessions than a single take-home
       * plausibly produces (e.g. root is a long-lived monorepo or a shared workspace).
       * Carries the full list rather than truncating it — the human deciding whether to
       * proceed needs to see what would be included, not just a bare refusal.
       */
      kind: "TooManySessions";
      cwd: string;
      root: string;
      sessionCount: number;
      cap: number;
      sessions: SessionRef[];
      detail: string;
    };

export type ResolveResult =
  | { ok: true; project: Project }
  | { ok: false; error: ProjectError };

export type FindResult =
  | { ok: true; project: Project; sessions: SessionRef[] }
  | { ok: false; error: ProjectError };
