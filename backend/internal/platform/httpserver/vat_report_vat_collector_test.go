// Laporan PPN and Catat Faktur Pajak of a VAT Collector (spec #547, #552): the PPN the Customer pays to
// the state itself has its own section, never a part of what JSM owes, and the Faktur Pajak number says
// by its transaction code who collects.
package httpserver_test

import (
	"context"
	"fmt"
	"net/http"
	"slices"
	"strings"
	"testing"
)

// codedFakturNumber is the Faktur Pajak numbered n with the transaction code code.
func codedFakturNumber(code string, n int) string {
	return fmt.Sprintf("%s00260000%07d", code, n)
}

func (w world) mustRecordFaktur(t *testing.T, path, id, number, date string) {
	t.Helper()
	if res := w.recordFakturPajak(t, path, id, number, date, ""); res.status != http.StatusOK {
		t.Fatalf("record %s on %s: status %d body %s, want 200", number, path, res.status, res.body)
	}
}

// exportLines is every row of the exported Laporan PPN of period, its cells joined.
func (w world) exportLines(t *testing.T, period string) []string {
	t.Helper()
	var lines []string
	for _, row := range mustExport(t, w.srv.URL, w.admin, "vat/export?period="+period).rows(t) {
		lines = append(lines, strings.TrimRight(strings.Join(row, "|"), "|"))
	}
	return lines
}

func TestVATReportKeepsThePPNTheCustomerCollectsOutOfKurangBayar(t *testing.T) {
	w := newWorld(t)
	bank := createCashAccount(t, w.served, bca("BCA", w.cash))
	ours := w.taxedInvoice(t, "2026-03-02", "12000000", 1, "2026-03-02")
	markCollector(t, w, "GOVERNMENT")
	government := w.postedCollected(t, w.collectedBody("2026-03-05", "24000000", true))
	w.mustRecordFaktur(t, "sales-invoices", government.ID, codedFakturNumber("02", 2), "2026-03-05")
	markCollector(t, w, "OTHER")
	deposit := w.receivedDeposit(t, bank, "2026-03-01", "30000000", true)
	final := w.postedCollected(t, w.deductingCollected("2026-03-10", "100000000", true, fromDeposit(deposit.customerDeposit, "30000000")))
	w.mustRecordFaktur(t, "sales-invoices", final.ID, codedFakturNumber("03", 3), "2026-03-10")
	w.postedReceipt(t, bank, "2026-03-15", "70000000", invoiceAllocation(final.submittedInvoice, "70000000"))
	note := w.postedCollectedNote(t, final.submittedInvoice, "2026-03-20", "12000000")

	march := w.vatReportOf(t, "2026-03")

	wantSection(t, "output", march.Output, "11000000", "1320000", *ours.Number+" 11000000 1320000")
	wantSection(t, "credit notes", march.CreditNotes, "0", "0")
	wantSection(t, "collected", march.OutputCollected, "102666667", "12320000",
		*deposit.Number+" 27500000 3300000",
		*government.Number+" 22000000 2640000",
		*final.Number+" 64166667 7700000",
		*note.Number+" -11000000 -1320000")
	if march.Balance != "1320000" {
		t.Errorf("balance = %s, want 1320000 Kurang bayar, only what JSM collects", march.Balance)
	}
	wantLedger(t, "output", march.OutputLedger, "1320000", "0")

	text := w.exportLines(t, "2026-03")
	for _, want := range []string{
		"PPN dipungut Pelanggan",
		"Disetor Pelanggan sendiri, tidak masuk PPN Keluaran maupun Kurang atau Lebih bayar.",
		"Jumlah PPN dipungut Pelanggan||||||102,666,667.00|12,320,000.00",
		"PPN Keluaran|||||||1,320,000.00",
		"Kurang bayar|||||||1,320,000.00",
	} {
		if !slices.Contains(text, want) {
			t.Errorf("export lacks row %q in\n%s", want, strings.Join(text, "\n"))
		}
	}
	// The section follows Nota Kredit, its Nota Kredit negative.
	at := func(first string) int {
		return slices.IndexFunc(text, func(line string) bool { return strings.HasPrefix(line, first) })
	}
	if notes, collected, input := at("Jumlah Nota Kredit"), at("PPN dipungut Pelanggan"), at("PPN Masukan"); notes >= collected || collected >= input {
		t.Errorf("sections at %d, %d, %d, want Nota Kredit, then PPN dipungut Pelanggan, then PPN Masukan", notes, collected, input)
	}
	if !slices.ContainsFunc(text, func(line string) bool {
		return strings.Contains(line, *note.Number) && strings.Contains(line, "(11,000,000.00)|(1,320,000.00)")
	}) {
		t.Errorf("export lacks the Nota Kredit taken off in\n%s", strings.Join(text, "\n"))
	}
}

// The Masa Pajak of a collected document is that of any other.
func TestVATReportPlacesCollectedPPNInTheSameMasaAsAnyOther(t *testing.T) {
	w := newWorld(t)
	markCollector(t, w, "OTHER")
	late := w.postedCollected(t, w.collectedBody("2026-03-10", "12000000", true))
	w.mustRecordFaktur(t, "sales-invoices", late.ID, codedFakturNumber("03", 1), "2026-04-02")
	gone := w.postedCollected(t, w.collectedBody("2026-03-12", "24000000", true))
	salesInvoices.mustVoid(t, w.srv.URL, w.admin, gone.ID, w.getCollected(t, gone.ID).Version, "2026-04-05", "Salah tagih")
	unpaid := w.postedCollectedDeposit(t, w.collectedDepositBody("2026-03-20", "6000000", true))

	march := w.vatReportOf(t, "2026-03")

	wantSection(t, "march collected", march.OutputCollected, "0", "0")
	wantSection(t, "march not received", march.OutputNotReceived, "5500000", "660000", *unpaid.Number+" 5500000 660000")
	if got, want := voidedLines(march.VoidedLater), []string{*gone.Number + " 2640000 2026-04-05"}; !slices.Equal(got, want) {
		t.Errorf("march voided later = %q, want %q", got, want)
	}
	if march.Balance != "0" {
		t.Errorf("march balance = %s, want 0", march.Balance)
	}
	wantLedger(t, "march output", march.OutputLedger, "0", "0")
	if text := w.exportLines(t, "2026-03"); slices.Contains(text, "PPN dipungut Pelanggan") {
		t.Errorf("export of a Masa with nothing collected has the section:\n%s", strings.Join(text, "\n"))
	}

	april := w.vatReportOf(t, "2026-04")
	wantSection(t, "april collected", april.OutputCollected, "11000000", "1320000", *late.Number+" 11000000 1320000")
	wantSection(t, "april output", april.Output, "0", "0")
}

func TestRecordingAFakturPajakRefusesATransactionCodeThatDisagreesWithWhoCollectsThePPN(t *testing.T) {
	w := newWorld(t)
	posted := func(collector string, collected bool) string {
		markCollector(t, w, collector)
		return w.postedCollected(t, w.collectedBody("2026-03-10", "12000000", collected)).ID
	}
	government := posted("GOVERNMENT", true)
	other := posted("OTHER", true)
	// A collector's invoice whose PPN JSM collects after all.
	ours := posted("OTHER", false)
	plain := posted("NONE", false)
	markCollector(t, w, "OTHER")
	deposit := w.postedCollectedDeposit(t, w.collectedDepositBody("2026-03-10", "6000000", true))

	const invoices, deposits = "sales-invoices", "customer-deposits"
	for name, c := range map[string]struct {
		path, id string
		refused  []string
		says     string
		taken    string
		serial   int
	}{
		"government":            {invoices, government, []string{"01", "03", "04"}, "harus diawali 02", "02", 201},
		"BUMN or other":         {invoices, other, []string{"02", "04"}, "harus diawali 03", "03", 202},
		"JSM of a collector":    {invoices, ours, []string{"02", "03"}, "tidak boleh diawali 02 atau 03", "04", 203},
		"JSM":                   {invoices, plain, []string{"02", "03"}, "tidak boleh diawali 02 atau 03", "01", 204},
		"a collector's deposit": {deposits, deposit.ID, []string{"02", "04"}, "harus diawali 03", "03", 205},
	} {
		t.Run(name, func(t *testing.T) {
			for i, code := range c.refused {
				res := w.recordFakturPajak(t, c.path, c.id, codedFakturNumber(code, 100+i), "2026-03-10", "")
				if res.status != http.StatusUnprocessableEntity {
					t.Fatalf("code %s: status %d body %s, want 422", code, res.status, res.body)
				}
				message := res.fieldMessage(t, "number")
				if !strings.Contains(message, c.says) || !strings.Contains(message, "Void") {
					t.Errorf("code %s: message %q, want it to say %q and to Void", code, message, c.says)
				}
			}
			w.mustRecordFaktur(t, c.path, c.id, codedFakturNumber(c.taken, c.serial), "2026-03-10")
		})
	}
}

// A number recorded before the check keeps its date correctable.
func TestAFakturPajakRecordedAgainUnderItsNumberIsNotCheckedForItsCode(t *testing.T) {
	w := newWorld(t)
	markCollector(t, w, "OTHER")
	invoice := w.postedCollected(t, w.collectedBody("2026-03-10", "12000000", true))
	w.mustRecordFaktur(t, "sales-invoices", invoice.ID, codedFakturNumber("03", 1), "2026-03-10")
	old := codedFakturNumber("04", 1)
	if _, err := w.Pool.Exec(context.Background(), "UPDATE sls_sales_invoices SET tax_invoice_number = $1 WHERE id = $2", old, invoice.ID); err != nil {
		t.Fatalf("set the number recorded before the check: %v", err)
	}

	w.mustRecordFaktur(t, "sales-invoices", invoice.ID, old, "2026-03-11")

	wantNumberRow(t, "march", w.vatReportOf(t, "2026-03").OutputCollected, old, "2026-03-11")
}
