import { findClaudeSessions } from "./claude.js";
import { findCodexSessions } from "./codex.js";
import { resolveProject } from "./resolve.js";
import type { FindResult } from "./types.js";

export { claudeProjectsDir, findClaudeSessions } from "./claude.js";
export { codexSessionsDir, findCodexSessions } from "./codex.js";
export { isUnderAnyRoot, resolveProject } from "./resolve.js";
export type {
  FindResult,
  Project,
  ProjectError,
  ResolveResult,
  SessionRef,
  Tool,
} from "./types.js";

/**
 * A single take-home plausibly produces sessions in the tens, not hundreds. A count
 * above this suggests the resolved root is broader than intended (a long-lived
 * monorepo, a shared workspace) rather than one project — the same "swept in more than
 * this take-home" failure the home-directory guard catches, just via count instead of
 * path. Generous on purpose to avoid false positives on a real multi-day project.
 */
export const DEFAULT_SESSION_CAP = 100;

/**
 * Every session belonging to the project at `cwd`, across both agent CLIs.
 *
 * This is the surface everything downstream parses through: if it under-reports, the
 * artifact is confidently incomplete and no one can tell — not the candidate, not the
 * reviewer, not us.
 *
 * Sorted by tool then path so output is stable across runs; the artifact should not
 * change because readdir returned a different order.
 */
export function findSessions(
  cwd: string,
  opts: {
    homeDir?: string;
    sessionCap?: number;
    /** Override for tests — see `findClaudeSessions`'s own `projectsDir` param. */
    projectsDir?: string;
    /** Override for tests — see `findCodexSessions`'s own `sessionsDir` param. */
    sessionsDir?: string;
  } = {},
): FindResult {
  const cap = opts.sessionCap ?? DEFAULT_SESSION_CAP;

  const resolved = resolveProject(
    cwd,
    opts.homeDir === undefined ? {} : { homeDir: opts.homeDir },
  );
  if (!resolved.ok) return resolved;

  const { roots, mainRoot } = resolved.project;
  const sessions = [
    ...findClaudeSessions(roots, opts.projectsDir),
    ...findCodexSessions(roots, opts.sessionsDir),
  ].sort((a, b) => a.tool.localeCompare(b.tool) || a.file.localeCompare(b.file));

  // Unlike the home-directory guard, this can only be known after enumeration — so the
  // list ships WITH the refusal. A bare "too many sessions" tells a human nothing they
  // can act on; the list is what lets them recognize an unexpectedly-broad root, or
  // decide it's legitimate and raise the cap.
  if (sessions.length > cap) {
    return {
      ok: false,
      error: {
        kind: "TooManySessions",
        cwd,
        root: mainRoot,
        sessionCount: sessions.length,
        cap,
        sessions,
        detail:
          `Found ${sessions.length} sessions under '${mainRoot}', which exceeds the ` +
          `safety cap of ${cap}. This usually means the resolved root is broader than ` +
          `a single take-home (a monorepo, a long-lived project). Refusing rather ` +
          `than including sessions unrelated to this submission.`,
      },
    };
  }

  return { ok: true, project: resolved.project, sessions };
}
