# Data flow and privacy

Inside the Build is local-first by architecture, not by policy alone. The published package
starts a stdio MCP process on the same machine as the supported coding agent. There is no
Inside the Build application server, hosted API, account, database, upload, or telemetry.

## What it reads

The plugin resolves the current Git repository and its worktrees, then looks for session
files whose recorded working directory belongs to that repository.

- Claude Code discovery reads session metadata under `~/.claude/projects`.
- Codex discovery walks JSONL files under `~/.codex/sessions` and reads bounded metadata to
  determine whether each rollout belongs to the current Git repository.
- Because Codex stores rollouts by date rather than project, the plugin touches the metadata
  of unrelated rollout files long enough to reject them. It does not extract their events.

The resolved repository root, every worktree root, the user's home directory guard, and a
100-session safety cap bound discovery.

## What it includes

For matching sessions, the report input includes:

- text the human sent to the agent;
- assistant text visible to the human;
- tool names that the agent invoked;
- session identifiers, timestamps when present, tool versions, and byte counts.

## What it excludes

The extractor intentionally omits:

- tool results and command output;
- file contents returned by tools;
- hidden reasoning and thinking blocks;
- lifecycle and token-count bookkeeping;
- Claude Code subagent transcript files;
- session files associated with other Git repositories.

Excluding tool output reduces the data surface; it does not make the report secret-free.
Humans can paste credentials, source code, or personal information directly into prompts,
and those prompts are included.

## What it writes

The plugin returns instructions and extracted session events over the local MCP connection.
The candidate's coding agent—not an Inside the Build server—writes
`<repository>-inside-the-build.md` in the working directory.

Any later sharing of that Markdown file with an employer or another party happens outside
this project. Inside the Build does not receive or retain the file. The project documents
this data flow but does not prescribe a hiring-process participation or consent policy.

## Operational guidance

- Inspect the generated file before sharing it.
- Never report a bug by uploading a real artifact or session history.
- Use synthetic replacements for names, repositories, prompts, identifiers, and paths.
- Report a vulnerability through GitHub private vulnerability reporting as described in
  [SECURITY.md](../SECURITY.md).

See [Known limitations](limitations.md) for completeness, prompt-injection, and redaction
risks that are intentionally unresolved in the beta.

