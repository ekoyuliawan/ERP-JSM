package procurement

import (
	"context"
	"fmt"
	"maps"
	"slices"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/shopspring/decimal"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/core"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/procurement/store"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/platform/db"
)

// An open bill (Tagihan terbuka) is a POSTED Tagihan Vendor or Uang Muka Vendor, or a row of a POSTED
// Saldo Awal Utang, that payments have not fully settled. Everything that reads what a bill still
// owes is here, since all of them are owed and paid the same way (spec #436).

// BillKind says which document an open bill is in.
type BillKind string

const (
	// BillKindAPBill is a Tagihan Vendor, named by its id.
	BillKindAPBill BillKind = "AP_BILL"
	// BillKindVendorDeposit is a Uang Muka Vendor, named by its id.
	BillKindVendorDeposit BillKind = "VENDOR_DEPOSIT"
	// BillKindOpening is one old bill of an Opening Payable, named by the id of its row.
	BillKindOpening BillKind = "OPENING_PAYABLE"
)

// OpenBill is one bill of a Vendor that still owes something.
type OpenBill struct {
	Kind BillKind
	ID   uuid.UUID
	// Number is the official number of the Tagihan Vendor or Uang Muka Vendor, or of the Saldo Awal
	// Utang of the row.
	Number           string
	VendorBillNumber string
	BillDate         time.Time
	PostingDate      time.Time
	DueDate          time.Time
	// Total is Utang ke Vendor of the bill, and Outstanding what POSTED payments have left of it.
	Total       decimal.Decimal
	Outstanding decimal.Decimal
	// Discount is the early payment discount (Potongan) the bill's frozen Payment Term gives on the date
	// asked: its percent of Outstanding up to the last discount day after the bill date, else 0.
	Discount decimal.Decimal
	// PendingPayments are the SUBMITTED payments already naming the bill.
	PendingPayments []PendingPayment
}

// PendingPayment is a SUBMITTED Vendor Payment's claim on a bill: nothing is settled until it is
// posted, but paying the bill again meanwhile would pay it twice.
type PendingPayment struct {
	VendorPaymentID uuid.UUID
	DraftCode       string
	Approved        bool
	// Settled is its Tunai and Potongan for the bill.
	Settled decimal.Decimal
}

// Settlement is what is left of a POSTED bill (Sisa) and the POSTED Vendor Payments that settled
// the rest, in the order they were posted.
type Settlement struct {
	Outstanding decimal.Decimal
	Status      finance.SettlementStatus
	Payments    []SettlementPayment
	// PendingPayments are the SUBMITTED payments already naming the bill; they take nothing off it.
	PendingPayments []PendingPayment
}

// SettlementPayment is one POSTED Vendor Payment's part in settling a bill.
type SettlementPayment struct {
	VendorPaymentID uuid.UUID
	Number          string
	DocumentDate    time.Time
	Settled         decimal.Decimal
}

func (s *service) OpenBills(ctx context.Context, vendorID uuid.UUID, asOf time.Time) ([]OpenBill, error) {
	if asOf.IsZero() {
		return nil, &core.ValidationError{Fields: []core.FieldError{{Field: "date", Message: "wajib diisi"}}}
	}
	var (
		rows     []store.ListOpenBillsRow
		currency finance.Currency
		pending  map[uuid.UUID][]PendingPayment
	)
	// One snapshot, so the bills and the currency they round in are of the same moment.
	err := db.ReadSnapshot(ctx, s.pool, func(tx pgx.Tx) error {
		documentCurrency, err := s.finance.DocumentCurrency(ctx, tx)
		if err != nil {
			return fmt.Errorf("open bill currency: %w", err)
		}
		currency = documentCurrency.Currency
		if rows, err = s.q.WithTx(tx).ListOpenBills(ctx, store.ListOpenBillsParams{VendorID: vendorID, AsOf: asOf}); err != nil {
			return fmt.Errorf("list open bills: %w", err)
		}
		ids := make([]uuid.UUID, 0, len(rows))
		for _, row := range rows {
			ids = append(ids, row.ID)
		}
		if pending, err = pendingPayments(ctx, s.q.WithTx(tx), uuid.Nil, ids); err != nil {
			return err
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	bills := make([]OpenBill, 0, len(rows))
	for _, row := range rows {
		// A Uang Muka Vendor takes no early payment discount, whatever term it froze (GLOSSARY).
		percent := row.TermDiscountPercent
		if BillKind(row.Kind) == BillKindVendorDeposit {
			percent = decimal.NullDecimal{}
		}
		bills = append(bills, OpenBill{
			Kind: BillKind(row.Kind), ID: row.ID, Number: row.Number, VendorBillNumber: row.VendorBillNumber, BillDate: row.BillDate,
			PostingDate: row.PostingDate, DueDate: row.DueDate, Total: row.Total, Outstanding: row.Outstanding,
			Discount:        finance.EarlyPaymentDiscountOn(row.Outstanding, percent, row.TermDiscountDays, row.BillDate, asOf, currency),
			PendingPayments: pending[row.ID],
		})
	}
	return bills, nil
}

// pendingPayments is what every SUBMITTED payment other than excludedID is about to settle of each
// of the bills ids, in the order of their draft codes.
func pendingPayments(
	ctx context.Context, q *store.Queries, excludedID uuid.UUID, ids []uuid.UUID,
) (map[uuid.UUID][]PendingPayment, error) {
	rows, err := q.PendingPaymentsOfBills(ctx, store.PendingPaymentsOfBillsParams{ExcludedDocumentID: excludedID, Ids: ids})
	if err != nil {
		return nil, fmt.Errorf("read the payments waiting on the bills: %w", err)
	}
	pending := map[uuid.UUID][]PendingPayment{}
	for _, r := range rows {
		pending[r.BillID] = append(pending[r.BillID], PendingPayment{
			VendorPaymentID: r.VendorPaymentID, DraftCode: r.DraftCode, Approved: r.Approved, Settled: r.Settled,
		})
	}
	return pending, nil
}

// billReductions is what every document other than excludedID takes off each of the bills ids, POSTED or
// VOIDED, in the order they were posted.
func billReductions(
	ctx context.Context, q *store.Queries, excludedID uuid.UUID, ids ...uuid.UUID,
) (map[uuid.UUID][]finance.Reduction, error) {
	rows, err := q.ReductionsOfBills(ctx, store.ReductionsOfBillsParams{Ids: ids, ExcludedDocumentID: excludedID})
	if err != nil {
		return nil, fmt.Errorf("read what reduces the bills: %w", err)
	}
	reductions := map[uuid.UUID][]finance.Reduction{}
	for _, r := range rows {
		reductions[r.BillID] = append(reductions[r.BillID], finance.Reduction{
			DocumentID: r.DocumentID, Kind: vendorPaymentsSettling.Kind, Number: r.Number,
			Date: r.DocumentDate, VoidDate: r.VoidDate, Amount: r.Amount,
		})
	}
	return reductions, nil
}

// settlementOf is what is left of a bill that owes value, given what reduces it.
func settlementOf(value decimal.Decimal, reductions []finance.Reduction) Settlement {
	out := Settlement{Outstanding: value.Sub(finance.PostedTotal(reductions)), Payments: []SettlementPayment{}}
	for _, r := range reductions {
		if r.VoidDate == nil {
			out.Payments = append(out.Payments, SettlementPayment{
				VendorPaymentID: r.DocumentID, Number: r.Number, DocumentDate: r.Date, Settled: r.Amount,
			})
		}
	}
	out.Status = finance.SettlementStatusOf(out.Outstanding, len(out.Payments) > 0)
	return out
}

// openBill is a bill a payment names as the checks find it, locked until the transaction ends, with
// what is left of it once the other POSTED payments settled their parts.
type openBill struct {
	// name follows "tagihan" in a message: the number of a Tagihan Vendor, or the old number of a
	// row of a Saldo Awal Utang and the document it is in.
	name     string
	posted   bool
	vendorID uuid.UUID
	// bookedOn is the date the bill entered the ledger (the posting date of a Tagihan Vendor, the date of
	// the Saldo Awal Utang): a payment dated before it would debit Utang Usaha before the credit it settles.
	bookedOn                time.Time
	netPayable, outstanding decimal.Decimal
	// reductions are what the other payments, POSTED or VOIDED, take off it on their dates.
	reductions []finance.Reduction
}

// lockOpenBills locks the bills a payment names in the order every payment shares (spec #436), the
// Tagihan Vendor and then the rows of Saldo Awal Utang, each by id, and says what each is for a payment
// other than paymentID: the second of two payments posting one bill reads what the first settled.
func lockOpenBills(
	ctx context.Context, q *store.Queries, paymentID uuid.UUID, allocations []store.ListVendorPaymentAllocationsRow,
) (map[uuid.UUID]openBill, error) {
	var billIDs, openingIDs []uuid.UUID
	for _, a := range allocations {
		if a.ApBillID != nil {
			billIDs = append(billIDs, *a.ApBillID)
		} else if a.OpeningPayableLineID != nil {
			openingIDs = append(openingIDs, *a.OpeningPayableLineID)
		}
	}
	apBills, err := q.LockOpenBills(ctx, billIDs)
	if err != nil {
		return nil, fmt.Errorf("lock bills: %w", err)
	}
	openingBills, err := q.LockOpeningBills(ctx, openingIDs)
	if err != nil {
		return nil, fmt.Errorf("lock old bills: %w", err)
	}
	reductions, err := billReductions(ctx, q, paymentID, append(billIDs, openingIDs...)...)
	if err != nil {
		return nil, err
	}
	bills := make(map[uuid.UUID]openBill, len(apBills)+len(openingBills))
	add := func(id uuid.UUID, bill openBill) {
		bill.reductions = reductions[id]
		bill.outstanding = bill.netPayable.Sub(finance.PostedTotal(bill.reductions))
		bills[id] = bill
	}
	for _, r := range apBills {
		add(r.ID, openBill{
			name: r.Number, posted: r.Status == string(finance.DocumentPosted), vendorID: r.VendorID,
			bookedOn: r.PostingDate, netPayable: r.NetPayable,
		})
	}
	for _, r := range openingBills {
		add(r.ID, openBill{
			name: fmt.Sprintf("lama %s di %s", r.VendorBillNumber, r.DocumentNumber), posted: r.Status == string(finance.DocumentPosted),
			vendorID: r.VendorID, bookedOn: r.DocumentDate, netPayable: r.OutstandingAmount,
		})
	}
	return bills, nil
}

var vendorPaymentsSettling = finance.SettlingPayments{
	Field: "vendor_payment", Kind: "Pembayaran Vendor",
	Settled: "sudah dibayar", UndoFirst: "void pembayarannya lebih dulu",
}

// openingLineIDs are the ids by which the old bills of a Saldo Awal Utang are reduced.
func openingLineIDs(lines []store.ListOpeningPayableLinesRow) []uuid.UUID {
	ids := make([]uuid.UUID, 0, len(lines))
	for _, l := range lines {
		ids = append(ids, l.ID)
	}
	return ids
}

// checkOpeningPayableVoid refuses to void an Opening Payable of which a POSTED payment settled any
// old bill, or on a date before the Void of a payment that did.
func checkOpeningPayableVoid(ctx context.Context, tx pgx.Tx, q *store.Queries, id uuid.UUID, voidDate time.Time) (finance.VoidCheck, error) {
	lines, err := q.WithTx(tx).ListOpeningPayableLines(ctx, id)
	if err != nil {
		return finance.VoidCheck{}, fmt.Errorf("read the lines of opening payable %s: %w", id, err)
	}
	reductions, err := billReductions(ctx, q.WithTx(tx), uuid.Nil, openingLineIDs(lines)...)
	if err != nil {
		return finance.VoidCheck{}, fmt.Errorf("opening payable %s: %w", id, err)
	}
	all := slices.Concat(slices.Collect(maps.Values(reductions))...)
	return finance.VoidCheck{Violations: vendorPaymentsSettling.VoidViolations("Saldo Awal Utang", all, voidDate)}, nil
}

// checkAPBillVoid refuses to void a Tagihan Vendor or Uang Muka Vendor a POSTED payment settled, one whose Bukti Potong Vendor is
// recorded, a Uang Muka Vendor a POSTED bill deducts, or on a date before the Void of a
// payment that settled it or of a bill that deducted it. The lifecycle holds the bill FOR UPDATE, which a payment posting waits
// for.
func checkAPBillVoid(ctx context.Context, tx pgx.Tx, q *store.Queries, doc apDocument, id uuid.UUID, voidDate time.Time) (finance.VoidCheck, error) {
	reductions, err := billReductions(ctx, q.WithTx(tx), uuid.Nil, id)
	if err != nil {
		return finance.VoidCheck{}, fmt.Errorf("ap bill %s: %w", id, err)
	}
	violations := vendorPaymentsSettling.VoidViolations(doc.label, reductions[id], voidDate)
	certificate, err := q.WithTx(tx).GetAPBillWithholdingNumber(ctx, store.GetAPBillWithholdingNumberParams{ID: id, Kind: string(doc.source)})
	if err != nil {
		return finance.VoidCheck{}, fmt.Errorf("read the Bukti Potong of ap bill %s: %w", id, err)
	}
	if certificate != nil {
		violations = append(violations, finance.PostingViolation{
			Code: finance.PostingWithholdingCertificateIssued, Field: "withholding_certificate",
			Message: "Bukti Potong Vendor " + *certificate + " sudah dicatat; batalkan pencatatannya di Bukti Potong Vendor lebih dulu",
		})
	}
	if doc.deposit {
		deposits, deductions, err := lockedDeposits(ctx, q.WithTx(tx), []uuid.UUID{id}, uuid.Nil)
		if err != nil {
			return finance.VoidCheck{}, err
		}
		violations = append(violations, depositUsedViolations(deposits, deductions, voidDate)...)
	}
	return finance.VoidCheck{Violations: violations}, nil
}
