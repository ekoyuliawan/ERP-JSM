# A new Source Document

The touch points of a ticket that adds a Source Document (Saldo Awal Piutang #147 was the last; Customer Payment, Nota Kredit and the others follow the same route). Take the **Sales Invoice** as the pattern and open only the files listed here: the same walk across ~25 files cost #147 ~450k characters of reads. The lifecycle itself (draft → submit → post → void, Journal, Document Sequence) is ADR 0015's, so read it before the first line.

**Done when** each row below has a diff, or a line in the PR naming why the document needs none.

## Backend

- **Migration** `backend/db/migrations/NNNNN_<module>_<name>.sql`: tables, permissions `<doc>.create/read/submit/post/void` for ADMINISTRATOR, the Document Sequence, any Account Mapping code. Number it above `origin/main`'s highest (`scripts/check-migrations.mjs`).
- **Queries** `backend/internal/modules/<module>/store/queries/<doc>.sql`, then `sqlc generate`.
- **Module code** `backend/internal/modules/<module>/<doc>.go` (draft rules, reads, form options) and `<doc>_lifecycle.go` (the `finance.DocumentAdapter`: submit and post checks, the Journal). Reads that return the audit trail go through `readWithTrail`.
- **Registration**: the adapter passed to `finance.New` in `backend/internal/app/app.go` (a document `finance` owns itself, such as Kas Keluar, is registered inside `finance.New` instead); its `DocumentType` in `backend/internal/modules/core/document_sequence.go`.
- **HTTP**: `api/openapi.yaml` first, then `go generate ./...`, then `backend/internal/httpapi/<doc>.go`.
- **Tests**: the generic suites (`sourceDocuments` in `backend/internal/app/lifecycle_test.go`, `documentKinds` in `backend/internal/platform/httpserver/documents_test.go`) take one entry for the new document; its own rules get a file at the same seams (`httpserver/<doc>_test.go`, plus a concurrency test in `app/` when Posting takes a lock).

## Frontend

- `npm run gen:api` after the OpenAPI change.
- **Registry**: an `adapter(...)` in `frontend/src/lib/sourceDocuments.ts` (routes, permissions, label), entries in `frontend/src/lib/queryKeys.ts` and `frontend/src/router.tsx`, a menu item in `frontend/src/lib/navigation.ts`, a row for its Permissions in `frontend/src/lib/permissionTable.ts`, texts in `frontend/src/lib/messages.ts`, the permissions in `frontend/src/test/auth.ts`.
- **Pages**: a list, a form and a detail page built on the shared modules (document list, lined document form, document lifecycle), never restyled.
- **Tests**: a case in `frontend/guardrails/offered-in.test.ts`, the fixtures in `frontend/src/test/documents.ts`, its `everyDocument` entry in `frontend/src/pages/DocumentList.test.tsx`, a test file per page through `renderApp`, its entry in `documents` of `frontend/e2e/visits.ts` (what the page checks open and `npm run shoot` photographs).

## Docs

`GLOSSARY.md` (the document's term and Label UI). An ADR only where the document changes its decision (e.g. a new control account under ADR 0013); the new document is not added to an ADR's Status line or list of examples (`docs/agents/domain.md`).
