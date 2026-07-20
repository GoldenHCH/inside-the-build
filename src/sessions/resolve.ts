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
 * `git worktree list --porcelain -z` emits NUL-separated attribute lines, with an empty
 * attribute (a bare `\0`) between records:
 *
 *   worktree /Users/example/Projects/Sample Project\0HEAD 0939…\0branch refs/heads/main\0\0
 *   worktree /Users/example/Projects/Sample Project/.claude/worktrees/demo-…\0HEAD 98ac…\0detached\0\0
 *
 * `-z`, not the newline form, on purpose — and this is a security boundary, not a style
 * choice. git prints worktree paths verbatim, so a directory whose *name* contains
 * `\nworktree /some/other/project` injects a second, attacker-chosen root into
 * newline-parsed output; that root's sessions then land in a stranger's hiring artifact.
 * git's own man page says to combine `--porcelain` with `-z` for exactly this reason
 * ("makes it possible to parse the output when a worktree path contains a newline"). A
 * path cannot contain a NUL, so `-z` closes the injection entirely.
 */
const WORKTREE_PREFIX = "worktree ";

/** One parsed `git worktree list` record: its path, and whether git flagged it prunable. */
interface WorktreeRecord {
  path: string;
  prunable: boolean;
}

/**
 * Parse `-z` porcelain into whole records, not a grep for `worktree ` lines.
 *
 * Splitting on NUL yields attribute tokens with an empty token between records. We
 * accumulate a record's attributes until the empty token, so `prunable` (git's own flag
 * for a registration pointing at a non-existent location) travels WITH its worktree path
 * instead of being discarded. A prefix-grep would trust a path git is actively telling us
 * is bogus — the second half of the same trust-root escape the newline injection opens.
 */
function parseWorktrees(stdout: string): WorktreeRecord[] {
  const records: WorktreeRecord[] = [];
  let path: string | undefined;
  let prunable = false;

  const flush = () => {
    if (path !== undefined) records.push({ path, prunable });
    path = undefined;
    prunable = false;
  };

  for (const attr of stdout.split("\0")) {
    if (attr === "") {
      flush();
      continue;
    }
    if (attr.startsWith(WORKTREE_PREFIX)) path = attr.slice(WORKTREE_PREFIX.length);
    else if (attr === "prunable" || attr.startsWith("prunable ")) prunable = true;
  }
  flush(); // in case the final record isn't terminated by an empty token

  return records;
}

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
    stdout = execFileSync("git", ["-C", cwd, "worktree", "list", "--porcelain", "-z"], {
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

  // Drop prunable records before they become roots: git flags a worktree `prunable` when
  // its registration points at a location that no longer exists, and trusting that path
  // widens the match set to whatever the stale (or planted) `.git/worktrees/<id>/gitdir`
  // names. Fires without an attacker, too — a worktree whose directory was deleted leaves
  // a lingering prunable entry that would otherwise silently pull in unrelated sessions.
  const roots = parseWorktrees(stdout)
    .filter((w) => !w.prunable)
    .map((w) => canonical(w.path));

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
  // falls at or under ANY resolved root, this "project" reaches the user's whole machine.
  // That's the yadm/dotfiles-as-git-repo scenario the outside voice flagged — a real
  // project git-inits $HOME and every Claude Code / Codex session ever recorded matches.
  // Refused unconditionally, regardless of how many sessions happen to be under it: the
  // semantic is wrong even in the lucky case where the count is small.
  //
  // Every root, not just `mainRoot`: `findSessions` matches against the full `roots`
  // array, so a guard that inspected only roots[0] left every linked worktree unchecked —
  // exactly the gap a worktree escape exploits, escalating a non-primary root all the way
  // to $HOME while the honest roots[0] sails past. The guard must cover the same set the
  // matcher walks. Reuses `isUnderAnyRoot`'s canonical, symlink-aware, prefix-safe compare.
  const overBroad = roots.find((root) => isUnderAnyRoot(homeDir, [root]) !== undefined);
  if (overBroad !== undefined) {
    return {
      ok: false,
      error: {
        kind: "RootTooBroad",
        cwd,
        root: overBroad,
        detail:
          `Resolved project root '${overBroad}' is your home directory (or an ` +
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
