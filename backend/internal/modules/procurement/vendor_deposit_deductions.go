package procurement

import (
	"context"
	"fmt"
	"slices"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/shopspring/decimal"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/core"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/procurement/store"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/platform/db"
)

// A Tagihan Vendor deducts a paid Uang Muka Vendor of its Vendor (spec #436): a value before PPN,
// with the same share of the deposit's PPN and PPh 23, which were booked when it was billed.
// Everything that reads what is left of a deposit is here. The lifecycle holds the document it acts
// on first (the bill, or the payment with its Cash Account); after it every user takes the Vendor,
// then the deposits by id. A Void of a deposit holds that deposit alone and takes no Vendor.

// APBillDepositInput is a Uang Muka Vendor a bill deducts, by Amount of its value before PPN.
type APBillDepositInput struct {
	VendorDepositID uuid.UUID
	Amount          decimal.Decimal
}

// APBillDeposit is a Uang Muka Vendor a bill deducts, with the PPN and PPh 23 it takes with it.
type APBillDeposit struct {
	LineNo          int32
	VendorDepositID uuid.UUID
	// Number is the official number of the Uang Muka Vendor.
	Number           string
	VendorBillNumber string
	Amount           decimal.Decimal
	PPNAmount        decimal.Decimal
	PPh23Amount      decimal.Decimal
}

// DepositBalance is what is left of a POSTED Uang Muka Vendor (Sisa uang muka) and the POSTED
// Tagihan Vendor that deducted the rest, by posting date.
type DepositBalance struct {
	Remaining decimal.Decimal
	Uses      []DepositUse
}

// DepositUse is one POSTED Tagihan Vendor's deduction of a deposit.
type DepositUse struct {
	APBillID    uuid.UUID
	Number      string
	PostingDate time.Time
	Amount      decimal.Decimal
}

// OpenVendorDeposit is a POSTED Uang Muka Vendor of a Vendor with something left to deduct.
type OpenVendorDeposit struct {
	ID               uuid.UUID
	Number           string
	VendorBillNumber string
	Description      string
	PostingDate      time.Time
	// Amount is the Nominal, with its PPN and PPh 23, and the Remaining ones what no POSTED bill took.
	Amount         decimal.Decimal
	PPNAmount      decimal.Decimal
	PPh23Amount    decimal.Decimal
	Remaining      decimal.Decimal
	RemainingPPN   decimal.Decimal
	RemainingPPh23 decimal.Decimal
	// PaidOn is the date the deposit was fully paid, nil while it is not. Only a bill booked on that
	// date or later may deduct it.
	PaidOn *time.Time
}

func depositField(i int, field string) string {
	return fmt.Sprintf("deposits.%d.%s", i, field)
}

// depositTaken is what POSTED bills have taken of one deposit.
type depositTaken struct{ amount, ppn, pph23 decimal.Decimal }

func takenBy(deductions []store.ListDepositDeductionsRow) map[uuid.UUID]depositTaken {
	out := map[uuid.UUID]depositTaken{}
	for _, d := range deductions {
		// A voided bill took nothing for good.
		if d.VoidDate != nil {
			continue
		}
		t := out[d.VendorDepositID]
		out[d.VendorDepositID] = depositTaken{t.amount.Add(d.Amount), t.ppn.Add(d.PpnAmount), t.pph23.Add(d.Pph23Amount)}
	}
	return out
}

// depositShare is the PPN and PPh 23 that taking amount of the deposit takes with it: in proportion,
// rounded to whole rupiah and never more than is left, the last deduction taking all that is left.
func depositShare(d store.LockVendorDepositsRow, taken depositTaken, amount decimal.Decimal, currency finance.Currency) (ppn, pph23 decimal.Decimal) {
	last := !amount.LessThan(d.Subtotal.Sub(taken.amount))
	share := func(total, used decimal.Decimal) decimal.Decimal {
		left := decimal.Max(total.Sub(used), decimal.Zero)
		if last {
			return left
		}
		return decimal.Min(total.Mul(amount).DivRound(d.Subtotal, currency.TaxDecimals()), left)
	}
	return share(d.TotalPpn, taken.ppn), share(d.TotalPph23, taken.pph23)
}

// depositPaidOn is the date what reduces the deposit, taken in date order, reaches what it owes its Vendor.
func depositPaidOn(netPayable decimal.Decimal, postingDate time.Time, reductions []finance.Reduction) *time.Time {
	if !netPayable.IsPositive() {
		return &postingDate
	}
	byDate := slices.SortedStableFunc(slices.Values(reductions), func(a, b finance.Reduction) int {
		return a.Date.Compare(b.Date)
	})
	paid := decimal.Zero
	for _, r := range byDate {
		if r.VoidDate != nil {
			continue
		}
		if paid = paid.Add(r.Amount); !paid.LessThan(netPayable) {
			return &r.Date
		}
	}
	return nil
}

// lockedDeposits locks the Uang Muka Vendor among ids, held until tx ends, and reads what the
// bills other than excludedBillID deducted of them.
func lockedDeposits(
	ctx context.Context, q *store.Queries, ids []uuid.UUID, excludedBillID uuid.UUID,
) (map[uuid.UUID]store.LockVendorDepositsRow, []store.ListDepositDeductionsRow, error) {
	rows, err := q.LockVendorDeposits(ctx, ids)
	if err != nil {
		return nil, nil, fmt.Errorf("lock vendor deposits: %w", err)
	}
	// Read in a later statement than the lock, so it sees what the bill that held it committed.
	deductions, err := q.ListDepositDeductions(ctx, store.ListDepositDeductionsParams{Ids: ids, ExcludedBillID: excludedBillID})
	if err != nil {
		return nil, nil, fmt.Errorf("read what the bills deducted: %w", err)
	}
	deposits := make(map[uuid.UUID]store.LockVendorDepositsRow, len(rows))
	for _, r := range rows {
		deposits[r.ID] = r
	}
	return deposits, deductions, nil
}

// pricedDeposits are the deductions of a draft as stored, with their sums.
type pricedDeposits struct {
	rows              []store.InsertAPBillDepositParams
	total, ppn, pph23 decimal.Decimal
}

// priceDeposits answers the deposits a draft deducts as stored, and every field no draft may hold.
// Whether each is paid, dated in time and holds enough waits for submit.
func priceDeposits(
	ctx context.Context, q *store.Queries, vendorID uuid.UUID, inputs []APBillDepositInput, currency finance.Currency,
) (pricedDeposits, []core.FieldError, error) {
	var (
		out    pricedDeposits
		fields []core.FieldError
	)
	if len(inputs) == 0 {
		return out, nil, nil
	}
	ids := make([]uuid.UUID, 0, len(inputs))
	for _, in := range inputs {
		ids = append(ids, in.VendorDepositID)
	}
	deposits, deductions, err := lockedDeposits(ctx, q, ids, uuid.Nil)
	if err != nil {
		return out, nil, err
	}
	taken := takenBy(deductions)
	minorUnit := int32(currency.MinorUnit) //nolint:gosec // ISO 4217 minor units are 0 to 4.
	named := map[uuid.UUID]bool{}
	for i, in := range inputs {
		refuse := func(field, message string) {
			fields = append(fields, core.FieldError{Field: depositField(i, field), Message: message})
		}
		d, found := deposits[in.VendorDepositID]
		// The message says which one: no input of the form may show it.
		name := "uang muka"
		if found {
			name += " " + d.Number
		}
		switch {
		case named[in.VendorDepositID]:
			refuse("vendor_deposit_id", name+" sudah dipotong di baris lain")
		case !found || d.Status != string(finance.DocumentPosted):
			refuse("vendor_deposit_id", name+" harus Uang Muka Vendor yang sudah diposting; lepaskan dari tagihan")
		case d.VendorID != vendorID:
			refuse("vendor_deposit_id", name+" harus Uang Muka Vendor dari Vendor ini")
		}
		named[in.VendorDepositID] = true
		switch {
		case !in.Amount.IsPositive():
			refuse("amount", "harus lebih dari 0")
		case !in.Amount.Equal(in.Amount.Truncate(minorUnit)):
			refuse("amount", fmt.Sprintf("paling banyak %d desimal", minorUnit))
		case core.IsAmountTooLarge(in.Amount):
			refuse("amount", "terlalu besar")
		}
		if len(fields) > 0 {
			continue
		}
		ppn, pph23 := depositShare(d, taken[d.ID], in.Amount, currency)
		out.total, out.ppn, out.pph23 = out.total.Add(in.Amount), out.ppn.Add(ppn), out.pph23.Add(pph23)
		out.rows = append(out.rows, store.InsertAPBillDepositParams{
			LineNo:          int32(i + 1), //nolint:gosec // a draft holds far fewer lines than int32.
			VendorDepositID: d.ID, Amount: in.Amount, PpnAmount: ppn, Pph23Amount: pph23,
		})
	}
	return out, fields, nil
}

// deductedDeposits is what a bill being submitted or posted deducts, with every share worked out
// again from what the other POSTED bills have left.
type deductedDeposits struct {
	lines             []deductedDeposit
	total, ppn, pph23 decimal.Decimal
}

type deductedDeposit struct {
	store.ListAPBillDepositsRow
	ppnCreditable bool
	// account is the one the deposit debited; nil on one that did not keep it.
	account *uuid.UUID
}

// credit is what Uang Muka Pembelian gives up for the line: its value, with its PPN when that was
// added to the Uang Muka instead of to PPN Masukan.
func (d deductedDeposit) credit() decimal.Decimal {
	if d.ppnCreditable {
		return d.Amount
	}
	return d.Amount.Add(d.PpnAmount)
}

// write stores the shares on the bill id and their sums on its head.
func (d deductedDeposits) write(ctx context.Context, q *store.Queries, id uuid.UUID) error {
	if len(d.lines) == 0 {
		return nil
	}
	for _, l := range d.lines {
		if err := q.SetAPBillDepositShare(ctx, store.SetAPBillDepositShareParams{
			PpnAmount: l.PpnAmount, Pph23Amount: l.Pph23Amount, ApBillID: id, LineNo: l.LineNo,
		}); err != nil {
			return fmt.Errorf("set the share of deposit line %d: %w", l.LineNo, err)
		}
	}
	if err := q.SetAPBillDepositTotals(ctx, store.SetAPBillDepositTotalsParams{
		TotalDepositPpn: d.ppn, TotalDepositPph23: d.pph23, ID: id,
	}); err != nil {
		return fmt.Errorf("set the deposit totals: %w", err)
	}
	return nil
}

// checkDeposits locks the deposits the bill header deducts and names what keeps each from being
// deducted: not POSTED, of another Vendor, not booked or not paid by the posting date, more than is
// left of it, or more than was left on some day from the posting date on, since a voided bill still
// stands in the ledger until its void date (#460).
func (c billChecker) checkDeposits(
	ctx context.Context, q *store.Queries, header store.GetAPBillRow, currency finance.Currency,
) (deductedDeposits, []finance.PostingViolation, error) {
	var out deductedDeposits
	rows, err := q.ListAPBillDeposits(ctx, header.ID)
	if err != nil {
		return out, nil, fmt.Errorf("read the deposits of ap bill: %w", err)
	}
	if len(rows) == 0 {
		return out, nil, nil
	}
	ids := make([]uuid.UUID, 0, len(rows))
	for _, r := range rows {
		ids = append(ids, r.VendorDepositID)
	}
	deposits, deductions, err := lockedDeposits(ctx, q, ids, header.ID)
	if err != nil {
		return out, nil, err
	}
	paid, err := billReductions(ctx, q, uuid.Nil, ids...)
	if err != nil {
		return out, nil, fmt.Errorf("read what reduces the deposits: %w", err)
	}
	var (
		violations []finance.PostingViolation
		takes      []finance.PendingReduction
		taken      = takenBy(deductions)
		date       = header.PostingDate.Format(time.DateOnly)
	)
	for i, r := range rows {
		d := deposits[r.VendorDepositID]
		refuse := func(field, format string, args ...any) {
			violations = append(violations, finance.PostingViolation{Field: depositField(i, field), Message: fmt.Sprintf(format, args...)})
		}
		paidOn := depositPaidOn(d.NetPayable, d.PostingDate, paid[d.ID])
		switch {
		case d.Status != string(finance.DocumentPosted):
			refuse("vendor_deposit_id", "uang muka %s belum diposting atau sudah dibatalkan", d.Number)
		case d.VendorID != header.VendorID:
			refuse("vendor_deposit_id", "uang muka %s milik Vendor lain", d.Number)
		case d.PostingDate.After(header.PostingDate):
			refuse("vendor_deposit_id", "uang muka %s dibukukan %s, sesudah tanggal pembukuan %s",
				d.Number, d.PostingDate.Format(time.DateOnly), date)
		case paidOn == nil:
			refuse("vendor_deposit_id", "uang muka %s belum lunas", d.Number)
		case paidOn.After(header.PostingDate):
			refuse("vendor_deposit_id", "uang muka %s baru lunas %s, sesudah tanggal pembukuan %s",
				d.Number, paidOn.Format(time.DateOnly), date)
		}
		if left := d.Subtotal.Sub(taken[d.ID].amount); r.Amount.GreaterThan(left) {
			refuse("amount", "melebihi sisa uang muka %s, yaitu %s", d.Number, left)
		} else {
			take := finance.PendingReduction{Owing: "uang muka " + d.Number, Owed: d.Subtotal, Amount: r.Amount}
			for _, u := range deductions {
				if u.VendorDepositID == d.ID {
					take.Reductions = append(take.Reductions, finance.Reduction{
						DocumentID: u.ApBillID, Kind: apBillDocument.label, Number: u.Number, Date: u.PostingDate, VoidDate: u.VoidDate, Amount: u.Amount,
					})
				}
			}
			takes = append(takes, take)
		}
		r.PpnAmount, r.Pph23Amount = depositShare(d, taken[d.ID], r.Amount, currency)
		out.lines = append(out.lines, deductedDeposit{ListAPBillDepositsRow: r, ppnCreditable: d.PpnCreditable, account: d.DepositAccountID})
		out.total, out.ppn, out.pph23 = out.total.Add(r.Amount), out.ppn.Add(r.PpnAmount), out.pph23.Add(r.Pph23Amount)
	}
	if violation, found := finance.BackdatedViolation("tanggal pembukuan", header.PostingDate, takes); found {
		violation.Field = "posting_date"
		violations = append(violations, violation)
	}
	return out, violations, nil
}

// depositUsedViolations refuses a Void, dated voidDate, of a payment or of a deposit among
// deposits while a POSTED bill deducts it, or on a date before the Void of a bill that did: the
// deduction would stand in the ledger on days the deposit was not paid for.
func depositUsedViolations(
	deposits map[uuid.UUID]store.LockVendorDepositsRow, deductions []store.ListDepositDeductionsRow, voidDate time.Time,
) []finance.PostingViolation {
	var used, bills, later []string
	for _, d := range deductions {
		switch {
		case d.VoidDate == nil:
			used = append(used, deposits[d.VendorDepositID].Number)
			bills = append(bills, d.Number)
		case d.VoidDate.After(voidDate):
			later = append(later, d.Number+" dibatalkan "+d.VoidDate.Format(time.DateOnly))
		}
	}
	distinct := func(names []string) string {
		slices.Sort(names)
		return strings.Join(slices.Compact(names), ", ")
	}
	var violations []finance.PostingViolation
	if len(bills) > 0 {
		violations = append(violations, finance.PostingViolation{
			Code: finance.PostingVendorDepositUsed, Field: "vendor_deposit",
			Message: vendorDepositDocument.label + " " + distinct(used) + " sudah dipotong " + apBillDocument.label + " " +
				distinct(bills) + "; void tagihannya lebih dulu",
		})
	}
	if len(later) > 0 {
		violations = append(violations, finance.PostingViolation{
			Code: finance.PostingVendorDepositUsed, Field: "void_date",
			Message: fmt.Sprintf("tanggal void %s lebih awal daripada void %s yang memotong uang muka (%s); pakai tanggal yang sama atau sesudahnya",
				voidDate.Format(time.DateOnly), apBillDocument.label, distinct(later)),
		})
	}
	return violations
}

// checkDepositPaymentVoid refuses to void a Pembayaran Vendor that paid a deposit a bill deducts.
// The lifecycle holds the Cash Account already.
func checkDepositPaymentVoid(ctx context.Context, q *store.Queries, paymentID uuid.UUID, voidDate time.Time) (finance.VoidCheck, error) {
	ids, err := q.ListDepositIDsOfPayment(ctx, paymentID)
	if err != nil {
		return finance.VoidCheck{}, fmt.Errorf("read the deposits of the payment: %w", err)
	}
	if len(ids) == 0 {
		return finance.VoidCheck{}, nil
	}
	header, err := q.GetVendorPayment(ctx, paymentID)
	if err != nil {
		return finance.VoidCheck{}, fmt.Errorf("read vendor payment: %w", err)
	}
	if _, err := q.LockVendorToBill(ctx, header.VendorID); err != nil {
		return finance.VoidCheck{}, fmt.Errorf("lock vendor: %w", err)
	}
	deposits, deductions, err := lockedDeposits(ctx, q, ids, uuid.Nil)
	if err != nil {
		return finance.VoidCheck{}, err
	}
	return finance.VoidCheck{Violations: depositUsedViolations(deposits, deductions, voidDate)}, nil
}

// depositBalanceOf is what is left of the POSTED deposit id of nominal.
func depositBalanceOf(ctx context.Context, q *store.Queries, id uuid.UUID, nominal decimal.Decimal) (DepositBalance, error) {
	deductions, err := q.ListDepositDeductions(ctx, store.ListDepositDeductionsParams{Ids: []uuid.UUID{id}})
	if err != nil {
		return DepositBalance{}, fmt.Errorf("read what the bills deducted: %w", err)
	}
	balance := DepositBalance{Remaining: nominal, Uses: []DepositUse{}}
	for _, d := range deductions {
		if d.VoidDate != nil {
			continue
		}
		balance.Remaining = balance.Remaining.Sub(d.Amount)
		balance.Uses = append(balance.Uses, DepositUse{APBillID: d.ApBillID, Number: d.Number, PostingDate: d.PostingDate, Amount: d.Amount})
	}
	return balance, nil
}

func (s *service) OpenVendorDeposits(ctx context.Context, vendorID uuid.UUID) ([]OpenVendorDeposit, error) {
	open := []OpenVendorDeposit{}
	// One snapshot, so the deposits, what was deducted of them and their payments are of one moment.
	err := db.ReadSnapshot(ctx, s.pool, func(tx pgx.Tx) error {
		q := s.q.WithTx(tx)
		rows, err := q.ListPostedVendorDeposits(ctx, vendorID)
		if err != nil {
			return fmt.Errorf("list vendor deposits: %w", err)
		}
		ids := make([]uuid.UUID, 0, len(rows))
		for _, r := range rows {
			ids = append(ids, r.ID)
		}
		deductions, err := q.ListDepositDeductions(ctx, store.ListDepositDeductionsParams{Ids: ids})
		if err != nil {
			return fmt.Errorf("read what the bills deducted: %w", err)
		}
		paid, err := billReductions(ctx, q, uuid.Nil, ids...)
		if err != nil {
			return fmt.Errorf("read what reduces the deposits: %w", err)
		}
		taken := takenBy(deductions)
		for _, r := range rows {
			t := taken[r.ID]
			if !r.Subtotal.GreaterThan(t.amount) {
				continue
			}
			open = append(open, OpenVendorDeposit{
				ID: r.ID, Number: r.Number, VendorBillNumber: r.VendorBillNumber, Description: r.Description,
				PostingDate: r.PostingDate, Amount: r.Subtotal, PPNAmount: r.TotalPpn, PPh23Amount: r.TotalPph23,
				Remaining: r.Subtotal.Sub(t.amount), RemainingPPN: r.TotalPpn.Sub(t.ppn), RemainingPPh23: r.TotalPph23.Sub(t.pph23),
				PaidOn: depositPaidOn(r.NetPayable, r.PostingDate, paid[r.ID]),
			})
		}
		return nil
	})
	if err != nil {
		return nil, fmt.Errorf("read open vendor deposits: %w", err)
	}
	return open, nil
}
