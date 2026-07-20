# Governance

Inside the Build uses a maintainer-led governance model during the beta.

## Maintainer

The repository owner, [@GoldenHCH](https://github.com/GoldenHCH), is the initial maintainer
and final decision-maker for scope, releases, security responses, moderation, and roadmap
priority.

## Decision-making

Decisions are based on:

1. candidate and employer data safety;
2. correctness of public claims;
3. evidence from design-partner workflows;
4. maintainability of the local-first architecture;
5. contribution quality and community impact.

Issues and pull requests are places to develop proposals, not votes. The maintainer will
explain material rejections or scope changes when practical.

## Becoming a maintainer

Additional maintainers may be invited after sustained, high-quality contributions and
demonstrated judgment around session data and hiring-context risks. Until a second
maintainer exists, protected-branch checks do not require an independent approval.

## Releases

`0.x` releases may change interfaces. A release requires passing CI, accurate documentation,
a reviewed package tarball, a changelog entry, and a GitHub release. The `latest` npm tag is
reserved until the design-partner beta gate in [the roadmap](docs/roadmap.md) is met.

