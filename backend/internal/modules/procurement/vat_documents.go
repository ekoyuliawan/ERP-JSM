package procurement

import (
	"context"
	"fmt"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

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
		documents := make([]finance.VATDocument, 0, len(rows))
		for _, row := range rows {
			currency, err := finance.CurrencyOf(row.CurrencyCode)
			if err != nil {
				return nil, err
			}
			// What a deducted Uang Muka Vendor already claimed comes off the bill, its DPP in the same
			// proportion as its value.
			depositDPP := row.DepositDpp.Round(currency.TaxDecimals())
			depositOtherDPP := row.DepositOtherDpp.Round(currency.TaxDecimals())
			documents = append(documents, finance.VATDocument{
				Kind: finance.VATDocumentKind(row.Kind), ID: row.ID, Number: row.Number, Date: row.PostingDate,
				PartyName: db.TextOf(row.VendorName), PartyNPWP: db.TextOf(row.VendorNpwp),
				TaxInvoiceNumber: db.TextOf(row.TaxInvoiceNumber), TaxInvoiceDate: row.TaxInvoiceDate,
				VoidDate:         row.VoidDate,
				DPP:              row.Dpp.Sub(depositDPP),
				PPN:              row.Ppn.Sub(row.DepositPpn),
				NotCreditableDPP: row.OtherDpp.Sub(depositOtherDPP),
				NotCreditablePPN: row.OtherPpn.Sub(row.DepositOtherPpn),
			})
		}
		return documents, nil
	}
}
