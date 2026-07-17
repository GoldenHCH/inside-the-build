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
 * Every session belonging to the project at `cwd`, across both agent CLIs.
 *
 * This is the surface everything downstream parses through: if it under-reports, the
 * artifact is confidently incomplete and no one can tell — not the candidate, not the
 * reviewer, not us.
 *
 * Sorted by tool then path so output is stable across runs; the artifact should not
 * change because readdir returned a different order.
 */
export function findSessions(cwd: string): FindResult {
  const resolved = resolveProject(cwd);
  if (!resolved.ok) return resolved;

  const { roots } = resolved.project;
  const sessions = [
    ...findClaudeSessions(roots),
    ...findCodexSessions(roots),
  ].sort((a, b) => a.tool.localeCompare(b.tool) || a.file.localeCompare(b.file));

  return { ok: true, project: resolved.project, sessions };
}
