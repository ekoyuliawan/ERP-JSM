package procurement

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
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/procurement/store"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/platform/db"
)

// JournalSourceOpeningPayable is the kind an Opening Payable registers with the finance lifecycle,
// and the source of every Journal Entry it posts.
const JournalSourceOpeningPayable finance.JournalSourceType = "OPENING_PAYABLE"

func openingPayableRef(id uuid.UUID, version int) finance.DocumentRef {
	return finance.DocumentRef{Type: JournalSourceOpeningPayable, ID: id, Version: version}
}

// openingPayableAfter is the document id read again once the action that answered err committed, or err.
func (s *service) openingPayableAfter(ctx context.Context, id uuid.UUID, err error) (OpeningPayable, error) {
	if err != nil {
		return OpeningPayable{}, err
	}
	return s.OpeningPayable(ctx, id)
}

func (s *service) SubmitOpeningPayable(ctx context.Context, by uuid.UUID, id uuid.UUID, version int) (OpeningPayable, error) {
	return s.openingPayableAfter(ctx, id, s.finance.SubmitDocument(ctx, by, openingPayableRef(id, version)))
}

func (s *service) PostOpeningPayable(ctx context.Context, by uuid.UUID, id uuid.UUID, version int) (OpeningPayable, error) {
	return s.openingPayableAfter(ctx, id, s.finance.PostDocument(ctx, by, openingPayableRef(id, version)))
}

func (s *service) VoidOpeningPayable(ctx context.Context, by uuid.UUID, id uuid.UUID, version int, void finance.DocumentVoid) (OpeningPayable, error) {
	return s.openingPayableAfter(ctx, id, s.finance.VoidDocument(ctx, by, openingPayableRef(id, version), void))
}

func (s *service) ReturnOpeningPayableToDraft(ctx context.Context, by uuid.UUID, id uuid.UUID, version int, reason string) (OpeningPayable, error) {
	return s.openingPayableAfter(ctx, id, s.finance.ReturnDocumentToDraft(ctx, by, openingPayableRef(id, version), reason))
}

func (s *service) DeleteOpeningPayable(ctx context.Context, by uuid.UUID, id uuid.UUID, version int) error {
	return s.finance.DeleteDraft(ctx, by, openingPayableRef(id, version))
}

// OpeningPayableDocument is the Opening Payable as a Source Document of the finance lifecycle
// (ADR 0015). Like the AP Bill it posts to AP_TRADE, which no other source may.
func OpeningPayableDocument(pool *pgxpool.Pool) finance.DocumentAdapter {
	return func(finance.Service) finance.SourceDocument {
		q := store.New(pool)
		return finance.SourceDocument{
			Type:            JournalSourceOpeningPayable,
			Label:           "Saldo Awal Utang",
			ControlAccounts: []finance.AccountMappingCode{finance.AccountMappingAPTrade},
			Sequence:        core.DocumentTypeOpeningPayable,
			ErrNotFound:     ErrOpeningPayableNotFound,
			Lock: func(ctx context.Context, tx pgx.Tx, id uuid.UUID) (finance.LockedDocument, error) {
				row, err := q.WithTx(tx).LockOpeningPayable(ctx, id)
				return finance.LockedDocument{Status: finance.DocumentStatus(row.Status), Version: row.Version, JournalEntryID: row.JournalEntryID, SubmittedByUserID: row.SubmittedByUserID}, err
			},
			Check: func(ctx context.Context, tx pgx.Tx, id uuid.UUID, _ finance.CheckStage) (finance.DocumentCheck, error) {
				return checkOpeningPayable(ctx, q.WithTx(tx), id)
			},
			CheckVoid: func(ctx context.Context, tx pgx.Tx, id uuid.UUID, void finance.DocumentVoid) (finance.VoidCheck, error) {
				return checkOpeningPayableVoid(ctx, tx, q, id, void.Date)
			},
			MarkSubmitted: func(ctx context.Context, tx pgx.Tx, w finance.DocumentWrite) (int64, error) {
				return q.WithTx(tx).SubmitOpeningPayable(ctx, store.SubmitOpeningPayableParams{Now: w.At, By: w.By, ID: w.ID, Version: w.Version})
			},
			MarkDraft: func(ctx context.Context, tx pgx.Tx, w finance.ReturnedWrite) (int64, error) {
				return q.WithTx(tx).ReturnOpeningPayableToDraft(ctx, store.ReturnOpeningPayableToDraftParams{Now: w.At, By: w.By, ReturnReason: w.Reason, ID: w.ID, Version: w.Version})
			},
			MarkPosted: func(ctx context.Context, tx pgx.Tx, w finance.PostedWrite) (int64, error) {
				return q.WithTx(tx).PostOpeningPayable(ctx, store.PostOpeningPayableParams{
					Number: w.Number, JournalEntryID: w.JournalEntryID, Now: w.At, By: w.By, ID: w.ID, Version: w.Version,
				})
			},
			MarkVoided: func(ctx context.Context, tx pgx.Tx, w finance.VoidedWrite) (int64, error) {
				return q.WithTx(tx).VoidOpeningPayable(ctx, store.VoidOpeningPayableParams{
					VoidDate: w.VoidDate, VoidReason: w.Reason, ReversalJournalEntryID: w.ReversalID,
					Now: w.At, By: w.By, ID: w.ID, Version: w.Version,
				})
			},
			Delete: func(ctx context.Context, tx pgx.Tx, w finance.DocumentWrite) (int64, error) {
				return q.WithTx(tx).DeleteOpeningPayable(ctx, store.DeleteOpeningPayableParams{ID: w.ID, Version: w.Version})
			},
			CountSubmitted: func(ctx context.Context, tx pgx.Tx, from, to time.Time) (int64, error) {
				return q.WithTx(tx).CountSubmittedOpeningPayables(ctx, store.CountSubmittedOpeningPayablesParams{FromDate: from, ToDate: to})
			},
		}
	}
}

// checkOpeningPayable builds the journal of the document id and names every violation the Posting
// Engine cannot see: no row, a Vendor no longer active, and a bill number a POSTED Opening Payable,
// or a Tagihan Vendor submitted or posted, already holds for the Vendor. The Vendors stay locked
// until tx ends, so two documents claiming one bill number queue behind each other and the second
// finds what the first wrote (spec #436).
func checkOpeningPayable(ctx context.Context, q *store.Queries, id uuid.UUID) (finance.DocumentCheck, error) {
	header, err := q.GetOpeningPayable(ctx, id)
	if err != nil {
		return finance.DocumentCheck{}, fmt.Errorf("read opening payable: %w", err)
	}
	lines, err := q.ListOpeningPayableLines(ctx, id)
	if err != nil {
		return finance.DocumentCheck{}, fmt.Errorf("read opening payable lines: %w", err)
	}
	vendorIDs := make([]uuid.UUID, 0, len(lines))
	numbers := make([]string, 0, len(lines))
	for _, l := range lines {
		vendorIDs = append(vendorIDs, l.VendorID)
		numbers = append(numbers, l.VendorBillNumber)
	}
	slices.SortFunc(vendorIDs, func(a, b uuid.UUID) int { return slices.Compare(a[:], b[:]) })
	vendorIDs = slices.Compact(vendorIDs)
	vendors, err := q.LockVendorsOfOpeningPayableToNumber(ctx, vendorIDs)
	if err != nil {
		return finance.DocumentCheck{}, fmt.Errorf("lock vendors: %w", err)
	}
	active := map[uuid.UUID]bool{}
	for _, v := range vendors {
		active[v.ID] = v.IsActive
	}
	holders, err := billNumberHolders(ctx, q, id, vendorIDs, numbers)
	if err != nil {
		return finance.DocumentCheck{}, err
	}
	var violations []finance.PostingViolation
	for i, l := range lines {
		if !active[l.VendorID] {
			violations = append(violations, finance.PostingViolation{Field: finance.LineField(i, "vendor_id"), Message: fmt.Sprintf("Vendor %s nonaktif", l.VendorCode)})
		}
		if holder, taken := holders[billNumberKeyOf(l.VendorID, l.VendorBillNumber)]; taken {
			violations = append(violations, finance.PostingViolation{
				Field:   finance.LineField(i, "vendor_bill_number"),
				Message: fmt.Sprintf("Vendor %s sudah memiliki tagihan %s di %s", l.VendorCode, l.VendorBillNumber, holder),
			})
		}
	}
	incomplete := len(lines) == 0
	if incomplete {
		violations = append(violations, finance.PostingViolation{Field: "lines", Message: "dokumen membutuhkan minimal satu baris"})
	}
	return finance.DocumentCheck{
		Journal:           openingPayableJournal(header, lines),
		Violations:        violations,
		JournalIncomplete: incomplete,
		Describe:          func(number string) string { return "Saldo Awal Utang " + number },
	}, nil
}

// billNumberHolders names, for each Vendor and bill number another document holds, that document.
func billNumberHolders(
	ctx context.Context, q *store.Queries, id uuid.UUID, vendorIDs []uuid.UUID, numbers []string,
) (map[billNumberKey]string, error) {
	opening, err := q.ListPostedOpeningBillNumbers(ctx, store.ListPostedOpeningBillNumbersParams{ID: id, VendorIds: vendorIDs, Numbers: numbers})
	if err != nil {
		return nil, fmt.Errorf("read old bill numbers: %w", err)
	}
	bills, err := q.ListAPBillsHoldingNumbers(ctx, store.ListAPBillsHoldingNumbersParams{VendorIds: vendorIDs, Numbers: numbers})
	if err != nil {
		return nil, fmt.Errorf("read the numbers of ap bills: %w", err)
	}
	holders := map[billNumberKey]string{}
	for _, b := range bills {
		holders[billNumberKey{b.VendorID, b.NumberKey}] = apDocumentOf(b.Kind).label + " " + b.Label
	}
	for _, o := range opening {
		holders[billNumberKey{o.VendorID, o.NumberKey}] = "Saldo Awal Utang " + db.TextOf(o.Number)
	}
	return holders, nil
}

// openingPayableJournal is the Journal Entry the document posts: Debit Ekuitas Saldo Awal by the
// total, Kredit Utang Usaha per old bill. Both are named by their Account Mapping, which the
// Posting Engine resolves, or reports as missing on account_mappings.<code>.
func openingPayableJournal(header store.GetOpeningPayableRow, lines []store.ListOpeningPayableLinesRow) finance.JournalRequest {
	j := finance.JournalRequest{
		Date: header.DocumentDate, DateField: "document_date", CurrencyCode: header.CurrencyCode, ExchangeRate: header.ExchangeRate,
	}
	total := decimal.Zero
	for _, l := range lines {
		total = total.Add(l.OutstandingAmount)
	}
	j.Lines = append(j.Lines, finance.JournalRequestLine{
		Mapping: finance.AccountMappingOpeningBalanceEquity, Side: finance.JournalSideDebit, AmountTx: total, Memo: "Saldo awal utang",
	})
	for _, l := range lines {
		j.Lines = append(j.Lines, finance.JournalRequestLine{
			Mapping: finance.AccountMappingAPTrade, Side: finance.JournalSideCredit, AmountTx: l.OutstandingAmount,
			Memo: l.VendorCode + " " + l.VendorBillNumber,
		})
	}
	return j
}
