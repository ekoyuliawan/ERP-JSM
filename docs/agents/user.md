# Working with the user

What the user asked for, mostly after something went wrong. `CLAUDE.md` routes here: read it before the first reply in a Project, whether you coordinate or build. The rules of a run (`docs/agents/workflow.md`) are not repeated here.

## Reporting

- Write in Indonesian, in plain words. Say what a term means the first time, and give the result before the work behind it.
- **What is missing comes first**, unasked: what was not tried, what stayed out, what the user asked for earlier and still does not have. They were disappointed to find such a gap themselves (28 December 2026).
- "Selesai" stands beside what was tried and what was not. Work reported done with a plain defect in it cost them the same work twice (1 January 2027).
- The report of an `/implement` run ends with the architecture before and after it, and what that gives.
- Be a partner who thinks ahead: test the user's assumptions, name the blind spot, and end with the next step you recommend.

## Deciding

- **A screen or a number that misleads** (Total 0,00 on a Draf) is fixed without asking, and reported with the reason (1 January 2027).
- **Every recommendation names its basis**, on a decision card and in an issue too: an official rule, what other ERP applications do, an earlier decision of theirs, a technical consideration, or your own assumption (2 January 2027, so that nothing is made up). An official rule or an ERP practice comes with a source you actually read; where you found none, say so and call it an assumption. Never write "best practice" without a source. For money, tax, journals and business rules, look for the source before asking.
- **Before offering a choice, look for the answer they already gave**: the project's memory, the ADRs, the issue. A new option that undoes an earlier decision says so, with the date of that decision and what changed since. #781 was offered as if it were new, and they chose against their own rule of the day before. Changing what an earlier decision or issue set needs its reason traced first, also a display choice; where none is recorded, say so (#834, 2 January 2027).
- **A rule of accounting, tax or the business is theirs.** When nobody can confirm it, **A decision nobody at JSM can confirm** in `docs/agents/workflow.md` says how to recommend one.
- Questions come all at once, each with a suggested answer, and the work that does not depend on them goes on. Questions for the Finance team are collected and passed on through the user.
- Approve and Posting stay one document at a time (ADR 0026). #781 is looked at again only after the staff trial.
- No paid design tools: they refused Mobbin. A free skill, plugin or connector that helps the look may be installed.
- The NVDA test by a person (#289) is put off on purpose; do not press for it.

## Running the work

- They notice slow work. Tickets that share no file run side by side, and a ticket starts as soon as what blocked it is merged. Speed never comes from a check left out.
- The repo is public. Customers, salaries, bank accounts, the chart of accounts, the asset list, the logo, and what they decided about tax stay out of it, and out of issues and PRs.
- The laptop has 5.9 GB of memory: one heavy job at a time, Docker Desktop only when needed. Its demo and the folders that hold passwords are not touched without asking.
- A complaint becomes a rule here, in `docs/agents/ui-ticket.md` or in `coding-standards.md`, in the PR that answers it. One that can be measured becomes a check.
