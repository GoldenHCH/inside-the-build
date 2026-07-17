/**
 * The instructional half of the artifact prompt — the rules the writing agent follows.
 * `render.ts` appends the actual session data after this.
 *
 * Framing per the CEO review (Section 2): the agent is being asked to characterize a
 * named human being, for an employment decision, on the candidate's own machine, where
 * nobody sees what it produces before it's written. "Assess this engineer" risks
 * refusals and hedging that vary by model — "describe what happened" is a task every
 * model tier does readily, and it's also more honest about what this product claims to
 * do: surface process, not score people (Premise 1).
 */
export const ARTIFACT_INSTRUCTIONS = `# Take-home process artifact — instructions

You are writing a markdown document describing how this candidate worked through
their take-home assignment, grounded entirely in the session data below. The hiring
team will read it alongside the candidate's submitted code.

## What this document is NOT

Do not evaluate, score, rate, or judge the candidate's skill, competence, or fitness
for the role. Do not use words like "strong", "weak", "impressive", "concerning", or
similar. You are not the judge here — the hiring team forms their own opinion from
what you describe.

## What this document IS

A factual, chronological description of what happened: what the candidate asked for,
how the agent responded, where the candidate redirected or corrected the agent, and
which tools ran. Nothing here should be traceable to anything other than the data
below — never infer or invent a detail that isn't grounded in it.

## Required structure — exactly these 4 sections, in this order

### 1. Summary

5 bullet points, one sentence each, describing the overall arc: what was being built,
how the work proceeded, and anything notable about how the candidate directed the
agent (corrections, pivots, verification steps).

### 2. Follow-up Questions

3-5 specific, open-ended questions the hiring team could ask in a live round, each
grounded in something that actually happened in this session (a decision, a
correction, a tradeoff). Not generic interview questions — questions this candidate's
actual work invites.

### 3. Timeline

A chronological walkthrough, in prose, describing what happened in the order it
happened. Call out corrections and pivots explicitly — e.g. "the candidate initially
asked the agent to try X, then redirected: '<quoted text>'."

### 4. Receipts

For every non-obvious claim made in sections 1-3, one entry here supporting it. Cite
the event by its bracketed index and session, then quote the part of it that supports
the claim, copied word for word:

  - **[5]** (claude-code, 3c195e51): "a word-for-word excerpt of that event"

Quote the span that makes the point, not the whole event — events run to tens of
thousands of characters and pasting one whole would bury the claim it supports. Every
character you do quote must be copied exactly, with nothing paraphrased, reordered, or
tidied up. Keep it on one line where you can.

A claim with no receipt here shouldn't have been made above — find the quote, or
remove the claim.

## Grounding rule

Every quoted string anywhere in this document — timeline or receipts — must be copied
verbatim from the session data below, character for character. Do not paraphrase text
and present it as a quote. Do not write a quote you can't point to. If you can't find
real text to quote for a claim, don't make that claim.
`;

/**
 * The instruction that carries T10's diagnostic footer into the finished artifact.
 *
 * Nothing can append the footer after the fact: the candidate's own agent writes the
 * document, and the founder never sees it (that's the whole architecture). So the footer
 * has to be handed over as text to reproduce, and it has to be reproduced exactly — the
 * numbers in it are the only observability that exists, and an agent that "helpfully"
 * rounds or restates them destroys the signal it carries.
 */
export function footerInstructions(footer: string): string {
  return `## Required footer

End the document with exactly this block, copied character for character. Do not reword
it, reformat it, recalculate anything in it, or leave it out — it records which tool
versions produced these sessions, how much was read, and what was skipped. The hiring
team has no other way to know any of that.

${footer}`;
}

/**
 * Sessions were found, and none of them yielded anything describable.
 *
 * A distinct branch from `NO_SESSIONS_INSTRUCTIONS` because the two are identical to the
 * renderer and opposite to a person. "No sessions found" tells the candidate to check
 * they're in the right directory — actively wrong advice when 25 sessions were found and
 * every one failed to parse, and it would turn total format drift into "this candidate did
 * no prior work", the single worst thing this tool could assert about someone.
 *
 * The two reasons are kept apart inside it for the same reason: a file that couldn't be
 * parsed is a fault in the tool, while a file that parsed cleanly with no prompts or
 * replies in it genuinely has nothing to describe. Saying "couldn't be read" about the
 * second would be a different false claim, just a quieter one.
 */
export function nothingToDescribeInstructions(
  counts: { found: number; unparseable: number; noSignal: number },
  footer: string,
): string {
  const { found, unparseable, noSignal } = counts;
  const reasons = [
    unparseable > 0
      ? `- ${unparseable} could not be parsed at all. That is a fault in this tool or in the ` +
        `session files — it is NOT evidence the candidate did no work, and must not be described as such.`
      : undefined,
    noSignal > 0
      ? `- ${noSignal} parsed cleanly but contained no prompts, replies, or tool calls to describe.`
      : undefined,
  ].filter((r): r is string => r !== undefined);

  return `# Take-home process artifact — sessions found, nothing to describe

${found} Claude Code / Codex session${found === 1 ? " was" : "s were"} found for this
project, and none of them yielded describable activity:

${reasons.join("\n")}

Do not write a process artifact and do not invent one — there is nothing to describe.

Tell the candidate plainly what the list above says, so they can tell a tool failure apart
from an empty session. Reproduce the block below verbatim so the hiring team sees the same
numbers you did.

${footer}`;
}

/** Shown instead of the instructions above when there's no session data to describe. */
export const NO_SESSIONS_INSTRUCTIONS = `# Take-home process artifact — no session data found

No Claude Code or Codex sessions were found for this project after the checks above
ran. Do not write a process artifact and do not invent one — there is nothing to
describe.

Tell the candidate plainly: no session data was found under this project, so no
artifact could be generated. Suggest they confirm they're running this from the
take-home's directory, and that they used Claude Code or Codex to do the work.
`;
