package sales

import (
	"context"
	"fmt"

	"github.com/jackc/pgx/v5"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/sales/store"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/platform/db"
)

// approvalOfKind reads, in the snapshot of a list, whether documents of kind t need an Approval.
func (s *service) approvalOfKind(ctx context.Context, t finance.JournalSourceType, required *bool) func(pgx.Tx) error {
	return func(tx pgx.Tx) (err error) {
		*required, err = s.finance.ApprovalRequiredIn(ctx, tx, t)
		return err
	}
}

// readList reads one page of a list of documents and the summary of everything that matches in
// one snapshot, so the counts and totals always describe the listed items. what names the list in
// an error. Each of also reads in the same snapshot.
func readList[Row, Summary, ListParams, SummaryParams any](
	ctx context.Context, s *service, what string,
	list func(*store.Queries, context.Context, ListParams) ([]Row, error), listParams ListParams,
	summarize func(*store.Queries, context.Context, SummaryParams) (Summary, error), summaryParams SummaryParams,
	also ...func(pgx.Tx) error,
) ([]Row, Summary, error) {
	return db.ReadPage(ctx, s.pool,
		func(tx pgx.Tx) ([]Row, error) {
			rows, err := list(s.q.WithTx(tx), ctx, listParams)
			if err != nil {
				return nil, fmt.Errorf("list %s: %w", what, err)
			}
			return rows, nil
		},
		func(tx pgx.Tx) (Summary, error) {
			summary, err := summarize(s.q.WithTx(tx), ctx, summaryParams)
			if err != nil {
				return summary, fmt.Errorf("summarize %s: %w", what, err)
			}
			for _, read := range also {
				if err := read(tx); err != nil {
					return summary, err
				}
			}
			return summary, nil
		},
	)
}
