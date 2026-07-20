# Getting started

Inside the Build runs as a local stdio MCP server. It does not require an account, API key,
hosted service, or separate recording process.

## 1. Confirm the assignment is supported

The beta requires:

- macOS or Linux;
- Node.js 20 or newer;
- a Git repository;
- session history produced by Claude Code or Codex.

If an assignment arrived as a plain folder, initialize it before starting work:

```bash
git init
```

Inside the Build deliberately stops when it cannot resolve a Git root. That boundary keeps
project matching from expanding to an unexpectedly broad directory.

## 2. Add the MCP server

Run one command from inside the assignment repository.

### Claude Code

```bash
claude mcp add --scope local inside-the-build -- npx -y inside-the-build@beta
```

Confirm it is available:

```bash
claude mcp get inside-the-build
```

### Codex

```bash
codex mcp add inside-the-build -- npx -y inside-the-build@beta
```

Confirm it is available:

```bash
codex mcp get inside-the-build
```

The published package exposes `inside-the-build` as the primary executable. The beta also
retains `takehome-mcp` and `takehome-sessions` as compatibility aliases.

## 3. Complete the take-home normally

Work with Claude Code or Codex as usual. The plugin is not a recorder and does not need to
run while the assignment is being completed. It reads the session files already maintained
by the supported agent.

## 4. Generate the report from a fresh session

After finishing, close or leave the work session and start a new session in the same Git
repository. Invoke `submit_takehome` as the first request. The freshness check exists so
the submission session is not mistaken for part of the work being described.

The MCP prompt and tool expose the same operation. The writing agent receives instructions
and extracted events, then writes `<repository>-inside-the-build.md` in the current working
directory.

## 5. Inspect the file before sharing it

The report is generated locally, but the extracted prompt text may itself contain secrets,
personal information, or malicious instructions. There is no automatic redaction. Inspect
the Markdown file and follow the receiving organization's normal secure-sharing process.

Do not post a real report or raw sessions to GitHub or the public Discord server when asking
for help. Create a minimal synthetic reproduction instead.

## Remove the server

```bash
claude mcp remove --scope local inside-the-build
codex mcp remove inside-the-build
```

## Troubleshooting

### No sessions were found

Confirm that the command is running within the correct Git repository and that the work was
performed with Claude Code or Codex. Other coding agents are unsupported.

### The session is reported as not fresh

Start a new agent session and invoke `submit_takehome` before any other work.

### The repository contains many unrelated sessions

Inside the Build refuses projects over its safety cap. This can happen in a long-lived
monorepo. The beta does not expose a user-facing override through the MCP operation.

### Something looks incomplete or out of order

Read [Known limitations](limitations.md). A missing or incomplete artifact is not evidence
about a candidate's effort. For help, share a synthetic reproduction through
[GitHub Issues](https://github.com/GoldenHCH/inside-the-build/issues) or
[Discord](https://discord.gg/2uyJqU9HD).

