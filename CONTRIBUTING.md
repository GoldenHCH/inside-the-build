# Contributing

Inside the Build is a maintainer-led project. Focused bug fixes, documentation
improvements, tests, and proposals grounded in real design-partner needs are welcome.

## Before opening a change

- Use [GitHub Issues](https://github.com/GoldenHCH/inside-the-build/issues) for actionable
  bugs and feature proposals.
- Use [Discord](https://discord.gg/2uyJqU9HD) for usage questions and early discussion.
- Never upload a real candidate artifact, session transcript, credential, or personal data.
  Build a minimal synthetic reproduction.
- Read [Data flow and privacy](docs/data-flow-and-privacy.md),
  [Known limitations](docs/limitations.md), and the maintenance invariants in
  [Architecture](docs/architecture.md) before changing discovery or extraction.

The roadmap is maintainer-controlled. An issue or pull request can be declined when it
expands the supported data surface, weakens project boundaries, or is not yet supported by
design-partner evidence.

## Development setup

```bash
bun install --frozen-lockfile
bun test
bun run typecheck
bun run build
bun run check:package
```

Runtime code under `src/` must work on plain Node.js 20+. Do not introduce Bun runtime APIs.

## Pull requests

- Keep the change focused and explain its user impact.
- Add or update tests for behavior changes.
- Update public data-flow and limitations documentation when behavior or claims change.
- Keep fixtures synthetic and free of local paths, secrets, and personal data.
- Follow the [Code of Conduct](CODE_OF_CONDUCT.md).
- Sign every commit with the Developer Certificate of Origin.

Sign-off is added with:

```bash
git commit -s -m "Describe the change"
```

The sign-off certifies the [Developer Certificate of Origin](DCO.md). No contributor license
agreement is required.

## Security-sensitive changes

Do not open a public issue for a vulnerability. Follow [SECURITY.md](SECURITY.md). Changes
that expand session discovery, extract new content, add networking, or alter project-root
guards require a specific threat-model explanation and maintainer review.

