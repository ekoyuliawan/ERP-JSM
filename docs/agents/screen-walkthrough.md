# Walking one cycle through the screens

`docs/agents/workflow.md` routes here when a Slice has no ticket left for an agent, before its retro, and before a demo. The tests check one page or one rule at a time, on made-up answers. This walk is the first time the whole Slice runs on one database: after the nine tickets of #488, each with green checks and "belum dicoba di aplikasi", it took 22 minutes and found #512, #513 and #514.

## Start the application (cloud)

After `scripts/cloud-setup.sh`, two commands give the application on a new database with made-up data, and a browser already signed in:

```bash
scripts/walk-app.sh                   # database, build, server, `npm run walk:seed`
(cd frontend && npm run walk)         # stays open: run it in the background
```

`npm run walk` takes the body of an async function and runs it in that browser; `h`, `m` (`messages`), `expect` and `store` are in scope, and `return` gives the answer. Its header and `h` in `frontend/e2e/walk/drive.ts` say what each helper does; extend them there instead of writing a throwaway driver.

```bash
curl -s --noproxy 127.0.0.1 --data-binary @- http://127.0.0.1:9333/ <<'JS'
await h.as('pengaju'); await h.visit(m.nav.sales, m.nav.salesInvoices); return h.text();
JS
```

`h.as('admin' | 'pengaju' | 'akuntan' | 'pemeriksa' | 'pimpinan')` switches User (the akuntan makes the Jurnal Umum and Saldo Awal, the pemeriksa, an Akuntan too, posts; the pimpinan approves what Persetujuan Dokumen requires, which the admin turns on); `frontend/e2e/walk/sample-invoice.walk` is one Faktur Penjualan made by the one and posted by the other. `scripts/walk-app.sh empty` leaves out the seed, for a walk that starts from another chart of accounts; `npm run walk:seed` then keeps that chart and adds the rest (`ERP_WALK_REVENUE=<kode>` names its revenue Akun). `scripts/walk-app.sh stop` stops the server and the browser and deletes that database.

## Walk

Use fictional data, and type into the forms as staff would.

1. **From the opening balances to Jurnal Penutup**, every document of the cycle, those of earlier Slices too. The chain a Slice adds is walked partly settled, fully settled and voided.
2. **Refusals**: a Void that another document blocks, a date in a closed Periode Fiskal, a required field left empty and then filled by the form itself.
3. **Prints**: save as PDF each print the Slice added or changed, with the fullest usual data (logo, contact, signatory, a deduction, three lines), and look at every page.
4. **Roles**: submit as one User and post as another, neither an Administrator.
5. **Figures**: the reports agree with each other and with the documents, on screen and in Excel.
6. **Gaps**: name what a Finance clerk would still do outside the application. The seven features of #488 were missing until someone walked the cycle, and the user had asked for some of them before.

**Done when** each point was walked or is reported as not tried, each defect is an issue labelled `needs-triage`, and the gaps are in the report to the user. Run `scripts/walk-app.sh stop` afterwards.
