# A new Source Document

The touch points of a ticket that adds a Source Document (Uang Muka Pelanggan #495 was the last). Take the **Sales Invoice** as the pattern, or the **AP Bill** in `procurement`, and open only the files listed here: the same walk across ~25 files cost #147 ~450k characters of reads. The lifecycle itself (draft → submit → post → void, Journal, Document Sequence) is ADR 0015's, so read it before the first line.

**Done when** each row below has a diff, or a line in the PR naming why the document needs none.

## Backend

- **Migration** `backend/db/migrations/NNNNN_<module>_<name>.sql`: tables, permissions `<doc>.create/read/submit/post/void` for ADMINISTRATOR and for the starting Roles the ticket names (`00078` completes only those nobody changed; a ticket that names none has a question for the user), the Document Sequence, any Account Mapping code, and on the document's table `returned_at`, `returned_by_user_id` and `return_reason` with their check (as in `00073`). Number it above `origin/main`'s highest (`scripts/check-migrations.mjs`).
- **Queries** `backend/internal/modules/<module>/store/queries/<doc>.sql`, then `sqlc generate`. For the last return (#532): the Get query selects the three columns, the Lock query `submitted_by_user_id`, the status change writes them on a return only, and the List query selects `returned`.
- **Module code** `backend/internal/modules/<module>/<doc>.go` (draft rules, reads, form options) and `<doc>_lifecycle.go` (the `finance.DocumentAdapter`: submit and post checks, the Journal). Reads that return the audit trail go through `readWithTrail`.
- **What another document left** (sisa tagihan, Kredit Pelanggan, Sisa uang muka, the balance of a Cash Account; later stock): a voided document stays in the ledger until its void date, so what is left may not go negative on **any** date from the document's own on, checked at Ajukan, at Posting and at a Void that gives less back. `finance.BackdatedViolation` holds it for bills and invoices; read its callers. A document that takes something off a Vendor bill or a Customer invoice is another branch of the view `prc_bill_reductions` or `sls_invoice_reductions`, which every reading of what is still owed goes through. Its kind is named too: in `invoiceReductions` on the sales side, and on the purchasing side in a kind column the view does not have yet, since `billReductions` and the payments a bill lists take every row for a Pembayaran Vendor. A new kind on the sales side also needs its POSTED refusal in `checkSalesInvoiceVoid`, since `VoidViolations` names the payments only. Payments shipped without it, which took #460, #462 and #463 to repair.
- **Registration**: the adapter passed to `finance.New` in `backend/internal/app/app.go` (a document `finance` owns itself, such as Kas Keluar, is registered inside `finance.New` instead); its `DocumentType` in `backend/internal/modules/core/document_sequence.go`.
- **HTTP**: `api/openapi.yaml` first, then `go generate ./...`, then `backend/internal/httpapi/<doc>.go`.
- **Tests**: the generic suites (`sourceDocuments` in `backend/internal/app/lifecycle_test.go`, `documentKinds` in `backend/internal/platform/httpserver/documents_test.go`) take one entry for the new document; its own rules get a file at the same seams (`httpserver/<doc>_test.go`, plus a concurrency test in `app/` when Posting takes a lock).

## Frontend

- `npm run gen:api` after the OpenAPI change.
- **Registry**: an `adapter(...)` in `frontend/src/lib/sourceDocuments.ts` (routes, permissions, label), entries in `frontend/src/lib/queryKeys.ts` and `frontend/src/router.tsx`, a menu item in `frontend/src/lib/navigation.ts`, a row for its Permissions in `frontend/src/lib/permissionTable.ts`, texts in its own `frontend/src/lib/messages/<key>.ts` with its line in `messages/index.ts`, the permissions in `frontend/src/test/auth.ts`.
- **Pages**: a list, a form and a detail page built on the shared modules (document list, lined document form, document lifecycle), never restyled.
- **Tests**: a case in `frontend/guardrails/offered-in.test.ts`, the fixtures in `frontend/src/test/documents.ts`, its `everyDocument` entry in `frontend/src/pages/DocumentList.test.tsx`, its menu entries in `frontend/src/components/AppShell.menu.test.tsx`, a test file per page through `renderApp`, its entry in `documents` of `frontend/e2e/visits.ts` (what the page checks open and `npm run shoot` photographs).

## Docs

`GLOSSARY.md` (the document's term and Label UI). An ADR only where the document changes its decision (e.g. a new control account under ADR 0013); the new document is not added to an ADR's Status line or list of examples (`docs/agents/domain.md`).
