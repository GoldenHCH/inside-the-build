import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dir, "..");
const read = (file: string) => readFileSync(path.join(root, file), "utf8");

describe("public beta contract", () => {
  test("package identity, license, and MCP binary match the documented release", () => {
    const pkg = JSON.parse(read("package.json"));
    expect(pkg.name).toBe("inside-the-build");
    expect(pkg.version).toBe("0.1.0-beta.1");
    expect(pkg.license).toBe("Apache-2.0");
    expect(pkg.bin["inside-the-build"]).toBe("./dist/mcp/bin.js");
    expect(pkg.bin["takehome-mcp"]).toBe("./dist/mcp/bin.js");
    expect(pkg.bin["takehome-sessions"]).toBe("./dist/cli.js");
  });

  test("README publishes the exact Claude Code and Codex setup commands", () => {
    const readme = read("README.md");
    expect(readme).toContain(
      "claude mcp add --scope local inside-the-build -- npx -y inside-the-build@beta",
    );
    expect(readme).toContain("codex mcp add inside-the-build -- npx -y inside-the-build@beta");
    expect(readme).toContain("`submit_takehome`");
    expect(readme).toContain("<repository>-inside-the-build.md");
  });

  test("public surfaces disclose the intentionally deferred correctness risks", () => {
    const publicText = [read("README.md"), read("docs/limitations.md"), read("site/index.html")].join("\n");
    for (const phrase of [
      "chronology",
      "Malformed",
      "citation",
      "prompt injection",
      "redaction",
      "not prove authorship",
    ]) {
      expect(publicText.toLowerCase()).toContain(phrase.toLowerCase());
    }
  });

  test("synthetic example and public docs contain no machine-specific path", () => {
    const files = [
      "README.md",
      "examples/sample-report.md",
      "docs/architecture.md",
      "docs/data-flow-and-privacy.md",
      "docs/limitations.md",
    ];
    for (const file of files) {
      const contents = read(file);
      expect(contents).not.toContain("/Users/");
      expect(contents).not.toContain("/home/");
    }
    expect(read("examples/sample-report.md")).toContain("Synthetic example");
  });

  test("public URLs use the renamed repository and real Discord invite", () => {
    const publicText = [read("README.md"), read("site/index.html"), read("SUPPORT.md")].join("\n");
    expect(publicText).not.toContain("github.com/GoldenHCH/takehome-sessions");
    expect(publicText).not.toContain("goldenhch.github.io/takehome-sessions");
    expect(publicText).not.toContain("TODO-REPLACE");
    expect(publicText).toContain("https://github.com/GoldenHCH/inside-the-build");
    expect(publicText).toContain("https://discord.gg/2uyJqU9HD");
  });
});
