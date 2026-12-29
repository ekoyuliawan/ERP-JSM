// Faktur Pajak Pengganti (#543): the Laporan PPN keeps a replaced Faktur Pajak in the Masa Pajak of
// the first one (PER-11/PJ/2025 Pasal 48 ayat (6)), whatever date the replacement carries.
package httpserver_test

import (
	"fmt"
	"net/http"
	"testing"
)

// replacementNumber is fakturNumber(n) replaced for the time-th time: the same serial number, the
// status code of the replacement.
func replacementNumber(n, time int) string {
	return fmt.Sprintf("04%02d260000%07d", time, n)
}

// recordFakturPajak records on the document of path, firstDate left out when empty.
func (w world) recordFakturPajak(t *testing.T, path, id, number, date, firstDate string) response {
	t.Helper()
	body := map[string]any{"number": number, "date": date}
	if firstDate != "" {
		body["first_date"] = firstDate
	}
	return call(t, http.MethodPut, w.srv.URL+"/api/v1/"+path+"/"+id+"/tax-invoice", body, w.admin)
}

type recordedFaktur struct {
	TaxInvoice struct {
		Number    string `json:"number"`
		Date      string `json:"date"`
		FirstDate string `json:"first_date"`
	} `json:"tax_invoice"`
}

func wantFieldRefused(t *testing.T, res response, field string) {
	t.Helper()
	if res.fieldMessage(t, field) == "" {
		t.Errorf("status %d body %s, want a refusal of %s", res.status, res.body, field)
	}
}

// wantFaktur records and expects the document to hold number, dated date, counted by firstDate.
func (w world) wantFaktur(t *testing.T, path, id, number, date, given, firstDate string) {
	t.Helper()
	res := w.recordFakturPajak(t, path, id, number, date, given)
	if res.status != http.StatusOK {
		t.Fatalf("record %s on %s: status %d body %s, want 200", number, path, res.status, res.body)
	}
	got := decodeInto[recordedFaktur](t, res).TaxInvoice
	if got.Number != number || got.Date != date || got.FirstDate != firstDate {
		t.Errorf("faktur = %+v, want %s dated %s first %s", got, number, date, firstDate)
	}
}

func wantNumberRow(t *testing.T, name string, got vatSection, number, date string) {
	t.Helper()
	if len(got.Rows) != 1 || got.Rows[0].TaxInvoiceNumber == nil || *got.Rows[0].TaxInvoiceNumber != number ||
		got.Rows[0].TaxInvoiceDate == nil || *got.Rows[0].TaxInvoiceDate != date {
		t.Errorf("%s rows = %+v, want one with faktur %s dated %s", name, got.Rows, number, date)
	}
}

func TestVATReportKeepsAReplacedFakturPajakKeluaranInTheMasaOfTheFirst(t *testing.T) {
	w := newWorld(t)
	invoice := w.taxedInvoice(t, "2026-03-10", "12000000", 1, "2026-03-12")
	w.wantFaktur(t, "sales-invoices", invoice.ID, replacementNumber(1, 1), "2026-04-03", "", "2026-03-12")
	// A second replacement, and a given date that differs, change nothing: the first one stands.
	w.wantFaktur(t, "sales-invoices", invoice.ID, replacementNumber(1, 2), "2026-05-03", "2026-05-01", "2026-03-12")

	march := w.vatReportOf(t, "2026-03")
	wantSection(t, "march output", march.Output, "11000000", "1320000", *invoice.Number+" 11000000 1320000")
	wantNumberRow(t, "march output", march.Output, replacementNumber(1, 2), "2026-05-03")
	wantSection(t, "april output", w.vatReportOf(t, "2026-04").Output, "0", "0")
	wantSection(t, "may output", w.vatReportOf(t, "2026-05").Output, "0", "0")
}

func TestVATReportKeepsAReplacedFakturPajakMasukanInTheMasaOfTheFirst(t *testing.T) {
	w := newWorld(t)
	v := w.pkpVendor(t)
	bill := w.vatBill(t, v, "A", "2026-01-10", "2026-05-10", 1, "2026-01-12", nil)
	w.wantFaktur(t, "ap-bills", bill.ID, replacementNumber(1, 1), "2026-05-20", "", "2026-01-12")

	// Booked in May, four Masa after the first Faktur Pajak, so late by that one.
	may := w.vatReportOf(t, "2026-05")
	wantSection(t, "may input", may.Input, "11000000", "1320000", *bill.Number+" 11000000 1320000")
	wantNumberRow(t, "may input", may.Input, replacementNumber(1, 1), "2026-05-20")
	if !may.Input.Rows[0].LateCredit {
		t.Errorf("four months after the first Faktur Pajak is not marked late")
	}

	// A bill booked in March whose Faktur Pajak was replaced in April stays in March.
	march := w.vatBill(t, v, "B", "2026-03-10", "2026-03-10", 2, "2026-03-11", nil)
	w.wantFaktur(t, "ap-bills", march.ID, replacementNumber(2, 1), "2026-04-02", "", "2026-03-11")
	wantSection(t, "march input", w.vatReportOf(t, "2026-03").Input, "11000000", "1320000", *march.Number+" 11000000 1320000")
	wantSection(t, "april input", w.vatReportOf(t, "2026-04").Input, "0", "0")
}

func TestAFakturPajakPenggantiRecordedWithoutItsPredecessorNeedsTheDateItReplaces(t *testing.T) {
	w := newWorld(t)
	invoice := w.taxedInvoice(t, "2026-03-10", "12000000", 0, "")
	bill := w.vatBill(t, w.pkpVendor(t), "A", "2026-03-10", "2026-03-10", 0, "", nil)
	for path, id := range map[string]string{"sales-invoices": invoice.ID, "ap-bills": bill.ID} {
		wantFieldRefused(t, w.recordFakturPajak(t, path, id, replacementNumber(3, 1), "2026-04-03", ""), "first_date")
		wantFieldRefused(t, w.recordFakturPajak(t, path, id, replacementNumber(3, 1), "2026-04-03", "2026-04-04"), "first_date")
	}
	w.wantFaktur(t, "sales-invoices", invoice.ID, replacementNumber(3, 1), "2026-04-03", "2026-03-12", "2026-03-12")
	wantNumberRow(t, "march output", w.vatReportOf(t, "2026-03").Output, replacementNumber(3, 1), "2026-04-03")

	// The same number again corrects what was typed: the date kept unless another is given.
	w.wantFaktur(t, "sales-invoices", invoice.ID, replacementNumber(3, 1), "2026-04-05", "", "2026-03-12")
	w.wantFaktur(t, "sales-invoices", invoice.ID, replacementNumber(3, 1), "2026-04-05", "2026-02-27", "2026-02-27")
	wantSection(t, "march output", w.vatReportOf(t, "2026-03").Output, "0", "0")

	// Another serial number is no predecessor; the replacement dated before the kept date is refused.
	wantFieldRefused(t, w.recordFakturPajak(t, "sales-invoices", invoice.ID, replacementNumber(4, 1), "2026-04-05", ""), "first_date")
	wantFieldRefused(t, w.recordFakturPajak(t, "sales-invoices", invoice.ID, replacementNumber(3, 2), "2026-02-26", ""), "date")

	// A number with status code 00 moves the Masa Pajak as it always did.
	w.wantFaktur(t, "sales-invoices", invoice.ID, fakturNumber(5), "2026-05-02", "2026-02-01", "2026-05-02")
}

func TestADraftTagihanVendorHoldsTheFirstFakturPajakOfAPengganti(t *testing.T) {
	w := newWorld(t)
	v := w.pkpVendor(t)
	draftWith := func(number, date string) map[string]any {
		return withTaxInvoice(w.taxedBill(v, "PGT-1"), number, date)
	}
	wantFieldRefused(t, apBills.create(t, w.srv.URL, w.admin, draftWith(replacementNumber(1, 1), "2026-04-02")),
		"tax_invoice_first_date")

	draft := decodeInto[apBillTax](t, apBills.mustCreate(t, w.srv.URL, w.admin, draftWith(fakturNumber(1), "2026-03-12")))
	// Saved as its own Pengganti, the draft keeps the date of the Faktur Pajak it replaces.
	save := func(body map[string]any, version int) apBillTax {
		res := apBills.update(t, w.srv.URL, w.admin, draft.ID, version, body)
		if res.status != http.StatusOK {
			t.Fatalf("save draft: status %d body %s, want 200", res.status, res.body)
		}
		return decodeInto[apBillTax](t, res)
	}
	saved := save(draftWith(replacementNumber(1, 1), "2026-04-02"), draft.Version)
	if saved.TaxInvoice == nil || saved.TaxInvoice.FirstDate != "2026-03-12" {
		t.Errorf("saved pengganti = %+v, want first date 2026-03-12", saved.TaxInvoice)
	}
	// The first date typed corrects it.
	corrected := draftWith(replacementNumber(1, 1), "2026-04-02")
	corrected["tax_invoice_first_date"] = "2026-03-02"
	saved = save(corrected, saved.Version)
	if saved.TaxInvoice == nil || saved.TaxInvoice.FirstDate != "2026-03-02" {
		t.Errorf("corrected pengganti = %+v, want first date 2026-03-02", saved.TaxInvoice)
	}
}

func TestADraftUangMukaVendorTakesTheDateItsFakturPajakPenggantiReplaces(t *testing.T) {
	w := newWorld(t)
	body := depositBody(w.pkpVendor(t), "DP-PGT", "2026-04-10", "30000000", &w.ppn)
	body = withTaxInvoice(body, fakturNumber(1), "2026-04-02")
	draft := decodeInto[apBillTax](t, vendorDeposits.mustCreate(t, w.srv.URL, w.admin, body))

	replaced := with(withTaxInvoice(body, replacementNumber(2, 1), "2026-04-02"), map[string]any{})
	wantFieldRefused(t, vendorDeposits.update(t, w.srv.URL, w.admin, draft.ID, draft.Version, replaced), "tax_invoice_first_date")
	replaced["tax_invoice_first_date"] = "2026-03-12"
	res := vendorDeposits.update(t, w.srv.URL, w.admin, draft.ID, draft.Version, replaced)
	if res.status != http.StatusOK {
		t.Fatalf("save draft: status %d body %s, want 200", res.status, res.body)
	}
	if got := decodeInto[apBillTax](t, res).TaxInvoice; got == nil || got.FirstDate != "2026-03-12" {
		t.Errorf("saved pengganti = %+v, want first date 2026-03-12", got)
	}
}
