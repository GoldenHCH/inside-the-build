# Inside the Build — Beta Design-Partner Recruiting Posts (v2)

> Revised through the Founder's Launch Blueprint. Changes: sharper "so what?" one-liner,
> a binary weekly goal, a new build-in-public/sawdust set, an incumbent-naming launch
> thread, a profile-as-funnel checklist, and the local-first *bunker-buster* moved to the front.

---

## Strategy layer (read first)

**Binary goal (the A+ for the week).** Not "recruit some design partners." Instead:
**"5 hiring teams install Inside the Build and run it on one real take-home by [Friday date]."**
You either hit it or you didn't. Everything below drives that one number.

**The hypothesis you're actually testing.** Design partners exist to convert a guess into a
fact. State the fact you're hunting: *"Hiring teams who read a process brief will change at
least one interview question they'd have asked otherwise."* If partners don't, the product
isn't earning its place yet — and you want to learn that in weeks, not after the big launch.

**The one CTA.** Every post ends in the same low-friction action so the signal is countable:
**comment/DM the word `BUILD`** and you send the repo + Discord. (Lower friction than "go
install a beta"; it also feeds the algorithm and gives you a clean tally against the goal.)

**The wedge (bunker-buster).** The assessment incumbents (HackerRank, CodeSignal, Karat)
run on centralized servers — holding candidate data *is* their business. They structurally
can't ship "runs on the candidate's machine, we never see it." That's your unfair angle.
Lead with it.

**Domain guardrail.** Hiring is sensitive. Keep every claim inside what the tool does — an
inspectable draft, not a verdict. The honesty isn't a hedge; it's the positioning.

---

## The one-liner (Section 2 rewrite)

Current line — *"shows how the work developed / inspectable process brief"* — is the abstract
capability. Push to the outcome. Format: **We [verb] [specific thing] so [person] gets [outcome].**

Pick one and use it everywhere (bio, thread, first line of every post):

- **A.** "See how a candidate actually built their take-home — the decisions, the fixes, the dead ends — not just the final code."
- **B.** "It reads the AI-coding sessions behind a take-home and writes you a page you can interview against."
- **C.** "The replay of how a take-home got built — so your follow-up interview isn't a guessing game."

> Retire in public-facing copy: "MCP server," "process brief," "surfaces how work developed."
> Keep them only for technical posts where the buyer expects the term.

---

## X / Twitter

### A. Honest / understated

**A1 — one-liner lead**
The final repo shows *what* a candidate built.

Inside the Build shows *how* — the decisions, the fixes, the dead ends — so your follow-up interview isn't a guessing game.

Runs on the candidate's machine. You never see the raw sessions. Comment `BUILD` for beta access. 🧵

**A2 — anti-hype**
Building a tool for engineering take-homes and I'll say the quiet part first:

it does NOT score, detect cheating, or prove authorship.

It just replays how the work got built so you can ask sharper questions. Want a few teams to run it for real. `BUILD` 👇

**A3 — limitations as the hook**
Here are my beta's limitations before you ask:

- no secret redaction yet
- cross-session order isn't guaranteed
- reports vary by model

Still the best interview prep I've used, because it's the candidate's actual process. Looking for teams to tell me where it breaks.

### B. Confident / punchy

**B1 — the bunker-buster (lead with this one)**
HackerRank and CodeSignal will never let a take-home run without uploading it. Holding your candidates' data *is* their product.

Inside the Build runs on the candidate's machine. Nothing uploads. You still get a replay of how they built it.

Recruiting design partners. `BUILD`

**B2 — problem-agitate**
Take-homes tell you what someone ships with unlimited time and an AI pair.

They tell you nothing about how they think.

Inside the Build replays the *how* from the candidate's Claude Code / Codex session. DM me if you run take-homes and want in.

**B3 — receipts**
"Walk me through your thinking" — but backed by receipts.

Inside the Build reads the sessions behind a repo and hands you a timeline of decisions, corrections, and verification, quoted from what actually happened.

Comment `BUILD` and I'll send it.

### C. Technical / neutral

**C1 — spec-forward**
Inside the Build (0.1.0-beta.1): a local-first MCP server for engineering take-homes.

- Finds Claude Code / Codex sessions for one Git repo
- Extracts prompts, visible replies, tool names
- Agent writes `<repo>-inside-the-build.md`
- No server, DB, account, upload, or telemetry

Apache-2.0. Testers wanted.

**C2 — setup-is-trivial**
Two lines to try it in a take-home repo:

```
claude mcp add --scope local inside-the-build -- npx -y inside-the-build@beta
```
then invoke `submit_takehome` in a fresh session. Reads local sessions, writes Markdown. macOS/Linux, Node 20+.

**C3 — privacy crowd**
For the "I'd never upload my candidates' sessions anywhere" crowd:

fully local over stdio. No server, no account, no telemetry. Tool output and file contents are excluded by design.

Open source, beta. Kick the tires — comment `BUILD`.

---

### D. Build-in-public / sawdust (NEW — the highest-leverage set)

> These are the *exhaust* of building the tool. Cheap to make, endlessly repeatable, and they
> pull in the 1% bounce (a VC, a design partner, a hire) far better than announcements. Post
> one every few days between now and the big launch.

**D1 — a real decision**
Shipped Inside the Build with zero telemetry. No "anonymous usage analytics," nothing.

For a hiring tool that reads coding sessions, the moment you phone home once, you've lost the only thing that matters: trust.

Harder to build. Only version worth shipping.

**D2 — the counterintuitive choice**
I put my tool's limitations in the README. Out loud. Before the features.

"No secret redaction. Order isn't guaranteed. Reports vary by model."

Every instinct said hide them. But a hiring tool that oversells is a hiring tool nobody should trust.

**D3 — the "why I'm building this"**
I kept interviewing engineers whose take-homes were flawless and who couldn't explain a single decision in them.

The code was AI. Fine. But I had no way to see the *thinking*.

So I built the thing that replays it. Beta's open — comment `BUILD`.

**D4 — show the artifact**
This is a sample Inside the Build report (from synthetic data, no real candidate).

Notice it doesn't score anyone. It's a timeline + receipts + questions to ask.

That's the whole point: better questions, not a verdict. [attach sample-report screenshot]

**D5 — the moat, said plainly**
The reason the big assessment platforms can't copy this:

their business model *requires* your data on their servers.

Mine runs on the candidate's laptop and forgets everything. You can't bolt "local-first" onto a company built on centralized data.

---

### Launch thread (Oppressive framework — names the status quo)

> Swapped the "Introducing" open for a problem-first hook that casts the incumbent model as
> the bad guy. Stronger for a dev/hiring audience that's already cynical about assessment tools.

**1/**
Engineering take-homes are broken.

In an AI world, the finished repo tells you almost nothing about the person. And the tools meant to fix that just upload your candidates' work to someone else's server.

I built the opposite. 🧵

**2/**
**Inside the Build** replays *how* a take-home got built — the decisions, corrections, and verification — from the candidate's own Claude Code / Codex session.

The repo is the destination. This is the route they took to get there.

**3/**
The part the incumbents can't match: it runs on the candidate's machine.

No server. No account. No upload. No telemetry. You never touch the raw sessions — you get a Markdown brief, and that's it.

**4/**
What's in the brief:

- a 5-point summary of the work's arc
- a timeline of what happened
- receipts that quote actual session events
- candidate-specific questions for the live interview

**5/**
What it is NOT — and this matters:

- not a score
- not a cheating or authorship detector
- not a complete record

A missing or thin report is not evidence someone did nothing. It's one input to a conversation. A draft you read critically, never a verdict.

**6/**
Honest beta limitations, up front:

- no secret redaction yet (read the file before sharing)
- cross-session order isn't guaranteed
- malformed lines can drop silently
- reports vary by model

I'd rather you know going in.

**7/**
I'm looking for 5 design partners this week:

- teams that run take-homes and feel the "how did they think?" gap
- funded startups hiring engineers now
- people who like breaking early tooling and telling me why

**8/**
Try it (macOS/Linux, Node 20+):

```
claude mcp add --scope local inside-the-build -- npx -y inside-the-build@beta
```

Comment `BUILD` or DM me and I'll send the repo + Discord. Keeping the group small.

---

## LinkedIn

### E. Hiring teams / eng managers (honest tone)

**E1**
Take-homes have a blind spot, and AI just made it worse.

You see the final repository — clean, working, submitted. What you can't see is *how* it got there: which decisions the candidate made, where they got stuck, how they recovered, what they verified before calling it done. When the code itself might be AI-assisted, that "how" is most of the remaining signal — and it's exactly what the artifact hides.

I've been building **Inside the Build** to give it back. It reads the Claude Code / Codex sessions tied to a take-home repo and produces a brief you can interview against: a short summary of the work's arc, a timeline, receipts that quote actual session events, and candidate-specific questions for the follow-up.

Three things it deliberately is **not**: a score, a cheating detector, or a complete record. A missing or thin report isn't proof someone did no work. It's a draft to read critically and one input to a real technical conversation.

And it runs entirely on the candidate's machine — no server, no account, no upload, no telemetry. That's a deliberate line in the sand: a hiring tool shouldn't be a data-collection business.

It's an early beta and I want 5 design partners who run take-homes. If that's you, comment "BUILD" or DM me and I'll share access.

**E2 — funded-startup framing (confident tone)**
If you're a funded startup hiring engineers right now, you're making high-stakes calls on thin signal.

The take-home tells you the code works. It doesn't tell you whether the candidate could reason about it, debug it under pressure, or defend a tradeoff they made at 11pm. That's the signal that separates a good hire from an expensive mistake — and it's the signal the finished repo erases.

**Inside the Build** reconstructs the *process* behind a take-home from the candidate's Claude Code / Codex sessions and hands you a brief you can interview against: what changed, what broke, what they checked. You walk into the follow-up with real questions instead of "so, tell me about your approach."

Unlike the big assessment platforms, nothing gets uploaded. It runs on the candidate's machine and you never see the raw sessions — which also sidesteps a pile of data-handling headaches.

I'm recruiting a handful of design partners from teams hiring today. If you'd run it on your next take-home and tell me what's missing, comment "BUILD" or DM me.

### F. Founders / build-in-public (personal tone)

**F1**
Opening the first beta of something I've wanted for years: **Inside the Build**.

The idea is simple. A take-home repo shows what someone built. It says almost nothing about how they built it — and with AI in the loop, the "how" is where the real signal went. So I built a local-first tool that replays the coding-agent session behind a repo as an inspectable brief: decisions, corrections, verification, and sharper questions for the live interview.

Two decisions I made early and won't move on. First, it's honest about what it isn't — no scores, no cheating detection, no authorship claims. It's a conversation starter, not a verdict. Second, it's private by default — no server, no accounts, no telemetry, everything stays on the candidate's machine. The incumbents literally can't copy that second one; holding your data is their business model.

It's rough in the ways early betas are, and I've published the limitations instead of hiding them. Now I want 5 design partners: people who run take-homes, or who just like poking at new dev tooling and telling me where it falls over.

Comment "BUILD" and I'll send the repo + Discord. Building this one in the open.

---

## Discord announcement

**G1 — server announcement**
@here 👋 Inside the Build beta is open — looking for 5 design partners.

**What it is:** a local-first tool that reads the Claude Code / Codex sessions behind a take-home repo and writes an inspectable brief of *how* the work got built — summary, timeline, receipts, and follow-up questions.

**What it isn't:** a score, a cheating/authorship detector, or a complete record. It's one input to a technical conversation.

**Why it's safe to try:** no server, no account, no upload, no telemetry. Everything runs locally — you never touch the raw sessions.

Try it in a take-home repo (macOS/Linux, Node 20+):
```
claude mcp add --scope local inside-the-build -- npx -y inside-the-build@beta
```
Then start a fresh session and invoke `submit_takehome`.

Drop a 👋 in this thread if you want in. Please **never** post real candidate artifacts, raw sessions, or credentials here — synthetic examples only.

**G2 — short DM / cross-post**
Hey — opening a tiny beta for Inside the Build: a local-first tool that replays the coding-agent session behind a take-home as an inspectable "how they built it" brief. No upload, no telemetry, fully local. Not a score or a cheating detector — just a better basis for the follow-up interview. Want to be a design partner? I'll send the repo + Discord.

---

## Founder build-in-public update (email / newsletter)

**H1 — Subject: I'm opening a small beta — want to break it?**

Quick update on what I've been building.

**Inside the Build** replays how an engineering take-home actually got built. The finished repo tells you *what* a candidate produced; this reads the Claude Code or Codex session behind it and writes an inspectable brief — the decisions, the corrections, the verification — next to the code.

I built it around two non-negotiables:

- **Honest about scope.** It doesn't score, detect cheating, or prove authorship. It's a draft you read critically and interview against — not a verdict.
- **Private by default.** No server, no account, no upload, no telemetry. It reads local session files and returns data locally. Sharing the report is a separate, deliberate choice you make later. (The big assessment platforms can't offer this — centralized data is their business.)

It's an early beta (0.1.0-beta.1), and I've published the limitations openly — no secret redaction yet, cross-session order isn't guaranteed, reports vary by model.

**What I want this week:** 5 design partners — teams running take-homes, funded startups hiring engineers, or anyone who enjoys stress-testing new dev tooling. Reply "BUILD" and I'll send you the repo and Discord invite.

Thanks for reading — building this one in the open.

---

## Profile-as-funnel checklist (do this before you post)

Content only converts if the profile catches the bounce. Section 4, technical capture:

- [ ] **Open your DMs** on X and LinkedIn — closed DMs throw away the 1% opportunity.
- [ ] **Bio = the one-liner** (option A/B/C above), not "founder, building things."
- [ ] **One clear link** straight to the repo or a request-access page.
- [ ] **Pin the launch thread** so first-time visitors land on the full pitch.
- [ ] **Decide the tally:** count `BUILD` replies/DMs against the goal of 5 installs by Friday.

### Optional: a transparent request-access page

Given the sensitive (hiring) domain, skip fake-door tricks. A clean **"Request beta access"**
page — one line, one email field, the honest one-liner — is a legitimate demand test and gives
you a countable signal to pair with the `BUILD` replies.
