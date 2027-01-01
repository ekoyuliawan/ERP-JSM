package sales

import (
	"context"
	"fmt"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/shopspring/decimal"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/core"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/sales/store"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/platform/db"
)

// A Faktur Penjualan deducts a paid Uang Muka Pelanggan of its Customer (spec #488): a value before
// PPN, with the same share of the deposit's DPP, PPN and Estimated PPh 23, which were billed with it.
// Everything that reads what is left of a deposit is here. The lifecycle holds the document it acts on
// first (the invoice, or the payment with its Cash Account); after it every user takes the Customer,
// then the deposits by id. A Void of a deposit holds that deposit alone and takes no Customer.

// CustomerDepositInput is a Uang Muka Pelanggan an invoice deducts, by Amount of its value before PPN.
type CustomerDepositInput struct {
	CustomerDepositID uuid.UUID
	Amount            decimal.Decimal
}

// SalesInvoiceDeposit is a Uang Muka Pelanggan an invoice deducts, with the PPN and Estimated PPh 23
// it takes with it.
type SalesInvoiceDeposit struct {
	LineNo            int32
	CustomerDepositID uuid.UUID
	// Number is the official number of the Uang Muka Pelanggan.
	Number      string
	Amount      decimal.Decimal
	PPNAmount   decimal.Decimal
	PPh23Amount decimal.Decimal
	// PPNCollectedByCustomer is the deposit's: the invoice deducting it is collected the same way.
	PPNCollectedByCustomer bool
}

// DepositBalance is what is left of a POSTED Uang Muka Pelanggan (Sisa uang muka) and the POSTED
// Faktur Penjualan that deducted the rest.
type DepositBalance struct {
	Remaining decimal.Decimal
	Uses      []DepositUse
}

// DepositUse is one POSTED Faktur Penjualan's deduction of a deposit.
type DepositUse struct {
	SalesInvoiceID uuid.UUID
	Number         string
	InvoiceDate    time.Time
	Amount         decimal.Decimal
}

// OpenCustomerDeposit is a POSTED Uang Muka Pelanggan of a Customer with something left to deduct.
type OpenCustomerDeposit struct {
	ID          uuid.UUID
	Number      string
	Description string
	InvoiceDate time.Time
	// Amount is the Nominal, with its PPN and Estimated PPh 23, and the Remaining ones what no POSTED
	// invoice took.
	Amount         decimal.Decimal
	PPNAmount      decimal.Decimal
	PPh23Amount    decimal.Decimal
	Remaining      decimal.Decimal
	RemainingPPN   decimal.Decimal
	RemainingPPh23 decimal.Decimal
	// PaidOn is the date the deposit was fully received, nil while it is not. Only an invoice dated on
	// that date or later may deduct it.
	PaidOn                 *time.Time
	PPNCollectedByCustomer bool
}

func depositField(i int, field string) string {
	return fmt.Sprintf("deposits.%d.%s", i, field)
}

// depositTaken is what POSTED invoices have taken of one deposit.
type depositTaken struct{ amount, dpp, ppn, pph23 decimal.Decimal }

func takenBy(deductions []store.ListDepositDeductionsRow) map[uuid.UUID]depositTaken {
	out := map[uuid.UUID]depositTaken{}
	for _, d := range deductions {
		// A voided invoice took nothing for good.
		if d.VoidDate != nil {
			continue
		}
		t := out[d.CustomerDepositID]
		out[d.CustomerDepositID] = depositTaken{t.amount.Add(d.Amount), t.dpp.Add(d.DppAmount), t.ppn.Add(d.PpnAmount), t.pph23.Add(d.Pph23Amount)}
	}
	return out
}

// depositShares is the DPP, PPN and Estimated PPh 23 that taking amount of a deposit takes with it.
type depositShares struct{ dpp, ppn, pph23 decimal.Decimal }

// depositValue is a POSTED deposit as a deduction shares it: its Nominal before PPN, the DPP Nilai Lain
// and PPN billed with it, and the PPh 23 estimated on it.
type depositValue struct{ base, dpp, ppn, pph23 decimal.Decimal }

func (v depositValue) share(taken depositTaken, amount decimal.Decimal, currency finance.Currency) depositShares {
	share := func(total, used decimal.Decimal) decimal.Decimal {
		return finance.DepositShare(total, used, amount, v.base, taken.amount, currency.TaxDecimals())
	}
	out := depositShares{ppn: share(v.ppn, taken.ppn), pph23: share(v.pph23, taken.pph23)}
	// A deposit without PPN reports no DPP on its own, so there is none to take off.
	if v.ppn.IsPositive() {
		out.dpp = share(v.dpp, taken.dpp)
	}
	return out
}

// estimatedPPh23OfDeposit is what the Customer may withhold on a deposit of nominal taxed by taxCodeID.
func estimatedPPh23OfDeposit(nominal decimal.Decimal, taxCodeID *uuid.UUID, taxCodes map[uuid.UUID]finance.TaxCodeRef, currency finance.Currency) decimal.Decimal {
	if taxCodeID == nil {
		return decimal.Zero
	}
	taxCode, found := taxCodes[*taxCodeID]
	if !found {
		return decimal.Zero
	}
	return estimatedPPh23Of([]pph23Line{{Rule: &taxCode.TaxRule, Amount: nominal}}, currency)
}

// afterDeposit is estimate less the Estimated PPh 23 the deducted deposits already carried, which the
// Customer withheld when it paid them.
func afterDeposit(estimate, deducted decimal.Decimal) decimal.Decimal {
	return decimal.Max(estimate.Sub(deducted), decimal.Zero)
}

// lockedDeposits locks the Uang Muka Pelanggan among ids, held until tx ends, and reads what the
// invoices other than excludedInvoiceID deducted of them.
func lockedDeposits(
	ctx context.Context, q *store.Queries, ids []uuid.UUID, excludedInvoiceID uuid.UUID,
) (map[uuid.UUID]store.LockCustomerDepositsRow, []store.ListDepositDeductionsRow, error) {
	rows, err := q.LockCustomerDeposits(ctx, ids)
	if err != nil {
		return nil, nil, fmt.Errorf("lock customer deposits: %w", err)
	}
	// Read in a later statement than the lock, so it sees what the invoice that held it committed.
	deductions, err := q.ListDepositDeductions(ctx, store.ListDepositDeductionsParams{Ids: ids, ExcludedInvoiceID: excludedInvoiceID})
	if err != nil {
		return nil, nil, fmt.Errorf("read what the invoices deducted: %w", err)
	}
	deposits := make(map[uuid.UUID]store.LockCustomerDepositsRow, len(rows))
	for _, r := range rows {
		deposits[r.ID] = r
	}
	return deposits, deductions, nil
}

// depositNumber is the official number of a deposit, or the draft code of one not posted yet.
func depositNumber(d store.LockCustomerDepositsRow) string {
	if d.Number != nil {
		return *d.Number
	}
	return d.DraftCode
}

// taxCodesByID resolves the Tax Codes of ids, nil ones skipped; their rules never change once made.
func taxCodesByID(ctx context.Context, fin finance.Service, ids []*uuid.UUID) (map[uuid.UUID]finance.TaxCodeRef, error) {
	var taxCodeIDs []uuid.UUID
	for _, id := range ids {
		if id != nil {
			taxCodeIDs = append(taxCodeIDs, *id)
		}
	}
	taxCodes, err := fin.TaxCodeRefs(ctx, taxCodeIDs)
	if err != nil {
		return nil, fmt.Errorf("resolve tax codes: %w", err)
	}
	return taxCodes, nil
}

// pricedDeposits are the deductions of a draft as stored, with their sums.
type pricedDeposits struct {
	rows              []store.InsertSalesInvoiceDepositParams
	total, ppn, pph23 decimal.Decimal
}

// priceDeposits answers the deposits a draft deducts as stored, and every field no draft may hold.
// Whether each is paid, dated in time and holds enough waits for submit.
func (s *service) priceDeposits(
	ctx context.Context, q *store.Queries, customerID uuid.UUID, inputs []CustomerDepositInput, currency finance.Currency,
) (pricedDeposits, []core.FieldError, error) {
	var (
		out    pricedDeposits
		fields []core.FieldError
	)
	if len(inputs) == 0 {
		return out, nil, nil
	}
	if len(inputs) > core.MaxDocumentLines {
		return out, []core.FieldError{{Field: "deposits", Message: fmt.Sprintf("paling banyak %d baris", core.MaxDocumentLines)}}, nil
	}
	ids := make([]uuid.UUID, 0, len(inputs))
	for _, in := range inputs {
		ids = append(ids, in.CustomerDepositID)
	}
	deposits, deductions, err := lockedDeposits(ctx, q, ids, uuid.Nil)
	if err != nil {
		return out, nil, err
	}
	taxCodeIDs := make([]*uuid.UUID, 0, len(deposits))
	for _, d := range deposits {
		taxCodeIDs = append(taxCodeIDs, d.TaxCodeID)
	}
	taxCodes, err := taxCodesByID(ctx, s.finance, taxCodeIDs)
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
		d, found := deposits[in.CustomerDepositID]
		// The message says which one: no input of the form may show it.
		name := "uang muka"
		if found {
			name += " " + depositNumber(d)
		}
		switch {
		case named[in.CustomerDepositID]:
			refuse("customer_deposit_id", name+" sudah dipotong di baris lain")
		case !found || d.Status != string(finance.DocumentPosted):
			refuse("customer_deposit_id", name+" harus Uang Muka Pelanggan yang sudah diposting; lepaskan dari faktur")
		case d.CustomerID != customerID:
			refuse("customer_deposit_id", name+" harus Uang Muka Pelanggan dari Pelanggan ini")
		}
		named[in.CustomerDepositID] = true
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
		share := depositValueOf(d, taxCodes, currency).share(taken[d.ID], in.Amount, currency)
		out.total, out.ppn, out.pph23 = out.total.Add(in.Amount), out.ppn.Add(share.ppn), out.pph23.Add(share.pph23)
		out.rows = append(out.rows, store.InsertSalesInvoiceDepositParams{
			LineNo:            int32(i + 1), //nolint:gosec // a draft holds far fewer lines than int32.
			CustomerDepositID: d.ID, Amount: in.Amount, DppAmount: share.dpp, PpnAmount: share.ppn, Pph23Amount: share.pph23,
		})
	}
	return out, fields, nil
}

func depositValueOf(d store.LockCustomerDepositsRow, taxCodes map[uuid.UUID]finance.TaxCodeRef, currency finance.Currency) depositValue {
	return depositValue{
		base: d.Subtotal, dpp: d.TotalDpp, ppn: d.TotalPpn,
		pph23: estimatedPPh23OfDeposit(d.Subtotal, d.TaxCodeID, taxCodes, currency),
	}
}

// writeDeposits replaces the deductions of the draft Faktur Penjualan id by priced, and their sums on
// its head.
func writeDeposits(ctx context.Context, q *store.Queries, id uuid.UUID, priced pricedDeposits) error {
	if err := q.DeleteSalesInvoiceDeposits(ctx, id); err != nil {
		return fmt.Errorf("delete sales invoice deposits: %w", err)
	}
	for _, d := range priced.rows {
		d.SalesInvoiceID = id
		if err := q.InsertSalesInvoiceDeposit(ctx, d); err != nil {
			return fmt.Errorf("insert sales invoice deposit %d: %w", d.LineNo, err)
		}
	}
	if err := q.SetSalesInvoiceDepositTotals(ctx, store.SetSalesInvoiceDepositTotalsParams{
		TotalDeposit: priced.total, TotalDepositPpn: priced.ppn, TotalDepositPph23: priced.pph23, ID: id,
	}); err != nil {
		return fmt.Errorf("set the deposit totals: %w", err)
	}
	return nil
}

// deductedDeposits is what an invoice being submitted or posted deducts, with every share worked out
// again from what the other POSTED invoices have left.
type deductedDeposits struct {
	lines             []deductedDeposit
	total, ppn, pph23 decimal.Decimal
}

type deductedDeposit struct {
	store.ListSalesInvoiceDepositsRow
	// account is the one the deposit credited; nil on one not posted.
	account *uuid.UUID
}

// write stores the shares on the invoice id and their sums on its head.
func (d deductedDeposits) write(ctx context.Context, q *store.Queries, id uuid.UUID) error {
	if len(d.lines) == 0 {
		return nil
	}
	for _, l := range d.lines {
		if err := q.SetSalesInvoiceDepositShare(ctx, store.SetSalesInvoiceDepositShareParams{
			DppAmount: l.DppAmount, PpnAmount: l.PpnAmount, Pph23Amount: l.Pph23Amount, SalesInvoiceID: id, LineNo: l.LineNo,
		}); err != nil {
			return fmt.Errorf("set the share of deposit line %d: %w", l.LineNo, err)
		}
	}
	if err := q.SetSalesInvoiceDepositTotals(ctx, store.SetSalesInvoiceDepositTotalsParams{
		TotalDeposit: d.total, TotalDepositPpn: d.ppn, TotalDepositPph23: d.pph23, ID: id,
	}); err != nil {
		return fmt.Errorf("set the deposit totals: %w", err)
	}
	return nil
}

// ppnCollector names who pays the PPN of a bill to the state.
func ppnCollector(byCustomer bool) string {
	if byCustomer {
		return "Pelanggan"
	}
	return "JSM"
}

// checkDeposits locks the deposits the invoice header deducts and names what keeps each from being
// deducted: not POSTED, of another Customer, not dated or not paid by the invoice date, more than is
// left of it, or more than was left on some day from the invoice date on, since a voided invoice still
// stands in the ledger until its void date (#460). Together they may not take more than the value
// before PPN or the PPN of the invoice.
func (c invoiceChecker) checkDeposits(
	ctx context.Context, q *store.Queries, header store.GetSalesInvoiceRow, currency finance.Currency, linesComplete bool,
) (deductedDeposits, []finance.PostingViolation, error) {
	var out deductedDeposits
	rows, err := q.ListSalesInvoiceDeposits(ctx, header.ID)
	if err != nil {
		return out, nil, fmt.Errorf("read the deposits of sales invoice: %w", err)
	}
	if len(rows) == 0 {
		return out, nil, nil
	}
	ids := make([]uuid.UUID, 0, len(rows))
	for _, r := range rows {
		ids = append(ids, r.CustomerDepositID)
	}
	deposits, deductions, err := lockedDeposits(ctx, q, ids, header.ID)
	if err != nil {
		return out, nil, err
	}
	paid, err := invoiceReductions(ctx, q, uuid.Nil, ids...)
	if err != nil {
		return out, nil, err
	}
	taxCodeIDs := make([]*uuid.UUID, 0, len(deposits))
	for _, d := range deposits {
		taxCodeIDs = append(taxCodeIDs, d.TaxCodeID)
	}
	taxCodes, err := taxCodesByID(ctx, c.finance, taxCodeIDs)
	if err != nil {
		return out, nil, err
	}
	var (
		violations []finance.PostingViolation
		takes      []finance.PendingReduction
		taken      = takenBy(deductions)
		date       = core.FormatDate(header.InvoiceDate)
	)
	for i, r := range rows {
		d := deposits[r.CustomerDepositID]
		refuse := func(field, format string, args ...any) {
			violations = append(violations, finance.PostingViolation{Field: depositField(i, field), Message: fmt.Sprintf(format, args...)})
		}
		number := depositNumber(d)
		paidOn := finance.DepositPaidOn(d.NetTotal, d.InvoiceDate, paid[d.ID])
		switch {
		case d.Status != string(finance.DocumentPosted):
			refuse("customer_deposit_id", "uang muka %s belum diposting atau sudah dibatalkan", number)
		case d.CustomerID != header.CustomerID:
			refuse("customer_deposit_id", "uang muka %s milik Pelanggan lain", number)
		// A Uang Muka is part of the same transaction, so its PPN, when it bears any, is collected by the
		// same one as the invoice's (spec #547).
		case d.TotalPpn.IsPositive() && d.PpnCollectedByCustomer != header.PpnCollectedByCustomer:
			refuse("customer_deposit_id", "PPN uang muka %s dipungut %s, sedangkan PPN faktur ini dipungut %s; samakan pilihan PPN dipungut atau lepaskan uang muka",
				number, ppnCollector(d.PpnCollectedByCustomer), ppnCollector(header.PpnCollectedByCustomer))
		case d.InvoiceDate.After(header.InvoiceDate):
			refuse("customer_deposit_id", "uang muka %s bertanggal %s, sesudah tanggal faktur %s", number, core.FormatDate(d.InvoiceDate), date)
		case paidOn == nil:
			refuse("customer_deposit_id", "uang muka %s belum lunas", number)
		case paidOn.After(header.InvoiceDate):
			refuse("customer_deposit_id", "uang muka %s baru lunas %s, sesudah tanggal faktur %s", number, core.FormatDate(*paidOn), date)
		}
		if left := d.Subtotal.Sub(taken[d.ID].amount); r.Amount.GreaterThan(left) {
			refuse("amount", "melebihi sisa uang muka %s, yaitu %s", number, currency.Format(left))
		} else {
			take := finance.PendingReduction{Owing: "uang muka " + number, Owed: d.Subtotal, Amount: r.Amount}
			for _, u := range deductions {
				if u.CustomerDepositID == d.ID {
					take.Reductions = append(take.Reductions, finance.Reduction{
						DocumentID: u.SalesInvoiceID, Kind: salesInvoiceDocument.label, Number: u.Number, Date: u.InvoiceDate, VoidDate: u.VoidDate, Amount: u.Amount,
					})
				}
			}
			takes = append(takes, take)
		}
		share := depositValueOf(d, taxCodes, currency).share(taken[d.ID], r.Amount, currency)
		r.DppAmount, r.PpnAmount, r.Pph23Amount = share.dpp, share.ppn, share.pph23
		out.lines = append(out.lines, deductedDeposit{ListSalesInvoiceDepositsRow: r, account: d.DepositAccountID})
		out.total, out.ppn, out.pph23 = out.total.Add(r.Amount), out.ppn.Add(share.ppn), out.pph23.Add(share.pph23)
	}
	if violation, found := finance.BackdatedViolation("tanggal faktur", header.InvoiceDate, takes); found {
		violation.Field = "invoice_date"
		violations = append(violations, violation)
	}
	// While a line lacks something, the invoice's own figures do not hold it yet.
	if linesComplete && out.total.GreaterThan(header.Subtotal) {
		violations = append(violations, finance.PostingViolation{Field: "total_deposit", Message: "Uang muka dipotong melebihi nilai faktur sebelum PPN"})
	}
	if linesComplete && out.ppn.GreaterThan(header.TotalPpn) {
		violations = append(violations, finance.PostingViolation{Field: "total_ppn", Message: "PPN uang muka dipotong melebihi PPN faktur"})
	}
	return out, violations, nil
}

// checkDepositPaymentVoid refuses to void a Penerimaan Pelanggan that paid a deposit an invoice
// deducts. The caller holds the deposits among its invoices locked, and the Customer before them.
func checkDepositPaymentVoid(
	ctx context.Context, q *store.Queries, invoices []store.LockSalesInvoicesToSettleRow, voidDate time.Time,
) ([]finance.PostingViolation, error) {
	numbers := map[uuid.UUID]string{}
	var ids []uuid.UUID
	for _, i := range invoices {
		if i.Kind == customerDepositDocument.kind() {
			ids = append(ids, i.ID)
			if i.Number != nil {
				numbers[i.ID] = *i.Number
			}
		}
	}
	if len(ids) == 0 {
		return nil, nil
	}
	deductions, err := q.ListDepositDeductions(ctx, store.ListDepositDeductionsParams{Ids: ids})
	if err != nil {
		return nil, fmt.Errorf("read what the invoices deducted: %w", err)
	}
	uses := make([]finance.DepositDeduction, 0, len(deductions))
	for _, d := range deductions {
		uses = append(uses, finance.DepositDeduction{Deposit: numbers[d.CustomerDepositID], Document: d.Number, VoidDate: d.VoidDate})
	}
	return finance.DepositUsedRefusal{
		Code: finance.PostingCustomerDepositUsed, Field: "customer_deposit",
		Deposit: customerDepositDocument.label, Document: salesInvoiceDocument.label, UndoFirst: "void fakturnya lebih dulu",
	}.Violations(uses, voidDate), nil
}

// depositBalanceOf is what is left of the POSTED deposit id of nominal.
func depositBalanceOf(ctx context.Context, q *store.Queries, id uuid.UUID, nominal decimal.Decimal) (DepositBalance, error) {
	deductions, err := q.ListDepositDeductions(ctx, store.ListDepositDeductionsParams{Ids: []uuid.UUID{id}})
	if err != nil {
		return DepositBalance{}, fmt.Errorf("read what the invoices deducted: %w", err)
	}
	balance := DepositBalance{Remaining: nominal, Uses: []DepositUse{}}
	for _, d := range deductions {
		if d.VoidDate != nil {
			continue
		}
		balance.Remaining = balance.Remaining.Sub(d.Amount)
		balance.Uses = append(balance.Uses, DepositUse{SalesInvoiceID: d.SalesInvoiceID, Number: d.Number, InvoiceDate: d.InvoiceDate, Amount: d.Amount})
	}
	return balance, nil
}

func (s *service) OpenCustomerDeposits(ctx context.Context, customerID uuid.UUID) ([]OpenCustomerDeposit, error) {
	var (
		rows       []store.ListPostedCustomerDepositsRow
		deductions []store.ListDepositDeductionsRow
		paid       map[uuid.UUID][]finance.Reduction
		currency   finance.Currency
	)
	// One snapshot, so the deposits, what was deducted of them and their receipts are of one moment.
	err := db.ReadSnapshot(ctx, s.pool, func(tx pgx.Tx) error {
		q := s.q.WithTx(tx)
		documentCurrency, err := s.finance.DocumentCurrency(ctx, tx)
		if err != nil {
			return fmt.Errorf("open deposit currency: %w", err)
		}
		currency = documentCurrency.Currency
		if rows, err = q.ListPostedCustomerDeposits(ctx, customerID); err != nil {
			return fmt.Errorf("list customer deposits: %w", err)
		}
		ids := make([]uuid.UUID, 0, len(rows))
		for _, r := range rows {
			ids = append(ids, r.ID)
		}
		if deductions, err = q.ListDepositDeductions(ctx, store.ListDepositDeductionsParams{Ids: ids}); err != nil {
			return fmt.Errorf("read what the invoices deducted: %w", err)
		}
		if paid, err = invoiceReductions(ctx, q, uuid.Nil, ids...); err != nil {
			return fmt.Errorf("read what reduces the deposits: %w", err)
		}
		return nil
	})
	if err != nil {
		return nil, fmt.Errorf("read open customer deposits: %w", err)
	}
	taxCodeIDs := make([]*uuid.UUID, 0, len(rows))
	for _, r := range rows {
		taxCodeIDs = append(taxCodeIDs, r.TaxCodeID)
	}
	taxCodes, err := taxCodesByID(ctx, s.finance, taxCodeIDs)
	if err != nil {
		return nil, err
	}
	taken := takenBy(deductions)
	open := []OpenCustomerDeposit{}
	for _, r := range rows {
		t := taken[r.ID]
		if !r.Subtotal.GreaterThan(t.amount) {
			continue
		}
		pph23 := estimatedPPh23OfDeposit(r.Subtotal, r.TaxCodeID, taxCodes, currency)
		open = append(open, OpenCustomerDeposit{
			ID: r.ID, Number: r.Number, Description: r.Description, InvoiceDate: r.InvoiceDate,
			Amount: r.Subtotal, PPNAmount: r.TotalPpn, PPh23Amount: pph23,
			Remaining: r.Subtotal.Sub(t.amount), RemainingPPN: r.TotalPpn.Sub(t.ppn), RemainingPPh23: pph23.Sub(t.pph23),
			PaidOn:                 finance.DepositPaidOn(r.NetTotal, r.InvoiceDate, paid[r.ID]),
			PPNCollectedByCustomer: r.PpnCollectedByCustomer,
		})
	}
	return open, nil
}
