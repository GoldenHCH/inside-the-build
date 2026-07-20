#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";

const cache = mkdtempSync(path.join(os.tmpdir(), "inside-the-build-license-"));

try {
  const output = execFileSync("npm", ["query", "*", "--json", "--cache", cache], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "inherit"],
  });
  const packages = JSON.parse(output);
  const unique = new Map(packages.map((pkg) => [`${pkg.name}@${pkg.version}`, pkg.license]));
  const missing = [];
  const forbidden = [];

  for (const [pkg, license] of unique) {
    if (typeof license !== "string" || license.trim() === "") {
      missing.push(pkg);
      continue;
    }
    if (/\b(AGPL|GPL|SSPL|BUSL|UNLICENSED)\b|SEE LICENSE IN/i.test(license)) {
      forbidden.push(`${pkg} (${license})`);
    }
  }

  if (missing.length > 0 || forbidden.length > 0) {
    if (missing.length > 0) console.error(`Dependencies without SPDX license metadata: ${missing.join(", ")}`);
    if (forbidden.length > 0) console.error(`Dependencies requiring manual license review: ${forbidden.join(", ")}`);
    process.exitCode = 1;
  } else {
    const licenses = [...new Set(unique.values())].sort();
    console.log(`License audit: ${unique.size} packages; ${licenses.join(", ")}`);
  }
} finally {
  rmSync(cache, { recursive: true, force: true });
}
