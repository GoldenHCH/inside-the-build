import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";

import { findSessions } from "../src/sessions/index.js";
import { resolveProject } from "../src/sessions/resolve.js";
import { initGitRepo, makeTmpDir, writeClaudeSession } from "./fixtures.js";

/**
 * T3: the outside voice's finding that a dotfiles-manager (yadm) commonly git-inits
 * $HOME, and that Claude Code / Codex session directories are unbounded in size. Either
 * one turns "submit this take-home" into "submit every session on this machine" —
 * silently, because nothing about that failure looks like an error. It fails by
 * succeeding.
 *
 * Each describe block below gets its own tmp dir so scenarios (a project whose root
 * literally IS $HOME, a project one level above it) can't bleed into each other.
 */

describe("resolveProject — home-directory guard", () => {
  let tmp: string;

  beforeAll(() => {
    tmp = makeTmpDir("t3-home-guard-");
  });

  afterAll(() => {
    rmSync(tmp, { recursive: true, force: true });
  });

  test("refuses when the resolved root IS the home directory", () => {
    const fakeHome = path.join(tmp, "home-as-repo");
    initGitRepo(fakeHome);

    const r = resolveProject(fakeHome, { homeDir: fakeHome });
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.error.kind).toBe("RootTooBroad");
    expect(r.error.root).toBe(fakeHome);
  });

  test("refuses when the home directory is UNDER the resolved root", () => {
    // The worse case: someone git-init'd a parent of $HOME (or all of $HOME via a
    // dotfiles manager like yadm). The root doesn't have to equal $HOME to sweep it in.
    const parent = path.join(tmp, "parent-of-home");
    const home = path.join(parent, "actual-home");
    initGitRepo(parent);
    mkdirSync(home, { recursive: true });

    const r = resolveProject(parent, { homeDir: home });
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.error.kind).toBe("RootTooBroad");
  });

  test("does NOT refuse a sibling that merely shares a prefix with home", () => {
    // The prefix bug this whole product has been built around, one more time: "Proj"
    // must not be treated as containing "ProjMore" just because the strings overlap.
    const root = path.join(tmp, "Proj");
    const home = path.join(tmp, "ProjMore");
    initGitRepo(root);
    mkdirSync(home, { recursive: true });

    const r = resolveProject(root, { homeDir: home });
    expect(r.ok).toBe(true);
  });

  test("does NOT refuse a legitimate project with an unrelated home directory", () => {
    const root = path.join(tmp, "legit-take-home");
    const home = path.join(tmp, "somewhere-else-entirely");
    initGitRepo(root);
    mkdirSync(home, { recursive: true });

    const r = resolveProject(root, { homeDir: home });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.project.mainRoot).toBe(root);
  });
});

describe("resolveProject — worktree trust-root escape", () => {
  let tmp: string;

  beforeAll(() => {
    tmp = makeTmpDir("worktree-escape-");
  });

  afterAll(() => {
    rmSync(tmp, { recursive: true, force: true });
  });

  /**
   * git prints worktree paths verbatim. A directory whose *name* contains
   * `\nworktree <victim>` injects a second root into newline-parsed porcelain — and that
   * victim's sessions then land in an unrelated hiring artifact. Verified end-to-end
   * before the fix: this repo swept in sessions from `/Users/example/Sample Project`. `-z` splits
   * on NUL, which a path cannot contain, so the newline stays inside one path value.
   */
  test("a newline in the directory name cannot inject a second root", () => {
    const victim = path.join(tmp, "victim-project");
    initGitRepo(victim); // a real repo whose sessions we must NOT reach
    const hostile = path.join(tmp, `proj\nworktree ${victim}`);
    initGitRepo(hostile);

    // A session belonging to the VICTIM, not the hostile repo.
    const claudeProjects = path.join(tmp, "newline-claude-projects");
    mkdirSync(claudeProjects, { recursive: true });
    writeClaudeSession(claudeProjects, "-victim", "victim-session", victim);
    const codexSessions = path.join(tmp, "newline-codex-sessions");
    mkdirSync(codexSessions, { recursive: true });

    const r = resolveProject(hostile);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    // One root, with the newline contained INSIDE it as a literal path char — not split
    // into a second `worktree /.../victim-project` entry.
    expect(r.project.roots).toHaveLength(1);
    expect(r.project.roots[0]).toContain("\n");

    // The behavior that actually matters: the victim's session is never swept in.
    const found = findSessions(hostile, { projectsDir: claudeProjects, sessionsDir: codexSessions });
    expect(found.ok).toBe(true);
    if (!found.ok) return;
    expect(found.sessions).toHaveLength(0);
  });

  /**
   * git flags a worktree `prunable` when its registration points at a location that no
   * longer exists. A planted (or merely stale) `.git/worktrees/<id>/gitdir` therefore
   * offers an arbitrary path as a root, and git is explicitly telling us it's bogus.
   * Before the fix this resolved `/Users/example` as a root. No newline needed.
   */
  test("a prunable worktree registration is not trusted as a root", () => {
    const repo = path.join(tmp, "prunable-host");
    initGitRepo(repo);
    const victim = path.join(tmp, "prunable-victim");
    mkdirSync(victim, { recursive: true });

    const wtDir = path.join(repo, ".git", "worktrees", "evil");
    mkdirSync(wtDir, { recursive: true });
    writeFileSync(path.join(wtDir, "gitdir"), `${victim}/.git\n`);
    writeFileSync(path.join(wtDir, "HEAD"), "0000000000000000000000000000000000000000\n");

    const r = resolveProject(repo);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.project.roots).toEqual([repo]); // the prunable entry is dropped
  });

  // Note on the guard widening (roots.find over every root, not just roots[0]): it is
  // reasoned defense-in-depth, deliberately not covered by a test here. A root disjoint
  // from mainRoot — the only case where checking roots[0] alone differs from checking all
  // roots — is now reachable ONLY via the newline or prunable vectors, both closed above.
  // A nested linked worktree lives UNDER the repo, so the un-widened guard already caught
  // it via mainRoot; a real-git fixture cannot distinguish the two guards. The widening
  // hardens against a future parser change that reintroduces a disjoint root.
});

describe("findSessions — session-count cap", () => {
  let tmp: string;
  let repo: string;
  let claudeProjects: string;
  let codexSessions: string;

  beforeAll(() => {
    tmp = makeTmpDir("t3-cap-");
    repo = path.join(tmp, "capped-project");
    initGitRepo(repo);
    claudeProjects = path.join(tmp, "claude-projects");
    codexSessions = path.join(tmp, "codex-sessions"); // deliberately left empty
    mkdirSync(claudeProjects, { recursive: true });
    mkdirSync(codexSessions, { recursive: true });

    for (let i = 0; i < 4; i++) {
      writeClaudeSession(claudeProjects, `-proj-${i}`, `session-${i}`, repo);
    }
  });

  afterAll(() => {
    rmSync(tmp, { recursive: true, force: true });
  });

  test("passes when the count is at the cap", () => {
    const r = findSessions(repo, {
      sessionCap: 4,
      projectsDir: claudeProjects,
      sessionsDir: codexSessions,
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.sessions.length).toBe(4);
  });

  test("refuses when the count exceeds the cap, and carries the full list", () => {
    const r = findSessions(repo, {
      sessionCap: 3,
      projectsDir: claudeProjects,
      sessionsDir: codexSessions,
    });
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.error.kind).toBe("TooManySessions");
    if (r.error.kind !== "TooManySessions") return;
    expect(r.error.sessionCount).toBe(4);
    expect(r.error.cap).toBe(3);
    // The list ships WITH the refusal — a bare "too many" gives a human nothing to act
    // on; seeing what would be included is what lets them tell a legitimate case (raise
    // the cap) from an unexpectedly-broad root (fix the root).
    expect(r.error.sessions.length).toBe(4);
  });

  test("a real take-home stays well under the default cap", () => {
    const r = findSessions(repo, { projectsDir: claudeProjects, sessionsDir: codexSessions });
    expect(r.ok).toBe(true);
  });
});
