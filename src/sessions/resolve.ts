import { execFileSync } from "node:child_process";
import { realpathSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import type { ResolveResult } from "./types.js";

/**
 * Absolute, with symlinks resolved as far as they exist.
 *
 * Both sides of a root comparison must agree on symlinks or the match silently fails.
 * macOS makes this concrete: `/var` is a symlink to `/private/var`, so git reports a
 * take-home under `$TMPDIR` as `/private/var/...` while other tooling says `/var/...`.
 * Same directory, no match, empty artifact, no error.
 *
 * `realpathSync` throws on the *whole* path if the leaf is missing, which would throw
 * away resolution we can still do on the ancestry — and a recorded cwd can outlive the
 * directory it ran in. So resolve the longest existing prefix and re-attach the rest.
 */
function canonical(p: string): string {
  const resolved = path.resolve(p);
  let current = resolved;
  const missing: string[] = [];

  for (;;) {
    try {
      const real = realpathSync.native(current);
      return missing.length === 0 ? real : path.join(real, ...missing.reverse());
    } catch {
      const parent = path.dirname(current);
      if (parent === current) return resolved; // reached the filesystem root
      missing.push(path.basename(current));
      current = parent;
    }
  }
}

/**
 * `git worktree list --porcelain` emits blank-line-separated records:
 *
 *   worktree /Users/me/Desktop/AI LMS
 *   HEAD 0939e4d1a2a...
 *   branch refs/heads/Golden
 *
 *   worktree /Users/me/Desktop/AI LMS/.claude/worktrees/canvas-imports-427db3
 *   HEAD 98ac6e4b821...
 *   detached
 *
 * We only want the `worktree ` lines.
 */
const WORKTREE_PREFIX = "worktree ";

/**
 * Resolve the project a session-submission is being made for.
 *
 * Deliberately NOT `git rev-parse --show-toplevel`. From inside a linked worktree that
 * returns the *worktree*, so matching sessions against it silently drops every session
 * recorded at the repo root. Verified on a real project: `--show-toplevel` from
 * `.claude/worktrees/canvas-…` returns the worktree, while `worktree list` run from that
 * same directory still names the main worktree first.
 *
 * One call gives both things we need: entry[0] is the main root, and the full list is the
 * match set.
 *
 * Also refuses roots at or above the user's home directory — see the `RootTooBroad`
 * check below. `homeDir` is injectable so tests can construct that scenario without
 * touching the real machine's actual home directory.
 */
export function resolveProject(
  cwd: string,
  opts: { homeDir?: string } = {},
): ResolveResult {
  const homeDir = opts.homeDir ?? os.homedir();

  let stdout: string;
  try {
    stdout = execFileSync("git", ["-C", cwd, "worktree", "list", "--porcelain"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    });
  } catch (err) {
    return {
      ok: false,
      error: {
        kind: "NotAGitRepo",
        cwd,
        detail: err instanceof Error ? err.message : String(err),
      },
    };
  }

  // slice(), never split(): these paths contain spaces. `/Users/me/Desktop/AI LMS`
  // whitespace-split on field 2 yields `/Users/me/Desktop/AI`, which then matches
  // nothing and produces an empty artifact with no error anywhere.
  const roots = stdout
    .split("\n")
    .filter((line) => line.startsWith(WORKTREE_PREFIX))
    .map((line) => canonical(line.slice(WORKTREE_PREFIX.length)));

  const mainRoot = roots[0];
  if (mainRoot === undefined) {
    return {
      ok: false,
      error: {
        kind: "NotAGitRepo",
        cwd,
        detail: "git worktree list returned no worktrees",
      },
    };
  }

  // Cheap check, runs before any session enumeration on purpose: if the home directory
  // falls at or under mainRoot, this "project" is actually the user's whole machine.
  // That's the yadm/dotfiles-as-git-repo scenario the outside voice flagged — a real
  // project git-inits $HOME and every Claude Code / Codex session ever recorded matches.
  // Refused unconditionally, regardless of how many sessions happen to be under it: the
  // semantic is wrong even in the lucky case where the count is small. Reuses
  // `isUnderAnyRoot`'s canonical, symlink-aware, prefix-safe comparison — this is the
  // same "is A at-or-under B" question `isUnderAnyRoot` already answers, just asked with
  // the home directory as the candidate instead of a session's cwd.
  if (isUnderAnyRoot(homeDir, [mainRoot]) !== undefined) {
    return {
      ok: false,
      error: {
        kind: "RootTooBroad",
        cwd,
        root: mainRoot,
        detail:
          `Resolved project root '${mainRoot}' is your home directory (or an ` +
          `ancestor of it). Refusing — this would include every Claude Code / Codex ` +
          `session on this machine, not just this take-home.`,
      },
    };
  }

  return { ok: true, project: { mainRoot, roots } };
}

/**
 * Is `candidate` inside one of `roots`? Returns the matching root, or undefined.
 *
 * Path-aware on purpose: a bare `startsWith` would match `/a/bc` against root `/a/b`
 * and pull an unrelated project's sessions into someone's hiring artifact.
 *
 * Returns the root as given, not its canonical form, so callers get back a value they
 * can recognise from what they passed in.
 */
export function isUnderAnyRoot(
  candidate: string,
  roots: string[],
): string | undefined {
  const target = canonical(candidate);
  for (const raw of roots) {
    const root = canonical(raw);
    if (target === root || target.startsWith(root + path.sep)) return raw;
  }
  return undefined;
}
