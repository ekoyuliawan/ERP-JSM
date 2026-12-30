package sales

import (
	"context"
	"fmt"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/sales/store"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/platform/db"
)

// VATDocuments lists the Faktur Penjualan, Uang Muka Pelanggan and Nota Kredit with PPN for finance's Laporan PPN; the
// composition root hands it to finance.New (ADR 0012).
func VATDocuments(pool *pgxpool.Pool) finance.VATSource {
	q := store.New(pool)
	return func(ctx context.Context, tx pgx.Tx, r finance.ReportRange) ([]finance.VATDocument, error) {
		rows, err := q.WithTx(tx).ListVATSalesDocuments(ctx, store.ListVATSalesDocumentsParams{DateFrom: r.From, DateTo: r.To})
		if err != nil {
			return nil, fmt.Errorf("list the sales documents with PPN: %w", err)
		}
		documents := make([]finance.VATDocument, 0, len(rows))
		for _, row := range rows {
			document := finance.VATDocument{
				Kind: finance.VATDocumentKind(row.Kind), ID: row.ID, Number: row.Number, Date: row.DocumentDate,
				PartyName: db.TextOf(row.CustomerName), PartyNPWP: db.TextOf(row.CustomerNpwp),
				PPNCollectedByCustomer: row.PpnCollectedByCustomer,
				TaxInvoiceNumber:       db.TextOf(row.TaxInvoiceNumber), TaxInvoiceDate: row.TaxInvoiceDate,
				FirstTaxInvoiceDate: row.TaxInvoiceFirstDate,
				VoidDate:            row.VoidDate, Counted: finance.VATAmounts{DPP: row.Dpp, PPN: row.Ppn},
			}
			if len(row.ReceivedDates) > 0 {
				document.ReceivedDate = &row.ReceivedDates[0]
			}
			if len(row.ReceiptVoidDates) > 0 {
				document.ReceiptVoidDate = &row.ReceiptVoidDates[0]
			}
			documents = append(documents, document)
		}
		return documents, nil
	}
}
