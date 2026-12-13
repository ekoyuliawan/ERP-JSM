# Engineering Workflow

Every change in this repo travels the skills' **main flow**. The skills hold the method; this file holds the route and what this repo adds to it. `/ask-matt` maps every flow when a situation fits none below.

## Route by situation

- **New feature or Slice**: `/grill-with-docs` → `/to-spec` (a GitHub issue) → `/to-tickets` (sub-issues with blocking edges), in one unbroken session. A feature that fits one session goes straight to the ticket steps below; otherwise each ticket runs in a fresh session (`/clear` between tickets), working from the ticket and its spec.
- **A ticket** ("PR #N sudah dimerge, lanjutkan" means the next unblocked ticket): run the `/implement` steps.
- **A bug or flaky test**: `/diagnosing-bugs` until one command goes **red** on it, then fix it inside the ticket steps.
- **After every build**, and above all one that went sideways: `/retro` in the same session, before `/clear`.

## Ticket steps

Each step ends on the line in bold.

1. **Read the ticket.** Fetch the issue and its spec with `gh`, state its title, and read the ADRs and `GLOSSARY.md` terms it touches. Create one branch for the ticket. **Done when the acceptance criteria are listed as the checklist for this run.**
2. **Agree the seams.** Propose the seams under test (backend: the HTTP API in `internal/platform/httpserver` and a module's public `Service`; frontend: a page through `renderApp` with MSW), each with one line on what it catches and what it misses. Ask the user and wait for the answer. **Done when the user has confirmed the seams.**
3. **Drive `/tdd`.** Run one vertical slice per acceptance criterion: write one test at an agreed seam, run it and see it go **red** for the right reason, then write the minimum code to turn it green. Run typecheck and the single test file every cycle. **Done when every acceptance criterion has a test that was seen red, then green.**
4. **Verify.** Run the full deterministic verification in `CLAUDE.md`, backend and frontend, one after the other (run in parallel they starve each other and Vitest times out). **Done when both are green.**
5. **Commit** on the ticket branch, ending with `Closes #N`. **Done when `git status` is clean.**
6. **Run `/code-review`** with `main` as the fixed point: Standards and Spec run as two parallel subagents. Fix every finding test-first, commit the fixes on top, and verify again. **Done when each finding is fixed or answered in the PR.**
7. **Open the PR with `/pr`.** In Evidence, put the review summary and a red → green test run. **Done when the PR URL is printed.**

## Why

Slice 3 tickets #55–#58 were built code-first, with tests written afterwards and no review, so their tests were shaped by the code instead of by the spec. Seams confirmed up front and a red run before every green keep the tests honest, and the two-axis review catches the drift a single author misses.
