# A ticket that changes what a screen looks like

`docs/agents/implement.md` routes here. The look is the user's choice: **Klasik** (#263). A screen is done when it looks like Klasik, not only when its tests pass: #265 and #271 passed every check and review, yet the list came out with four rows of filters for Klasik's one (#307), because nobody had opened the picture.

After the first demo the user found the result too plain (28 December 2026): the palette and the arrangement stay, and everything on them is to be comfortable to read and operate, contemporary, with icons throughout that do not distract. The values below are from that audit.

## Klasik

- **Pictures**: the reference images in `frontend/e2e/reference-images/`, one for each page type. The pictures of #263 on `gambar/263-klasik` show the palette and the arrangement only; they are older than the values below.
- **Values**: `frontend/src/theme.ts` holds the tokens. What a token cannot say:
  - A list or a report stands on one card on the grey layout; below 1200px the card takes the width of the window. A row of one line is 49px. A final total keeps its double rule.
  - An isian has a box around it. In a line grid the cell is the box, and the grid stays denser than the page.
  - A status is a pill: icon, words and a soft wash of its colour.
  - A page and a kind of record have one icon, given in `frontend/src/lib/navigation.ts` and shown in the menu, beside the title and on its lists of links. An icon always stands beside its words, except the search, help and Hapus buttons, which carry an `aria-label`.
  - An empty isian says what to do ("Pilih", "Isi"), not its label again.
- **Prototype F2**, which the tickets of #262 name as "Acuan susunan", was written into them before the user chose. Where the two differ, Klasik wins. For a screen Klasik does not show (master, report, Beranda), take the arrangement from F2's README and the look from the Klasik picture nearest to it. F2's style sheets and components are long and their code is not copied, so leave them unread.

## Design skills copied from others

`ui-research`, `emil-design-eng`, `learn-taste` and `frontend-design` help, and lose wherever they differ from this file, `GLOSSARY.md` or `coding-standards.md`:

- `frontend-design` asks for a distinctive palette and typeface and for aesthetic risk. Here the look is Klasik; it applies only where the user asks for a new look.
- `emil-design-eng` writes CSS or a motion library. Here use Ant Design's components and tokens first, and add no library for motion.
- `learn-taste` (runs only when the user types `/learn-taste`) writes `DESIGN.md`. Here its approved rules go in this file or `coding-standards.md`.
- Some name sibling skills that are not copied (`choreograph`, `gestures`, `improve-animations`, `pick-ui-library`, `animate-expo`, `animation-vocabulary`); go on without them.

## Beside the steps of `/implement`

1. **Before the first test**, open the picture nearest to the ticket's page. Something the ticket asks for that the picture has no place for (#271: the month buttons) is a question for the user (**Seams** in `docs/agents/implement.md`), with where you would put it in the picture.
2. **Before the review**, shoot the page with `npm run shoot -- <route or address>` in `frontend/` (1440 × 900 and 1200px into `.scratch/`, answered with the data of the page checks, without a build or backend; a new route first needs its entry in `frontend/e2e/visits.ts`), and compare it with the picture part by part: frame, filters, table, status, totals, spacing. **Done when every difference is fixed or listed in the PR under "Selisih dari Klasik" with its reason.**
3. **A ticket that adds or redraws the reference image of a page type** (list, detail, form, master, report, Beranda, login) also gets both of these. A ticket that repeats a finished pattern stops at step 2.
   - **Worst-case data**, with the `break-ui` skill, through the fixtures in `frontend/e2e/` instead of its toggle: a 100-character name without spaces, 13-digit amounts, 60 lines (`npm run shoot -- <route> --keadaan terburuk`), nothing at all (`--keadaan kosong`). Each real break is fixed and becomes a check in the `frontend/e2e/pages-*.spec.ts` of its page type, so the tickets after it are held without the skill.
   - **A Tampilan review**, with the prompt below. It is the PR's one reviewer (**Code review** in `docs/agents/implement.md`) when only the look changes; when the change needs that reviewer for its behaviour or risk, the thread answers the prompt itself. One round: a fresh reviewer always finds something else (three rounds on F2 went 29, 29, 31 of 40).
4. **Reference images**, below, before the PR.

### Prompt of the Tampilan reviewer

Give it the paths of your screenshots (both widths, and the loading, empty and failed states: `--keadaan memuat`, `kosong`, `gagal`), of the Klasik picture and of the ticket, then:

> You are the TAMPILAN reviewer of a screen of a B2B ERP. Read-only: edit nothing, start no agents. Read `.claude/skills/impeccable/reference/operate.md` and `.claude/skills/impeccable/reference/critique-rubric.md`, and look at every picture. Report (a) each visible difference from the Klasik picture, with what it costs the user; (b) what slows down or misleads the person doing this screen's daily work. Name the picture and the place for each finding and rate it P0 (blocks the work), P1 (serious) or P2. The Klasik look, the labels of `GLOSSARY.md` and Ant Design tokens are decided: propose fixes inside them. Under 500 words.

P0 and P1 are fixed on the branch; P2 follows **Findings** in `docs/agents/implement.md`.

## Reference images

CI compares each page type with `frontend/e2e/reference-images/`, and only its runner draws those images: fonts render differently elsewhere. Opening the PR without them failed the first CI run of all four tickets that changed one (#264, #265, #266, #271).

1. After the commit of the review fixes, push the branch and run `gh workflow run reference-images.yml --ref <branch>`; it takes about a minute and a half, beside `scripts/verify.sh static`.
2. `gh run list --workflow reference-images.yml --branch <branch> --limit 1` gives the run. Its step "Images that differ from the branch" names what changed; nothing there means nothing to commit.
3. Otherwise empty the snapshots folder (`gh run download` does not overwrite), then `gh run download <run-id> -n reference-images -D frontend/e2e/reference-images`, and look at each changed image, beside Klasik too. In a cloud container the download needs `*.blob.core.windows.net` among the environment's allowed domains; without it, ask the user to add it.
4. Commit them once `scripts/verify.sh static` has finished, and give the reason in the PR. No stage of it reads the images, so a commit of images alone needs no second run.

When the `e2e` job still fails on an image, the same four steps redraw it.
