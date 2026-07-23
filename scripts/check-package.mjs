#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";

const cache = mkdtempSync(path.join(os.tmpdir(), "inside-the-build-npm-"));

try {
  const output = execFileSync(
    "npm",
    ["pack", "--dry-run", "--json", "--ignore-scripts", "--cache", cache],
    { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] },
  );
  const parsed = JSON.parse(output);
  const candidates = Array.isArray(parsed)
    ? parsed
    : parsed && typeof parsed === "object" && Array.isArray(parsed.files)
      ? [parsed]
      : parsed && typeof parsed === "object"
        ? Object.values(parsed)
        : [];
  const manifest = candidates.find(
    (candidate) => candidate && typeof candidate === "object" && Array.isArray(candidate.files),
  );
  if (!manifest) {
    throw new Error("npm pack returned no valid package manifest");
  }

  const files = new Set(manifest.files.map((entry) => entry.path));
  const required = [
    "LICENSE",
    "NOTICE",
    "README.md",
    "dist/mcp/bin.js",
    "dist/mcp/server.js",
    "package.json",
  ];
  const forbiddenPrefixes = ["HANDOFF.md", "landing page design/", "src/", "test/", ".claude/"];

  const missing = required.filter((file) => !files.has(file));
  const forbidden = [...files].filter((file) =>
    forbiddenPrefixes.some((prefix) => file === prefix || file.startsWith(prefix)),
  );

  if (missing.length > 0 || forbidden.length > 0) {
    if (missing.length > 0) console.error(`Missing package files: ${missing.join(", ")}`);
    if (forbidden.length > 0) console.error(`Forbidden package files: ${forbidden.join(", ")}`);
    process.exitCode = 1;
  } else {
    console.log(
      `Package ${manifest.name}@${manifest.version}: ${manifest.entryCount} files, ${manifest.size} bytes`,
    );
  }
} finally {
  rmSync(cache, { recursive: true, force: true });
}
