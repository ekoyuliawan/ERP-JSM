package httpserver_test

import (
	"context"
	"encoding/json"
	"net/http"
	"reflect"
	"slices"
	"strings"
	"sync"
	"testing"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/httpapi/gen"
)

// The Journal Entry a SUBMITTED document would post, seen before its Posting (#531, ADR 0019).

type journalPreview struct {
	EntryDate string           `json:"entry_date"`
	Lines     []map[string]any `json:"lines"`
}

type previewedDocument struct {
	Version int    `json:"version"`
	Status  string `json:"status"`
	Trail   struct {
		JournalEntry *journalPreview `json:"journal_entry"`
	} `json:"trail"`
}

// preview reads the journal preview of the document id of d.
func (d documentClient) preview(t *testing.T, baseURL string, cookie *http.Cookie, id string) response {
	t.Helper()
	return call(t, http.MethodGet, baseURL+string(d)+"/"+id+"/journal-preview", nil, cookie)
}

// databaseText is every row of every table, so that a request that writes anything is caught.
func (w world) databaseText(t *testing.T) string {
	t.Helper()
	ctx := context.Background()
	rows, err := w.Pool.Query(ctx, "SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename")
	if err != nil {
		t.Fatalf("list tables: %v", err)
	}
	var tables []string
	for rows.Next() {
		var name string
		if err := rows.Scan(&name); err != nil {
			t.Fatalf("scan table: %v", err)
		}
		tables = append(tables, name)
	}
	if err := rows.Err(); err != nil {
		t.Fatalf("list tables: %v", err)
	}
	var all strings.Builder
	for _, table := range tables {
		// Reading a session slides its expiry, which is not the preview's writing.
		if table == "core_sessions" {
			continue
		}
		var text string
		query := "SELECT coalesce(md5(string_agg(x.row, ',' ORDER BY x.row)), '') FROM (SELECT t::text AS row FROM " + table + " t) x"
		if err := w.Pool.QueryRow(ctx, query).Scan(&text); err != nil {
			t.Fatalf("read %s: %v", table, err)
		}
		all.WriteString(table + "=" + text + " ")
	}
	return all.String()
}

// exec changes the database behind the application, to break what a submitted document passed.
func (w world) exec(t *testing.T, query string, args ...any) {
	t.Helper()
	if _, err := w.Pool.Exec(context.Background(), query, args...); err != nil {
		t.Fatalf("%s: %v", query, err)
	}
}

func wantProblem(t *testing.T, res response, status int, code string) {
	t.Helper()
	if res.status != status || res.problemCode(t) != code {
		t.Errorf("status %d, body %s; want %d %s", res.status, res.body, status, code)
	}
}

// previewKind is one Source Document: it saves a draft of its own and answers it.
type previewKind struct {
	client documentClient
	draft  func(t *testing.T, p paying) previewedDraft
}

type previewedDraft struct {
	ID      string `json:"id"`
	Version int    `json:"version"`
}

func draftOf(client documentClient, body func(t *testing.T, p paying) map[string]any) previewKind {
	return previewKind{client: client, draft: func(t *testing.T, p paying) previewedDraft {
		t.Helper()
		b := body(t, p)
		return decodeInto[previewedDraft](t, client.mustCreate(t, p.srv.URL, p.admin, b))
	}}
}

// previewKinds is one draft of every Source Document, keyed by its collection.
func previewKinds() []previewKind {
	const day = "2026-03-10"
	return []previewKind{
		draftOf(manualJournals, func(t *testing.T, p paying) map[string]any {
			return journalBody(day, "Koreksi", line(p.cash, "DEBIT", "1600"), line(p.openingEquity, "CREDIT", "1600"))
		}),
		draftOf(salesInvoices, func(t *testing.T, p paying) map[string]any {
			return p.invoiceBody(day, "2026-04-09",
				invoiceLine(p.jasa, "2", "6200000", &p.ppn), invoiceLine(p.jasa, "1", "400000", nil))
		}),
		draftOf(customerDeposits, func(t *testing.T, p paying) map[string]any {
			return p.customerDepositBody(day, "2000000", &p.ppn)
		}),
		draftOf(customerPayments, func(t *testing.T, p paying) map[string]any {
			invoice := p.postedPlainInvoice(t, "2026-03-01", "1000")
			return paymentBody(p.sinar, p.bank, day, "4000", invoiceAllocation(invoice, "1000"))
		}),
		draftOf(creditNotes, func(t *testing.T, p paying) map[string]any {
			invoice := p.postedPlainInvoice(t, "2026-03-02", "1000")
			return creditNoteBody(invoice, day, "Batal", cancelLine(1, "500"))
		}),
		draftOf(customerRefunds, func(t *testing.T, p paying) map[string]any {
			p.postedReceipt(t, p.bank, "2026-03-05", "9000",
				invoiceAllocation(p.postedPlainInvoice(t, "2026-03-03", "100"), "100"))
			return refundBody(p.sinar, p.bank, day, "700")
		}),
		draftOf(openingReceivables, func(t *testing.T, p paying) map[string]any {
			return openingBody("2026-01-01", openingLine(p.sinar, "LAMA-1", "2025-12-01", "2026-04-10", "800", "0"))
		}),
		draftOf(apBills, func(t *testing.T, p paying) map[string]any {
			return apBillBody(p.v, "TAG-9", day, day, apLine(p.salaries, "Jasa", "1", "900000", &p.ppn))
		}),
		draftOf(vendorDeposits, func(t *testing.T, p paying) map[string]any {
			return depositBody(p.v, "UM-1", day, "1000000", &p.ppn)
		}),
		draftOf(vendorPayments, func(t *testing.T, p paying) map[string]any {
			bill := p.bill(t, p.v, "TAG-1", "2026-03-04", "2026-04-30", "900")
			return vendorPaymentBody(p.v, p.bank, day, vendorAllocation(bill.ID, "900"))
		}),
		draftOf(openingPayables, func(t *testing.T, p paying) map[string]any {
			return openingBody("2026-01-01", oldBillLine(p.v, "LAMA-2", "2025-12-02", "2026-01-16", "1200"))
		}),
		draftOf(cashReceipts, func(t *testing.T, p paying) map[string]any {
			return kasMasuk.body(p.bank, day, "Koperasi",
				withCostCenter(kasMasuk.line(kasMasuk.passing(p.world), "1300", "Iuran"), p.bpo))
		}),
		draftOf(cashDisbursements, func(t *testing.T, p paying) map[string]any {
			return kasKeluar.body(p.bank, day, "Koperasi",
				withCostCenter(kasKeluar.line(kasKeluar.passing(p.world), "1300", "Iuran"), p.bpo))
		}),
		draftOf(cashTransfers, func(t *testing.T, p paying) map[string]any {
			asset := p.createBankAsset(t, "1102", "Bank Mandiri")
			other := createCashAccount(t, p.served, bca("MDR", asset))
			return transferBody(p.bank, other, day, "1500")
		}),
	}
}

// documentCollections are the collections of the contract that post, one for every Source Document.
func documentCollections(t *testing.T) []string {
	t.Helper()
	spec, err := gen.GetSpec()
	if err != nil {
		t.Fatalf("read the contract: %v", err)
	}
	var collections []string
	for path := range spec.Paths.Map() {
		if rest, ok := strings.CutSuffix(path, "/post"); ok {
			collections = append(collections, rest[:strings.LastIndex(rest, "/")])
		}
	}
	slices.Sort(collections)
	return collections
}

func TestThePreviewOfEverySourceDocumentIsTheJournalItsPostingWritesAndWritesNothing(t *testing.T) {
	kinds := previewKinds()
	covered := make([]string, len(kinds))
	for i, k := range kinds {
		covered[i] = string(k.client)
	}
	slices.Sort(covered)
	if want := documentCollections(t); !slices.Equal(covered, want) {
		t.Fatalf("Source Documents previewed = %v, want every one that posts: %v", covered, want)
	}

	for _, kind := range kinds {
		t.Run(strings.TrimPrefix(string(kind.client), "/api/v1/"), func(t *testing.T) {
			p := payingOn15April(t)
			draft := kind.draft(t, p)

			notYet := kind.client.preview(t, p.srv.URL, p.admin, draft.ID)
			wantProblem(t, notYet, http.StatusConflict, "VERSION_CONFLICT")

			submitted := decodeInto[previewedDocument](t,
				kind.client.mustTransition(t, p.srv.URL, p.admin, "submit", draft.ID, draft.Version))
			before := p.databaseText(t)
			res := kind.client.preview(t, p.srv.URL, p.admin, draft.ID)
			if res.status != http.StatusOK {
				t.Fatalf("preview: status %d, want 200; body %s", res.status, res.body)
			}
			if after := p.databaseText(t); after != before {
				t.Errorf("the preview wrote to the database:\nbefore %s\nafter  %s", before, after)
			}
			var preview journalPreview
			if err := json.Unmarshal(res.body, &preview); err != nil {
				t.Fatalf("decode preview: %v", err)
			}

			posted := decodeInto[previewedDocument](t,
				kind.client.mustTransition(t, p.srv.URL, p.admin, "post", draft.ID, submitted.Version))
			entry := posted.Trail.JournalEntry
			if entry == nil {
				t.Fatalf("posted document has no Journal Entry")
			}
			if preview.EntryDate != entry.EntryDate {
				t.Errorf("preview dated %s, the Journal Entry %s", preview.EntryDate, entry.EntryDate)
			}
			if !reflect.DeepEqual(preview.Lines, entry.Lines) {
				t.Errorf("preview lines = %v\nJournal Entry lines = %v", preview.Lines, entry.Lines)
			}

			wantProblem(t, kind.client.preview(t, p.srv.URL, p.admin, draft.ID), http.StatusConflict, "VERSION_CONFLICT")
		})
	}
}

func TestThePreviewOfADocumentThatPostingWouldRefuseAnswersItsViolationsAndTakesNoNumber(t *testing.T) {
	cases := map[string]struct {
		break_ func(t *testing.T, w world)
		code   string
	}{
		"closed period": {code: "FISCAL_PERIOD_CLOSED", break_: func(t *testing.T, w world) {
			w.exec(t, "UPDATE fin_fiscal_periods SET status = 'CLOSED', closed_at = now(), closed_by_user_id = $1 WHERE start_date = '2026-03-01'", w.By())
		}},
		"unmapped account": {code: "ACCOUNT_MAPPING_MISSING", break_: func(t *testing.T, w world) {
			w.exec(t, "DELETE FROM fin_account_mappings WHERE code = 'PPN_OUT'")
		}},
		"required cost center": {code: "DIMENSION_REQUIRED", break_: func(t *testing.T, w world) {
			w.exec(t, "UPDATE fin_accounts SET is_cost_center_required = true WHERE id = $1", w.revenue.ID)
		}},
	}
	for name, c := range cases {
		t.Run(name, func(t *testing.T) {
			w := listWorld(t)
			line := invoiceLine(w.jasa, "1", "1000000", &w.ppn)
			delete(line, "cost_center_id")
			draft := decodeInto[salesInvoice](t, salesInvoices.mustCreate(t, w.srv.URL, w.admin, w.invoiceBody("2026-03-10", "2026-04-09", line)))
			submitted := decodeInto[previewedDocument](t,
				salesInvoices.mustTransition(t, w.srv.URL, w.admin, "submit", draft.ID, draft.Version))
			c.break_(t, w)

			preview := salesInvoices.preview(t, w.srv.URL, w.admin, draft.ID)
			post := salesInvoices.transition(t, w.srv.URL, w.admin, "post", draft.ID, submitted.Version)

			wantProblem(t, preview, http.StatusUnprocessableEntity, c.code)
			// The problem names the address it answered, the only part that may differ.
			got := strings.ReplaceAll(string(preview.body), "/journal-preview", "")
			if want := strings.ReplaceAll(string(post.body), "/post", ""); got != want {
				t.Errorf("preview answered %s\nposting answered %s", preview.body, post.body)
			}
		})
	}
}

func TestPreviewingTakesNoNumberFromTheSequence(t *testing.T) {
	w := listWorld(t)
	first := w.draftInvoice(t, w.sinar.ID, "2026-03-10", "2026-04-09", "1000")
	second := w.draftInvoice(t, w.sinar.ID, "2026-03-11", "2026-04-10", "2000")
	for _, draft := range []salesInvoice{first, second} {
		salesInvoices.mustTransition(t, w.srv.URL, w.admin, "submit", draft.ID, draft.Version)
	}
	for range 3 {
		if res := salesInvoices.preview(t, w.srv.URL, w.admin, first.ID); res.status != http.StatusOK {
			t.Fatalf("preview: status %d; body %s", res.status, res.body)
		}
	}
	posted := decodeInto[submittedInvoice](t, salesInvoices.mustTransition(t, w.srv.URL, w.admin, "post", second.ID, second.Version+1))
	if got := valueOf(posted.Number); got != "INV/2026/03/0001" {
		t.Errorf("number = %s, want INV/2026/03/0001", got)
	}
}

func TestWhoeverMayReadADocumentMayPreviewItsJournal(t *testing.T) {
	w := listWorld(t)
	draft := w.draftInvoice(t, w.sinar.ID, "2026-03-10", "2026-04-09", "1000")
	salesInvoices.mustTransition(t, w.srv.URL, w.admin, "submit", draft.ID, draft.Version)
	grantUser(t, w.Pool, "baca@jsm.co.id", map[string][]string{"Baca Uji": {"sales_invoice.read"}})
	grantUser(t, w.Pool, "lain@jsm.co.id", map[string][]string{"Lain Uji": {"ap_bill.read"}})

	if res := salesInvoices.preview(t, w.srv.URL, loginAs(t, w.srv.URL, "baca@jsm.co.id"), draft.ID); res.status != http.StatusOK {
		t.Errorf("reader: status %d, body %s", res.status, res.body)
	}
	wantProblem(t, salesInvoices.preview(t, w.srv.URL, loginAs(t, w.srv.URL, "lain@jsm.co.id"), draft.ID), http.StatusForbidden, "PERMISSION_DENIED")
	wantProblem(t, call(t, http.MethodGet, w.srv.URL+string(salesInvoices)+"/"+draft.ID+"/journal-preview", nil), http.StatusUnauthorized, "UNAUTHENTICATED")
	wantProblem(t, salesInvoices.preview(t, w.srv.URL, w.admin, "019fb000-0000-7000-8000-000000000000"), http.StatusNotFound, "NOT_FOUND")
}

// A preview takes the locks its Posting takes, here the two Cash Accounts FOR UPDATE, which a
// Posting the other way round also asks for.
func TestPreviewingTransfersWhileTheyArePostedNeverLocksEitherOut(t *testing.T) {
	p := payingOn15April(t)
	asset := p.createBankAsset(t, "1102", "Bank Mandiri")
	other := createCashAccount(t, p.served, bca("MDR", asset))
	submit := func(body map[string]any) previewedDraft {
		t.Helper()
		draft := decodeInto[previewedDraft](t, cashTransfers.mustCreate(t, p.srv.URL, p.admin, body))
		return decodeInto[previewedDraft](t,
			cashTransfers.mustTransition(t, p.srv.URL, p.admin, "submit", draft.ID, draft.Version))
	}
	funds := submit(transferBody(p.bank, other, "2026-03-10", "5000"))
	cashTransfers.mustTransition(t, p.srv.URL, p.admin, "post", funds.ID, funds.Version)
	transfers := []previewedDraft{
		submit(transferBody(p.bank, other, "2026-03-10", "1000")),
		submit(transferBody(other, p.bank, "2026-03-10", "1000")),
	}

	var wg sync.WaitGroup
	for _, transfer := range transfers {
		for range 3 {
			wg.Go(func() {
				// Until the Posting is through, after which there is nothing left to preview.
				for range 500 {
					res := cashTransfers.preview(t, p.srv.URL, p.admin, transfer.ID)
					if res.status == http.StatusConflict {
						return
					}
					if res.status != http.StatusOK {
						t.Errorf("preview: status %d, body %s", res.status, res.body)
						return
					}
				}
			})
		}
		wg.Go(func() {
			res := cashTransfers.transition(t, p.srv.URL, p.admin, "post", transfer.ID, transfer.Version)
			if res.status != http.StatusOK {
				t.Errorf("post: status %d, body %s", res.status, res.body)
			}
		})
	}
	wg.Wait()
}
