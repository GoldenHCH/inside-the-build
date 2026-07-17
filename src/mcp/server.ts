import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { renderArtifactPrompt } from "../artifact/render.js";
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
        return errorResult(`${found.error.kind}: ${found.error.detail}`);
      }

      const freshness = checkFreshness(found.sessions);
      if (!freshness.fresh) {
        return errorResult(
          `This session already has ${freshness.recordCount} prior records — it isn't ` +
            `fresh. Start a NEW session in this directory and invoke ${TOOL_NAME} as the ` +
            `first thing you do in it, before anything else.`,
        );
      }

      const sessions = excludeSelf(found.sessions, freshness.self);
      const extraction = extractSessions(sessions);

      return {
        content: [{ type: "text", text: renderArtifactPrompt(extraction) }],
      };
    },
  );

  return server;
}

function errorResult(message: string): CallToolResult {
  return { isError: true, content: [{ type: "text", text: message }] };
}
