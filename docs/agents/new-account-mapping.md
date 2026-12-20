# A new Account Mapping

The touch points of a ticket that adds an Account Mapping code (`SALES_DISCOUNT` #150 was the last; `PPH23_PREPAID` #149 before it). Open only the files listed here: finding them by grep cost #150 a full `scripts/verify.sh` run, which failed on three tests that list Accounts.

**Done when** each row below has a diff, or a line in the PR naming why the code needs none, and `cd backend && go test ./internal/platform/httpserver/` is green before the first `scripts/verify.sh`.

## Backend

- **Migration** `backend/db/migrations/NNNNN_finance_<code>_mapping.sql`: replaces `fin_account_mappings_code_check` with the longer list; Down puts the old list back. Number it above `origin/main`'s highest (`scripts/check-migrations.mjs`).
- **Catalog** `backend/internal/modules/finance/account_mappings.go`: the `AccountMapping<Name>` constant and its `accountMappingCodes` entry (label, `accountTypes`, `costCenterFree`, requirement text). The "active Akun Detail of these types" rule is `IsActiveLeafOfAny` in `account_refs.go`; a new type list goes through it, never a second copy.
- **Test world** `backend/internal/app/apptest/apptest.go`: a `World` Account for the code and its entry in the map of mapped codes, which `Unmapped` leaves out. The Account then appears in every list of Accounts, so add its code to `worldLeafCodes` (`backend/internal/platform/httpserver/fixture_test.go`).
- **Account lists** held against the world: `worldLeafCodes` serves `manual_journals_test.go` and `reports_test.go`; the revenue list of `items_test.go` is still written by hand, so a Revenue Account needs its code there too.
- **Posting**: the journal line carries `Mapping: finance.AccountMapping<Name>`; the Posting Engine answers `ACCOUNT_MAPPING_MISSING` when the code is unmapped. Test that refusal with the `Unmapped` option.
- **Order of codes**: `account_mappings_test.go` asserts the catalog order (`TestAdministratorMapsRetainedEarningsToAnEligibleAccount`).

## Contract and frontend

- `api/openapi.yaml`: the `AccountMappingCode` enum, its description and `x-enum-varnames`; then `go generate ./...` and `npm run gen:api`.
- `accountMappings.codes.<CODE>` in `frontend/src/lib/messages.ts` (label and hint, the typed `Record` fails to compile without it), and a case in `frontend/src/pages/AccountMappingsPage.test.tsx`.

## Docs

`GLOSSARY.md`: the code under **Account Mapping** with its Label UI.
