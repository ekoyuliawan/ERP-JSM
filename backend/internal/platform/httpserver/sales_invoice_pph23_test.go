package httpserver_test

import (
	"net/http"
	"testing"
)

// markWithholder marks the Customer as one that withholds PPh 23 when paying.
func markWithholder(t *testing.T, w world, withholds bool) {
	t.Helper()
	current := listCustomers(t, w.srv.URL, w.admin, "?search=SINAR").Items[0]
	res := updateCustomer(t, w.srv.URL, w.admin, w.sinar.ID, map[string]any{
		"name": current.Name, "npwp": sinarNPWP, "nitku": sinarHeadOffice, "billing_address": current.BillingAddress,
		"payment_term_days": current.PaymentTermDays, "is_active": true, "version": current.Version, "withholds_pph23": withholds,
	})
	if res.status != http.StatusOK {
		t.Fatalf("mark withholder %v: status %d; body %s", withholds, res.status, res.body)
	}
}

func estimateOf(t *testing.T, i salesInvoice) string {
	t.Helper()
	if i.EstimatedPPh23 == nil {
		return "absent"
	}
	return *i.EstimatedPPh23
}

func TestAWithholdingCustomersInvoiceShowsTheEstimatedPPh23WithoutChangingWhatItOwes(t *testing.T) {
	w := newWorld(t)
	srv := w.srv
	admin := w.admin
	otherRevenue := w.createFeeRevenue(t)
	reimbursement := createItem(t, srv.URL, admin, map[string]any{"code": "REIMB", "name": "Reimbursement Biaya", "unit": "Paket", "revenue_account_id": otherRevenue.ID})
	// 2% of 12.000.000 and of 100.001 (not of their DPP 11/12), and none on a reimbursement
	// without a Kode Pajak (api/tax-vectors.json).
	lines := []map[string]any{
		invoiceLine(w.jasa, "1", "12000000", &w.ppn),
		invoiceLine(w.jasa, "1", "100001", &w.ppn),
		invoiceLine(reimbursement, "1", "250000", nil),
	}
	plain := decodeInto[salesInvoice](t, salesInvoices.mustCreate(t, srv.URL, admin, w.invoiceBody("2026-03-10", "2026-04-09", lines...)))
	markWithholder(t, w, true)

	draft := decodeInto[salesInvoice](t, salesInvoices.mustGet(t, srv.URL, admin, plain.ID))
	submitted := decodeInto[submittedInvoice](t, salesInvoices.mustTransition(t, srv.URL, admin, "submit", draft.ID, draft.Version))
	posted := decodeInto[submittedInvoice](t, salesInvoices.mustTransition(t, srv.URL, admin, "post", submitted.ID, submitted.Version))

	for name, got := range map[string]salesInvoice{"draft": draft, "submitted": submitted.salesInvoice, "posted": posted.salesInvoice} {
		if estimateOf(t, got) != "242000.02" {
			t.Errorf("%s estimated_pph23 = %s, want 242000.02", name, estimateOf(t, got))
		}
	}
	if posted.Subtotal != "12350001" || posted.TotalPPN != "1331000.11" || posted.Total != "13681001.11" {
		t.Errorf("posted subtotal, PPN, total = %s %s %s, want 12350001 1331000.11 13681001.11: the estimate takes nothing off", posted.Subtotal, posted.TotalPPN, posted.Total)
	}
	var receivable string
	for _, l := range posted.Trail.JournalEntry.Lines {
		if l.Account.Code == "1201" {
			receivable = l.AmountTx
		}
	}
	if receivable != posted.Total {
		t.Errorf("Piutang Usaha journalled = %s, want the whole Total %s", receivable, posted.Total)
	}
}

func TestAnInvoiceOfACustomerThatDoesNotWithholdPPh23HasNoEstimate(t *testing.T) {
	w := newWorld(t)
	draft := decodeInto[salesInvoice](t, salesInvoices.mustCreate(t, w.srv.URL, w.admin, w.invoiceBody("2026-03-10", "2026-04-09",
		invoiceLine(w.jasa, "1", "12000000", &w.ppn))))

	if got := estimateOf(t, draft); got != "absent" {
		t.Errorf("estimated_pph23 of a plain Customer's invoice = %s, want absent", got)
	}
	markWithholder(t, w, true)
	if got := estimateOf(t, decodeInto[salesInvoice](t, salesInvoices.mustGet(t, w.srv.URL, w.admin, draft.ID))); got != "240000" {
		t.Errorf("estimated_pph23 once the Customer withholds = %s, want 240000", got)
	}
	markWithholder(t, w, false)
	if got := estimateOf(t, decodeInto[salesInvoice](t, salesInvoices.mustGet(t, w.srv.URL, w.admin, draft.ID))); got != "absent" {
		t.Errorf("estimated_pph23 once the Customer stops withholding = %s, want absent", got)
	}
}
