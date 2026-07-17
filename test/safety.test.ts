import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdirSync, rmSync } from "node:fs";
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
