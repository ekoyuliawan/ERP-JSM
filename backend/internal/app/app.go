// Package app is the composition root: it assembles the modules the way the server runs them.
// The server and every backend test needing finance or sales build them through New, so no test
// runs a configuration production does not, e.g. finance without a registered Source Document.
package app

import (
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/core"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/procurement"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/sales"
)

// Modules are the module Services of one Instance, sharing one pool and one clock.
type Modules struct {
	Core        core.Service
	Finance     finance.Service
	Sales       sales.Service
	Procurement procurement.Service
}

// New assembles core, finance, sales and procurement on pool, with now as their clock. Every Source Document
// another module owns is registered with finance here (ADR 0015), so a Fiscal Period never closes
// over one still SUBMITTED, without finance importing its module (ADR 0012), and so does the subledger
// of receivables the Neraca reconciles AR_TRADE with (ADR 0016), and the answer to whether a Payment
// Term is in use, which finance needs before it changes its numbers, and the documents with PPN the
// Laporan PPN counts.
func New(pool *pgxpool.Pool, now func() time.Time) (Modules, error) {
	coreService := core.New(pool, now)
	financeService, err := finance.New(pool, coreService, now, sales.ReceivableSubledger(pool),
		finance.AnyPaymentTermReferenced(sales.PaymentTermReferenced(pool), procurement.PaymentTermReferenced(pool)),
		finance.AllVATSources(sales.VATDocuments(pool), procurement.VATDocuments(pool)),
		sales.SalesInvoiceDocument(pool, coreService), sales.CustomerDepositDocument(pool, coreService), sales.OpeningReceivableDocument(pool), sales.CustomerPaymentDocument(pool), sales.CreditNoteDocument(pool), sales.CustomerRefundDocument(pool),
		procurement.APBillDocument(pool, coreService), procurement.VendorDepositDocument(pool, coreService), procurement.VendorPaymentDocument(pool), procurement.OpeningPayableDocument(pool))
	if err != nil {
		return Modules{}, err
	}
	return Modules{
		Core:        coreService,
		Finance:     financeService,
		Sales:       sales.New(pool, coreService, financeService, now),
		Procurement: procurement.New(pool, coreService, financeService, now),
	}, nil
}
