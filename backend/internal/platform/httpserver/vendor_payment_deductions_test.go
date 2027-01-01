// Potongan and Biaya transfer on Pembayaran Vendor (spec #436): an APBill is settled by Tunai and
// Potongan together, and the company may bear a transfer fee on top of the Tunai.
package httpserver_test

import (
	"slices"
	"strings"
	"testing"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/app/apptest"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance"
)

// discountingVendor is Vendor DS-01 on 2/10 Net 30: 2% off when paid within 10 days.
func (p paying) discountingVendor(t *testing.T) vendor {
	t.Helper()
	body := vendorBody("DS-01")
	body["payment_term_id"] = createPaymentTerm(t, p.served, earlyPayTerm("2/10 Net 30", 30, "2", 10)).ID
	return createVendor(t, p.srv.URL, p.admin, body)
}

// billDiscounts renders the Potongan offered on each open bill of v on date as "number discount; ".
func (p paying) billDiscounts(t *testing.T, v vendor, date string) string {
	t.Helper()
	out := ""
	for _, b := range p.listOpenBills(t, v, date) {
		out += b.VendorBillNumber + " " + b.Discount + "; "
	}
	return out
}

func withBiayaTransfer(body map[string]any, a account, amount string) map[string]any {
	body["fee_account_id"], body["fee_amount"] = a.ID, amount
	return body
}

func TestAVendorPaymentOffersTheFrozenEarlyPaymentDiscountOfAnAPBillOnlyWithinTheDiscountDays(t *testing.T) {
	p := newPaying(t)
	v := p.discountingVendor(t)
	p.bill(t, v, "INV-1", "2026-03-10", "2026-04-09", "10000000")
	p.bill(t, p.v, "NET-1", "2026-03-10", "2026-04-09", "1000000")

	// 2% of what the bill owes, until 10 days after 2026-03-10, that day included.
	for _, tc := range []struct{ date, want string }{
		{"2026-03-10", "INV-1 200000; "},
		{"2026-03-20", "INV-1 200000; "},
		{"2026-03-21", "INV-1 0; "},
	} {
		if got := p.billDiscounts(t, v, tc.date); got != tc.want {
			t.Errorf("discounts on %s = %q, want %q", tc.date, got, tc.want)
		}
	}
	if got, want := p.billDiscounts(t, p.v, "2026-03-10"), "NET-1 0; "; got != want {
		t.Errorf("discounts of a term without one = %q, want %q", got, want)
	}

	// The percent applies to what is left of the bill, not to its whole value.
	bill := p.listOpenBills(t, v, "2026-03-10")[0]
	p.postedPayment(t, vendorPaymentBody(v, p.bank, "2026-03-11", vendorAllocation(bill.ID, "4000000")))
	if got, want := p.billDiscounts(t, v, "2026-03-20"), "INV-1 120000; "; got != want {
		t.Errorf("discounts after a part payment = %q, want %q", got, want)
	}
}

func TestAVendorPaymentJournalsTunaiPotonganAndBiayaTransferOfItsAPBills(t *testing.T) {
	p := newPaying(t)
	first := p.bill(t, p.v, "INV-1", "2026-03-10", "2026-04-09", "10000000")
	second := p.bill(t, p.v, "INV-2", "2026-03-10", "2026-04-09", "4000000")
	before := p.accountBalance(t, p.cash)

	// The second bill is paid by Potongan alone.
	body := withBiayaTransfer(vendorPaymentBody(p.v, p.bank, "2026-03-15",
		withDiscount(vendorAllocation(first.ID, "9800000"), "200000"),
		withDiscount(vendorAllocation(second.ID, "0"), "4000000")), p.salaries, "6500")
	posted := p.postedPayment(t, body)

	if posted.TotalCash != "9800000" || posted.TotalDiscount != "4200000" || posted.FeeAmount == nil || *posted.FeeAmount != "6500" ||
		posted.FeeAccount == nil || posted.FeeAccount.Code != "6101" {
		t.Errorf("payment = %+v, want Tunai 9800000, Potongan 4200000 and a 6500 fee on 6101", posted)
	}
	if posted.Allocations[1].Cash != "0" || posted.Allocations[1].Discount != "4000000" || posted.Allocations[1].Settled != "4000000" {
		t.Errorf("second allocation = %+v, want Potongan alone", posted.Allocations[1])
	}
	want := "2001 DEBIT IDR@1 14000000=14000000 - -; 6101 DEBIT IDR@1 6500=6500 - Biaya transfer; " +
		"1101 CREDIT IDR@1 9806500=9806500 - -; 4301 CREDIT IDR@1 4200000=4200000 - -; "
	if got := entryLineSummary(posted.Trail.JournalEntry.Lines); got != want {
		t.Errorf("journal lines =\n%s\nwant\n%s", got, want)
	}
	for _, bill := range []apBill{first, second} {
		if got := p.settlementOf(t, bill); !strings.HasPrefix(got, "0 PAID") {
			t.Errorf("settlement of %s = %q, want paid", bill.VendorBillNumber, got)
		}
	}
	if got := p.accountBalance(t, p.payables); got != "0" {
		t.Errorf("Utang Usaha = %s, want 0", got)
	}

	vendorPayments.mustVoid(t, p.srv.URL, p.admin, posted.ID, posted.Version, "2026-03-20", "Salah bayar")
	if got := p.accountBalance(t, p.cash); got != before {
		t.Errorf("Rekening balance after the Void = %s, want %s, the fee given back too", got, before)
	}
	if got := p.accountBalance(t, p.payables); got != "14000000 CREDIT" {
		t.Errorf("Utang Usaha after the Void = %s, want 14000000 CREDIT", got)
	}
}

func TestAVendorPaymentOfPotonganAloneSettlesAnAPBillWithoutMovingCash(t *testing.T) {
	w := newWorld(t)
	// Nothing was ever put in the Rekening, and nothing leaves it.
	p := paying{world: w, v: w.pkpVendor(t), bank: createCashAccount(t, w.served, bca("BCA", w.cash))}
	bill := p.bill(t, p.v, "INV-1", "2026-03-10", "2026-04-09", "500")

	posted := p.postedPayment(t, vendorPaymentBody(p.v, p.bank, "2026-03-15", withDiscount(vendorAllocation(bill.ID, "0"), "500")))

	want := "2001 DEBIT IDR@1 500=500 - -; 4301 CREDIT IDR@1 500=500 - -; "
	if got := entryLineSummary(posted.Trail.JournalEntry.Lines); got != want {
		t.Errorf("journal lines = %q, want %q", got, want)
	}
	if got := p.settlementOf(t, bill); !strings.HasPrefix(got, "0 PAID") {
		t.Errorf("settlement = %q, want paid", got)
	}
}

func TestAVendorPaymentRefusesABiayaTransferOrPotonganItCannotHold(t *testing.T) {
	p := newPaying(t)
	bill := p.bill(t, p.v, "INV-1", "2026-03-10", "2026-04-09", "1000000")
	alloc := func(cash, discount string) map[string]any {
		return withDiscount(vendorAllocation(bill.ID, cash), discount)
	}
	body := func(a map[string]any) map[string]any { return vendorPaymentBody(p.v, p.bank, "2026-03-31", a) }

	for name, tc := range map[string]struct {
		body map[string]any
		want []string
	}{
		"a fee without Tunai": {
			withBiayaTransfer(body(alloc("0", "100")), p.salaries, "6500"),
			[]string{"fee_amount: Biaya transfer mensyaratkan Total Tunai lebih dari 0"},
		},
		"a fee without amount": {
			func() map[string]any {
				b := body(alloc("100", "0"))
				b["fee_account_id"] = p.salaries.ID
				return b
			}(),
			[]string{"fee_amount: wajib diisi"},
		},
		"a fee without Akun": {
			func() map[string]any {
				b := body(alloc("100", "0"))
				b["fee_amount"] = "6500"
				return b
			}(),
			[]string{"fee_account_id: wajib diisi"},
		},
		"a fee of 0": {
			withBiayaTransfer(body(alloc("100", "0")), p.salaries, "0"),
			[]string{"fee_amount: harus lebih dari 0"},
		},
		"a negative Potongan": {
			body(alloc("100", "-1")),
			[]string{"allocations.0.discount: tidak boleh negatif"},
		},
	} {
		if got := refusals(t, vendorPayments.create(t, p.srv.URL, p.admin, tc.body)); !slices.Equal(got, tc.want) {
			t.Errorf("%s: refusals = %q, want %q", name, got, tc.want)
		}
	}

	wantRefusal(t, p.refusedSubmit(t, body(alloc("999000", "1001"))),
		"allocations.0.cash: Dilunasi 1.000.001,00 melebihi sisa tagihan "+valueOf(bill.Number)+", yaitu 1.000.000,00")
	wantRefusal(t, p.refusedSubmit(t, withBiayaTransfer(body(alloc("100", "0")), p.revenue, "6500")),
		"fee_account_id: Akun 4101 bukan Akun Beban")
	wantRefusal(t, p.refusedSubmit(t, withBiayaTransfer(body(alloc("100", "0")), p.rent, "6500")),
		"fee_cost_center_id: Akun 6201 mewajibkan Pusat Biaya")
	withCenter := withBiayaTransfer(body(alloc("100", "0")), p.rent, "6500")
	withCenter["fee_cost_center_id"] = p.bpo.ID
	if posted := p.postedPayment(t, withCenter); posted.FeeCostCenter == nil || posted.FeeCostCenter.Code != "BPO" {
		t.Errorf("fee cost center = %+v, want BPO", posted.FeeCostCenter)
	}
}

func TestPostingAVendorPaymentCountsItsBiayaTransferAgainstTheCashAccount(t *testing.T) {
	w := newWorld(t)
	p := paying{world: w, v: w.pkpVendor(t), bank: createCashAccount(t, w.served, bca("BCA", w.cash))}
	bill := p.bill(t, p.v, "INV-1", "2026-03-10", "2026-04-09", "1000000")
	w.fundCash(t, "2026-03-10", "1000000")
	draft := p.createPayment(t, withBiayaTransfer(vendorPaymentBody(p.v, p.bank, "2026-03-15", vendorAllocation(bill.ID, "1000000")), p.salaries, "6500"))
	waiting := decodeInto[vendorPayment](t, vendorPayments.mustTransition(t, p.srv.URL, p.admin, "submit", draft.ID, draft.Version))

	res := vendorPayments.transition(t, p.srv.URL, p.admin, "post", waiting.ID, waiting.Version)

	if want := []string{"cash_account_id CASH_BALANCE_NEGATIVE"}; !slices.Equal(res.postingProblem(t).fields, want) {
		t.Errorf("fields = %v, want %v; body %s", res.postingProblem(t).fields, want, res.body)
	}
}

func TestAVendorPaymentNeedsPurchaseDiscountMappedOnlyWhenAnAPBillTakesPotongan(t *testing.T) {
	w := newWorld(t, apptest.Unmapped(finance.AccountMappingPurchaseDiscount))
	p := paying{world: w, v: w.pkpVendor(t), bank: createCashAccount(t, w.served, bca("BCA", w.cash))}
	w.fundCash(t, "2026-01-01", enough)
	bill := p.bill(t, p.v, "INV-1", "2026-03-10", "2026-04-09", "1000000")
	p.postedPayment(t, vendorPaymentBody(p.v, p.bank, "2026-03-15", vendorAllocation(bill.ID, "400000")))

	res := p.refusedSubmit(t, vendorPaymentBody(p.v, p.bank, "2026-03-15", withDiscount(vendorAllocation(bill.ID, "500000"), "100000")))

	if problem := res.postingProblem(t); !slices.Equal(problem.fields, []string{"account_mappings.PURCHASE_DISCOUNT ACCOUNT_MAPPING_MISSING"}) {
		t.Errorf("fields = %v, want PURCHASE_DISCOUNT reported missing; body %s", problem.fields, res.body)
	}
}

func TestPurchaseDiscountMapsToAnActiveRevenueOrExpenseAccountThatNeedsNoCostCenter(t *testing.T) {
	w := newWorld(t, apptest.Unmapped(finance.AccountMappingPurchaseDiscount))
	mapping := mappingOf(t, listAccountMappings(t, w.srv.URL, w.admin), "PURCHASE_DISCOUNT")
	if mapping.Account != nil || mapping.Version != 0 {
		t.Fatalf("mapping = %+v, want PURCHASE_DISCOUNT unmapped", mapping)
	}
	if got := refCodes(mapping.Candidates); got != "4101 4201 4301 6101 " {
		t.Errorf("candidates = %q, want 4101 4201 4301 6101 ", got)
	}
	for _, refused := range []account{w.cash, w.outputVAT, w.rent} {
		if got := mapAccount(t, w.srv.URL, w.admin, "PURCHASE_DISCOUNT", refused.ID, 0).invalidFields(t); !slices.Equal(got, []string{"account_id"}) {
			t.Errorf("map to %s: invalid fields %v, want [account_id]", refused.Code, got)
		}
	}
	if res := mapAccount(t, w.srv.URL, w.admin, "PURCHASE_DISCOUNT", w.salaries.ID, 0); res.status != 200 {
		t.Errorf("map to %s: status %d body %s, want 200", w.salaries.Code, res.status, res.body)
	}
}
