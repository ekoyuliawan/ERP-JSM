# Engineering Workflow

Every change travels the skills' **main flow** (`/ask-matt` maps it). The skills hold the method; this file routes to it, and the files it points at hold the few things this repo adds around it.

The skills live once, globally, in `~/.agents/skills` (`npx skills update -g -y` updates them); this repo holds only their configuration (`docs/agents/` and the `## Agent skills` block in `CLAUDE.md`). A project copy would drift from the global one, and Claude Code would still load the global `/implement`, so never add one.

## Route by situation

- **New feature or Slice**: `/grill-with-docs` → `/to-spec` (a GitHub issue) → `/to-tickets` (sub-issues with blocking edges), in one unbroken session. `/to-tickets` adds a blocking edge between two tickets that would edit the same hand-written file, even with no logical dependency (`docs/agents/parallel-tickets.md`), so the Spec frontier never offers both at once. The user types `/to-spec` and `/to-tickets` (the agent cannot invoke them): end the grill by asking for `/to-spec`, and the published spec by asking for `/to-tickets #N`.
  - A question only runnable code can settle (a state model, a UI to look at): `/handoff` out, `/prototype` in a fresh session, `/handoff` back, then carry on.
  - Facts to gather from docs or standards (a tax rule, an API): `/research` in the background, then bring its file into the grilling.
  - **Ticket size** (what `/to-tickets`' "a single fresh context window" means here): a run spends about 165k tokens of context before its first edit (74k of it before reading anything), so every extra ticket pays that again. A ticket that adds a Source Document with lines carries its core path only (lifecycle, journal, the guard its concurrency test proves, a plain form), and its tax-rule variants, print, list, and links from other documents come as follow-up vertical tickets. A ticket the size of one report, one rule, or a document without lines stays whole: #152 (a report with export and print) peaked at 366k and #153 (one rule) at 262k, both without compacting mid-work, while #147 and #148 (Source Documents with lines and everything around them) compacted twice or ran over several sessions.
  - An existing ticket found too big: `/to-tickets #N` on it, then close `#N` pointing at its replacements and move every blocking edge on `#N` to the replacement that edge really needs. No new grilling: the spec already holds the decisions.
- **A module too big and foggy for one grilling** (e.g. `procurement` or `inventory` from nothing): `/wayfinder`, then join the main flow at `/to-spec` once the map clears.
- **A ticket**: the user runs `/implement #N` in a fresh session, one ticket per run. A single ticket already peaks at 260–370k tokens of context, so a second one tips the run into compaction. If the user passes several (`/implement #N #M`), name that risk once and do as they choose: one commit per ticket, seams confirmed once for all, one PR. Asked in other words ("kerjakan #N"), read `~/.agents/skills/implement/SKILL.md` and follow it the same way. Before the first step read `docs/agents/implement.md` (this repo's additions to `/implement`); once the review fixes are committed, `docs/agents/after-implement.md`.
- **"PR #N sudah dimerge, lanjutkan"** in a session that already built a ticket: hand over (`docs/agents/after-implement.md`, step 4) instead of starting the next ticket here.
- **A PR that conflicts with `origin/main`**, or **two open tickets to compare**: `docs/agents/parallel-tickets.md`.
- **A bug or flaky test**: `/diagnosing-bugs` until one command goes **red** on it, then fix it as a ticket.
- **An issue that arrived raw** (a bug report or request nobody grilled): `/triage`. Never triage tickets `/to-tickets` filed; they are agent-ready already.
- **A Slice's last ticket merged**: `/retro` over the Slice's sessions (start by checking the previous retro's incidents stayed fixed), then `/improve-codebase-architecture` on the modules the Slice touched, before `/grill-with-docs` for the next Slice. A ticket that went sideways gets `/retro` in its own session first.

`/implement-spec` is not used here: its parallel implementers can't stop to confirm seams with the user, which is the check Slice 3 lacked.

## Changing these docs

A rule added to this file or any file it points at names the sentence it replaces or removes, in the commit message; where nothing can go, the message says why. A retro that only adds is how the workflow grew to one file every run read whole (retro #151).

## Why

Slice 3 (#55–#58) was built code-first in sessions that ran unrelated tickets one after another and compacted up to eight times, until the workflow was lost from context. A human-started `/implement` keeps each run inside a fresh context, and the checks in `scripts/verify.sh` and CI hold what prose alone did not. Related tickets run together held once (#81–#83 in PR #86), but in Slice #93 two of three shared runs compacted (#100+#101 and #109+#111, both near 366k tokens), so one ticket per run is the default again.
