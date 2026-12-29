# Walking one cycle through the screens

`docs/agents/workflow.md` routes here when a Slice has no ticket left for an agent, before its retro, and before a demo. The tests check one page or one rule at a time, on made-up answers. This walk is the first time the whole Slice runs on one database: after the nine tickets of #488, each with green checks and "belum dicoba di aplikasi", it took 22 minutes and found #512, #513 and #514.

## Start the application (cloud)

The production image does not build in a cloud container (`go mod download` fails inside it), so build outside it, after `scripts/cloud-setup.sh`:

```bash
export COMPOSE_PROJECT_NAME=erp-uji TZ=Asia/Jakarta ERP_APP_ORIGIN=http://localhost:8080 \
  ERP_DATABASE_URL='postgres://erp:erp@localhost:5432/erp?sslmode=disable'
docker compose up -d --wait db
(cd frontend && npm run build)
cp -r frontend/dist/. backend/internal/platform/web/dist/
(cd backend && go build -o /tmp/erp-api ./cmd/api)
/tmp/erp-api migrate up
echo uji-password-yang-panjang | /tmp/erp-api provision --legal-name "PT Uji Siklus" \
  --npwp 0123456789012345 --base-currency IDR --admin-email admin@uji.test
(setsid nohup /tmp/erp-api serve >/tmp/erp-api.log 2>&1 </dev/null &)
```

A new database holds no Bagan Akun, no Pemetaan Akun and no master records: enter them first, through their pages. Drive the browser with one Playwright process that stays open between steps, kept in `.scratch/`. #555 makes that driver part of the repo.

## Walk

Use fictional data, and type into the forms as staff would.

1. **From the opening balances to Jurnal Penutup**, every document of the cycle, those of earlier Slices too. The chain a Slice adds is walked partly settled, fully settled and voided.
2. **Refusals**: a Void that another document blocks, a date in a closed Periode Fiskal, a required field left empty and then filled by the form itself.
3. **Prints**: save as PDF each print the Slice added or changed, with the fullest usual data (logo, contact, signatory, a deduction, three lines), and look at every page.
4. **Roles**: submit as one User and post as another, neither an Administrator.
5. **Figures**: the reports agree with each other and with the documents, on screen and in Excel.
6. **Gaps**: name what a Finance clerk would still do outside the application. The seven features of #488 were missing until someone walked the cycle, and the user had asked for some of them before.

**Done when** each point was walked or is reported as not tried, each defect is an issue labelled `needs-triage`, and the gaps are in the report to the user. Stop the server and the database afterwards.
