# Page tests in a cloud thread

`docs/agents/implement.md` and `docs/agents/ui-ticket.md` route here: what running and writing the tests of `frontend/e2e/pages-*.spec.ts` taught, which their headers do not say.

## Run them

- In `frontend/`: `npm run build`, then `npx vite preview --port 8080` in the background, then `E2E_BASE_URL=http://localhost:8080 npm run e2e -- <file> -g <name> --trace off`. Read the build's output: when `tsc` fails, the preview goes on serving the old build.
- Stop the preview by the PID of its `node`; it outlives its `npx`. Build no new `dist` while tests run. `scripts/red.sh` leaves a `dist` of the broken code: build again.
- All of `pages-*` takes more than ten minutes. Run one file at a time, two at most; with three, tests fail from load alone.
- **Width of text**: the CI runner draws text a few pixels wider. Measure with `FONTCONFIG_FILE=$PWD/e2e/fontconfig-cloud.conf`, and leave 3% of room in a table. Unset the variable afterwards: an empty one takes every font away. Not for `pages-frame`, whose print tests then fail.
- A shared row, list or form component also runs `pages-frame` (axe on every page) before the push; a dialog also runs `pages-form` and `pages-list`. `vitest run FormPage` misses the `*Copy.test.tsx` files.
- A test that fails here and not in CI: run it on `main` before you look for its cause in your change.
- A file in `frontend/.scratch` is linted, and a temporary spec in `e2e/` is compiled: move both away before `scripts/verify.sh static`.

## Write them

- The clock stands still. The router's scroll waits on a timer: `page.clock.runFor(1_000)` before you test it. The first focus of a form does not (#839).
- A click on a dialog or menu that just opened can miss, because the box is still growing (#723). Wait for the animation. For a click that got lost in CI, read its `box` in `trace.zip` of the artifact `playwright-report-<n>` before you run anything again.
- "Clicking the checkbox did not change its state" in a panel that just opened is no lost click: AntD's `CSSMotion` holds the old content for some milliseconds between two steps of its animation (#836). Use `click()`, then `toBeChecked`, which waits; `check()` and `uncheck()` ask at once.
- A tooltip on its way out still counts as visible, so `toBeVisible` passes just before it is gone (red once in CI on #817). That it stays open is asked of its trigger: `toHaveAccessibleDescription`.
- A list loading again refuses clicks under its spinner: wait until `.ant-spin-spinning` is gone.
- A new visit of a route that has one goes last in `e2e/visits.ts`: many tests take the first. A new state has an address of its own.
- Every state a check has not seen counts as unseen: pointed at, refused, loading, on paper. Green means no finding outside `e2e/spacing/sapuan-sisa.ts`, not no defect. A PR that fixes one removes its row.
- jsdom loads no CSS: position, stacking and Shift+Tab are tested in `e2e`.

## Change a width

- **Lists**: `useListView` hides columns by the widest content they may hold and brings back what fits this page; `useFittedColumns` shares the room left. A narrower column can let an optional one in, which then cuts a name. Compare the column heads of every list at 1280 and 1366px with `main`. The arrangement at 1366px stays; under 1200px a list may scroll sideways.
- **Forms**: the widths of the head's fields are in `theme.ts`; run all of `pages-form`. The order of `fields` is the order on the screen, since focus and error links follow it. A field of the head has `data-field`, or the list of errors cannot name it.
- **Details**: a line is two lines of text at most.
- **Paper**: A4 leaves 718px. Print with `page.pdf()` from a window of 1366 × 650 and read the sheets with the helper in `frontend/e2e/pdf.ts`. `overflow: auto` and a `tfoot` drawn as a row group drop the last row on paper only. A number in a list is marked `isNumber`, so that it does not break.
- **CSS**: AntD writes `border` again on hover. `:not(:has())` raises specificity: wrap it in `:where()`.

## CI

- A new push cancels the run of the commit before it, and that run's `backend`, `frontend` and `e2e` then look failed. Judge the last commit only (`scripts/ci-status.sh <N>`).
- A pale colour that changes stays under the threshold of the image comparison: delete the images it touches, push, then draw them again.
- `e2e/smoke.spec.ts` needs a real server and is not among `pages-*`. Changed words of a report, or a changed way to add a master, turn it red in CI only: search it for the old words.
- A field added to the head of a form, or moved, also changes `e2e/nvda/tasks.ts`; no check says so.
