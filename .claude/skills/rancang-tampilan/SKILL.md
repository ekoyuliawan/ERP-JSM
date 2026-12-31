---
name: rancang-tampilan
description: Design the look of this ERP and prove it with a scored audit. Use when the user asks for a new look, design options, a new page type or a redesigned flow ("rancang tampilan", "opsi desain"), or for a UI/UX audit of mockups or of the application ("audit UI/UX"). A ticket that builds an approved picture uses docs/agents/ui-ticket.md instead.
---

# Rancang tampilan

How the 4B look was made on 28 December 2026. Option 4 pleased the eye and scored 50 of 108 as a tool for accounting; four rounds later it scored 94, and the user asked for this way of working as the standard. Two rules carried it:

- **Taste proposes, the audit decides.** What the user likes goes when the audit shows that it costs work, and they are told so.
- **The hand that draws never scores.**

## Choose the path

| The user asks for | Steps |
| --- | --- |
| A new look for the whole application | All |
| A new page type or a redesigned flow inside the approved look | 1, 3 to 8. The options are arrangements of the parts in `docs/agents/ui-ticket.md`, not new looks |
| An audit of what exists | 1, 6, then the report of step 8. Redraw only when asked |

Run it on Opus with effort High at least, Xhigh where High fell short (the user's rule for design work). Work in `.scratch/<name>/`, and copy boards, reports and pictures to a folder of `/mnt/project-files/` as they are made: the clone does not last. This repo is public, so boards, pictures, the company logo and the user's own screenshots stay out of it.

## 1. Brief

Copy [`brief.md`](brief.md) and fill it: what is designed, who uses it, their day in numbers, the windows they have, the worst data the API accepts. **Done when no `<…>` is left and every number names its source.**

## 2. Taste

Study every example the user sent and write five to eight lines: what they like, what they refuse, and which of it would tire someone who works in it for eight hours. Send those lines with the options, so one answer corrects both. `/learn-taste` runs only when the user types it.

## 3. Research

`ui-research`, on how tools for the same job solve it: at least three (Odoo, SAP Fiori, Business Central, Xero, Accurate) and one guideline that rests on data. Free sources only; the user refused paid galleries. **Done when each borrowed pattern has a line: the product, what it solves there, and where it goes here.**

## 4. Options

Draw two to four that differ in structure (where the menu is, what fills the window, where totals and actions stay), because options that differ in colour teach nothing. Each shows the same screens (Beranda, list, detail, form) with the same data as full-size HTML, side by side on one canvas (an Artifact). `frontend-design` helps with direction, `dataviz` before any chart or large figure.

Numbers are permanent: a later round goes on counting. Recommend one, and ask once with a decision card. "None of these" returns to step 2 with what the answer taught: 4B came from the second round.

## 5. Boards for the work

Redraw the choice as boards that flex with the window and hold the whole job. Most findings of the first audit were screens nobody had drawn. **Done when each of these is a board, or is named with the reason it is not needed:**

- a list, and the same list filtered, with rows chosen, at its densest, and with a hundred-letter name
- a detail, the long one of 60 lines, and the check before Posting with the journal it will write
- Void, and a document sent back, each with its reason
- a form, the form with errors, a form of the widest table
- a master, Role or settings, a report, Beranda, printing
- empty, loading, failed, no permission, and the messages after an action
- the menu with every module, search, and help with the shortcuts

The figures are true to each other: totals add up, journals balance, tax follows from its base. A judge recomputes them.

Then measure and mend before anyone judges:

```bash
node .claude/skills/rancang-tampilan/scripts/ukur.cjs <folder of boards> --akar <root selector>
```

It takes about two seconds a board. It reports what a picture hides at the seven windows of the brief: rows in view, cut amounts, overlaps, controls out of reach, covered focus, contrast, axe, zoom 200% and text spacing. A capital kind (`ANGKA TERPOTONG`) is a defect until you have looked at it: a static board with an open list or dialog reports the focus it covers.

**An application is used, not only looked at.** When what is judged is built, run `npm run sweep` in `frontend/` too (its header says how; the whole takes about a quarter of an hour, so give it the background): it points at, focuses and presses what a board only draws, and measures the page in each state. On 31 December 2026 the user found in minutes a table that shook under the pointer, a panel stuck to its button, a message run into the keys below it, and a number over a name, in an application scored 81 of 108: every tool and judge had seen it at rest, with short data.

## 6. Audit

Two judges at once, as subagents with a fresh context: one for the design, one who measures. This skill asks for them; the limit of one reviewer is for a PR. Their prompts, the scoring and the shape of a report are in [`judges.md`](judges.md). **Done when both reports are files, all 31 items have a score with its reason, and every finding has a place, a measured number or a picture, and a priority.**

## 7. Redraw, score again

1. Fix every P0 and P1, and every P2 without a written reason to leave it. Where a finding goes against the user's taste, follow the finding and note it for step 8.
2. Measure each fix with the worst data of the brief, the fixes a judge proposed included: two of the last three P2s of 4B were judge's fixes that had only been drawn with sample figures.
3. Score again (**Later rounds** in `judges.md`).

**Stop** when no P0 or P1 is left, the score is at least 90 of 108, and Tidiness passes. Stop also when a round gains under three points or after the fifth, and say which it was: a fresh reader always finds something else.

## 8. Report and hand over

Tell the user, in their words: the score before and after, what was dropped although they liked it and why, what the application cannot do yet, and what boards cannot prove (keyboard in the live application, a screen reader, the office printer, JSM staff). Then one decision card. **The application's code waits for the yes.**

After the yes:

1. An ADR for what was decided, and `docs/agents/ui-ticket.md` rewritten for it: the table of boards and what every screen keeps. Typeface, colours and sizes stay in the theme file only.
2. One PNG per board, in the project folder that `ui-ticket.md` names.
3. `/to-spec` and `/to-tickets` by `docs/agents/workflow.md`. Each behaviour that a board could not prove becomes an acceptance criterion of the ticket that builds it.
4. The last ticket scores the built application by the same rubric, with one fresh judge in one round (#540). Until then the score belongs to the drawing, and the report says so.
