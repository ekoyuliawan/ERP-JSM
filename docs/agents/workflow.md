# Engineering Workflow

Every change travels the skills' **main flow** (`/ask-matt` maps it). The skills hold the method; this file routes to it, and the files it points at hold the few things this repo adds around it.

The skills live once, globally, in `~/.agents/skills` (`npx skills update -g -y` updates them); this repo holds only their configuration (`docs/agents/` and the `## Agent skills` block in `CLAUDE.md`). A project copy would drift from the global one, and Claude Code would still load the global `/implement`, so never add one.

## Route by situation

- **New feature or Slice**: `/grill-with-docs` → `/to-spec` (a GitHub issue) → `/to-tickets` (sub-issues with blocking edges), in one unbroken session. `/to-tickets` adds a blocking edge between two tickets that would edit the same hand-written file, even with no logical dependency (`docs/agents/parallel-tickets.md`), so the Spec frontier never offers both at once. The user types `/to-spec` and `/to-tickets` (the agent cannot invoke them): end the grill by asking for `/to-spec`, and the published spec by asking for `/to-tickets #N`.
  - A Slice in sales, purchasing, cash or stock: read **Checklist paritas** in `docs/research/accurate-ux.md` before the first question; its `Belum` rows are the candidates, and its verdicts (adopt, adapt, reject, surpass) are already decided.
  - A question only runnable code can settle (a state model, a UI to look at): `/handoff` out, `/prototype` in a fresh session, `/handoff` back, then carry on.
  - Facts to gather from docs or standards (a tax rule, an API): `/research` in the background, then bring its file into the grilling.
  - **Ticket size** (what `/to-tickets`' "a single fresh context window" means here): a run spends about 190k tokens of context before its first edit (median of the 25 runs of Slice #134–#154; 73k of it before reading anything), already past the ~150k smart zone of `/ask-matt`, so every extra ticket pays that again. Claude Code's default auto-compact (Auto, a 400K window less its 33K buffer) compacts a run near 366k; compacting is designed behaviour, and its cost is re-reading the files the rest of the ticket needs. A ticket that adds a Source Document or a master carries its core path only (lifecycle, journal, the guard its concurrency test proves, a plain form), and its tax-rule variants, print, list, and links from other documents come as follow-up vertical tickets. That core path still costs one context window, with or without lines: every new document or master of Slice #134–#154 compacted once mid-work, at the backend→frontend boundary (#137, #141, #163 without lines; #138, #145, #147, #148, #149, #186 with), and cutting it further would be horizontal, so the run accepts that one compaction. A rule, a report, or a follow-up ticket stays whole: #140, #142, #146, #187–#189 and #194 never compacted, and #150–#153, #159 and #161 only after their commit. A rule that changes two documents at once compacts like a new one (#162).
  - An existing ticket found too big: `/to-tickets #N` on it, then close `#N` pointing at its replacements and move every blocking edge on `#N` to the replacement that edge really needs. No new grilling: the spec already holds the decisions.
- **A module too big and foggy for one grilling** (e.g. `procurement` or `inventory` from nothing): `/wayfinder`, then join the main flow at `/to-spec` once the map clears.
- **A ticket**: the user runs `/implement #N` in a fresh session, one ticket per run. A single ticket already reaches the auto-compact point (near 366k, see **Ticket size**) or comes close, so a second one in the same run compacts in the middle of a ticket. If the user passes several (`/implement #N #M`), name that risk once and do as they choose: one commit per ticket, seams confirmed once for all, one PR. Asked in other words ("kerjakan #N"), read `~/.agents/skills/implement/SKILL.md` and follow it the same way. Before the first step read `docs/agents/implement.md` (this repo's additions to `/implement`); once the review fixes are committed, `docs/agents/after-implement.md`.
- **"PR #N sudah dimerge, lanjutkan"** in a session that already built a ticket: hand over (`docs/agents/after-implement.md`, step 4) instead of starting the next ticket here.
- **A PR that conflicts with `origin/main`**, or **two open tickets to compare**: `docs/agents/parallel-tickets.md`.
- **A bug or flaky test**: `/diagnosing-bugs` until one command goes **red** on it, then fix it as a ticket.
- **An issue that arrived raw** (a bug report or request nobody grilled): `/triage`. Never triage tickets `/to-tickets` filed; they are agent-ready already.
- **A Slice's last ticket merged**: `/retro` over the Slice's sessions (start by checking the previous retro's incidents stayed fixed; its PR also brings the **Checklist paritas** status in `docs/research/accurate-ux.md` up to date), then `/improve-codebase-architecture` on the modules the Slice touched, before `/grill-with-docs` for the next Slice. A ticket that went sideways gets `/retro` in its own session first.

`/implement-spec` is not used here: its parallel implementers can't stop to confirm seams with the user, which is the check Slice 3 lacked.

## Changing these docs

A rule added to this file or any file it points at names the sentence it replaces or removes, in the commit message; where nothing can go, the message says why. A retro that only adds is how the workflow grew to one file every run read whole (retro #151).

## Why

Slice 3 (#55–#58) was built code-first in sessions that ran unrelated tickets one after another and compacted up to eight times, until the workflow was lost from context. A human-started `/implement` keeps each run inside a fresh context, and the checks in `scripts/verify.sh` and CI hold what prose alone did not. Related tickets run together held once (#81–#83 in PR #86), but in Slice #93 two of three shared runs compacted (#100+#101 and #109+#111, both near 366k tokens), so one ticket per run is the default again.
