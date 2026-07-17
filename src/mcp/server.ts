import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { footerContext } from "../artifact/footer.js";
import { renderArtifactPrompt } from "../artifact/render.js";
import { describeError } from "../errors.js";
import { extractSessions } from "../extract/index.js";
import { findSessions } from "../sessions/index.js";
import { checkFreshness, excludeSelf } from "./freshness.js";

export const TOOL_NAME = "submit_takehome";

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
 * Build the MCP server. A plain factory, not connected to any transport — production
 * wires it to stdio (`bin.ts`); tests wire it to an in-process `InMemoryTransport` pair
 * so a tool call can be exercised through the real protocol without a subprocess.
 */
export function createServer(opts: ServerOptions = {}): McpServer {
  const server = new McpServer({ name: "takehome-submit", version: "0.1.0" });

  server.registerTool(
    TOOL_NAME,
    {
      title: "Submit take-home process signal",
      description:
        "Reads the Claude Code / Codex sessions recorded while working on this " +
        "take-home and returns instructions plus the underlying session data for " +
        "writing the candidate's process artifact — never file contents or tool " +
        "output. Run this from a FRESH session, as the very first thing in it, right " +
        "after finishing the take-home.",
      inputSchema: {},
    },
    async (): Promise<CallToolResult> => {
      const found = findSessions(process.cwd(), opts);
      if (!found.ok) {
        return errorResult(describeError(found.error));
      }

      const freshness = checkFreshness(found.sessions);
      if (!freshness.fresh) {
        return errorResult(describeError({ kind: "NotFresh", recordCount: freshness.recordCount }));
      }

      const sessions = excludeSelf(found.sessions, freshness.self);
      const extraction = extractSessions(sessions);

      // Proceed, but flag what was skipped (D3, 2026-07-17). This used to hard-stop the
      // whole call if any session failed to parse — Issue 10's "never silently partial."
      // T10's footer now reports "N read, M skipped (M unparseable)" on every artifact,
      // so a partial view is no longer a silent one, which is what that objection was
      // actually about. The person holding the failure is a job applicant on a deadline,
      // and refusing to emit anything because one file lost a race costs them their whole
      // submission to protect against something the footer already discloses.
      //
      // Not silently partial, either: `renderArtifactPrompt` has a distinct branch for
      // "sessions found, none readable" so total drift can never read as "did no work".
      return {
        content: [{ type: "text", text: renderArtifactPrompt(extraction, footerContext()) }],
      };
    },
  );

  return server;
}

function errorResult(message: string): CallToolResult {
  return { isError: true, content: [{ type: "text", text: message }] };
}
