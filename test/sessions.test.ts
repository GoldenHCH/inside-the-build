import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

import { findClaudeSessions } from "../src/sessions/claude.js";
import { findCodexSessions } from "../src/sessions/codex.js";
import { findInHead, nonEmptyString } from "../src/sessions/jsonl.js";
import { isUnderAnyRoot, resolveProject } from "../src/sessions/resolve.js";

let tmp: string;
let repo: string;
let worktree: string;
let claudeProjects: string;
let codexSessions: string;
let outsider: string;

function git(cwd: string, args: string[]): void {
  execFileSync("git", ["-C", cwd, ...args], { stdio: "ignore" });
}

/**
 * Mirrors the real Claude Code shape: `cwd` is null on records 0-1 and lands at 2.
 * `dirName` is deliberately allowed to disagree with `cwd` — that's the whole point.
 */
function writeClaudeSession(dirName: string, sessionId: string, cwd: string): void {
  const dir = path.join(claudeProjects, dirName);
  mkdirSync(dir, { recursive: true });
  const lines = [
    JSON.stringify({ type: "summary", cwd: null, sessionId }),
    JSON.stringify({ type: "queue-operation", cwd: null, sessionId }),
    JSON.stringify({ type: "user", cwd, sessionId, uuid: "u1", timestamp: "2026-07-16T00:00:00Z" }),
    JSON.stringify({ type: "assistant", cwd, sessionId, uuid: "u2" }),
  ];
  writeFileSync(path.join(dir, `${sessionId}.jsonl`), lines.join("\n") + "\n");
}

/** Mirrors the real Codex shape: `payload.cwd` on record 0, date-partitioned path. */
function writeCodexRollout(datePath: string, uuid: string, cwd: string): void {
  const dir = path.join(codexSessions, datePath);
  mkdirSync(dir, { recursive: true });
  const lines = [
    JSON.stringify({
      timestamp: "2026-05-03T21:12:13Z",
      type: "session_meta",
      payload: { id: uuid, cwd, cli_version: "0.143.0", originator: "cli" },
    }),
    JSON.stringify({ timestamp: "2026-05-03T21:12:20Z", type: "event", payload: {} }),
  ];
  writeFileSync(path.join(dir, `rollout-2026-05-03T21-12-13-${uuid}.jsonl`), lines.join("\n") + "\n");
}

beforeAll(() => {
  // realpath the tmpdir: on macOS `os.tmpdir()` is `/var/...` which is a symlink to
  // `/private/var/...`. git reports the canonical form, so a fixture holding the
  // symlinked form would compare against a different string for the same directory —
  // which is precisely the bug `canonical()` exists to absorb in production.
  tmp = realpathSync.native(mkdtempSync(path.join(os.tmpdir(), "t1-sessions-")));

  // A space in the repo path, because that is the case that breaks naive parsing.
  repo = path.join(tmp, "My Take Home");
  mkdirSync(repo, { recursive: true });
  git(repo, ["init", "-q"]);
  git(repo, ["config", "user.email", "t@example.com"]);
  git(repo, ["config", "user.name", "T"]);
  writeFileSync(path.join(repo, "README.md"), "take home\n");
  git(repo, ["add", "-A"]);
  git(repo, ["commit", "-qm", "init"]);

  // Linked worktree under the repo, mirroring Claude Code's .claude/worktrees layout.
  worktree = path.join(repo, ".claude", "worktrees", "feature-x");
  git(repo, ["worktree", "add", "-q", "--detach", worktree]);

  outsider = path.join(tmp, "unrelated-project");
  mkdirSync(outsider, { recursive: true });

  claudeProjects = path.join(tmp, "claude-projects");
  codexSessions = path.join(tmp, "codex-sessions");
  mkdirSync(claudeProjects, { recursive: true });
  mkdirSync(codexSessions, { recursive: true });
});

afterAll(() => {
  rmSync(tmp, { recursive: true, force: true });
});

describe("isUnderAnyRoot", () => {
  test("matches the root itself and anything beneath it", () => {
    expect(isUnderAnyRoot("/a/b", ["/a/b"])).toBe("/a/b");
    expect(isUnderAnyRoot("/a/b/c/d", ["/a/b"])).toBe("/a/b");
  });

  test("does NOT match a sibling with a shared prefix", () => {
    // A bare startsWith would pull an unrelated project's sessions into the artifact.
    expect(isUnderAnyRoot("/a/bc", ["/a/b"])).toBeUndefined();
    expect(isUnderAnyRoot("/a/b-other/x", ["/a/b"])).toBeUndefined();
  });

  test("handles paths containing spaces", () => {
    expect(isUnderAnyRoot("/x/My Take Home/src", ["/x/My Take Home"])).toBe("/x/My Take Home");
    expect(isUnderAnyRoot("/x/My Take Home Extra", ["/x/My Take Home"])).toBeUndefined();
  });

  test("returns the first matching root when several are given", () => {
    expect(isUnderAnyRoot("/a/b/c", ["/z", "/a/b", "/a"])).toBe("/a/b");
  });

  test("matches across a symlink on either side", () => {
    // Found during the build: macOS `/var` is a symlink to `/private/var`, so git and
    // the recorded cwd can name the same directory two different ways. Unresolved, the
    // match silently returns nothing and the artifact comes out empty with no error.
    const link = path.join(tmp, "link-to-repo");
    symlinkSync(repo, link);

    expect(isUnderAnyRoot(path.join(link, "src"), [repo])).toBe(repo);
    expect(isUnderAnyRoot(path.join(repo, "src"), [link])).toBe(link);
  });

  test("falls back to string comparison when a path no longer exists", () => {
    // A session's recorded cwd outlives the directory it ran in — a candidate who
    // deleted their take-home folder should still resolve, not throw.
    const gone = path.join(tmp, "deleted-take-home");
    expect(isUnderAnyRoot(path.join(gone, "src"), [gone])).toBe(gone);
  });
});

describe("resolveProject", () => {
  test("resolves from the repo root, with the space intact", () => {
    const r = resolveProject(repo);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.project.mainRoot).toBe(repo);
    expect(r.project.roots).toContain(worktree);
    expect(r.project.roots.length).toBe(2);
  });

  test("resolves the MAIN root when run from inside a linked worktree", () => {
    // The bug this guards: `git rev-parse --show-toplevel` returns the worktree here,
    // so matching against it drops every session recorded at the repo root.
    const toplevel = execFileSync("git", ["-C", worktree, "rev-parse", "--show-toplevel"], {
      encoding: "utf8",
    }).trim();
    expect(toplevel).toBe(worktree); // proves --show-toplevel is the wrong primitive

    const r = resolveProject(worktree);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.project.mainRoot).toBe(repo); // ...and that we don't use it
    expect(r.project.roots).toContain(worktree);
  });

  test("resolves from a subdirectory", () => {
    const sub = path.join(repo, ".claude");
    const r = resolveProject(sub);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.project.mainRoot).toBe(repo);
  });

  test("returns typed NotAGitRepo instead of throwing", () => {
    const r = resolveProject(outsider);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.error.kind).toBe("NotAGitRepo");
    expect(r.error.cwd).toBe(outsider);
  });
});

describe("findInHead", () => {
  test("skips records 0-1 where cwd is null and finds it at 2", () => {
    writeClaudeSession("-tmp-probe", "probe-1", repo);
    const file = path.join(claudeProjects, "-tmp-probe", "probe-1.jsonl");
    const cwd = findInHead(file, (r) => nonEmptyString((r as { cwd?: unknown }).cwd));
    expect(cwd).toBe(repo);
  });

  test("skips malformed lines rather than throwing", () => {
    const dir = path.join(claudeProjects, "-tmp-broken");
    mkdirSync(dir, { recursive: true });
    const file = path.join(dir, "broken.jsonl");
    writeFileSync(file, `{not json\n${JSON.stringify({ cwd: "/found/it" })}\n`);
    const cwd = findInHead(file, (r) => nonEmptyString((r as { cwd?: unknown }).cwd));
    expect(cwd).toBe("/found/it");
  });

  test("returns undefined when nothing matches within the cap", () => {
    const dir = path.join(claudeProjects, "-tmp-nocwd");
    mkdirSync(dir, { recursive: true });
    const file = path.join(dir, "nocwd.jsonl");
    writeFileSync(file, `${JSON.stringify({ type: "summary", cwd: null })}\n`);
    const cwd = findInHead(file, (r) => nonEmptyString((r as { cwd?: unknown }).cwd));
    expect(cwd).toBeUndefined();
  });

  test("stops reading at maxBytes", () => {
    const dir = path.join(claudeProjects, "-tmp-deep");
    mkdirSync(dir, { recursive: true });
    const file = path.join(dir, "deep.jsonl");
    const filler = JSON.stringify({ type: "noise", pad: "x".repeat(2000) });
    writeFileSync(file, `${Array(50).fill(filler).join("\n")}\n${JSON.stringify({ cwd: "/late" })}\n`);
    expect(findInHead(file, (r) => nonEmptyString((r as { cwd?: unknown }).cwd), 1024)).toBeUndefined();
    expect(findInHead(file, (r) => nonEmptyString((r as { cwd?: unknown }).cwd))).toBe("/late");
  });
});

describe("findClaudeSessions", () => {
  test("uses cwd from inside records, NOT the directory name", () => {
    // The directory name encodes to dashes; the real cwd has a space. Decoding the name
    // would yield `/tmp/…/My-Take-Home`, which matches nothing.
    const encoded = `-${repo.slice(1).split(path.sep).join("-").replace(/ /g, "-")}`;
    writeClaudeSession(encoded, "name-lies", repo);

    const found = findClaudeSessions([repo], claudeProjects);
    const ids = found.map((s) => s.sessionId);
    expect(ids).toContain("name-lies");

    const hit = found.find((s) => s.sessionId === "name-lies");
    expect(hit?.cwd).toBe(repo); // the space survived
    expect(hit?.root).toBe(repo);
  });

  test("finds sessions recorded in a worktree, not just the main root", () => {
    writeClaudeSession("-tmp-wt-dir", "in-worktree", worktree);
    const roots = [repo, worktree];
    const found = findClaudeSessions(roots, claudeProjects);
    expect(found.map((s) => s.sessionId)).toContain("in-worktree");
  });

  test("excludes sessions whose cwd is outside every root", () => {
    writeClaudeSession("-tmp-outsider", "not-ours", outsider);
    const found = findClaudeSessions([repo, worktree], claudeProjects);
    expect(found.map((s) => s.sessionId)).not.toContain("not-ours");
  });

  test("excludes a sibling directory with a shared prefix", () => {
    const sibling = `${repo} Extra`;
    writeClaudeSession("-tmp-sibling", "sibling", sibling);
    const found = findClaudeSessions([repo], claudeProjects);
    expect(found.map((s) => s.sessionId)).not.toContain("sibling");
  });

  test("returns [] for a missing projects dir instead of throwing", () => {
    expect(findClaudeSessions([repo], path.join(tmp, "does-not-exist"))).toEqual([]);
  });
});

describe("findCodexSessions", () => {
  test("reads payload.cwd from record 0 and uses payload.id", () => {
    const uuid = "019df0f8-d90a-7fd0-b092-77fbead69a85";
    writeCodexRollout("2026/05/03", uuid, repo);

    const found = findCodexSessions([repo], codexSessions);
    expect(found.length).toBe(1);
    expect(found[0]?.sessionId).toBe(uuid);
    expect(found[0]?.cwd).toBe(repo);
    expect(found[0]?.tool).toBe("codex");
  });

  test("excludes rollouts from other projects", () => {
    writeCodexRollout("2026/05/04", "019df461-e88a-71e3-b213-3caa697f0a46", outsider);
    const found = findCodexSessions([repo], codexSessions);
    expect(found.map((s) => s.cwd)).not.toContain(outsider);
  });

  test("walks date partitions recursively", () => {
    writeCodexRollout("2026/07/16", "019e188a-a5f7-7bb0-993f-7f4cf601fc49", worktree);
    const found = findCodexSessions([repo, worktree], codexSessions);
    expect(found.map((s) => s.cwd)).toContain(worktree);
  });

  test("returns [] for a missing sessions dir instead of throwing", () => {
    expect(findCodexSessions([repo], path.join(tmp, "no-codex"))).toEqual([]);
  });
});
