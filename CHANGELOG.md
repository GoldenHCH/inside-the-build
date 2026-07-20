# Changelog

All notable changes to Inside the Build are documented here. The project follows
[Semantic Versioning](https://semver.org/) during `0.x` with the understanding that public
interfaces may still change between minor versions.

## [Unreleased]

### Planned

- Design-partner feedback and the correctness work listed in the public roadmap.

## [0.1.0-beta.1] - 2026-07-20

### Added

- Local Claude Code and Codex session discovery scoped to a Git repository and worktrees.
- Prompt, visible assistant reply, and tool-name extraction.
- Local stdio MCP prompt and tool named `submit_takehome`.
- Markdown process-artifact instructions, receipts, and diagnostic footer.
- Candidate-facing error handling and discovery safety guards.
- Open-source documentation, community policies, CI, release automation, and Pages site.

### Known limitations

- Cross-session chronology is not guaranteed.
- Malformed-line counts are not fully disclosed.
- Citation verification is not connected to production generation.
- Prompt injection and built-in secret redaction remain unresolved.

[Unreleased]: https://github.com/GoldenHCH/inside-the-build/compare/v0.1.0-beta.1...HEAD
[0.1.0-beta.1]: https://github.com/GoldenHCH/inside-the-build/releases/tag/v0.1.0-beta.1
