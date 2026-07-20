#!/usr/bin/env node
import { strict as assert } from "node:assert";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const transport = new StdioClientTransport({
  command: process.execPath,
  args: [path.join(root, "dist", "mcp", "bin.js")],
  cwd: root,
  stderr: "pipe",
});
const client = new Client({ name: "inside-the-build-smoke", version: "0.1.0-beta.1" });

try {
  await client.connect(transport);
  const [tools, prompts] = await Promise.all([client.listTools(), client.listPrompts()]);
  assert(tools.tools.some((tool) => tool.name === "submit_takehome"));
  assert(prompts.prompts.some((prompt) => prompt.name === "submit_takehome"));
  console.log("MCP smoke test: submit_takehome tool and prompt discovered");
} finally {
  await client.close();
}

