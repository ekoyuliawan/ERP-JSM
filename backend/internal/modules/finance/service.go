package finance

import (
	"errors"
	"fmt"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/core"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance/store"
)

type service struct {
	pool *pgxpool.Pool
	q    *store.Queries
	core core.Service
	now  func() time.Time
	// receivables answers what each Customer owes net, to reclassify AR_TRADE in the Neraca.
	receivables ReceivableSubledger
	// termReferenced answers whether another module holds a Payment Term.
	termReferenced PaymentTermReferenced
	// vat lists the documents of other modules that carry PPN, for the Laporan PPN.
	vat VATSource
	// documents are the registered Source Documents: those of finance first, then those of the
	// other modules in the order New was given them.
	documents []SourceDocument
}

// New returns the finance Service. finance reaches core data, such as who changed a record,
// only through coreService. now is injected so recorded timestamps can be tested. adapters build
// the other modules' Source Documents (ADR 0015): the lifecycle runs their actions, and a Fiscal
// Period does not close while one is SUBMITTED in it. Finance registers its own (Manual Journal,
// Cash Disbursement, Cash Receipt, Cash Transfer). A document lacking a part, or a type registered twice, is an
// error. receivables is the subledger of AR_TRADE, owned by the module that has Customers (ADR 0016): the
// Neraca asks it inside its snapshot, and it is an error to lack one. termReferenced says whether
// another module holds a Payment Term, whose numbers are then fixed; it is an error to lack it too.
func New(
	pool *pgxpool.Pool, coreService core.Service, now func() time.Time, receivables ReceivableSubledger,
	termReferenced PaymentTermReferenced, vat VATSource, adapters ...DocumentAdapter,
) (Service, error) {
	if receivables == nil {
		return nil, errors.New("assemble finance: missing receivable subledger")
	}
	if termReferenced == nil {
		return nil, errors.New("assemble finance: missing the check of Payment Term references")
	}
	if vat == nil {
		return nil, errors.New("assemble finance: missing the source of documents with PPN")
	}
	q := store.New(pool)
	s := &service{pool: pool, q: q, core: coreService, now: now, receivables: receivables, termReferenced: termReferenced, vat: vat}
	documents := []SourceDocument{
		manualJournalDocument(q), cashMovementDocument(s, cashDisbursementKind), cashMovementDocument(s, cashReceiptKind),
		cashTransferDocument(s),
	}
	for _, adapter := range adapters {
		documents = append(documents, adapter(s))
	}
	registered, err := registerDocuments(documents)
	if err != nil {
		return nil, fmt.Errorf("assemble finance: %w", err)
	}
	s.documents = registered
	return s, nil
}
