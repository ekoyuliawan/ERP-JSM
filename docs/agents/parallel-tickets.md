# Parallel tickets and merging `origin/main`

`docs/agents/workflow.md` routes here: comparing two open tickets, or a PR that conflicts with `origin/main`.

## Parallel tickets

Two tickets run side by side only when they edit no common hand-written file; generated files merge cleanly once their sources do. Before recommending a ticket while another is open (claimed or in a PR), list both tickets' touch points (`docs/agents/new-source-document.md` for a Source Document) and compare. They **collide**, and run one after the other, when both:

- add a Source Document, a master or a page: they share the registries (`sourceDocuments.ts`, `queryKeys.ts`, `router.tsx`, `navigation.ts`, `permissionTable.ts`, `messages/index.ts`, `test/auth.ts`, the generic test suites);
- change the same module's lifecycle, Posting or the same `Service` file;
- change the same GLOSSARY entry or ADR decision.

Compare with the files of every **open PR** too (`gh api 'repos/{owner}/{repo}/pulls/<N>/files?per_page=100' --jq '.[].filename'`), not only with what its ticket planned: #684 was built while #741 was mending the same test, and its PR was thrown away.

A collision is named in the recommendation with the shared files, and the second ticket waits for the first PR to merge. Two PRs that still conflict are merged one at a time: squash-merge the first, let the second's session merge `origin/main`, then merge it once its checks are green again.

One CI run takes 16 jobs and GitHub Free runs 20 at once, so at most three PRs wait on CI together: other tickets go on, and their push waits its turn. A ticket whose blocker has merged starts at once.

## Merging `origin/main`

A PR conflicts when a parallel ticket merged first; tickets of one Slice share `api/openapi.yaml`, `messages/index.ts`, `queryKeys.ts`, `router.tsx`, `navigation.ts`, `permissionTable.ts`, `GLOSSARY.md` and the migration folder.

- Registry files (`messages/index.ts`, `queryKeys.ts`, `router.tsx`, `navigation.ts`, `permissionTable.ts`, `test/auth.ts`, `GLOSSARY.md`): keep both sides' entries. Sources (`api/openapi.yaml`, `*.sql`): resolve by hand.
- Generated files (`*.gen.go`, `*.sql.go`, `schema.d.ts`, `backend/internal/httpapi/gen/openapi.yaml`): `git checkout --theirs` them, then regenerate from the merged sources with `sqlc generate` and `go generate ./...` in `backend`, and `npm run gen:api` in `frontend`.
- Migrations: `node scripts/check-migrations.mjs origin/main` after every merge; it names a version two branches took, and `verify.sh` and CI run it too.
- Checks: a merge whose conflicts were only registry or generated files is **done when** `go build ./...`, `npm run typecheck` and `npm run lint` pass; push it and CI runs the suite. A conflict in logic, or a rule that changed under the ticket, also gets the test files of the code it touched before the push.
