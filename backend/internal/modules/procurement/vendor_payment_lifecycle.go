package procurement

import (
	"context"
	"fmt"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/shopspring/decimal"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/core"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/procurement/store"
)

// JournalSourceVendorPayment is the kind a Vendor Payment registers with the finance lifecycle, and
// the source of every Journal Entry it posts.
const JournalSourceVendorPayment finance.JournalSourceType = "VENDOR_PAYMENT"

// vendorPaymentNumbering counts a Cash Account's payments from 1 again every month: the voucher of
// a bank, as Kas Keluar is numbered.
var vendorPaymentNumbering = core.SequenceTemplate{Format: "PV/{kode}/{YYYY}/{MM}/{SEQ:4}", ResetRule: core.ResetMonthly}

func vendorPaymentRef(id uuid.UUID, version int) finance.DocumentRef {
	return finance.DocumentRef{Type: JournalSourceVendorPayment, ID: id, Version: version}
}

// vendorPaymentAfter is the document id read again once the action that answered err committed, or err.
func (s *service) vendorPaymentAfter(ctx context.Context, id uuid.UUID, err error) (VendorPayment, error) {
	if err != nil {
		return VendorPayment{}, err
	}
	return s.VendorPayment(ctx, id)
}

func (s *service) SubmitVendorPayment(ctx context.Context, by uuid.UUID, id uuid.UUID, version int) (VendorPayment, error) {
	return s.vendorPaymentAfter(ctx, id, s.finance.SubmitDocument(ctx, by, vendorPaymentRef(id, version)))
}

func (s *service) PostVendorPayment(ctx context.Context, by uuid.UUID, id uuid.UUID, version int) (VendorPayment, error) {
	return s.vendorPaymentAfter(ctx, id, s.finance.PostDocument(ctx, by, vendorPaymentRef(id, version)))
}

func (s *service) VoidVendorPayment(ctx context.Context, by uuid.UUID, id uuid.UUID, version int, void finance.DocumentVoid) (VendorPayment, error) {
	return s.vendorPaymentAfter(ctx, id, s.finance.VoidDocument(ctx, by, vendorPaymentRef(id, version), void))
}

func (s *service) ReturnVendorPaymentToDraft(ctx context.Context, by uuid.UUID, id uuid.UUID, version int, reason string) (VendorPayment, error) {
	return s.vendorPaymentAfter(ctx, id, s.finance.ReturnDocumentToDraft(ctx, by, vendorPaymentRef(id, version), reason))
}

func (s *service) DeleteVendorPayment(ctx context.Context, by uuid.UUID, id uuid.UUID, version int) error {
	return s.finance.DeleteDraft(ctx, by, vendorPaymentRef(id, version))
}

// VendorPaymentDocument is the Vendor Payment as a Source Document of the finance lifecycle
// (ADR 0015). Like the AP Bill it posts to AP_TRADE, which no other source may.
func VendorPaymentDocument(pool *pgxpool.Pool) finance.DocumentAdapter {
	return func(ledger finance.Service) finance.SourceDocument {
		q := store.New(pool)
		checker := vendorPaymentChecker{q: q, finance: ledger}
		return finance.SourceDocument{
			Type:            JournalSourceVendorPayment,
			Label:           "Pembayaran Vendor",
			ControlAccounts: []finance.AccountMappingCode{finance.AccountMappingAPTrade},
			CashFlowLine:    finance.CashFlowToVendors,
			Sequence:        core.DocumentTypeVendorPayment,
			ScopedSequence:  &vendorPaymentNumbering,
			ErrNotFound:     ErrVendorPaymentNotFound,
			Lock: func(ctx context.Context, tx pgx.Tx, id uuid.UUID) (finance.LockedDocument, error) {
				row, err := q.WithTx(tx).LockVendorPayment(ctx, id)
				return finance.LockedDocument{Status: finance.DocumentStatus(row.Status), Version: row.Version, JournalEntryID: row.JournalEntryID, SubmittedByUserID: row.SubmittedByUserID}, err
			},
			Check: checker.check,
			CheckVoid: func(ctx context.Context, tx pgx.Tx, id uuid.UUID, void finance.DocumentVoid) (finance.VoidCheck, error) {
				return checkDepositPaymentVoid(ctx, q.WithTx(tx), id, void.Date)
			},
			MarkSubmitted: func(ctx context.Context, tx pgx.Tx, w finance.DocumentWrite) (int64, error) {
				return q.WithTx(tx).SubmitVendorPayment(ctx, store.SubmitVendorPaymentParams{Now: w.At, By: w.By, ID: w.ID, Version: w.Version})
			},
			MarkDraft: func(ctx context.Context, tx pgx.Tx, w finance.ReturnedWrite) (int64, error) {
				return q.WithTx(tx).ReturnVendorPaymentToDraft(ctx, store.ReturnVendorPaymentToDraftParams{Now: w.At, By: w.By, ReturnReason: w.Reason, ID: w.ID, Version: w.Version})
			},
			MarkPosted: func(ctx context.Context, tx pgx.Tx, w finance.PostedWrite) (int64, error) {
				return q.WithTx(tx).PostVendorPayment(ctx, store.PostVendorPaymentParams{
					Number: w.Number, JournalEntryID: w.JournalEntryID, Now: w.At, By: w.By, ID: w.ID, Version: w.Version,
				})
			},
			MarkVoided: func(ctx context.Context, tx pgx.Tx, w finance.VoidedWrite) (int64, error) {
				return q.WithTx(tx).VoidVendorPayment(ctx, store.VoidVendorPaymentParams{
					VoidDate: w.VoidDate, VoidReason: w.Reason, ReversalJournalEntryID: w.ReversalID,
					Now: w.At, By: w.By, ID: w.ID, Version: w.Version,
				})
			},
			Delete: func(ctx context.Context, tx pgx.Tx, w finance.DocumentWrite) (int64, error) {
				return q.WithTx(tx).DeleteVendorPayment(ctx, store.DeleteVendorPaymentParams{ID: w.ID, Version: w.Version})
			},
			CountSubmitted: func(ctx context.Context, tx pgx.Tx, from, to time.Time) (int64, error) {
				return q.WithTx(tx).CountSubmittedVendorPayments(ctx, store.CountSubmittedVendorPaymentsParams{FromDate: from, ToDate: to})
			},
		}
	}
}

// vendorPaymentChecker runs the Vendor Payment's own checks for the lifecycle, with only what they
// need.
type vendorPaymentChecker struct {
	q       *store.Queries
	finance finance.Service
}

// check builds the journal of the payment id and names every violation the Posting Engine cannot
// see: a Cash Account no longer active, no bill at all, a bill that is not an open one of the
// Vendor's booked by the payment date, more settled than what is left now or on any date from the
// payment date on (finance.BackdatedViolation), and at Posting a Cash Account
// that would go below zero. A deactivated Vendor is still paid. Submit and post check the same rules,
// since all of it may change while the document waits. The lock order is the Cash Account first,
// then the bills by id (spec #436), held until tx ends.
func (c vendorPaymentChecker) check(ctx context.Context, tx pgx.Tx, id uuid.UUID, stage finance.CheckStage) (finance.DocumentCheck, error) {
	q := c.q.WithTx(tx)
	header, err := q.GetVendorPayment(ctx, id)
	if err != nil {
		return finance.DocumentCheck{}, fmt.Errorf("read vendor payment: %w", err)
	}
	allocations, err := q.ListVendorPaymentAllocations(ctx, id)
	if err != nil {
		return finance.DocumentCheck{}, fmt.Errorf("read vendor payment allocations: %w", err)
	}
	cash, err := c.lockCashAccount(ctx, tx, header, stage)
	if err != nil {
		return finance.DocumentCheck{}, err
	}
	if stage == finance.CheckSubmit {
		if err := freezeVendorBank(ctx, q, header); err != nil {
			return finance.DocumentCheck{}, err
		}
	}
	bills, err := lockOpenBills(ctx, q, id, allocations)
	if err != nil {
		return finance.DocumentCheck{}, err
	}

	var violations []finance.PostingViolation
	if !cash.IsActive {
		violations = append(violations, finance.PostingViolation{Field: "cash_account_id", Message: fmt.Sprintf("Rekening Kas/Bank %s nonaktif", cash.Code)})
	}
	totalSettled, totalCash, totalDiscount := decimal.Zero, decimal.Zero, decimal.Zero
	var takes []finance.PendingReduction
	for i, a := range allocations {
		totalSettled, totalCash, totalDiscount = totalSettled.Add(a.Settled), totalCash.Add(a.Cash), totalDiscount.Add(a.Discount)
		bill := bills[billIDOf(a)]
		if violation, found := billViolation(i, a, bill, header); found {
			violations = append(violations, violation)
		}
		// A line refused only for its date still counts towards the date named.
		if bill.posted && bill.vendorID == header.VendorID && a.Settled.LessThanOrEqual(bill.outstanding) {
			takes = append(takes, finance.PendingReduction{Owing: "tagihan " + bill.name, Owed: bill.netPayable, Amount: a.Settled, Reductions: bill.reductions})
		}
	}
	if violation, found := finance.BackdatedViolation("tanggal pembayaran", header.DocumentDate, takes); found {
		violations = append(violations, violation)
	}
	if len(allocations) == 0 {
		violations = append(violations, finance.PostingViolation{Field: "allocations", Message: "Pembayaran Vendor harus melunasi minimal satu tagihan"})
	}
	// What leaves the Cash Account: the Tunai, and the Biaya transfer the company bears on top of it.
	outflow := totalCash
	if header.FeeAccountID != nil {
		outflow = outflow.Add(header.FeeAmount.Decimal)
		feeViolations, err := c.finance.FeeAccountViolations(ctx, tx, *header.FeeAccountID)
		if err != nil {
			return finance.DocumentCheck{}, err
		}
		violations = append(violations, feeViolations...)
	}
	if stage == finance.CheckPost {
		overdrawn, err := c.finance.CashBalanceViolations(ctx, tx, cash, header.DocumentDate, outflow.Neg())
		if err != nil {
			return finance.DocumentCheck{}, err
		}
		violations = append(violations, overdrawn...)
	}

	request := finance.JournalRequest{
		Date: header.DocumentDate, DateField: "document_date", CurrencyCode: header.CurrencyCode, ExchangeRate: header.ExchangeRate,
	}
	if len(allocations) > 0 {
		request.Lines = paymentLines(header, cash, totalSettled, outflow, totalDiscount)
	}
	vendorName := header.VendorName
	check := finance.DocumentCheck{
		Journal: request, Violations: violations, JournalIncomplete: len(allocations) == 0,
		Describe: func(number string) string { return "Pembayaran Vendor " + number + " kepada " + vendorName },
	}
	if stage == finance.CheckPost {
		check.Scope = core.DocumentScope{ID: cash.ID, Code: cash.Code}
	}
	return check, nil
}

// paymentLines is the journal of a payment that settles settled: Utang Usaha and the Biaya transfer are
// debited, the Cash Account credited with what leaves it (outflow) and Potongan Pembelian with discount.
// Lines of 0 are left out, so a payment of Potongan alone moves no cash. Potongan does not correct PPN
// Masukan.
func paymentLines(header store.GetVendorPaymentRow, cash finance.CashAccountRef, settled, outflow, discount decimal.Decimal) []finance.JournalRequestLine {
	lines := []finance.JournalRequestLine{{Mapping: finance.AccountMappingAPTrade, Side: finance.JournalSideDebit, AmountTx: settled}}
	if header.FeeAccountID != nil {
		lines = append(lines, finance.JournalRequestLine{
			AccountID: *header.FeeAccountID, Side: finance.JournalSideDebit, AmountTx: header.FeeAmount.Decimal, CostCenterID: header.FeeCostCenterID,
			Memo: "Biaya transfer", Fields: finance.JournalLineFields{Account: "fee_account_id", CostCenter: "fee_cost_center_id"},
		})
	}
	if outflow.IsPositive() {
		lines = append(lines, finance.JournalRequestLine{
			AccountID: cash.Account.ID, Side: finance.JournalSideCredit, AmountTx: outflow,
			Fields: finance.JournalLineFields{Account: "cash_account_id"},
		})
	}
	if discount.IsPositive() {
		lines = append(lines, finance.JournalRequestLine{Mapping: finance.AccountMappingPurchaseDiscount, Side: finance.JournalSideCredit, AmountTx: discount})
	}
	return lines
}

// lockCashAccount holds the Cash Account of the payment until tx ends: FOR UPDATE at Posting, which
// takes money out of it, FOR SHARE before.
func (c vendorPaymentChecker) lockCashAccount(ctx context.Context, tx pgx.Tx, header store.GetVendorPaymentRow, stage finance.CheckStage) (finance.CashAccountRef, error) {
	lock := c.finance.LockCashAccountRefs
	if stage == finance.CheckPost {
		lock = c.finance.LockCashAccountRefsForUpdate
	}
	cashAccounts, err := lock(ctx, tx, []uuid.UUID{header.CashAccountID})
	if err != nil {
		return finance.CashAccountRef{}, err
	}
	cash, ok := cashAccounts[header.CashAccountID]
	if !ok {
		return finance.CashAccountRef{}, fmt.Errorf("vendor payment %s: %w", header.ID, finance.ErrCashAccountNotFound)
	}
	return cash, nil
}

// freezeVendorBank writes on the DRAFT being submitted the Vendor's account as it is now. A rejected
// submit rolls it back with the rest.
func freezeVendorBank(ctx context.Context, q *store.Queries, header store.GetVendorPaymentRow) error {
	vendor, err := q.LockVendorToPay(ctx, header.VendorID)
	if err != nil {
		return fmt.Errorf("lock vendor: %w", err)
	}
	if err := q.FreezeVendorPaymentBank(ctx, store.FreezeVendorPaymentBankParams{
		BankName: vendor.BankName, BankAccountNumber: vendor.BankAccountNumber, BankAccountHolder: vendor.BankAccountHolder, ID: header.ID,
	}); err != nil {
		return fmt.Errorf("freeze the account of the vendor: %w", err)
	}
	return nil
}

// billViolation is why allocation a, number i of the payment header, may not settle its bill as it
// is now, or false when it may.
func billViolation(i int, a store.ListVendorPaymentAllocationsRow, bill openBill, header store.GetVendorPaymentRow) (finance.PostingViolation, bool) {
	at := func(field string) string { return fmt.Sprintf("allocations.%d.%s", i, field) }
	switch {
	case !bill.posted:
		return finance.PostingViolation{Field: at("bill_id"), Message: fmt.Sprintf("tagihan %s belum diposting atau sudah dibatalkan", bill.name)}, true
	case bill.vendorID != header.VendorID:
		return finance.PostingViolation{Field: at("bill_id"), Message: fmt.Sprintf("tagihan %s milik Vendor lain", bill.name)}, true
	case bill.bookedOn.After(header.DocumentDate):
		return finance.PostingViolation{
			Field: at("bill_id"),
			Message: fmt.Sprintf("tagihan %s dibukukan %s, sesudah tanggal pembayaran %s",
				bill.name, core.FormatDate(bill.bookedOn), core.FormatDate(header.DocumentDate)),
		}, true
	case a.Settled.GreaterThan(bill.outstanding):
		return finance.PostingViolation{
			Field:   at("cash"),
			Message: fmt.Sprintf("Dilunasi %s melebihi sisa tagihan %s, yaitu %s", a.Settled, bill.name, bill.outstanding),
		}, true
	}
	return finance.PostingViolation{}, false
}
