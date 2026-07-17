# Handoff: T8 → T11

**State:** T1–T7 and T11 are done. 93 tests, 0 failures, typecheck clean. Work is
committed (`t1`, `t3`, `t4`, `T5`, `t6`), 28 files tracked.

**Remaining:** two review criticals below (timeline, footer-honesty) plus one
informational landmine (subagent guard), T8's eval layer (needs a judge model + API
key), and one message to the design partner. Self-id and the freshness-record-count bug
were both found live (not by review) and are fixed — see "Fixed after this pass" below.

**`/review` of `git diff 79a37d2..HEAD` ran (2026-07-17)** — 4 specialists + Codex
cross-model, every finding verified by execution not inspection. See "## Review findings"
below. One critical FIXED this pass (worktree trust-root escape); four criticals left open
by explicit choice.

**T8 unit layer / T9 / T10 are done** (2026-07-17). Each one overturned something this
file previously asserted, all from 3-session samples or reasoning about a surface instead
of measuring it — the same trap the rule below names. Read those sections before trusting
any remaining unmeasured claim here:
- **T8** — `verbatim-equals` is unimplementable (max event is 49,323 chars); ids get cited
  as prefixes; the format can't self-delimit quotes.
- **T9** — the platform binary was never missing; the real cause was a CLI/model mismatch.
- **T10** — Claude Code's last record *does* carry a timestamp 67.8% of the time, not never.

**T11 is already done** — see below before you plan work for it.

---

## Review findings (`/review`, 2026-07-17)

4 specialists (testing, maintainability, security, performance) + a Codex cross-model
pass, on `git diff 79a37d2..HEAD` (4,125 insertions / 31 files — the whole T3→T10 build,
never independently reviewed until now). Every finding was verified by *running* it. 163
tests green after this pass, up from 158.

### Fixed this pass

- **CRITICAL — worktree trust-root escape** (`src/sessions/resolve.ts`). `git worktree
  list --porcelain` prints paths verbatim; parsing it line-by-line let a directory named
  `proj\nworktree /victim` inject a second root, and let git's own `prunable` flag be
  ignored. Verified end-to-end: swept **25 sessions from an unrelated project**, bypassing
  both the home-dir guard (checked only `roots[0]`) and the 100-session cap. Fixed with
  `-z` + NUL parsing, dropping `prunable` records, and widening the guard to every root.
  Two regression tests in `test/safety.test.ts`.
- **CRITICAL — citation verifier failed open on a blank session id** (`citations.ts`). A
  receipt `(claude-code, )` verified clean because `"x".startsWith("")` is true. This was
  T8 code from earlier the same day; three specialists found it independently. Gated + 3
  tests.
- **7 stale comments / a duplicated ratio formula** auto-fixed across `errors.ts`,
  `types.ts`, `freshness.ts`, `render.ts`, `codex.ts`, `prompt.ts`, `footer.ts`.

### Fixed after this pass — hit live, not found by review

Both bugs below were caught by the live end-to-end test this review pass left as
"remaining work": a candidate's very first invocation, in a genuinely fresh session, was
false-rejected as stale. Turned out to be two distinct bugs stacked on each other.

- **CRITICAL — self-identification falls through** (`freshness.ts`, was line 39). When
  `CLAUDE_CODE_SESSION_ID` is set but names a session not yet in the discovered set (the
  transcript hasn't been flushed to disk yet — the real, observed cause, not
  hypothetical), the old code fell through to the mtime fallback, which picked a *real
  work session* as "self" and `excludeSelf` would have dropped it from the artifact. Fix:
  present-but-unmatched no longer triggers the fallback — treated as unidentified, which
  was already the established safe default (fresh by default when self can't be
  determined). The existing test passed for the wrong reason (fixture was
  `/nonexistent`, so `statSync` threw before the fallback logic mattered) — didn't catch
  this.
- **CRITICAL — freshness measured raw JSONL records, not genuine prior work**
  (`freshness.ts`). Even after the fix above correctly identified "self," a genuinely
  fresh session (`submit my takehome` as the literal first message) still false-rejected:
  measured live, Claude Code had already written 22 non-conversational bookkeeping
  records (`mode`, `permission-mode`, `file-history-snapshot`, `last-prompt`, `ai-title`,
  `attachment`) before the tool even ran — none of it prior work, all of it counted
  against a limit of 10. Fix: `checkFreshness` now counts extracted `kind: "prompt"`
  events (the same genuine-human-input signal `extractClaudeSession`'s
  `isGenuineUserRecord` already uses for the artifact itself), not raw record count.
  Measured across real sessions on this machine: the same fresh-but-interrupted session
  scored 2 prompts; every genuinely stale session sampled scored 5+. New limit
  (`FRESHNESS_PROMPT_LIMIT`) is 3. Verified end-to-end against the actual failing
  session file, and against 6 other real sessions spanning both cases.

### Open — verified real, left for a decision

1. **CRITICAL — the Timeline section is unsupported by its data** (`render.ts` /
   `index.ts`). The prompt demands "a chronological walkthrough, in the order it
   happened." `formatEvent` renders **no timestamp** (every event carries one, T4
   extracted them for this), and sessions are ordered all-claude-then-all-codex by random
   UUID filename. The writing agent will confabulate an order in a hiring document. Fix:
   render timestamps and/or sort by first-activity.
2. **CRITICAL — partial corruption reports as a healthy read** (`jsonl.ts` /
   `footer.ts`). `readAllRecords` silently drops unparseable lines; a session keeps its
   surviving events and the footer prints `1 read, 0 skipped` while a prompt vanished.
   T10's whole premise is that the footer is the completeness signal. Fix: count dropped
   lines and disclose them. Touches the tolerant-parse contract the TOCTOU design leans on.
3. **INFORMATIONAL but a landmine — subagent transcripts** (`claude.ts:29`).
   `findClaudeSessions` is non-recursive, so the 103 subagent transcripts under
   `~/.claude/projects` (`<project>/<id>/subagents/agent-*.jsonl`) are skipped. That is
   currently *correct*: they carry the project `cwd` (so they'd match) and 22 `type:user`
   records with `origin` **absent**, and `isGenuineUserRecord` returns `true` when origin
   is absent — so a recursive walk would render orchestrator instructions as `[N]
   candidate: "..."`, attributing to the candidate words they never typed. It is right by
   accident. The doc comment actively invites the "fix" by warning about missed dirs. Add
   an explicit guard (skip `subagents/`, or require `origin.kind === "human"` for the
   deep files) + a comment, so nobody makes the walk recursive and breaks it.

### Suppressed (already-owned decisions, not new findings)

Codex raised candidate tamper (delete/edit own transcripts) and prompt injection as P0s.
Both are recorded, accepted decisions — see "Accepted deliberately" below. Not re-opened.

---

## The one rule that matters

**Verify against real data before you assert anything.** Every wrong claim in this build
came from reasoning about a surface instead of checking it; every finding backed by a
measurement held up. The machine has **145 real Claude Code sessions and 66 real Codex
rollouts** — use them.

Concretely, this build produced five wrong claims, all from assuming: "capture can't be
retroactive", "Codex isn't on PATH", "MCP can't read sessions", "the git root sweeps in
employer secrets", "extraction drops the secret surface". It also produced a wrong
*design* (T7's format-drift detector) that only fell over when the test was actually run.
Assume the same trap is waiting in T8/T10.

---

## What exists

```
src/
  cli.ts               debug entry — flags: --json --extract --prompt
  errors.ts            describeError() = single source of candidate-facing text
  sessions/
    jsonl.ts           parseLine, findInHead (bounded), readAllRecords (full), nonEmptyString
    resolve.ts         resolveProject, isUnderAnyRoot, canonical
    claude.ts          findClaudeSessions
    codex.ts           findCodexSessions
    index.ts           findSessions() ← public surface, DEFAULT_SESSION_CAP = 100
    types.ts           SessionRef, Project, ProjectError
  extract/
    claude.ts          extractClaudeSession → { events, recordCount }
    codex.ts           extractCodexSession  → { events, recordCount }
    index.ts           extractSession, extractSessions → ExtractSummary
    types.ts           ExtractEvent, ExtractionOutcome, SessionExtract, ExtractSummary
  artifact/
    prompt.ts          ARTIFACT_INSTRUCTIONS, NO_SESSIONS_INSTRUCTIONS   ← T11 lives here
    render.ts          formatEvent, formatSession, renderSessionData, renderArtifactPrompt
  mcp/
    freshness.ts       identifySelfSession, checkFreshness, excludeSelf, FRESHNESS_RECORD_LIMIT = 10
    server.ts          createServer(opts), TOOL_NAME = "submit_takehome"
    bin.ts             stdio entry (dist/mcp/bin.js)
test/
  fixtures.ts          makeTmpDir, initGitRepo, addWorktree, writeJsonlFile,
                       writeClaudeSession, writeCodexRollout
  sessions.test.ts 23 · extract.test.ts 27 · artifact.test.ts 13
  mcp.test.ts      12 · errors.test.ts  11 · safety.test.ts    7
```

**Commands:** `bun test` · `bunx tsc --noEmit` · `bunx tsc` (build) ·
`node dist/cli.js "<path>" --prompt` · `bun run src/cli.ts "<path>" --extract`

**Toolchain rule:** bun for dev/tests; `tsc` builds ESM for **plain Node** (candidates run
`npx`). `tsconfig.json` pins `types: ["node"]` so a bun-only API is a compile error, not a
runtime surprise on someone else's machine. Never let bun leak into `src/`.

**Real-data target:** `/Users/goldenhuang/Desktop/AI LMS` → 25 sessions (12 claude-code
across 3 project dirs, 13 codex across 3 date dirs), 20.7 MB raw, 5.76% extract ratio.
Use it to check every change end to end.

---

## Verified facts (do not re-derive; do not contradict without re-measuring)

| Fact | Evidence |
|---|---|
| Project dir names are **not reversible** to paths | `-Users-goldenhuang-Desktop-AI-LMS` → `/Users/goldenhuang/Desktop/AI LMS`. Encoder collapses `/`, space, `-` all into `-`. Never decode dir names — read `cwd` from inside records. |
| `cwd` is **null on line 1** of every Claude Code session | 30/30 sampled; lands at record index 2–5. |
| Codex is **inverted**: `payload.cwd` IS on record 0 | Verified on real rollouts. |
| One project spans **3 dirs / 12 sessions** | Worktrees live at `<repo>/.claude/worktrees/`. |
| `git rev-parse --show-toplevel` is the **wrong primitive** | From inside a worktree it returns the *worktree*. Use `git worktree list --porcelain`; entry[0] is the main root even when run from inside a linked worktree. |
| Paths contain spaces — **never whitespace-split** | `awk '{print $2}'` truncated `/…/AI LMS` to `/…/AI`. Use `slice(9)` / `sed 's/^worktree //'`. |
| macOS `/var` → `/private/var` symlink breaks path matching | `canonical()` in `resolve.ts` resolves the longest *existing* prefix and re-attaches the rest (`realpathSync` throws on the whole path if the leaf is missing). |
| `origin.kind` — **not `isMeta`** — marks injected content | Claude Code auto-injects subagent reports as plain-**string** `type:user` content. Corpus: `origin.kind` = `human` (71), `task-notification` (13), absent (2,839). Rule is **allowlist**: when `origin` present, only `kind === "human"` passes. |
| Assistant text is **43% of the signal** | 107 KB vs 136 KB of prompts across 12 real sessions. Dropping it makes corrections unjudgeable. |
| 12-session extract = **241 KB ≈ 62k tokens ≈ 31%** of a 200k window | Mitigated by the fresh-session requirement, not by truncation. |
| `CLAUDE_CODE_SESSION_ID` env var **exists** and matches the transcript filename | Verified live in a real Claude Code shell + confirmed the file exists via `find`. |
| Codex has **no equivalent env var** | Open upstream request (`openai/codex#8923`). Fallback = most-recently-modified session, which is also the community workaround. |
| Discovery and extraction **share `parseLine`** | So `recordCount === 0` is unreachable for a discovered session **except** via a TOCTOU race (file changes between the two passes). See T7's note in `errors.ts`. |
| **zsh does not word-split** unquoted vars in `for f in $VAR` | Loop runs once on the whole blob; per-file commands silently return 0. Use `find … | while read -r f`. Cost two wrong measurements — and I still repeated it while writing this handoff. |

---

## T11 — already done (do not rebuild)

Specced as *"Reframe the artifact prompt: describe what happened citing prompts, never
rate or judge the person."* It was built during T6.

- Lives in `src/artifact/prompt.ts` → the `## What this document is NOT` section
  ("Do not evaluate, score, rate, or judge…", bans "strong"/"weak"/"impressive"/"concerning").
- Tested in `test/artifact.test.ts` → `"carries the T11 reframe: no evaluative language,
  describe don't judge"`.

Verify with `grep -c "not evaluate, score, rate, or judge" src/artifact/prompt.ts` (→ 1).
If you want it *stronger*, that's new scope — say so rather than filing it as T11.

---

## T8 — citation verification (P2) — **unit layer DONE** (2026-07-17), eval pending

`src/artifact/citations.ts` + `test/citations.test.ts` (39 tests). Measured on the real
AI-LMS project, not just fixtures:

| control | result |
|---|---|
| fabricated text appended to a real quote, clean events | caught 547/547 |
| fabricated text appended, hazard events (line ends in `"`) | caught 127/127 |
| a real one-line excerpt (what receipts actually contain) | verifies 526/526, 0 false failures |
| citations recovered per session | 25/25 |

**Three things the spec below got wrong, all found by running it against real data.**

1. **`verbatim-equals` is unimplementable** (D2, decided 2026-07-17 → **substring**).
   Real event text is p50 282 / p90 3,149 / max **49,323** chars; 23.7% exceed 1,000.
   Nobody writes a receipt pasting a 49k-char event, so equality would fail ~69% of honest
   citations. The prompt's own Grounding rule already says "copied verbatim *from* the
   session data" — substring. `prompt.ts`'s Receipts wording said the opposite ("the exact
   text of that event, word for word") and now asks for a supporting excerpt instead.
2. **Session ids may be cited as a prefix.** The prompt's example is `(claude-code,
   3c195e51)` — 8 chars — while the session header renders the full uuid. Both follow the
   instructions, so `resolveSession` accepts an unambiguous prefix and reports ambiguity
   rather than guessing.
3. **The rendered format cannot self-delimit a quote.** 45.3% of real events contain a `"`;
   18.8% contain a line *ending* in `"`. First-close-at-end-of-line truncated those quotes
   and waved through **126 of 127** fabrications, silently — and a `#` heading in the
   leftover text aborted the section scan, dropping **10 of 25** citations. Fixed by
   splitting entries on the citation-open landmark and closing each quote at its last `"`.

**Still open, carried forward:** cherry-picking (a verbatim fragment lifted out of context
passes every deterministic check — that is what the eval exists for), and the eval itself.

### The eval — NOT built

`evals/citation-support.ts`. Needs a judge model + API key; not wired up, so per the spec's
own instruction it is **pending, not faked**. Known limitation to carry: it runs *your*
model on *your* fixtures, so it certifies nothing about a candidate's laptop.

---

## T8 — original spec (kept for context)

**Goal:** prove a receipt's citation points at a real event, and that the quote actually
supports the claim.

**The format T8 must parse** (settled in T6, and the index exists *specifically* to make
this exact rather than fuzzy):

```
- **[5]** (claude-code, 3c195e51): "the exact text of that event, word for word"
```

`[5]` is a **1-based, per-session, contiguous** index — **not** `ExtractEvent.seq`, which
is raw file position and has gaps. `formatEvent(event, i + 1)` in `render.ts` produces it;
resolve a citation by taking `summary.sessions[…].events[N - 1]`.

**Two layers, and they catch different things:**

1. **Unit (deterministic, cheap — do this first).** `test/citations.test.ts`. Parse the
   Receipts section; for each citation assert (a) the `(tool, sessionId)` exists in the
   extract, (b) event `[N]` exists in that session, (c) the quoted text **verbatim-equals**
   that event's `text`. A citation resolving to a real-but-*unrelated* event passes this —
   that's the gap layer 2 exists for.
2. **Eval (judge model).** `evals/citation-support.ts`. Ask: *does the quoted prompt
   actually support the claim made about it?* Build fixtures from the 211 real sessions
   (sanitize first). A deliberately mismatched citation must fail.

**Known limitation — carry it forward, don't quietly ignore it.** The founder chose (CEO
review, cross-model tension 2) to have the *candidate's own agent* write all four layers,
accepting model variance. So this eval runs *your* model on *your* fixtures — the outside
voice's objection stands: it certifies nothing about what runs on a candidate's laptop.
Ship it anyway (it catches real regressions in the prompt), but don't oversell it.

**Watch out:** the eval needs an API key and a judge model. If that's not wired up, do the
unit layer, ship it, and say the eval is pending — don't fake it.

---

## T9 — reinstall Codex — **DONE** (2026-07-17)

```
npm i -g @openai/codex@latest     # 0.143.0 → 0.144.5
```

Verified end-to-end: `codex exec "Reply with exactly: CODEX_ROUNDTRIP_OK"` returns
`CODEX_ROUNDTRIP_OK`. Cross-model outside voice works again.

**The recorded diagnosis was wrong — correcting it here, because it is the same
assume-instead-of-check trap this file warns about.**

Claimed: the platform binary is missing, `ENOENT …
codex-darwin-arm64/vendor/aarch64-apple-darwin/`**`codex/codex`**.

Actual: the binary was present the whole time (since Jul 8) at
`…/vendor/aarch64-apple-darwin/`**`bin/codex`** — 258 MB, `arm64`, matching this host,
exits 0 when invoked directly. The ENOENT came from probing a path that never existed
(`codex/codex` instead of `bin/codex`). Nothing was missing; reinstalling would have
"fixed" it for the wrong reason and taught us the wrong lesson.

The real failure was a **CLI/model version mismatch**. `~/.codex/config.toml` pins
`model = "gpt-5.6-sol"`; CLI 0.143.0 is too old to accept it, so every `exec` died at
runtime:

```
400 invalid_request_error — "The 'gpt-5.6-sol' model requires a newer version of Codex."
```

**Live gstack bug (still unfixed, worth filing).** Every preflight gate reports green
while 100% of calls fail:

| Gate | Checks | Verdict on the broken state |
|---|---|---|
| `/codex` Step 0.4 | `command -v codex` | `FOUND` ✅ |
| `_gstack_codex_auth_probe` | `auth.json` exists | `AUTH_OK` ✅ |
| `_gstack_codex_version_check` | version in hardcoded bad-list (`0.120.0/1/2`) | silent ✅ |

No gate ever executes Codex, so a 400 at runtime is invisible to preflight — which is
exactly how "reports ready when broken" happened. The bad-list is also static: it cannot
know a *newer* model needs a *newer* CLI. A real readiness check has to do a round-trip,
or at minimum reconcile `config.toml`'s `model` against the installed CLI.

---

## T10 — diagnostic footer — **DONE** (2026-07-17), one decision left

`src/artifact/footer.ts` + `src/extract/provenance.ts`, 23 tests. Renders on the real
AI-LMS project, and its numbers agree with this file's own figures:

```
*Generated by takehome-sessions 0.1.0 on 2026-07-17T03:30:51Z.*
*Sessions: 25 read, 0 skipped. Produced by claude-code 2.1.209; codex 0.144.2.*
*Extract: 1.2 MB from 20.7 MB raw (5.8%). Last session activity: 2026-07-16T17:30:28Z.*
```

**The trap below was measured from a 3-session sample and is wrong.** Re-measured across
every real session on this machine:

| | handoff's 3/3 sample | measured (149 CC / 68 Codex) |
|---|---|---|
| Claude Code last record has `timestamp` | **NO** | **YES, 101/149 (67.8%)** |
| Codex last record has `timestamp` | YES | YES, 68/68 (100%) |

So `tail -1` doesn't cleanly fail for Claude Code — it works ~2/3 of the time and returns
nothing for the rest, which is worse, because it passes a casual test. The 3-session
sample drew three of the 32%.

**Chosen: max-timestamp over all records, via `readAllRecords`** — which both extractors
already call, so it costs no I/O and needs no tail-reader. Exact, robust to out-of-order
records, and it degrades to `undefined` for the 1/149 sessions with no timestamp anywhere
(the footer prints "not recorded" rather than inventing one). A backward scan would also
have worked (max depth 10, median 1) but needed new code in `jsonl.ts`; mtime was rejected
as inexact (94% within a day).

Other measured facts now baked in: `version` present in 145/149 CC (97.3%) and 68/68 Codex
— so a used tool with no version prints "(version not recorded)". Versions vary per
session (11 distinct CC, 12 distinct Codex on this machine), confirming the "stamp what
produced the data" rule; AI-LMS shows `codex 0.144.2` while `0.144.5` is installed.
Bytes are **decimal** (1000-based) on purpose: this file and `CLAUDE.md` both cite 20.7 MB,
and 1024-based formatting renders the same bytes as 19.77 MB, which reads as a disagreement.

**Delivery:** nothing can append the footer after the fact — the candidate's agent writes
the artifact. So `prompt.ts`'s `footerInstructions()` hands over the exact block and
requires it verbatim, placed *before* the ~20k lines of session data (a requirement after
them is a requirement that gets skipped).

**T7 softened — decided (D3, 2026-07-17): proceed but flag.** `server.ts` no longer
hard-stops when a session is unparseable; `cli.ts --prompt` follows it, since that view
promises to mirror the real contract. The footer reports `N read, M skipped (M
unparseable)` on every artifact, so "never silently partial" is satisfied — partial is no
longer silent, which is what that objection was about. The person holding the failure is a
job applicant on a deadline, and one file losing a TOCTOU race no longer costs them their
whole submission. Covered by a real-protocol test in `test/mcp.test.ts`.

**A trap that softening created, and how it's handled.** Removing the stop alone would
have made total drift *worse*: with every session unparseable, `renderArtifactPrompt` fell
into `NO_SESSIONS_INSTRUCTIONS`, which says "no sessions were found" and tells the
candidate to check they're in the right directory — turning format drift into "this
candidate did no prior work". `renderArtifactPrompt` now has a third branch
(`nothingToDescribeInstructions`) that names the real reason, and keeps *unparseable*
("a fault in this tool — NOT evidence the candidate did no work") apart from *no-signal*
("parsed cleanly, nothing to describe"), because claiming a clean file couldn't be read is
just a quieter false claim.

---

## T10 — original spec (kept for context)

**Why:** the founder holds no data, so zero telemetry. The footer is the *only*
observability compatible with that — the CTO holds it, and one paste tells you version,
coverage, and what got dropped. It doubles as a completeness signal ("12 found, 0 skipped"
reads very differently from "3 found, 9 unreadable").

**Fields:** plugin version · `claude-code@<ver>` / `codex@<ver>` · sessions found ·
sessions skipped + reason · extract size · generation timestamp · last-session-activity
timestamp. Place it in `src/artifact/footer.ts`, visually subordinate to the summary.

**Verified for you — versions are already in the data, no shelling out:**
- Claude Code: `version` on records → e.g. `2.1.209`
- Codex: `payload.cli_version` on record 0 → e.g. `0.133.0-alpha.1`

Note that Codex rollout reported `0.133.0-alpha.1` while the installed package is
`0.143.0` — **versions vary per session**. Stamp what *produced the data*, not what's
installed now. That's the whole point of the field.

**The trap (measured, and it's the same inverted asymmetry as everywhere else):**

| | last record has `timestamp`? | last record shape |
|---|---|---|
| Claude Code | **NO** (3/3 sampled) | `{mode, sessionId, type}` or `{lastPrompt, leafUuid, sessionId, type}` |
| Codex | **YES** (3/3 sampled) | carries `.timestamp` |

So `tail -1 | .timestamp` works for Codex and returns nothing for Claude Code. A backward
scan of the final ~20 lines found a real timestamp in 3/3 Claude Code sessions — that's a
viable approach, but **it is not currently implemented and `jsonl.ts` has no tail-reader**
(only `findInHead`, bounded from the top, and `readAllRecords`, whole-file). Options:
add a bounded tail-scan to `jsonl.ts`, reuse `readAllRecords` (already called during
extraction — cheapest, since `SessionExtract` could just carry the last seen timestamp),
or fall back to file mtime. **Measure before choosing.**

**Design connection — T10 likely softens T7.** `server.ts` currently *hard-stops* the
whole call if any session is unparseable ("never silently partial"). The comment there
says so explicitly: once the footer exists to carry transparency, the better behavior is
probably "proceed, but flag what was skipped and why" (the outside voice argued fail-loud
is wrong when the person holding the error is a job applicant on a deadline). Revisit that
branch when you build this.

---

## Open risks and unresolved decisions (do not silently resolve these)

**Accepted deliberately — don't relitigate without new information:**
- **Prompt injection** — the extract is candidate-authored text a CTO will likely paste
  into their own AI. Accepted as a conscious risk; 1 critical gap, unlogged and silent.
- **Secret redaction** — declined three times. Note the reasoning was partly corrected:
  secrets live in **prompts** (which are kept), not only tool output. Population is
  candidate's-own-keys, not employer's.
- **No CI fixture tests** for format drift — declined.
- **Model variance / paid-tier proxy** — accepted; Claude Code and Codex both require paid
  plans, so the floor is already paying (founder's call, and correct).

**Genuinely open — will bite:**
- **Zip / no-git-root take-home** — raised twice, never decided. `NotAGitRepo` aborts with
  a clear message; there's **no cwd fallback**. If the design partner's take-home ships as
  a zip, the pilot yields nothing. One message to them settles it.
- **Codex agent-history digest sessions** — 14 of 66 real rollouts are *entirely*
  auto-generated "The following is the Codex agent history…" text, not human typing.
  All-or-nothing per session (0 mixed), so it's a session-type distinction. No reliable
  structural marker found (`turn_context.multi_agent_version` did **not** discriminate).
  This is a T1/T3-layer question: should they be excluded from "belongs to this take-home"
  before reaching extraction?
- **True schema-wide format drift** is undetectable — it would break `cwd` detection for
  every session at once, surfacing as "zero sessions found", indistinguishable from a
  candidate with no prior work. Documented in `errors.ts`; deliberately not papered over.
- **Which agent the buyer's candidates actually use** — unanswered. If they're on Cursor,
  the artifact is blank for them and absence reads as a negative signal.
- **Pilot success criterion / kill condition** — none stated. The `≥3-of-8` gate was
  overridden for the design partner and nothing replaced it.
