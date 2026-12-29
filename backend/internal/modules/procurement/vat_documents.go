package procurement

import (
	"context"
	"fmt"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/shopspring/decimal"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/procurement/store"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/platform/db"
)

// VATDocuments lists the Tagihan Vendor and Uang Muka Vendor with PPN for finance's Laporan PPN;
// the composition root hands it to finance.New (ADR 0012).
func VATDocuments(pool *pgxpool.Pool) finance.VATSource {
	q := store.New(pool)
	return func(ctx context.Context, tx pgx.Tx, r finance.ReportRange) ([]finance.VATDocument, error) {
		rows, err := q.WithTx(tx).ListVATBills(ctx, store.ListVATBillsParams{DateFrom: r.From, DateTo: r.To})
		if err != nil {
			return nil, fmt.Errorf("list the bills with PPN: %w", err)
		}
		ids := make([]uuid.UUID, 0, len(rows))
		for _, row := range rows {
			ids = append(ids, row.ID)
		}
		deductions, err := q.WithTx(tx).ListVATDeductions(ctx, ids)
		if err != nil {
			return nil, fmt.Errorf("list what the bills deducted: %w", err)
		}
		deducted, err := vatDeductedOf(deductions)
		if err != nil {
			return nil, err
		}
		documents := make([]finance.VATDocument, 0, len(rows))
		for _, row := range rows {
			// What a deducted Uang Muka Vendor already claimed comes off the bill.
			off := deducted[row.ID]
			documents = append(documents, finance.VATDocument{
				Kind: finance.VATDocumentKind(row.Kind), ID: row.ID, Number: row.Number, Date: row.PostingDate,
				PartyName: db.TextOf(row.VendorName), PartyNPWP: db.TextOf(row.VendorNpwp),
				TaxInvoiceNumber: db.TextOf(row.TaxInvoiceNumber), TaxInvoiceDate: row.TaxInvoiceDate,
				FirstTaxInvoiceDate: row.TaxInvoiceFirstDate,
				VoidDate:            row.VoidDate,
				Counted: finance.VATAmounts{
					DPP: row.Dpp.Sub(off.counted.DPP), PPN: row.Ppn.Sub(off.counted.PPN),
				},
				NotCreditable: finance.VATAmounts{
					DPP: row.OtherDpp.Sub(off.notCreditable.DPP), PPN: row.OtherPpn.Sub(off.notCreditable.PPN),
				},
			})
		}
		return documents, nil
	}
}

// vatDeducted is what the Uang Muka Vendor a bill deducts take off it, credited or not as each of
// them was.
type vatDeducted struct{ counted, notCreditable finance.VATAmounts }

// vatDeductedOf totals by bill the PPN and DPP of its deductions, rows holding each Uang Muka
// Vendor's in the order they were posted. A DPP is shared as depositShare shares the PPN: in
// proportion, the deduction that uses up the Uang Muka Vendor taking what is left of it.
func vatDeductedOf(rows []store.ListVATDeductionsRow) (map[uuid.UUID]vatDeducted, error) {
	deducted := map[uuid.UUID]vatDeducted{}
	var deposit uuid.UUID
	takenAmount, takenDPP := decimal.Zero, decimal.Zero
	for _, r := range rows {
		if r.VendorDepositID != deposit {
			deposit, takenAmount, takenDPP = r.VendorDepositID, decimal.Zero, decimal.Zero
		}
		currency, err := finance.CurrencyOf(r.CurrencyCode)
		if err != nil {
			return nil, err
		}
		dpp := r.DppAmount.Mul(r.Amount).DivRound(r.Subtotal, currency.TaxDecimals())
		// A voided deduction takes nothing from the others.
		if r.VoidDate == nil {
			left := decimal.Max(r.DppAmount.Sub(takenDPP), decimal.Zero)
			takenAmount = takenAmount.Add(r.Amount)
			if takenAmount.LessThan(r.Subtotal) {
				dpp = decimal.Min(dpp, left)
			} else {
				dpp = left
			}
			takenDPP = takenDPP.Add(dpp)
		}
		bill := deducted[r.ApBillID]
		amounts := &bill.notCreditable
		if r.PpnCreditable {
			amounts = &bill.counted
		}
		amounts.DPP = amounts.DPP.Add(dpp)
		amounts.PPN = amounts.PPN.Add(r.PpnAmount)
		deducted[r.ApBillID] = bill
	}
	return deducted, nil
}
