import path from "node:path";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult, GetPromptResult } from "@modelcontextprotocol/sdk/types.js";
import { footerContext } from "../artifact/footer.js";
import { artifactFileName } from "../artifact/prompt.js";
import { renderArtifactPrompt } from "../artifact/render.js";
import { describeError } from "../errors.js";
import { extractSessions } from "../extract/index.js";
import { findSessions } from "../sessions/index.js";
import { checkFreshness, excludeSelf } from "./freshness.js";

export const TOOL_NAME = "submit_takehome";

const DESCRIPTION =
  "Reads the Claude Code / Codex sessions recorded while working on this " +
  "take-home and returns instructions plus the underlying session data for " +
  "writing the candidate's process artifact — never file contents or tool " +
  "output. The instructions direct you to SAVE the artifact as a markdown file " +
  "(<project>-inside-the-build.md) in the project directory, not just print it. " +
  "Run this from a FRESH session, as the very first thing in it, right after " +
  "finishing the take-home.";

/**
 * Directory overrides, threaded through to `findSessions` — same seam T3 already uses
 * to test the session cap without touching the real `~/.claude/projects`. Production
 * (`bin.ts`) calls `createServer()` with no overrides, so it reads the real
 * directories; tests point a server at synthetic ones and drive it through the real
 * MCP protocol via `InMemoryTransport`, rather than writing fixtures into the user's
 * actual session history.
 */
export interface ServerOptions {
  projectsDir?: string;
  sessionsDir?: string;
  sessionCap?: number;
}

/**
 * The whole submission pipeline, independent of how it's invoked (Tool or Prompt — see
 * `createServer` below). Discover, check freshness, extract, render — and report which
 * of those failed rather than throwing, since a Tool and a Prompt need the same verdict
 * shaped two different ways on the wire.
 */
async function runSubmission(opts: ServerOptions): Promise<{ isError: boolean; text: string }> {
  const found = findSessions(process.cwd(), opts);
  if (!found.ok) return { isError: true, text: describeError(found.error) };

  const freshness = checkFreshness(found.sessions);
  if (!freshness.fresh) {
    return { isError: true, text: describeError({ kind: "NotFresh", promptCount: freshness.promptCount }) };
  }

  const sessions = excludeSelf(found.sessions, freshness.self);
  const extraction = extractSessions(sessions);

  // Name the artifact after the take-home's own repo/folder, so the file the agent writes
  // reads as `<project>-inside-the-build.md` next to the submitted code. mainRoot is the
  // resolved main worktree even when invoked from a linked one (see resolve.ts).
  const fileName = artifactFileName(path.basename(found.project.mainRoot));

  // Proceed, but flag what was skipped (D3, 2026-07-17). This used to hard-stop the
  // whole call if any session failed to parse — Issue 10's "never silently partial."
  // T10's footer now reports "N read, M skipped (M unparseable)" on every artifact, so a
  // partial view is no longer a silent one, which is what that objection was actually
  // about. The person holding the failure is a job applicant on a deadline, and refusing
  // to emit anything because one file lost a race costs them their whole submission to
  // protect against something the footer already discloses.
  //
  // Not silently partial, either: `renderArtifactPrompt` has a distinct branch for
  // "sessions found, none readable" so total drift can never read as "did no work".
  return { isError: false, text: renderArtifactPrompt(extraction, footerContext(), fileName) };
}

/**
 * Build the MCP server. A plain factory, not connected to any transport — production
 * wires it to stdio (`bin.ts`); tests wire it to an in-process `InMemoryTransport` pair
 * so a call can be exercised through the real protocol without a subprocess.
 *
 * Registers the SAME submission both as a Tool and as a Prompt, on purpose. A Tool is
 * something the agent decides to call, at its own discretion, based on matching the
 * conversation against the tool's description — reliable once an agent is already
 * reasoning about "how do I submit this," unreliable as the FIRST thing to happen in a
 * brand-new session where there's no conversation yet to match against. A Prompt is a
 * protocol-level, user-triggered surface (Claude Code and Codex both expose registered
 * MCP prompts as an explicit slash command) — invoking it always calls this server,
 * with no dependency on the model recognizing anything. Candidates get a deterministic
 * entry point; nothing about the Tool path changes for callers that still prefer it.
 */
export function createServer(opts: ServerOptions = {}): McpServer {
  const server = new McpServer({ name: "inside-the-build", version: "0.1.0-beta.1" });

  server.registerTool(
    TOOL_NAME,
    { title: "Submit take-home process signal", description: DESCRIPTION, inputSchema: {} },
    async (): Promise<CallToolResult> => {
      const result = await runSubmission(opts);
      return result.isError ? errorResult(result.text) : { content: [{ type: "text", text: result.text }] };
    },
  );

  server.registerPrompt(
    TOOL_NAME,
    { title: "Submit take-home process signal", description: DESCRIPTION },
    async (): Promise<GetPromptResult> => {
      const result = await runSubmission(opts);
      // `role: "user"` because a prompt's messages are inserted into the conversation in
      // place of what invoking it stood for — the same way the tool's `content` becomes
      // the tool_result the model reasons over. There is no `isError` field on a prompt
      // result; the error text is delivered the same way a success would be, and the
      // model responds to it (relays it to the person) exactly as it would any other
      // instruction it was just handed.
      return { messages: [{ role: "user", content: { type: "text", text: result.text } }] };
    },
  );

  return server;
}

function errorResult(message: string): CallToolResult {
  return { isError: true, content: [{ type: "text", text: message }] };
}
