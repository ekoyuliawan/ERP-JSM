# A ticket that changes what a screen looks like

`docs/agents/implement.md` routes here. The look is the user's choice: **4B** (ADR 0024), which every page has since #540. A screen is done when it looks like its 4B picture, not only when its tests pass (#307). The look as a whole is finished under **When the look is finished** below. Where a page differs from its board on purpose, the PR that built it says why under "Selisih dari 4B".

## 4B

- **Pictures**, one PNG per board: `/mnt/project-files/desain-opsi/gambar-4b/<board>.png` in a cloud thread of the Project. Without that folder, ask the user for it: it moves with the Project (`docs/agents/move-account.md`). They are 1440 × 900 unless the name ends in a width (`Daftar-1280` is 1280 × 600). They stay out of this repo, which is public.

  | Page                           | Boards                                                                             |
  | ------------------------------ | ---------------------------------------------------------------------------------- |
  | Frame and menu                 | Menu, PetaMenu (what each module holds; not a page)                                |
  | List                           | Daftar, Tagih, Pilih, Rapat, DaftarTerima, Daftar-1280, Rapat-1920                 |
  | Detail                         | Detail, Panjang, Periksa (Diajukan), Void, Kembali, Periksa-1280                   |
  | Form                           | Form, FormSalah, FormKembali, Penerimaan, Tagihan, Jurnal, Form-1280, Tagihan-1280 |
  | Master, Role                   | Pelanggan, Role                                                                    |
  | Report                         | LabaRugi, BukuBesar                                                                |
  | Beranda                        | Beranda, Beranda-1366                                                              |
  | Search, help, states, messages | Cari, CariAwal, CariKosong, Bantuan, Keadaan, Umpan                                |

- **Values**: `frontend/src/theme.ts`. A measurement no token says is in the board's source beside the pictures, `project/Galeri4B-<board>.dc.html` and `project/galeri-4b.css`: grep the class, read no file whole. Its code is not copied.
- **A page without a board** takes its arrangement from the board of its page type.
- **What a board shows and the application cannot do** (a count, a column, a button with no API) is left out unless the ticket names it, never drawn empty or with made-up data. The words of a board lose to the Label UI of `GLOSSARY.md`.
- **Behaviour stays**: addresses, shortcuts, confirmations and focus are those of the application, whatever the board shows, unless the ticket changes them.

### What every 4B screen keeps

1. At most one yellow button, the next step. Purple marks what is chosen or focused, and links; green, orange and red mark a state.
2. A list, a report and a form with lines are as tall as the window from 1024px: only the table scrolls, under its column heads and above its totals. Nothing covers the row in focus.
3. A row of a table is one line of text: 36px, and 30px where the window is at most 760px high. A long name ends in an ellipsis and is whole on hover and on focus; an amount is never cut or broken, and its column holds 13 digits. A code people match a line by, such as the Barang/Jasa code of a Faktur, is on screen in the second row under the name, never on hover or paper alone; where that row needs more room it runs under the empty second rows of the columns after it, and no row gets taller (2 January 2027, #834: the user left it to best practice).
4. What a User chose, such as a hidden column, wins over what the width of the window would hide, and the control that shows the choice shows what is true.
5. The bar at the foot of a form wraps instead of pushing its buttons out, tried with 13 digits from 1024 to 1440px.
6. Nothing moves or flashes under the pointer or the focus: a control and all around it keep their size and place while pointed at, focused and pressed, and what belongs to the active line of a table has a fixed place outside the rows. A border AntD draws on hover counts: take it away for `:hover` too.
7. Text is 13px or larger, and its contrast at least 4.5:1.
8. **Room**, at every window: the text of a box 8px or more from its sides (a key's name 5px) and 4px from its top and bottom; 16px between the contents of two columns; 8px between a label and the value beside it, and between two boxes; 4px between a line of text and the box over or under it; 6px between an icon and its word; 8px between an open menu or question and the edge of the window. A title stands nearer to what it names than to what comes before it. Left edges on a page are the same or 8px or more apart: 1 to 7px reads as a mistake. The foot of a list stands at the end of the window, also under three rows. What a button opens stands 4px or more from it, over or under it, and off the fields in the button's own row.
9. Ctrl P gives every row and column, and no button. Look at the paper itself (`page.pdf()`): a page shown as print on screen shows neither a head over the wrong column nor a row lost at a page's end.
10. A message of what is wrong names the field, in sight, and stands apart from what is always there, such as the keys that save. A field left empty is called wrong only once a save was asked for: a new form puts the focus on its first field, and a click anywhere else would light it red (31 December 2026).

### When the look is finished

The user found a look reported at 83 of 108 cramped and untidy (30 December 2026): "UI/UX adalah kesan pertama". The look is called finished, and JSM staff try it, when all three hold:

- 90 of 108 or more by the rubric of `.claude/skills/rancang-tampilan/brief.md`, from a judge who built none of it;
- its **Tidiness** passes, which no other score makes up for;
- the user says, after trying it, that it is fit.

A report to the user says "selesai" or "sudah rapi" only beside the states that were tried and those that were not.

**A defect the user or a judge found**: first make the sweep or a page check report its **kind** on every page, then fix the page; a kind that cannot be measured is named in the PR.

## Design skills copied from others

`ui-research`, `emil-design-eng`, `learn-taste`, `impeccable` and `frontend-design` help, and lose wherever they differ from this file, `GLOSSARY.md` or `coding-standards.md`:

- `frontend-design` asks for a distinctive palette and typeface and for aesthetic risk. Here the look is 4B; it applies only in `/rancang-tampilan`, the skill that made 4B and replaces it when the user asks for a new look.
- `emil-design-eng` writes CSS or a motion library. Here use Ant Design's components and tokens first, and add no library for motion.
- `learn-taste` (runs only when the user types `/learn-taste`) writes `DESIGN.md`. Here its approved rules go in this file or `coding-standards.md`.
- Some name sibling skills that are not copied (`choreograph`, `gestures`, `improve-animations`, `pick-ui-library`, `animate-expo`, `animation-vocabulary`, `review-animations`); go on without them. `break-ui` leaves motion to that last one, so here `npm run sweep` looks at it.

## Beside the steps of `/implement`

1. **Before the first test**, open the boards of the page. Something the ticket asks for that no board has a place for (#271: the month buttons) is a question for the user (**Seams** in `docs/agents/implement.md`), with where you would put it on the board.
2. **Before the review**, shoot the page with `npm run shoot -- <route or address>` in `frontend/` (1440 × 900, 1366 × 650, and 1200px into `.scratch/`, without a build or backend; a new route first needs its entry in `frontend/e2e/visits.ts`), and compare it with the board part by part: frame, title, filters, table, status, totals, room, and the points above. Shoot a list or a report with `--keadaan sedikit` too (three rows): a full one hides a foot that floats. Shoot what opens over the page too: dialogs, menus and Bantuan (#645). Room is also measured by `frontend/e2e/pages-spacing.spec.ts` on every page at 1366 × 650, at rest: a ticket that fixes some deletes its rows from `frontend/e2e/spacing/`, and lists none anew. CI's measures hold; `docs/agents/page-tests.md` says how to come near them, and what a changed width can break. **Done when every difference is fixed or listed in the PR under "Selisih dari 4B" with its reason.**
3. **Three checks more**, for every ticket that changes a look, also a small one:
   - **Use it**: `npm run sweep -- <part of the route>` in `frontend/` (faster with `E2E_BASE_URL` at a `vite preview`) points at, Tabs through and presses every kind of control, and saves an empty form; a changed shared component takes one page of each kind that holds it. The changed pages are enough: CI sweeps them all. Still pictures cannot show this. **Done when each finding of `.scratch/sweep/laporan.md` was looked at in its picture and is fixed, or named in the PR with why it stands.**
   - **Worst-case data**, on the pages the ticket changes (`npm run shoot -- <route> --keadaan terburuk`), with the `break-ui` skill, through the fixtures in `frontend/e2e/` instead of its toggle. **The picture holds what changed**, or it tests nothing: a changed message needs the state after a refused save, from `--keadaan ditolak` (a form filled with worst data, a head and a line isian emptied, then saved). `--jendela 1024x650` picks the windows, `--diajukan pengaju` or `pimpinan` shows a document or list as submitted. Every record of a fixture is one the server could return: a list holds a row of each status, a posted one has its number in the server's format, and a code is as long as the company's own (12 letters for a Rekening Kas/Bank, invented: this repo is public). Then: a 100-character name without spaces, 13-digit amounts, 60 lines, nothing at all (`--keadaan kosong`). Each real break is fixed and becomes a check in the `frontend/e2e/pages-*.spec.ts` of its page type.
   - **A Tampilan review**, with the prompt below, by the PR's one reviewer (**Code review** in `docs/agents/implement.md`), in one prompt with the review of behaviour when the change needs both. The builder does not review their own look (#518). One round: a fresh reviewer always finds something else.

   **Done when the PR body has a section "## Uji tampilan" with `sweep`, `break-ui` and `Tinjauan Tampilan`, each at the start of a line and followed by what it found and what became of it** (or "tidak ada temuan"), who reviewed, and which pictures were opened. `tests-gate` checks that it is written (`scripts/check-ui-evidence.mjs`). "Tidak dijalankan: <alasan>" passes only when no reference image changed, and never for "hanya teks" (#724).

4. **Reference images**, below.

### Prompt of the Tampilan reviewer

Give it the paths of your screenshots (both widths, and the loading, empty and failed states: `--keadaan memuat`, `kosong`, `gagal`), of `.scratch/sweep/` with its report, of the boards and of the ticket, then:

> You are the TAMPILAN reviewer of a screen of a B2B ERP. Read-only: edit nothing, start no agents. Read `.claude/skills/impeccable/reference/operate.md`, `.claude/skills/impeccable/reference/critique-rubric.md` and "What every 4B screen keeps" in `docs/agents/ui-ticket.md`, and look at every picture. Report (a) each visible difference from the 4B board, with what it costs the user; (b) what slows down or misleads the person doing this screen's daily work; (c) what is cramped, out of line, unevenly spaced or drawn differently from its sibling pages, with the distance in pixels. End with the list of the pictures you opened. Name the picture and the place for each finding and rate it P0 (blocks the work), P1 (serious) or P2. The 4B look, the labels of `GLOSSARY.md` and Ant Design tokens are decided: propose fixes inside them. Under 700 words.

P0 and P1 are fixed on the branch; P2 follows **Findings** in `docs/agents/implement.md`.

## Reference images

CI compares each page type with `frontend/e2e/reference-images/`, and only its runner draws those images: fonts render differently elsewhere.

Draw them before the PR is opened. A later push that changes the look draws them at once, without waiting for `e2e` to fail. A wide change's draft PR (**Full suite** in `docs/agents/implement.md`) draws them before it is marked ready.

1. After the commit of the review fixes, push the branch and run `gh workflow run reference-images.yml --ref <branch>`, beside `scripts/verify.sh static`.
2. `gh run list --workflow reference-images.yml --branch <branch> --limit 1` gives the run. Its step "Images that differ from the branch" names what changed; nothing there means nothing to commit.
3. Otherwise empty the snapshots folder (`gh run download` does not overwrite), then `gh run download <run-id> -n reference-images -D frontend/e2e/reference-images`, and look at each changed image, beside the 4B board too. In a cloud container the download needs `*.blob.core.windows.net` among the environment's allowed domains; without it, ask the user to add it.
4. Commit them once `scripts/verify.sh static` has finished, and give the reason in the PR. No stage of it reads the images, so a commit of images alone needs no second run.

An `e2e` job that still fails on an image is redrawn the same way.
