// The Settlement shown and filtered by the lists of Faktur Penjualan, Tagihan Vendor and Uang Muka
// Vendor (spec #488, #492): the same figures as each document's page.
package httpserver_test

import (
	"net/http"
	"slices"
	"testing"

	"github.com/shopspring/decimal"
)

// rowSettlement is what a list row says of its Settlement, absent unless the document is POSTED.
type rowSettlement struct {
	Outstanding      *string `json:"outstanding"`
	SettlementStatus *string `json:"settlement_status"`
}

// String renders the row's Settlement as "outstanding status", or "-" when it has none.
func (s rowSettlement) String() string {
	if s.Outstanding == nil && s.SettlementStatus == nil {
		return "-"
	}
	return valueOf(s.Outstanding) + " " + valueOf(s.SettlementStatus)
}

// settledInvoices posts one Faktur Penjualan of each state of its Settlement, the latest dated first
// in the list, and returns their ids by state.
func (w world) settledInvoices(t *testing.T) map[string]string {
	t.Helper()
	bank := createCashAccount(t, w.served, bca("BCA", w.cash))
	unpaid := w.postedPlainInvoice(t, "2026-03-01", "1000000")
	partial := w.postedPlainInvoice(t, "2026-03-02", "2000000")
	paid := w.postedPlainInvoice(t, "2026-03-03", "3000000")
	cancelled := w.postedPlainInvoice(t, "2026-03-04", "4000000")
	reopened := w.postedPlainInvoice(t, "2026-03-05", "5000000")

	w.postedReceipt(t, bank, "2026-03-10", "3500000", invoiceAllocation(partial, "500000"), invoiceAllocation(paid, "3000000"))
	note := decodeInto[creditNote](t, creditNotes.mustCreate(t, w.srv.URL, w.admin,
		creditNoteBody(cancelled, "2026-03-11", "Jasa dibatalkan", cancelLine(1, "4000000"))))
	creditNotes.mustSubmitAndPost(t, w.srv.URL, w.admin, note.ID, note.Version)
	voided := w.postedReceipt(t, bank, "2026-03-12", "5000000", invoiceAllocation(reopened, "5000000"))
	customerPayments.mustVoid(t, w.srv.URL, w.admin, voided.ID, voided.Version, "2026-03-13", "Salah rekening")

	draft := decodeInto[salesInvoice](t, salesInvoices.mustCreate(t, w.srv.URL, w.admin,
		w.invoiceBody("2026-03-06", "2026-12-31", invoiceLine(w.jasa, "1", "6000000", nil))))
	gone := w.postedPlainInvoice(t, "2026-03-07", "7000000")
	salesInvoices.mustVoid(t, w.srv.URL, w.admin, gone.ID, gone.Version, "2026-03-14", "Salah pelanggan")

	return map[string]string{
		"unpaid": unpaid.ID, "partial": partial.ID, "paid": paid.ID, "cancelled": cancelled.ID,
		"reopened": reopened.ID, "draft": draft.ID, "voided": gone.ID,
	}
}

func TestTheSalesInvoiceListShowsTheSettlementOfEachPostedInvoiceAsItsPageDoes(t *testing.T) {
	w := newWorld(t)
	ids := w.settledInvoices(t)

	rows := map[string]rowSettlement{}
	for _, row := range listSalesInvoices(t, w.srv.URL, w.admin, "").Items {
		rows[row.ID] = row.rowSettlement
	}
	for state, want := range map[string]string{
		"unpaid":    "1000000 UNPAID",
		"partial":   "1500000 PARTIAL",
		"paid":      "0 PAID",
		"cancelled": "0 PAID",
		"reopened":  "5000000 UNPAID",
		"draft":     "-",
		"voided":    "-",
	} {
		if got := rows[ids[state]].String(); got != want {
			t.Errorf("row of the %s invoice = %q, want %q", state, got, want)
		}
	}
	for _, state := range []string{"unpaid", "partial", "paid", "cancelled", "reopened"} {
		detail := w.invoiceSettlement(t, submittedInvoice{ID: ids[state]})
		if got, want := rows[ids[state]].String(), detail.Outstanding+" "+detail.Status; got != want {
			t.Errorf("row of the %s invoice = %q, its page says %q", state, got, want)
		}
	}
}

func TestTheSalesInvoiceListFiltersBySettlementAndPagesWhatMatches(t *testing.T) {
	w := newWorld(t)
	ids := w.settledInvoices(t)

	for query, want := range map[string][]string{
		"?settlement_status=UNPAID":                              {"reopened", "unpaid"},
		"?settlement_status=PARTIAL":                             {"partial"},
		"?settlement_status=PAID":                                {"cancelled", "paid"},
		"?settlement_status=UNPAID&status=POSTED":                {"reopened", "unpaid"},
		"?settlement_status=UNPAID&status=DRAFT":                 {},
		"?settlement_status=UNPAID&invoice_date_from=2026-03-02": {"reopened"},
		"?settlement_status=PAID&page_size=1&page=2":             {"paid"},
	} {
		page := listSalesInvoices(t, w.srv.URL, w.admin, query)
		total := len(want)
		if query == "?settlement_status=PAID&page_size=1&page=2" {
			total = 2
		}
		if len(page.Items) != len(want) || page.Total != total {
			t.Errorf("list%s: %d rows of %d, want %v of %d", query, len(page.Items), page.Total, want, total)
			continue
		}
		for i, state := range want {
			if page.Items[i].ID != ids[state] {
				t.Errorf("list%s: row %d is %s, want the %s invoice", query, i, page.Items[i].DraftCode, state)
			}
		}
	}
	if res := call(t, http.MethodGet, w.srv.URL+"/api/v1/sales-invoices?settlement_status=OVERDUE", nil, w.admin); res.status != http.StatusBadRequest && res.status != http.StatusUnprocessableEntity {
		t.Errorf("unknown settlement_status: status %d, want it refused", res.status)
	}
}

func TestTheSettlementOfTheSalesInvoiceListAddsUpToTheReceivablesAging(t *testing.T) {
	w := newWorld(t)
	w.settledInvoices(t)

	sum := decimal.Zero
	for _, row := range listSalesInvoices(t, w.srv.URL, w.admin, "").Items {
		if row.Outstanding == nil {
			continue
		}
		outstanding, err := decimal.NewFromString(*row.Outstanding)
		if err != nil {
			t.Fatal(err)
		}
		sum = sum.Add(outstanding)
	}
	aging := w.agingOn(t, "2026-12-31")
	if got := aging.Totals.Buckets.Total; got != sum.String() {
		t.Errorf("Umur Piutang total = %s, the list's Sisa adds up to %s", got, sum)
	}
}

type billRow struct {
	ID string `json:"id"`
	rowSettlement
}

type billPage struct {
	Items []billRow `json:"items"`
	Total int       `json:"total"`
}

// billList reads the list of Tagihan Vendor or Uang Muka Vendor.
func (p paying) billList(t *testing.T, path documentClient, query string) billPage {
	t.Helper()
	res := call(t, http.MethodGet, p.srv.URL+string(path)+query, nil, p.admin)
	if res.status != http.StatusOK {
		t.Fatalf("list %s%s: status %d, want 200; body %s", path, query, res.status, res.body)
	}
	return decodeInto[billPage](t, res)
}

// billPageSettlement is what the page of a Tagihan Vendor or Uang Muka Vendor says of its
// Settlement, as its list renders it.
func (p paying) billPageSettlement(t *testing.T, path documentClient, id string) string {
	t.Helper()
	got := decodeInto[struct {
		Settlement *apBillSettlement `json:"settlement"`
	}](t, path.mustGet(t, p.srv.URL, p.admin, id)).Settlement
	return got.Outstanding + " " + got.Status
}

func TestTheAPBillListShowsAndFiltersTheSettlementAsItsPageDoes(t *testing.T) {
	p := newPaying(t)
	// A Uang Muka Vendor of 3000000 the bill below deducts.
	deposit, _ := p.paidDeposit(t, "DP-1", "2026-03-01", "3000000", nil, "2026-03-02")
	unpaid := p.bill(t, p.v, "INV-1", "2026-03-03", "2026-04-02", "1000000")
	partial := p.bill(t, p.v, "INV-2", "2026-03-04", "2026-04-03", "2000000")
	paid := p.bill(t, p.v, "INV-3", "2026-03-05", "2026-04-04", "3000000")
	reopened := p.bill(t, p.v, "INV-4", "2026-03-06", "2026-04-05", "4000000")
	// 10000000 less a deduction of 500000 and the deposit: 6500000 is owed.
	reducedBody := apBillBody(p.v, "INV-5", "2026-03-07", "2026-03-07", apLine(p.salaries, "Jasa", "1", "10000000", nil))
	reduced := p.postedAPBill(t, withDeposits(withDeductions(reducedBody, apDeduction(p.pph4Payable(t), "PPh 4 ayat (2)", "500000")), deduct(deposit, "3000000")))
	draft := p.createAPBill(t, apBillBody(p.v, "INV-6", "2026-03-08", "2026-03-08", apLine(p.salaries, "Jasa", "1", "6000000", nil)))

	p.postedPayment(t, vendorPaymentBody(p.v, p.bank, "2026-03-10",
		vendorAllocation(partial.ID, "500000"), vendorAllocation(paid.ID, "3000000"), vendorAllocation(reduced.ID, "1500000")))
	voided := p.postedPayment(t, vendorPaymentBody(p.v, p.bank, "2026-03-11", vendorAllocation(reopened.ID, "4000000")))
	vendorPayments.mustVoid(t, p.srv.URL, p.admin, voided.ID, voided.Version, "2026-03-12", "Salah rekening")

	rows := map[string]string{}
	for _, row := range p.billList(t, apBills, "").Items {
		rows[row.ID] = row.String()
	}
	for _, tc := range []struct{ name, id, want string }{
		{"unpaid", unpaid.ID, "1000000 UNPAID"},
		{"partial", partial.ID, "1500000 PARTIAL"},
		{"paid", paid.ID, "0 PAID"},
		{"payment voided", reopened.ID, "4000000 UNPAID"},
		{"with a deduction and a deposit", reduced.ID, "5000000 PARTIAL"},
		{"draft", draft.ID, "-"},
	} {
		if got := rows[tc.id]; got != tc.want {
			t.Errorf("row of the %s bill = %q, want %q", tc.name, got, tc.want)
		}
		if tc.want == "-" {
			continue
		}
		if got := p.billPageSettlement(t, apBills, tc.id); got != tc.want {
			t.Errorf("page of the %s bill = %q, want %q", tc.name, got, tc.want)
		}
	}

	for query, want := range map[string][]string{
		"?settlement_status=UNPAID":                         {reopened.ID, unpaid.ID},
		"?settlement_status=PARTIAL":                        {reduced.ID, partial.ID},
		"?settlement_status=PAID":                           {paid.ID},
		"?settlement_status=UNPAID&status=DRAFT":            {},
		"?settlement_status=UNPAID&page_size=1":             {reopened.ID},
		"?settlement_status=PARTIAL&due_date_to=2026-04-03": {partial.ID},
	} {
		page := p.billList(t, apBills, query)
		total := len(want)
		if query == "?settlement_status=UNPAID&page_size=1" {
			total = 2
		}
		ids := make([]string, 0, len(page.Items))
		for _, row := range page.Items {
			ids = append(ids, row.ID)
		}
		if !slices.Equal(ids, want) || page.Total != total {
			t.Errorf("list%s = %v of %d, want %v of %d", query, ids, page.Total, want, total)
		}
	}
}

func TestTheVendorDepositListShowsAndFiltersTheSettlementAsItsPageDoes(t *testing.T) {
	p := newPaying(t)
	paid, _ := p.paidDeposit(t, "DP-1", "2026-03-01", "3000000", nil, "2026-03-02")
	partial := p.postedVendorDeposit(t, depositBody(p.v, "DP-2", "2026-03-03", "2000000", nil))
	p.postedPayment(t, vendorPaymentBody(p.v, p.bank, "2026-03-04", depositAllocation(partial.ID, "500000")))
	unpaid := p.postedVendorDeposit(t, depositBody(p.v, "DP-3", "2026-03-05", "1000000", nil))

	rows := map[string]string{}
	for _, row := range p.billList(t, vendorDeposits, "").Items {
		rows[row.ID] = row.String()
	}
	for id, want := range map[string]string{paid.ID: "0 PAID", partial.ID: "1500000 PARTIAL", unpaid.ID: "1000000 UNPAID"} {
		if got, page := rows[id], p.billPageSettlement(t, vendorDeposits, id); got != want || page != want {
			t.Errorf("Uang Muka Vendor: row %q and page %q, want %q", got, page, want)
		}
	}
	if page := p.billList(t, vendorDeposits, "?settlement_status=PARTIAL"); page.Total != 1 || page.Items[0].ID != partial.ID {
		t.Errorf("PARTIAL deposits = %+v, want the partly paid one", page)
	}
}
