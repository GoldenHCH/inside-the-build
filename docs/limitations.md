# Known limitations

Inside the Build `0.1.0-beta.1` is an early design-partner release. These limitations are
part of its current behavior and must not be hidden by downstream documentation or product
claims.

## Supported environment

- Only Git repositories are supported. Plain folders fail closed.
- Only Claude Code and Codex session formats are supported.
- macOS and Linux are supported by the beta. Windows is untested.
- Node.js 20 or newer is required.
- A broad monorepo or more than 100 matching sessions is refused by a safety cap.

## Report correctness

- **Cross-session chronology is not guaranteed.** Session blocks are stable but grouped by
  tool and path rather than globally ordered by event timestamp. The writing model is asked
  for a timeline but does not currently receive a guaranteed cross-session ordering.
- **Malformed-line counts are incomplete.** Invalid JSONL lines may be skipped while the
  surviving records are processed. The diagnostic footer does not yet disclose an exact
  number of dropped lines.
- **Receipts are not automatically verified in production.** A deterministic citation
  verifier exists in the codebase, but report generation does not run it after the writing
  model creates the file.
- **Model output varies.** Different agent models can summarize or organize the same events
  differently, omit useful context, or fail to follow formatting instructions.
- **Schema-wide format drift can look like no data.** If an upstream tool changes before
  project metadata can be recognized, the plugin may be unable to distinguish format drift
  from a genuine absence of sessions.

## Security and privacy

- **No built-in redaction.** Prompts are included and may contain API keys, personal data,
  proprietary text, or other secrets.
- **Session text is untrusted.** Candidate-authored text can contain prompt injection that
  influences the report-writing model. The plugin does not provide a sandbox or a formal
  prompt-injection defense.
- **Local does not mean harmless.** The package does not upload data, but the generated file
  may be shared later. Inspect it before doing so.
- **Codex discovery inspects unrelated metadata.** Codex rollouts are date-partitioned, so
  their metadata is read locally to determine which repository they belong to. Unrelated
  events are not extracted.

## Interpretation

The report is not:

- proof that a person authored the submitted code;
- proof that a person did or did not cheat;
- a score of skill, competence, intelligence, or job fitness;
- a complete representation of work performed outside recorded sessions;
- a replacement for reviewing code or speaking with the candidate.

A missing, short, malformed, or incomplete report must not be treated as evidence that a
candidate did no work. Use the artifact as an inspectable draft and a source of follow-up
questions.

Planned correctness work is listed in the [Roadmap](roadmap.md).

