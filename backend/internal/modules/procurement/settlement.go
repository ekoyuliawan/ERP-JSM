package procurement

import (
	"context"
	"fmt"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/shopspring/decimal"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/core"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/procurement/store"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/platform/db"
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
	// Discount is the early payment discount (Potongan) the bill's frozen Payment Term gives on the date
	// asked: its percent of Outstanding up to the last discount day after the bill date, else 0.
	Discount decimal.Decimal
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
	var (
		rows     []store.ListOpenBillsRow
		currency finance.Currency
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
		return nil
	})
	if err != nil {
		return nil, err
	}
	bills := make([]OpenBill, 0, len(rows))
	for _, row := range rows {
		bills = append(bills, OpenBill{
			ID: row.ID, Number: row.Number, VendorBillNumber: row.VendorBillNumber, BillDate: row.BillDate,
			PostingDate: row.PostingDate, DueDate: row.DueDate, Total: row.Total, Outstanding: row.Outstanding,
			Discount: finance.EarlyPaymentDiscountOn(row.Outstanding, row.TermDiscountPercent, row.TermDiscountDays, row.BillDate, asOf, currency),
		})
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
	bookedOn                time.Time
	netPayable, outstanding decimal.Decimal
	// reductions are what the other payments, POSTED or VOIDED, take off it on their dates.
	reductions []finance.Reduction
}

// lockOpenBills locks the bills ids in the order every payment shares, by id (spec #436), and says
// what each is for a payment other than paymentID: the second of two payments posting one bill reads
// what the first settled.
func lockOpenBills(ctx context.Context, q *store.Queries, paymentID uuid.UUID, ids []uuid.UUID) (map[uuid.UUID]openBill, error) {
	rows, err := q.LockOpenBills(ctx, ids)
	if err != nil {
		return nil, fmt.Errorf("lock bills: %w", err)
	}
	paid, err := q.ReductionsOfBills(ctx, store.ReductionsOfBillsParams{Ids: ids, ExcludedPaymentID: paymentID})
	if err != nil {
		return nil, fmt.Errorf("read what the bills have settled: %w", err)
	}
	reductions := map[uuid.UUID][]finance.Reduction{}
	for _, r := range paid {
		reductions[r.ApBillID] = append(reductions[r.ApBillID], finance.Reduction{
			Kind: vendorPaymentsSettling.Kind, Number: r.Number, Date: r.DocumentDate, VoidDate: r.VoidDate, Amount: r.Amount,
		})
	}
	bills := make(map[uuid.UUID]openBill, len(rows))
	for _, r := range rows {
		bills[r.ID] = openBill{
			number: r.Number, posted: r.Status == string(finance.DocumentPosted), vendorID: r.VendorID,
			bookedOn: r.PostingDate, netPayable: r.NetPayable, outstanding: r.NetPayable.Sub(finance.PostedTotal(reductions[r.ID])),
			reductions: reductions[r.ID],
		}
	}
	return bills, nil
}

var vendorPaymentsSettling = finance.SettlingPayments{
	Field: "vendor_payment", Kind: "Pembayaran Vendor",
	Settled: "sudah dibayar", UndoFirst: "void pembayarannya lebih dulu",
}

// checkAPBillVoid refuses to void a bill a POSTED payment settled, or on a date before the Void of a
// payment that settled it. The lifecycle holds the bill FOR UPDATE, which a payment posting waits
// for.
func checkAPBillVoid(ctx context.Context, tx pgx.Tx, q *store.Queries, id uuid.UUID, voidDate time.Time) (finance.VoidCheck, error) {
	payments, err := q.WithTx(tx).ListAPBillPayments(ctx, id)
	if err != nil {
		return finance.VoidCheck{}, fmt.Errorf("read the payments of ap bill %s: %w", id, err)
	}
	later, err := q.WithTx(tx).ListVendorPaymentVoidsAfterOfAPBill(ctx, store.ListVendorPaymentVoidsAfterOfAPBillParams{VoidDate: &voidDate, ApBillID: id})
	if err != nil {
		return finance.VoidCheck{}, fmt.Errorf("read the voided payments of ap bill %s: %w", id, err)
	}
	numbers := make([]string, 0, len(payments))
	for _, p := range payments {
		numbers = append(numbers, p.Number)
	}
	voided := make([]finance.VoidedPayment, 0, len(later))
	for _, p := range later {
		voided = append(voided, finance.VoidedPayment(p))
	}
	return finance.VoidCheck{Violations: vendorPaymentsSettling.VoidViolations("Tagihan Vendor", numbers, voided, voidDate)}, nil
}
