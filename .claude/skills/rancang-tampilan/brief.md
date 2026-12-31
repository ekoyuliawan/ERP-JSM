# Brief: <name>

Copied to `.scratch/<name>/brief.md` by step 1 of the skill, and given to both judges.

## What is judged

<What it is, and whether it is drawn or built.> Boards: `<folder>`. Styles: `<file>`. Pictures: `<folder>/<board>-<width>x<height>.png`. A drawing has sample data and controls that are not wired.

## The product and its users

- A single-company ERP in Indonesian for a services company (security, cleaning, drivers, uniforms). Modules: <from `frontend/src/lib/navigation.ts`, with the number of pages>. Domain words: `GLOSSARY.md`.
- Finance and administration staff enter and check documents for most of an eight-hour day, with mouse and keyboard. An accountant posts and closes periods. A director looks for a few minutes a day.
- A document goes Draf, Diajukan, Diposting, Dibatalkan. A posted one is never edited: a mistake is voided and made again. Posting writes a balanced journal.
- Daily work this design serves: <each task with its count a day, such as "enter 10 to 60 invoices of 1 to 60 lines">.
- Built with React and Ant Design by a very small team.
- What the user asked for, liked and refused: <the lines of step 2>.

## Windows

Desktop screens in Indonesia, <month and year, from gs.statcounter.com>: <the five largest with their share>. The browser takes 110 to 130px of the height, so the windows are 1024x700, 1200x700, 1280x600, 1366x650, 1440x900, 1536x750 and 1920x950. Full design from 1200px, usable from 1024px.

## Worst data

Names of <100> characters without a space, amounts of <13> digits, <60> lines, and nothing at all. <Limits read from `api/openapi.yaml`.>

**Ordinary data is the company's own shape**: numbers in the server's format with the longest code in use, a row of each status, names of three to five words. <The longest code, number and name in use, from the company's lists in the project folder; written here, never in the repo.>

## Rubric

Score every item from 0 to 4: 4 genuinely excellent, 3 good with minor gaps, 2 partial with real gaps, 1 weak, 0 absent. A drawing cannot prove a behaviour: score what is designed, and list what is missing as a finding.

**Nielsen (40)**: the ten heuristics, by `.claude/skills/impeccable/reference/critique-rubric.md`.

**ERP (48)**:

| | Aspect | What it asks |
| --- | --- | --- |
| E1 | Density | How much work fits in the windows above, against what the job needs |
| E2 | Tables | Finding a record, comparing rows and amounts, sorting, columns, acting on several |
| E3 | Data entry | Speed with the keyboard, defaults, lines, totals in view, mistakes caught early |
| E4 | Navigation | Reaching any page, knowing where you are, room for new modules |
| E5 | Accounting control | Status, what Posting will do, who did what, the danger of steps that cannot be undone |
| E6 | Eight-hour comfort | Glare, saturation, jumps of contrast, parts that move or flash under the pointer, visual noise |
| E7 | Colour | One meaning each, never colour alone, enough and not too much |
| E8 | Typography | Sizes, weights, numerals, hierarchy, Indonesian labels |
| E9 | States | Empty, loading, failed, no permission, disabled, chosen, invalid, pointed at, focused, opened |
| E10 | Accessibility | WCAG 2.2 AA |
| E11 | Windows and zoom | The seven windows, 200% zoom, text spacing |
| E12 | Reach | Whether it carries reports, masters, settings and long forms, and a small team can build and keep it with Ant Design |

**Technical (20)**: accessibility, performance, theming, responsive design and integrity of the implementation, by `.claude/skills/impeccable/reference/audit.md`.

**Tidiness (16, passed or not by itself, outside the 108)**: each of the four at least 3. A page type that fails sets the score of its item.

| | Aspect | What it asks |
| --- | --- | --- |
| T1 | Room | Point 8 of "What every 4B screen keeps" in `docs/agents/ui-ticket.md`, measured in pixels |
| T2 | Alignment | Edges, baselines, columns and icons that should share a line do |
| T3 | Rhythm | What belongs together stands closer than what does not; no hole, and no part that floats |
| T4 | Consistency | The same part looks and stands the same on every page, dialogs and messages included |

Tidiness of an application is scored in every state of E9, not at rest alone. A score rests on what was used: an item whose states nobody tried is at most 2.

**Character** (no score): this company's own premium tool, or a template, a marketing page, an entertainment app?
