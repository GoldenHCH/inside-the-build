# Repository settings checklist

These settings live in GitHub and cannot be enforced by repository files alone.

## General

- Description: `Local-first MCP tool that turns Claude Code and Codex take-home sessions into an inspectable engineering process brief.`
- Homepage: `https://goldenhch.github.io/inside-the-build/`
- Topics: `mcp`, `claude-code`, `codex`, `technical-hiring`, `take-home-assignment`, `developer-tools`, `typescript`
- Enable Issues.
- Disable Wiki, Projects, and Discussions; community conversation belongs in Discord.
- Enable squash merging and automatically delete head branches.
- Disable merge commits; allow rebase merging only if desired for maintainer work.

## Security

- Enable Dependency graph (required by the dependency-review check below and by
  Dependabot alerts; not on by default for a repository that was made public after creation).
- Enable private vulnerability reporting.
- Enable secret scanning and push protection.
- Keep Dependabot alerts and security updates enabled.

## Ruleset for `main`

- Require pull requests.
- Require the CI test matrix, DCO, CodeQL, and dependency-review checks.
- Require branches to be up to date before merging.
- Block force pushes and branch deletion.
- Do not require an approving review until a second maintainer exists.

## Pages and npm

- Set Pages source to **GitHub Actions**.
- Configure `inside-the-build` on npm with this repository's `publish.yml` as a trusted
  publisher before creating the first prerelease.
- Keep `0.1.0-beta.1` under the `beta` dist-tag. Do not assign `latest` until the public
  roadmap's design-partner gate is met.

## Social preview

Upload a social-preview image that uses the landing page's title, dark background, green
accent, and “Local-first · No upload · Open source beta” message. Do not include candidate
data, employer logos, or unverified product claims.
