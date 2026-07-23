import { describe, expect, test } from "bun:test";
import { selectNpmPackManifest } from "../scripts/npm-pack-manifest.mjs";

describe("selectNpmPackManifest", () => {
  test("selects a manifest from npm 10 and 11 array output", () => {
    const manifest = { name: "inside-the-build", filename: "inside-the-build-0.1.0-beta.1.tgz" };

    expect(selectNpmPackManifest([manifest])).toBe(manifest);
  });

  test("selects a manifest from npm 12 package-name-keyed output", () => {
    const manifest = { name: "inside-the-build", filename: "inside-the-build-0.1.0-beta.1.tgz" };

    expect(selectNpmPackManifest({ "inside-the-build": manifest })).toBe(manifest);
  });

  test("selects a direct manifest object", () => {
    const manifest = { filename: "inside-the-build-0.1.0-beta.1.tgz" };

    expect(selectNpmPackManifest(manifest)).toBe(manifest);
  });

  test("skips invalid candidates before selecting the first valid manifest", () => {
    const manifest = { filename: "inside-the-build-0.1.0-beta.1.tgz" };

    expect(selectNpmPackManifest([{ filename: "   " }, null, manifest, { filename: "later.tgz" }])).toBe(
      manifest,
    );
    expect(
      selectNpmPackManifest({
        invalid: { filename: 42 },
        "inside-the-build": manifest,
        later: { filename: "later.tgz" },
      }),
    ).toBe(manifest);
  });

  test.each([
    [null],
    [undefined],
    [false],
    [0],
    ["archive.tgz"],
    [[]],
    [{}],
    [{ nested: [] }],
  ])(
    "returns undefined when output has no manifest: %p",
    (parsed) => {
      expect(selectNpmPackManifest(parsed)).toBeUndefined();
    },
  );

  test.each([
    {},
    { filename: null },
    { filename: 0 },
    { filename: [] },
    { filename: "" },
    { filename: "   " },
  ])("rejects an invalid filename: %p", (candidate) => {
    expect(selectNpmPackManifest([candidate])).toBeUndefined();
  });

  test("returns the original manifest and filename without reshaping", () => {
    const manifest = { filename: " archive.tgz " };

    expect(selectNpmPackManifest(manifest)).toBe(manifest);
    expect(selectNpmPackManifest(manifest)?.filename).toBe(" archive.tgz ");
  });
});
