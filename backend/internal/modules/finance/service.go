package finance

import (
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
	// documents are the registered Source Documents: those of finance first, then those of the
	// other modules in the order New was given them.
	documents []SourceDocument
}

// New returns the finance Service. finance reaches core data, such as who changed a record,
// only through coreService. now is injected so recorded timestamps can be tested. adapters build
// the other modules' Source Documents (ADR 0015): the lifecycle runs their actions, and a Fiscal
// Period does not close while one is SUBMITTED in it. Finance registers its own (Manual Journal,
// Cash Disbursement, Cash Receipt, Cash Transfer). A document lacking a part, or a type registered twice, is an
// error.
func New(pool *pgxpool.Pool, coreService core.Service, now func() time.Time, adapters ...DocumentAdapter) (Service, error) {
	q := store.New(pool)
	s := &service{pool: pool, q: q, core: coreService, now: now}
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
