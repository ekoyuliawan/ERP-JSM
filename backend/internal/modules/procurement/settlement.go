package procurement

import (
	"context"
	"fmt"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/shopspring/decimal"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/core"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/procurement/store"
)

// An open bill (Tagihan terbuka) is a POSTED bill of a Vendor that payments have not fully
// settled. Everything that reads what a bill still owes is here, since Vendor Deposits and Opening
// Payables are owed and paid the same way and join it (spec #436).

// OpenBill is one bill of a Vendor that still owes something.
type OpenBill struct {
	ID               uuid.UUID
	Number           string
	VendorBillNumber string
	BillDate         time.Time
	PostingDate      time.Time
	DueDate          time.Time
	// Total is Utang ke Vendor of the bill, and Outstanding what POSTED payments have left of it.
	Total       decimal.Decimal
	Outstanding decimal.Decimal
}

// Settlement is what is left of a POSTED bill (Sisa) and the POSTED Vendor Payments that settled
// the rest, in the order they were posted.
type Settlement struct {
	Outstanding decimal.Decimal
	Status      finance.SettlementStatus
	Payments    []SettlementPayment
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
	rows, err := s.q.ListOpenBills(ctx, store.ListOpenBillsParams{VendorID: vendorID, AsOf: asOf})
	if err != nil {
		return nil, fmt.Errorf("list open bills: %w", err)
	}
	bills := make([]OpenBill, 0, len(rows))
	for _, row := range rows {
		bills = append(bills, OpenBill(row))
	}
	return bills, nil
}

// settlementOfBill is what is left of a bill that owes netPayable.
func settlementOfBill(ctx context.Context, q *store.Queries, id uuid.UUID, netPayable decimal.Decimal) (Settlement, error) {
	rows, err := q.ListAPBillPayments(ctx, id)
	if err != nil {
		return Settlement{}, fmt.Errorf("read the payments of ap bill: %w", err)
	}
	out := Settlement{Outstanding: netPayable, Payments: make([]SettlementPayment, 0, len(rows))}
	for _, row := range rows {
		out.Payments = append(out.Payments, SettlementPayment(row))
		out.Outstanding = out.Outstanding.Sub(row.Settled)
	}
	out.Status = finance.SettlementStatusOf(out.Outstanding, len(out.Payments) > 0)
	return out, nil
}

// openBill is a bill a payment names as the checks find it, locked until the transaction ends, with
// what is left of it once the other POSTED payments settled their parts.
type openBill struct {
	number   string
	posted   bool
	vendorID uuid.UUID
	// bookedOn is the date the bill entered the ledger, its posting date: a payment dated before it
	// would debit Utang Usaha before the credit it settles.
	bookedOn    time.Time
	outstanding decimal.Decimal
}

// lockOpenBills locks the bills ids in the order every payment shares, by id (spec #436), and says
// what each is for a payment other than paymentID: the second of two payments posting one bill reads
// what the first settled.
func lockOpenBills(ctx context.Context, q *store.Queries, paymentID uuid.UUID, ids []uuid.UUID) (map[uuid.UUID]openBill, error) {
	rows, err := q.LockOpenBills(ctx, ids)
	if err != nil {
		return nil, fmt.Errorf("lock bills: %w", err)
	}
	paid, err := q.SettledOfOpenBills(ctx, store.SettledOfOpenBillsParams{Ids: ids, ExcludedPaymentID: paymentID})
	if err != nil {
		return nil, fmt.Errorf("read what the bills have settled: %w", err)
	}
	settled := map[uuid.UUID]decimal.Decimal{}
	for _, r := range paid {
		settled[r.ApBillID] = r.Settled
	}
	bills := make(map[uuid.UUID]openBill, len(rows))
	for _, r := range rows {
		bills[r.ID] = openBill{
			number: r.Number, posted: r.Status == string(finance.DocumentPosted), vendorID: r.VendorID,
			bookedOn: r.PostingDate, outstanding: r.NetPayable.Sub(settled[r.ID]),
		}
	}
	return bills, nil
}

// checkAPBillVoid refuses to void a bill a POSTED payment settled, or on a date before the Void of a
// payment that settled it: the bill's reversal would reach the ledger first and leave, on the days
// between, the payment's debit with no bill for it to settle. The lifecycle holds the bill FOR
// UPDATE, which a payment posting waits for.
func checkAPBillVoid(ctx context.Context, tx pgx.Tx, q *store.Queries, id uuid.UUID, voidDate time.Time) (finance.VoidCheck, error) {
	payments, err := q.WithTx(tx).ListAPBillPayments(ctx, id)
	if err != nil {
		return finance.VoidCheck{}, fmt.Errorf("read the payments of ap bill %s: %w", id, err)
	}
	later, err := q.WithTx(tx).ListVendorPaymentVoidsAfterOfAPBill(ctx, store.ListVendorPaymentVoidsAfterOfAPBillParams{VoidDate: &voidDate, ApBillID: id})
	if err != nil {
		return finance.VoidCheck{}, fmt.Errorf("read the voided payments of ap bill %s: %w", id, err)
	}
	var violations []finance.PostingViolation
	if len(payments) > 0 {
		numbers := make([]string, 0, len(payments))
		for _, p := range payments {
			numbers = append(numbers, p.Number)
		}
		violations = append(violations, finance.PostingViolation{
			Code: finance.PostingDocumentSettled, Field: "vendor_payment",
			Message: "Tagihan Vendor sudah dibayar Pembayaran Vendor " + strings.Join(numbers, ", ") + "; void pembayarannya lebih dulu",
		})
	}
	if len(later) > 0 {
		voided := make([]string, 0, len(later))
		for _, p := range later {
			voided = append(voided, p.Number+" dibatalkan "+p.VoidDate.Format(time.DateOnly))
		}
		violations = append(violations, finance.PostingViolation{
			Code: finance.PostingDocumentSettled, Field: "void_date",
			Message: fmt.Sprintf("tanggal void Tagihan Vendor %s lebih awal daripada void Pembayaran Vendor yang melunasinya (%s); pakai tanggal yang sama atau sesudahnya",
				voidDate.Format(time.DateOnly), strings.Join(voided, ", ")),
		})
	}
	return finance.VoidCheck{Violations: violations}, nil
}
