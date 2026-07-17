import { createRequire } from "node:module";
import type { ExtractSummary, SessionExtract } from "../extract/index.js";
import type { SessionRef } from "../sessions/types.js";

/**
 * The diagnostic footer: the only observability this product can have.
 *
 * The founder holds no data and there is no telemetry, by design — the candidate carries
 * the artifact. So the footer is it: the CTO holds the one copy, and a single paste says
 * which versions produced the work, how much was read, and what got left out. It doubles
 * as a completeness signal, because "25 read, 0 skipped" and "3 read, 22 skipped" are the
 * same artifact until you can see the difference.
 *
 * Everything here describes *the work*, never the machine rendering it. Versions come off
 * the session records (see `readProvenance`), not the installed binary.
 */

export interface FooterContext {
  /** This plugin's version — `readPluginVersion()` in production, pinned in tests. */
  pluginVersion: string;
  /** When the artifact was generated, ISO-8601. Injected so the footer stays pure. */
  generatedAt: string;
}

/** Why a discovered session contributed nothing to the artifact. */
export type SkipReason =
  /** Healthy bytes on disk but nothing parsed — the file changed under us (see errors.ts). */
  | "unparseable"
  /** Parsed fine; nothing in it was extractable signal. Legitimate, and different. */
  | "no-signal";

export interface SkippedSession {
  session: SessionRef;
  reason: SkipReason;
}

/**
 * Sessions found but absent from the artifact, and why.
 *
 * `renderSessionData` silently drops every session with no events, so without this the
 * artifact would present "the sessions" while quietly meaning "some of the sessions".
 * The two reasons are genuinely different failure classes and `errors.ts` already draws
 * the same line: zero records despite real bytes is drift/a race, whereas zero events
 * from a healthy record set just means nothing in it was signal.
 */
export function skippedSessions(summary: ExtractSummary): SkippedSession[] {
  const skipped: SkippedSession[] = [];
  for (const s of summary.sessions) {
    if (s.events.length > 0) continue;
    skipped.push({ session: s.session, reason: s.recordCount === 0 ? "unparseable" : "no-signal" });
  }
  return skipped;
}

/** Distinct tool versions seen for `tool`, in sort order. Sessions vary; see `toolVersion`. */
export function versionsFor(summary: ExtractSummary, tool: SessionRef["tool"]): string[] {
  const seen = new Set<string>();
  for (const s of summary.sessions) {
    if (s.session.tool === tool && s.toolVersion !== undefined) seen.add(s.toolVersion);
  }
  return [...seen].sort();
}

/** The latest activity across every session — the max of each session's own max. */
export function lastActivityOf(summary: ExtractSummary): string | undefined {
  let latest: string | undefined;
  for (const s of summary.sessions) {
    const a = s.lastActivity;
    if (a !== undefined && (latest === undefined || a > latest)) latest = a;
  }
  return latest;
}

/**
 * Decimal KB/MB (1000-based), not binary.
 *
 * Not a style preference: every reference figure this project has published is decimal —
 * `CLAUDE.md` and `HANDOFF.md` both cite the real AI-LMS project as "20.7 MB raw". The
 * same bytes formatted 1024-based read as "19.77 MB", and a CTO or a future session
 * comparing the two would reasonably conclude the footer disagreed with the docs. Same
 * number, same units, one story.
 */
function formatBytes(n: number): string {
  if (n < 1000) return `${n} B`;
  if (n < 1_000_000) return `${(n / 1000).toFixed(1)} KB`;
  return `${(n / 1_000_000).toFixed(1)} MB`;
}

/** `claude-code 2.1.203, 2.1.209` — or nothing at all when that tool wasn't used. */
function toolSummary(summary: ExtractSummary, tool: SessionRef["tool"]): string | undefined {
  const used = summary.sessions.some((s) => s.session.tool === tool);
  if (!used) return undefined;
  const versions = versionsFor(summary, tool);
  // Measured: 4 of 149 real Claude Code sessions carry no `version` field. Say so rather
  // than print a bare tool name that reads like a version was found.
  return versions.length === 0 ? `${tool} (version not recorded)` : `${tool} ${versions.join(", ")}`;
}

function skipSummary(skipped: SkippedSession[]): string {
  if (skipped.length === 0) return "0 skipped";
  const unparseable = skipped.filter((s) => s.reason === "unparseable").length;
  const noSignal = skipped.length - unparseable;
  const parts: string[] = [];
  if (unparseable > 0) parts.push(`${unparseable} unparseable`);
  if (noSignal > 0) parts.push(`${noSignal} with no extractable signal`);
  return `${skipped.length} skipped (${parts.join(", ")})`;
}

/**
 * The footer, as markdown. Subordinate to the summary by construction: a rule, then
 * small italic lines — it is a provenance stamp, not a section competing to be read.
 */
export function renderFooter(summary: ExtractSummary, ctx: FooterContext): string {
  const skipped = skippedSessions(summary);
  const read = summary.sessions.length - skipped.length;

  const tools = [toolSummary(summary, "claude-code"), toolSummary(summary, "codex")].filter(
    (t): t is string => t !== undefined,
  );

  // `summary.ratio`, not a re-derivation: extraction already computed exactly this
  // (extract/index.ts) and the CLI reports that field. Two copies of one formula drift.
  const ratio = summary.ratio * 100;
  const activity = lastActivityOf(summary);

  const lines = [
    `*Generated by takehome-sessions ${ctx.pluginVersion} on ${ctx.generatedAt}.*`,
    `*Sessions: ${read} read, ${skipSummary(skipped)}.${tools.length > 0 ? ` Produced by ${tools.join("; ")}.` : ""}*`,
    `*Extract: ${formatBytes(summary.totalExtractBytes)} from ${formatBytes(summary.totalRawBytes)} raw (${ratio.toFixed(1)}%). ` +
      `Last session activity: ${activity ?? "not recorded"}.*`,
  ];

  return `---\n\n${lines.join("\n")}\n`;
}

/**
 * This plugin's version, from its own package.json.
 *
 * `createRequire` rather than a JSON import: import attributes are still awkward across
 * the Node versions candidates actually have, and this ships as ESM for plain Node via
 * `npx`. `rootDir: src` / `outDir: dist` means `../../package.json` resolves the same
 * from `src/artifact/` under bun and `dist/artifact/` under node.
 *
 * Impure on purpose, and separate from `renderFooter`, so the renderer stays a pure
 * function of its inputs.
 */
export function readPluginVersion(): string {
  try {
    const require = createRequire(import.meta.url);
    const pkg = require("../../package.json") as { version?: unknown };
    return typeof pkg.version === "string" ? pkg.version : "unknown";
  } catch {
    return "unknown";
  }
}

/**
 * The live footer context: this plugin's version, stamped now.
 *
 * The two impure reads (`package.json`, the clock) are gathered here so every caller gets
 * them the same way, and so `renderFooter` itself stays a pure function tests can pin.
 */
export function footerContext(): FooterContext {
  return { pluginVersion: readPluginVersion(), generatedAt: new Date().toISOString() };
}
