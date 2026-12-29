# A ticket that changes what a screen looks like

`docs/agents/implement.md` routes here. The look is the user's choice: **4B** (ADR 0024, chosen 28 December 2026). A screen is done when it looks like its 4B picture, not only when its tests pass: #265 and #271 passed every check and review, yet the list came out with four rows of filters for one in the picture and 57px table rows for its 44px (#307), because nobody had opened the picture.

## 4B

- **Pictures**, one PNG per board: `/mnt/project-files/desain-opsi/gambar-4b/<board>.png` in a cloud thread of the Project. On the laptop, the page "Opsi 4B hasil audit" of the user's private canvas, https://claude.ai/artifact/L96WjrBVAiZUo911Tf1ihi#page-opsi-4b. They are 1440 × 900 unless the name ends in a width (`Daftar-1280` is 1280 × 600). They stay out of this repo, which is public.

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
3. A row of a table is one line of text: 36px, and 30px where the window is at most 760px high. A long name ends in an ellipsis and is whole on hover and on focus; an amount is never cut or broken, and its column holds 13 digits.
4. What a User chose, such as a hidden column, wins over what the width of the window would hide, and the control that shows the choice shows what is true.
5. The bar at the foot of a form wraps instead of pushing its buttons out, tried with 13 digits from 1024 to 1440px.
6. No table moves while the User works in it: what belongs to the active line has a fixed place outside the rows.
7. Text is 13px or larger, and its contrast at least 4.5:1.

## Design skills copied from others

`ui-research`, `emil-design-eng`, `learn-taste`, `impeccable` and `frontend-design` help, and lose wherever they differ from this file, `GLOSSARY.md` or `coding-standards.md`:

- `frontend-design` asks for a distinctive palette and typeface and for aesthetic risk. Here the look is 4B; it applies only in `/rancang-tampilan`, the skill that made 4B and replaces it when the user asks for a new look.
- `emil-design-eng` writes CSS or a motion library. Here use Ant Design's components and tokens first, and add no library for motion.
- `learn-taste` (runs only when the user types `/learn-taste`) writes `DESIGN.md`. Here its approved rules go in this file or `coding-standards.md`.
- Some name sibling skills that are not copied (`choreograph`, `gestures`, `improve-animations`, `pick-ui-library`, `animate-expo`, `animation-vocabulary`); go on without them.

## Beside the steps of `/implement`

1. **Before the first test**, open the boards of the page. Something the ticket asks for that no board has a place for (#271: the month buttons) is a question for the user (**Seams** in `docs/agents/implement.md`), with where you would put it on the board.
2. **Before the review**, shoot the page with `npm run shoot -- <route or address>` in `frontend/` (1440 × 900 and 1200px into `.scratch/`, answered with the data of the page checks, without a build or backend; a new route first needs its entry in `frontend/e2e/visits.ts`), and compare it with the board part by part: frame, title, filters, table, status, totals, spacing, and the seven points above. **Done when every difference is fixed or listed in the PR under "Selisih dari 4B" with its reason.**
3. **A ticket that adds or redraws the reference image of a page type** (list, detail, form, master, report, Beranda, login) also gets both of these. A ticket that repeats a finished pattern stops at step 2.
   - **Worst-case data**, with the `break-ui` skill, through the fixtures in `frontend/e2e/` instead of its toggle: a 100-character name without spaces, 13-digit amounts, 60 lines (`npm run shoot -- <route> --keadaan terburuk`), nothing at all (`--keadaan kosong`). Each real break is fixed and becomes a check in the `frontend/e2e/pages-*.spec.ts` of its page type, so the tickets after it are held without the skill.
   - **A Tampilan review**, with the prompt below. It is the PR's one reviewer (**Code review** in `docs/agents/implement.md`) when only the look changes; when the change needs that reviewer for its behaviour or risk, the thread answers the prompt itself. One round: a fresh reviewer always finds something else (three rounds on F2 went 29, 29, 31 of 40).

   **Done when the PR body has a section "Uji tampilan" that says under `break-ui` and under `Tinjauan Tampilan`, in those words, what each found and what became of it**, or "tidak ada temuan". #519 was merged with neither done, and its PR did not say so.

4. **Reference images**, below, before the PR.

### Prompt of the Tampilan reviewer

Give it the paths of your screenshots (both widths, and the loading, empty and failed states: `--keadaan memuat`, `kosong`, `gagal`), of the boards and of the ticket, then:

> You are the TAMPILAN reviewer of a screen of a B2B ERP. Read-only: edit nothing, start no agents. Read `.claude/skills/impeccable/reference/operate.md`, `.claude/skills/impeccable/reference/critique-rubric.md` and "What every 4B screen keeps" in `docs/agents/ui-ticket.md`, and look at every picture. Report (a) each visible difference from the 4B board, with what it costs the user; (b) what slows down or misleads the person doing this screen's daily work. Name the picture and the place for each finding and rate it P0 (blocks the work), P1 (serious) or P2. The 4B look, the labels of `GLOSSARY.md` and Ant Design tokens are decided: propose fixes inside them. Under 500 words.

P0 and P1 are fixed on the branch; P2 follows **Findings** in `docs/agents/implement.md`.

## Reference images

CI compares each page type with `frontend/e2e/reference-images/`, and only its runner draws those images: fonts render differently elsewhere. Opening the PR without them failed the first CI run of all four tickets that changed one (#264, #265, #266, #271).

1. After the commit of the review fixes, push the branch and run `gh workflow run reference-images.yml --ref <branch>`; it takes about a minute and a half, beside `scripts/verify.sh static`.
2. `gh run list --workflow reference-images.yml --branch <branch> --limit 1` gives the run. Its step "Images that differ from the branch" names what changed; nothing there means nothing to commit.
3. Otherwise empty the snapshots folder (`gh run download` does not overwrite), then `gh run download <run-id> -n reference-images -D frontend/e2e/reference-images`, and look at each changed image, beside the 4B board too. In a cloud container the download needs `*.blob.core.windows.net` among the environment's allowed domains; without it, ask the user to add it.
4. Commit them once `scripts/verify.sh static` has finished, and give the reason in the PR. No stage of it reads the images, so a commit of images alone needs no second run.

When the `e2e` job still fails on an image, the same four steps redraw it.
