#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import { strict as assert } from "node:assert";
import { existsSync, mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { selectNpmPackManifest } from "./npm-pack-manifest.mjs";

const root = process.cwd();
const temp = mkdtempSync(path.join(os.tmpdir(), "inside-the-build-packed-"));
const cache = path.join(temp, "npm-cache");
const project = path.join(temp, "project");
mkdirSync(project);

try {
  const output = execFileSync(
    "npm",
    ["pack", "--json", "--ignore-scripts", "--pack-destination", temp, "--cache", cache],
    { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] },
  );
  const packed = selectNpmPackManifest(JSON.parse(output));
  if (!packed) throw new Error("npm pack returned no valid archive manifest");

  writeFileSync(path.join(project, "package.json"), '{"name":"packed-smoke","private":true}\n');
  execFileSync(
    "npm",
    ["install", "--ignore-scripts", "--no-audit", "--no-fund", "--cache", cache, path.join(temp, packed.filename)],
    { cwd: project, stdio: "inherit" },
  );

  const executable = path.join(project, "node_modules", ".bin", "inside-the-build");
  assert(existsSync(executable), "packed install did not expose the inside-the-build executable");

  const transport = new StdioClientTransport({ command: executable, cwd: project, stderr: "pipe" });
  const client = new Client({ name: "inside-the-build-packed-smoke", version: "0.1.0-beta.1" });
  try {
    await client.connect(transport);
    const [tools, prompts] = await Promise.all([client.listTools(), client.listPrompts()]);
    assert(tools.tools.some((tool) => tool.name === "submit_takehome"));
    assert(prompts.prompts.some((prompt) => prompt.name === "submit_takehome"));
  } finally {
    await client.close();
  }

  console.log(`Packed install smoke test: ${packed.filename} exposed submit_takehome`);
} finally {
  rmSync(temp, { recursive: true, force: true });
}
