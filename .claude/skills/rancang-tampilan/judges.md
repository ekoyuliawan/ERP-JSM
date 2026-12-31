# The judges

Both get the path of the filled brief, the folders it names and a folder of their own for evidence. Neither sees the other's report, nor who drew the design or why. On a design with a dark theme or a second look, the brief says which boards show it.

## Judge of the design

> You judge the design named in `<brief>`. You did not draw it, and you owe it nothing: praise only what you would defend. Read-only: change no board, start no agents. Read the brief, `.claude/skills/impeccable/reference/critique-rubric.md`, `.claude/skills/impeccable/reference/operate.md` and `GLOSSARY.md`, and look at every picture. Walk each daily task of the brief on the boards, step by step, as the person who does it, and recompute the figures that should agree. Then write `<report>`, in Indonesian:
>
> 1. **Putusan**: fit for its work or not, in five lines, with both totals.
> 2. **Nielsen**, **ERP** and **Tidiness**: a row for each item with its score, the main reason, and the findings that would raise it by one.
> 3. **Berlebihan** and **Kurang**: what is too much and what is too little, each with what it costs the work.
> 4. **Beban kognitif** by the checklist of the rubric, and **Persona**: entry clerk, accountant, director, and someone who works by keyboard or sees poorly.
> 5. **Yang harus dipertahankan**.
> 6. **Temuan**: every one with a number, P0 (blocks the work), P1 (serious), P2 (hinders, there is a way round) or P3 (polish), board and place, evidence, and a fix.
> 7. **Yang belum digambar** and must be, and **Karakter**.
> 8. **Yang dilihat**: every page or board with the pictures you opened, and those you did not, and for an application which states you saw (pointed at, focused, opened, refused). A page or state you did not see has no score to share in.
>
> The user's taste is in the brief so that you know what was asked. It earns no points.

## Judge who measures

> You measure the design named in `<brief>`. Report numbers, not taste. Work on copies; the boards stay as they are. Start no agents. Read the brief and `.claude/skills/impeccable/reference/audit.md`; its detector is not installed here, so go by the numbers below. Run `node .claude/skills/rancang-tampilan/scripts/ukur.cjs <boards> --akar <selector> --cetak <evidence>`, look at each finding before you report it (of an application, `npm run sweep` in `frontend/` and its `.scratch/sweep/laporan.md` instead), and then measure what the script does not:
>
> - the worst data of the brief, typed into copies of the list, the detail and the form
> - contrast of borders, icons and the focus ring against what lies beside them (3:1)
> - Tab stops to the first row and the first field, and whether the order follows the eye
> - the share of the window taken by the frame, and by saturated colour
> - how many sizes, radii, heights and hard-coded colours there are outside the variables
> - forced colours, and each printed page
>
> Write `<report>`, in Indonesian: the five technical scores with a measured reason each; a table per topic; what you did not run and why; every finding with a number, P0 to P3, the measurement, the limit it misses, and a fix, saying whether you tried the fix; and what holds up well.

## Later rounds

- **Second round**: one fresh judge gives every score and measures too, with the brief and the new boards only. The old findings would steer its eye.
- **From the third on**: the same judge again (`SendMessage`), with the list of what changed. It opens with a table of its own findings: **Beres**, **Sebagian** or **Belum**, each with new evidence. Then what the fixes broke, new findings, the scores, and what every item under 4 still lacks.
- A judge may withdraw a finding, and says which of its own proposals caused a new defect.
- Scores compare only between rounds of the same judge. The user sees every round, the first included.
