package sales

import (
	"context"
	"fmt"
	"slices"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/shopspring/decimal"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/core"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/sales/store"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/platform/db"
)

// JournalSourceOpeningReceivable is the kind an Opening Receivable registers with the finance
// lifecycle, and the source of every Journal Entry it posts.
const JournalSourceOpeningReceivable finance.JournalSourceType = "OPENING_RECEIVABLE"

func openingRef(id uuid.UUID, version int) finance.DocumentRef {
	return finance.DocumentRef{Type: JournalSourceOpeningReceivable, ID: id, Version: version}
}

// openingAfter is the document id read again once the action that answered err committed, or err.
func (s *service) openingAfter(ctx context.Context, id uuid.UUID, err error) (OpeningReceivable, error) {
	if err != nil {
		return OpeningReceivable{}, err
	}
	return s.OpeningReceivable(ctx, id)
}

func (s *service) SubmitOpeningReceivable(ctx context.Context, by uuid.UUID, id uuid.UUID, version int) (OpeningReceivable, error) {
	return s.openingAfter(ctx, id, s.finance.SubmitDocument(ctx, by, openingRef(id, version)))
}

func (s *service) PostOpeningReceivable(ctx context.Context, by uuid.UUID, id uuid.UUID, version int) (OpeningReceivable, error) {
	return s.openingAfter(ctx, id, s.finance.PostDocument(ctx, by, openingRef(id, version)))
}

func (s *service) VoidOpeningReceivable(ctx context.Context, by uuid.UUID, id uuid.UUID, version int, void finance.DocumentVoid) (OpeningReceivable, error) {
	return s.openingAfter(ctx, id, s.finance.VoidDocument(ctx, by, openingRef(id, version), void))
}

func (s *service) ReturnOpeningReceivableToDraft(ctx context.Context, by uuid.UUID, id uuid.UUID, version int, reason string) (OpeningReceivable, error) {
	return s.openingAfter(ctx, id, s.finance.ReturnDocumentToDraft(ctx, by, openingRef(id, version), reason))
}

func (s *service) DeleteOpeningReceivable(ctx context.Context, by uuid.UUID, id uuid.UUID, version int) error {
	return s.finance.DeleteDraft(ctx, by, openingRef(id, version))
}

// OpeningReceivableDocument is the Opening Receivable as a Source Document of the finance
// lifecycle (ADR 0015). Like the Sales Invoice it posts to AR_TRADE, which no other source may.
func OpeningReceivableDocument(pool *pgxpool.Pool) finance.DocumentAdapter {
	return func(finance.Service) finance.SourceDocument {
		q := store.New(pool)
		return finance.SourceDocument{
			Type:            JournalSourceOpeningReceivable,
			Label:           "Saldo Awal Piutang",
			ControlAccounts: []finance.AccountMappingCode{finance.AccountMappingARTrade},
			Sequence:        core.DocumentTypeOpeningReceivable,
			ErrNotFound:     ErrOpeningReceivableNotFound,
			Lock: func(ctx context.Context, tx pgx.Tx, id uuid.UUID) (finance.LockedDocument, error) {
				row, err := q.WithTx(tx).LockOpeningReceivable(ctx, id)
				return finance.LockedDocument{Status: finance.DocumentStatus(row.Status), Version: row.Version, JournalEntryID: row.JournalEntryID, SubmittedByUserID: row.SubmittedByUserID}, err
			},
			Check: func(ctx context.Context, tx pgx.Tx, id uuid.UUID, stage finance.CheckStage) (finance.DocumentCheck, error) {
				return checkOpeningReceivable(ctx, q.WithTx(tx), id, stage)
			},
			CheckVoid: func(ctx context.Context, tx pgx.Tx, id uuid.UUID, void finance.DocumentVoid) (finance.VoidCheck, error) {
				return checkOpeningReceivableVoid(ctx, tx, q, id, void.Date)
			},
			MarkSubmitted: func(ctx context.Context, tx pgx.Tx, w finance.DocumentWrite) (int64, error) {
				return q.WithTx(tx).SubmitOpeningReceivable(ctx, store.SubmitOpeningReceivableParams{Now: w.At, By: w.By, ID: w.ID, Version: w.Version})
			},
			MarkDraft: func(ctx context.Context, tx pgx.Tx, w finance.ReturnedWrite) (int64, error) {
				return q.WithTx(tx).ReturnOpeningReceivableToDraft(ctx, store.ReturnOpeningReceivableToDraftParams{Now: w.At, By: w.By, ReturnReason: w.Reason, ID: w.ID, Version: w.Version})
			},
			MarkPosted: func(ctx context.Context, tx pgx.Tx, w finance.PostedWrite) (int64, error) {
				return q.WithTx(tx).PostOpeningReceivable(ctx, store.PostOpeningReceivableParams{
					Number: w.Number, JournalEntryID: w.JournalEntryID, Now: w.At, By: w.By, ID: w.ID, Version: w.Version,
				})
			},
			MarkVoided: func(ctx context.Context, tx pgx.Tx, w finance.VoidedWrite) (int64, error) {
				return q.WithTx(tx).VoidOpeningReceivable(ctx, store.VoidOpeningReceivableParams{
					VoidDate: w.VoidDate, VoidReason: w.Reason, ReversalJournalEntryID: w.ReversalID,
					Now: w.At, By: w.By, ID: w.ID, Version: w.Version,
				})
			},
			Delete: func(ctx context.Context, tx pgx.Tx, w finance.DocumentWrite) (int64, error) {
				return q.WithTx(tx).DeleteOpeningReceivable(ctx, store.DeleteOpeningReceivableParams{ID: w.ID, Version: w.Version})
			},
			CountSubmitted: func(ctx context.Context, tx pgx.Tx, from, to time.Time) (int64, error) {
				return q.WithTx(tx).CountSubmittedOpeningReceivables(ctx, store.CountSubmittedOpeningReceivablesParams{FromDate: from, ToDate: to})
			},
		}
	}
}

// checkOpeningReceivable builds the journal of the document id and names every violation the
// Posting Engine cannot see: no row, a Customer no longer active, and an old invoice number a
// POSTED Opening Receivable already holds for the Customer. The Customers stay locked until tx
// ends. A post locks them exclusively, so two documents posting one old invoice number of a
// Customer queue behind each other and the second finds the first's rows; a submit only needs
// them not to be deactivated meanwhile.
func checkOpeningReceivable(ctx context.Context, q *store.Queries, id uuid.UUID, stage finance.CheckStage) (finance.DocumentCheck, error) {
	header, err := q.GetOpeningReceivable(ctx, id)
	if err != nil {
		return finance.DocumentCheck{}, fmt.Errorf("read opening receivable: %w", err)
	}
	lines, err := q.ListOpeningReceivableLines(ctx, id)
	if err != nil {
		return finance.DocumentCheck{}, fmt.Errorf("read opening receivable lines: %w", err)
	}
	customerIDs, invoiceNumbers := openingKeys(lines)
	var customers []store.LockOpeningCustomersSharedRow
	if stage == finance.CheckPost {
		exclusive, err := q.LockOpeningCustomersExclusive(ctx, customerIDs)
		if err != nil {
			return finance.DocumentCheck{}, fmt.Errorf("lock customers: %w", err)
		}
		for _, row := range exclusive {
			customers = append(customers, store.LockOpeningCustomersSharedRow(row))
		}
	} else if customers, err = q.LockOpeningCustomersShared(ctx, customerIDs); err != nil {
		return finance.DocumentCheck{}, fmt.Errorf("lock customers: %w", err)
	}
	active := map[uuid.UUID]bool{}
	for _, c := range customers {
		active[c.ID] = c.IsActive
	}
	held, err := q.ListPostedOldInvoiceNumbers(ctx, store.ListPostedOldInvoiceNumbersParams{ID: id, CustomerIds: customerIDs, InvoiceNumbers: invoiceNumbers})
	if err != nil {
		return finance.DocumentCheck{}, fmt.Errorf("read old invoice numbers: %w", err)
	}
	var violations []finance.PostingViolation
	for i, l := range lines {
		if !active[l.CustomerID] {
			violations = append(violations, finance.PostingViolation{Field: finance.LineField(i, "customer_id"), Message: fmt.Sprintf("Pelanggan %s nonaktif", l.CustomerCode)})
		}
		for _, h := range held {
			if h.CustomerID == l.CustomerID && h.InvoiceNumber == l.InvoiceNumber {
				violations = append(violations, finance.PostingViolation{
					Field:   finance.LineField(i, "invoice_number"),
					Message: fmt.Sprintf("Pelanggan %s sudah memiliki faktur lama %s di Saldo Awal Piutang %s", l.CustomerCode, l.InvoiceNumber, db.TextOf(h.Number)),
				})
				break
			}
		}
	}
	incomplete := len(lines) == 0
	if incomplete {
		violations = append(violations, finance.PostingViolation{Field: "lines", Message: "dokumen membutuhkan minimal satu baris"})
	}
	return finance.DocumentCheck{
		Journal:           openingJournal(header, lines),
		Violations:        violations,
		JournalIncomplete: incomplete,
		Describe:          func(number string) string { return "Saldo Awal Piutang " + number },
	}, nil
}

// openingKeys are the distinct Customers, in id order, and the distinct old invoice numbers of lines.
func openingKeys(lines []store.ListOpeningReceivableLinesRow) ([]uuid.UUID, []string) {
	var customerIDs []uuid.UUID
	var invoiceNumbers []string
	for _, l := range lines {
		customerIDs = append(customerIDs, l.CustomerID)
		invoiceNumbers = append(invoiceNumbers, l.InvoiceNumber)
	}
	slices.SortFunc(customerIDs, func(a, b uuid.UUID) int { return slices.Compare(a[:], b[:]) })
	return slices.Compact(customerIDs), slices.Compact(slices.Sorted(slices.Values(invoiceNumbers)))
}

// openingJournal is the Journal Entry the document posts: Debit Piutang Usaha per old invoice,
// Kredit Ekuitas Saldo Awal by the total. Both are named by their Account Mapping, which the
// Posting Engine resolves, or reports as missing on account_mappings.<code>.
func openingJournal(header store.GetOpeningReceivableRow, lines []store.ListOpeningReceivableLinesRow) finance.JournalRequest {
	j := finance.JournalRequest{
		Date: header.DocumentDate, DateField: "document_date", CurrencyCode: header.CurrencyCode, ExchangeRate: header.ExchangeRate,
	}
	total := decimal.Zero
	for _, l := range lines {
		total = total.Add(l.OutstandingAmount)
		j.Lines = append(j.Lines, finance.JournalRequestLine{
			Mapping: finance.AccountMappingARTrade, Side: finance.JournalSideDebit, AmountTx: l.OutstandingAmount,
			Memo: l.CustomerCode + " " + l.InvoiceNumber,
		})
	}
	j.Lines = append(j.Lines, finance.JournalRequestLine{
		Mapping: finance.AccountMappingOpeningBalanceEquity, Side: finance.JournalSideCredit, AmountTx: total, Memo: "Saldo awal piutang",
	})
	return j
}
