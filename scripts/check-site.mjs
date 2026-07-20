#!/usr/bin/env node
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const html = readFileSync(path.join(root, "site", "index.html"), "utf8");
const failures = [];

const ids = new Set([...html.matchAll(/\bid=["']([^"']+)["']/g)].map((match) => match[1]));
for (const match of html.matchAll(/\bhref=["']#([^"']+)["']/g)) {
  if (!ids.has(match[1])) failures.push(`Missing internal anchor #${match[1]}`);
}

const required = [
  "https://github.com/GoldenHCH/inside-the-build",
  "https://www.npmjs.com/package/inside-the-build",
  "https://discord.gg/2uyJqU9HD",
  "claude mcp add --scope local inside-the-build -- npx -y inside-the-build@beta",
  "codex mcp add inside-the-build -- npx -y inside-the-build@beta",
  "Synthetic example",
];
for (const value of required) {
  if (!html.includes(value)) failures.push(`Missing required site content: ${value}`);
}

const forbidden = [
  "github.com/GoldenHCH/takehome-sessions",
  "goldenhch.github.io/takehome-sessions",
  "TODO-REPLACE",
  "google-analytics.com",
  "googletagmanager.com",
  "plausible.io/js",
  "posthog",
];
for (const value of forbidden) {
  if (html.toLowerCase().includes(value.toLowerCase())) failures.push(`Forbidden site content: ${value}`);
}

if (!/<html\s+lang=["']en["']/.test(html)) failures.push("Missing html lang=en");
if (!/<a\s+class=["']skip-link["']/.test(html)) failures.push("Missing keyboard skip link");
if (!/<meta\s+name=["']viewport["']/.test(html)) failures.push("Missing viewport metadata");

if (failures.length > 0) {
  failures.forEach((failure) => console.error(failure));
  process.exitCode = 1;
} else {
  console.log(`Site contract passed: ${ids.size} anchors checked`);
}

