package finance

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/shopspring/decimal"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/core"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance/store"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/platform/db"
)

func (s *service) baseCurrency(ctx context.Context) (Currency, error) {
	settings, err := s.core.CompanySettings(ctx)
	if err != nil {
		return Currency{}, fmt.Errorf("read base currency: %w", err)
	}
	return CurrencyOf(settings.BaseCurrencyCode)
}

// ManualJournals are the Jurnal Umum, as Service gives them out. A step the ledger refuses leaves the
// journal in the status it had: a journal breaking a Posting Engine rule is a *PostingRejectedError
// naming every violation, and a void without a reason or dated before the journal is a
// *core.ValidationError.
type ManualJournals interface {
	DocumentKind[ManualJournal, ManualJournalFilter, ManualJournalPage, ManualJournalFormOptions, ManualJournalDraft]
	// CreateAccrualReversal saves a new DRAFT dated date that reverses the POSTED journal id: its
	// lines with their sides swapped, named after it and tied to it. It is ErrVersionConflict when
	// id is not POSTED, a *PostingRejectedError when id is itself an accrual reversal, an
	// *AccrualReversalExistsError while one not VOIDED exists, and a *core.ValidationError when
	// date is not after id's date.
	CreateAccrualReversal(ctx context.Context, by uuid.UUID, id uuid.UUID, date time.Time) (ManualJournal, error)
	// RemoveReversalMark takes the mark Perlu dibalik bulan berikutnya off the journal id for
	// good, and records who did and when. The ledger, the version and the trail stay as they are.
	// It is ErrVersionConflict when id is not Belum dibalik: POSTED, marked, and with no POSTED
	// reversal.
	RemoveReversalMark(ctx context.Context, by uuid.UUID, id uuid.UUID) (ManualJournal, error)
}

type manualJournals struct {
	*service
	DocumentSteps[ManualJournal]
}

func (s *service) ManualJournals() ManualJournals {
	journals := manualJournals{service: s}
	journals.DocumentSteps = StepsOf(s, JournalSourceManualJournal, journals.Get)
	return journals
}

// FormOptions is what a Manual Journal line may choose from.
func (s manualJournals) FormOptions(ctx context.Context) (ManualJournalFormOptions, error) {
	// A short read-only tx of its own, so the currency is read the one way a saved journal
	// reads it.
	var currency DocumentCurrency
	err := db.ReadSnapshot(ctx, s.pool, func(tx pgx.Tx) error {
		var err error
		currency, err = s.DocumentCurrency(ctx, tx)
		return err
	})
	if err != nil {
		return ManualJournalFormOptions{}, fmt.Errorf("journal currency: %w", err)
	}
	rows, err := s.q.ListPostableAccountRefs(ctx)
	if err != nil {
		return ManualJournalFormOptions{}, fmt.Errorf("list postable accounts: %w", err)
	}
	accounts := make([]AccountRef, 0, len(rows))
	for _, row := range rows {
		accounts = append(accounts, AccountRef(row))
	}
	costCenters, err := s.core.ActiveCostCenters(ctx)
	if err != nil {
		return ManualJournalFormOptions{}, fmt.Errorf("list active cost centers: %w", err)
	}
	return ManualJournalFormOptions{Currency: currency.Currency, Accounts: accounts, CostCenters: costCenters}, nil
}

// Create saves draft as a new DRAFT in the Base Currency at rate 1. A draft need not balance
// yet; the Posting Engine's rules apply at submit.
func (s manualJournals) Create(ctx context.Context, by uuid.UUID, draft ManualJournalDraft) (ManualJournal, error) {
	var id uuid.UUID
	err := pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		currency, err := s.DocumentCurrency(ctx, tx)
		if err != nil {
			return err
		}
		draft, err := s.checkDraft(ctx, tx, draft, currency.Currency)
		if err != nil {
			return err
		}
		q := s.q.WithTx(tx)
		n, err := q.NextManualJournalDraftNumber(ctx)
		if err != nil {
			return fmt.Errorf("next draft code: %w", err)
		}
		id, err = q.InsertManualJournal(ctx, store.InsertManualJournalParams{
			DraftCode:         DraftCode(n),
			JournalDate:       draft.JournalDate,
			Description:       draft.Description,
			ExternalReference: core.OptionalText(draft.ExternalReference),
			ReverseNextMonth:  draft.ReverseNextMonth,
			CurrencyCode:      currency.Code,
			ExchangeRate:      currency.ExchangeRate,
			Now:               s.now(),
			By:                by,
		})
		if err != nil {
			return fmt.Errorf("insert manual journal: %w", err)
		}
		return insertLines(ctx, q, id, draft.Lines)
	})
	if err != nil {
		return ManualJournal{}, fmt.Errorf("create manual journal: %w", err)
	}
	return s.Get(ctx, id)
}

// CreateAccrualReversal locks the journal id, so a Void of it and a second reversal wait.
func (s manualJournals) CreateAccrualReversal(ctx context.Context, by uuid.UUID, id uuid.UUID, date time.Time) (ManualJournal, error) {
	var reversalID uuid.UUID
	err := pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		q := s.q.WithTx(tx)
		locked, err := q.LockManualJournal(ctx, id)
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrManualJournalNotFound
		}
		if err != nil {
			return fmt.Errorf("lock manual journal: %w", err)
		}
		if DocumentStatus(locked.Status) != DocumentPosted {
			return ErrVersionConflict
		}
		original, err := q.GetManualJournal(ctx, id)
		if err != nil {
			return fmt.Errorf("read manual journal: %w", err)
		}
		if err := mayBeReversed(ctx, q, original, date); err != nil {
			return err
		}
		lines, err := q.ListManualJournalLines(ctx, id)
		if err != nil {
			return fmt.Errorf("read manual journal lines: %w", err)
		}
		n, err := q.NextManualJournalDraftNumber(ctx)
		if err != nil {
			return fmt.Errorf("next draft code: %w", err)
		}
		reversalID, err = q.InsertManualJournal(ctx, store.InsertManualJournalParams{
			DraftCode:               DraftCode(n),
			JournalDate:             date,
			Description:             reversalDescription(db.TextOf(original.Number), original.Description),
			CurrencyCode:            original.CurrencyCode,
			ExchangeRate:            original.ExchangeRate,
			ReversesManualJournalID: &id,
			Now:                     s.now(),
			By:                      by,
		})
		if err != nil {
			return fmt.Errorf("insert accrual reversal: %w", err)
		}
		// Not through checkDraft: an Account or Cost Center retired since stays on the Draf, and
		// the Posting Engine refuses it there as on any journal.
		reversed := make([]ManualJournalDraftLine, 0, len(lines))
		for _, l := range lines {
			if l.AccountID == nil {
				return fmt.Errorf("posted manual journal %s has a line without an account", id)
			}
			reversed = append(reversed, ManualJournalDraftLine{
				AccountID: *l.AccountID, Side: oppositeSide(JournalSide(l.Side)), Amount: l.Amount,
				CostCenterID: l.CostCenterID, Memo: db.TextOf(l.Memo),
			})
		}
		return insertLines(ctx, q, reversalID, reversed)
	})
	if err != nil {
		return ManualJournal{}, fmt.Errorf("create accrual reversal: %w", err)
	}
	return s.Get(ctx, reversalID)
}

// RemoveReversalMark locks the journal id, so a Void of it and the making of a reversal wait. A
// reversal posted meanwhile needs no wait: removing the mark first and posting it then is allowed
// too.
func (s manualJournals) RemoveReversalMark(ctx context.Context, by uuid.UUID, id uuid.UUID) (ManualJournal, error) {
	err := pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		q := s.q.WithTx(tx)
		if _, err := q.LockManualJournal(ctx, id); errors.Is(err, pgx.ErrNoRows) {
			return ErrManualJournalNotFound
		} else if err != nil {
			return fmt.Errorf("lock manual journal: %w", err)
		}
		journal, err := q.GetManualJournal(ctx, id)
		if err != nil {
			return fmt.Errorf("read manual journal: %w", err)
		}
		if DocumentStatus(journal.Status) != DocumentPosted || !journal.ReverseNextMonth {
			return ErrVersionConflict
		}
		reversals, err := q.ListAccrualReversals(ctx, id)
		if err != nil {
			return fmt.Errorf("read accrual reversals: %w", err)
		}
		if slices.ContainsFunc(reversals, func(r store.ListAccrualReversalsRow) bool { return DocumentStatus(r.Status) == DocumentPosted }) {
			return ErrVersionConflict
		}
		if err := q.RemoveManualJournalReversalMark(ctx, store.RemoveManualJournalReversalMarkParams{Now: s.now(), By: by, ID: id}); err != nil {
			return fmt.Errorf("remove the reversal mark: %w", err)
		}
		return nil
	})
	if err != nil {
		return ManualJournal{}, fmt.Errorf("remove the reversal mark of manual journal: %w", err)
	}
	return s.Get(ctx, id)
}

// mayBeReversed is why the POSTED journal original takes no accrual reversal dated date, reading
// under its lock.
func mayBeReversed(ctx context.Context, q *store.Queries, original store.FinManualJournal, date time.Time) error {
	if original.ReversesManualJournalID != nil {
		return &PostingRejectedError{Violations: []PostingViolation{{
			Code: PostingAccrualReversalNotAllowed, Field: "manual_journal",
			Message: "Pembalikan tidak dapat dibalik lagi. Bila keliru, void pembalikan ini lalu balik ulang jurnal asalnya.",
		}}}
	}
	reversals, err := q.ListAccrualReversals(ctx, original.ID)
	if err != nil {
		return fmt.Errorf("read accrual reversals: %w", err)
	}
	for _, r := range reversals {
		if link := manualJournalLink(r); link.Status != DocumentVoided {
			return &AccrualReversalExistsError{ID: link.ID, Code: link.Code()}
		}
	}
	if !date.After(original.JournalDate) {
		return core.InvalidField("journal_date", "harus sesudah tanggal jurnal asal, "+core.FormatDate(original.JournalDate))
	}
	return nil
}

func manualJournalLink(r store.ListAccrualReversalsRow) ManualJournalLink {
	return journalLink(r.ID, r.DraftCode, r.Number, r.JournalDate, r.Status)
}

// journalLink names a stored journal.
func journalLink(id uuid.UUID, draftCode string, number *string, date time.Time, status string) ManualJournalLink {
	return ManualJournalLink{ID: id, DraftCode: draftCode, Number: number, JournalDate: date, Status: DocumentStatus(status)}
}

// reversalDescription names the journal reversed, cut at the longest Deskripsi a journal holds.
func reversalDescription(number, original string) string {
	text := []rune("Pembalikan " + number + ": " + original)
	if len(text) > core.MaxLongText {
		text = text[:core.MaxLongText]
	}
	return strings.TrimSpace(string(text))
}

func oppositeSide(side JournalSide) JournalSide {
	if side == JournalSideDebit {
		return JournalSideCredit
	}
	return JournalSideDebit
}

// Update replaces the header and every line of a DRAFT, provided version is still its current
// version; otherwise it fails with ErrVersionConflict.
func (s manualJournals) Update(ctx context.Context, by uuid.UUID, id uuid.UUID, draft ManualJournalDraft, version int) (ManualJournal, error) {
	// The draft is checked once the journal is locked at its current version, so a stale edit is
	// a version conflict before anything it holds is.
	err := s.UpdateDraft(ctx, by, s.journalRef(id, version), func(ctx context.Context, tx pgx.Tx, w DocumentWrite) (int64, error) {
		currency, err := s.DocumentCurrency(ctx, tx)
		if err != nil {
			return 0, err
		}
		draft, err := s.checkDraft(ctx, tx, draft, currency.Currency)
		if err != nil {
			return 0, err
		}
		q := s.q.WithTx(tx)
		if draft.ReverseNextMonth {
			// The journal is locked, and what it reverses never changes.
			current, err := q.LockManualJournal(ctx, id)
			if err != nil {
				return 0, fmt.Errorf("lock manual journal: %w", err)
			}
			if current.ReversesManualJournalID != nil {
				return 0, core.InvalidField("reverse_next_month", "tidak berlaku pada pembalikan bulan berikutnya")
			}
		}
		rows, err := q.UpdateManualJournal(ctx, store.UpdateManualJournalParams{
			ID:                id,
			Version:           w.Version,
			JournalDate:       draft.JournalDate,
			Description:       draft.Description,
			ExternalReference: core.OptionalText(draft.ExternalReference),
			ReverseNextMonth:  draft.ReverseNextMonth,
			Now:               w.At,
			By:                w.By,
		})
		if err != nil {
			return 0, fmt.Errorf("update manual journal: %w", err)
		}
		if rows != 1 {
			return rows, nil
		}
		if err := q.DeleteManualJournalLines(ctx, id); err != nil {
			return 0, fmt.Errorf("delete manual journal lines: %w", err)
		}
		return rows, insertLines(ctx, q, id, draft.Lines)
	})
	if err != nil {
		return ManualJournal{}, err
	}
	return s.Get(ctx, id)
}

// Delete deletes a DRAFT and its lines on behalf of the User by, provided version is still
// current.
func (s manualJournals) Delete(ctx context.Context, by uuid.UUID, id uuid.UUID, version int) error {
	return s.DeleteDraft(ctx, by, s.journalRef(id, version))
}

func (s *service) journalRef(id uuid.UUID, version int) DocumentRef {
	return DocumentRef{Type: JournalSourceManualJournal, ID: id, Version: version}
}

// manualJournalDocument is the Manual Journal as a Source Document of the lifecycle. Its own
// check finds what a Draf saved incomplete still lacks, and where an accrual reversal no longer
// reverses its journal: a Manual Journal names only Accounts and Cost Centers, which the engine
// checks.
func manualJournalDocument(q *store.Queries) SourceDocument {
	// statusChange is the status write that moves the document from one status to another.
	statusChange := func(from, to DocumentStatus, w DocumentWrite) store.ChangeManualJournalStatusParams {
		return store.ChangeManualJournalStatusParams{
			ID: w.ID, Version: w.Version, FromStatus: string(from), ToStatus: string(to), Now: w.At, By: w.By,
		}
	}
	return SourceDocument{
		Type:        JournalSourceManualJournal,
		Label:       "Jurnal Umum",
		Sequence:    core.DocumentTypeManualJournal,
		ErrNotFound: ErrManualJournalNotFound,
		Lock: func(ctx context.Context, tx pgx.Tx, id uuid.UUID) (LockedDocument, error) {
			row, err := q.WithTx(tx).LockManualJournal(ctx, id)
			return LockedDocument{Status: DocumentStatus(row.Status), Version: row.Version, JournalEntryID: row.JournalEntryID, SubmittedByUserID: row.SubmittedByUserID, Approved: row.ApprovedAt != nil}, err
		},
		Check: func(ctx context.Context, tx pgx.Tx, id uuid.UUID, _ CheckStage) (DocumentCheck, error) {
			request, description, missing, err := journalRequestOf(ctx, q.WithTx(tx), id)
			if err != nil {
				return DocumentCheck{}, err
			}
			mismatches, err := reversalViolations(ctx, q.WithTx(tx), id)
			if err != nil {
				return DocumentCheck{}, err
			}
			// An incomplete line is why the journal would not balance, a missing Keterangan is not.
			lacksLine := slices.ContainsFunc(missing, func(v PostingViolation) bool { return v.Field != "description" })
			return DocumentCheck{
				Journal: request, Violations: append(missing, mismatches...), JournalIncomplete: lacksLine,
				Describe: func(string) string { return description },
			}, nil
		},
		MarkSubmitted: func(ctx context.Context, tx pgx.Tx, w DocumentWrite) (int64, error) {
			change := statusChange(DocumentDraft, DocumentSubmitted, w)
			change.SubmittedAt, change.SubmittedByUserID = &w.At, &w.By
			return q.WithTx(tx).ChangeManualJournalStatus(ctx, change)
		},
		MarkDraft: func(ctx context.Context, tx pgx.Tx, w ReturnedWrite) (int64, error) {
			change := statusChange(DocumentSubmitted, DocumentDraft, w.DocumentWrite)
			change.ReturnedAt, change.ReturnedByUserID, change.ReturnReason = &w.At, &w.By, w.Reason
			return q.WithTx(tx).ChangeManualJournalStatus(ctx, change)
		},
		MarkApproved: func(ctx context.Context, tx pgx.Tx, w DocumentWrite) (int64, error) {
			return q.WithTx(tx).ApproveManualJournal(ctx, store.ApproveManualJournalParams{Now: w.At, By: w.By, ID: w.ID, Version: w.Version})
		},
		MarkPosted: func(ctx context.Context, tx pgx.Tx, w PostedWrite) (int64, error) {
			return q.WithTx(tx).PostManualJournal(ctx, store.PostManualJournalParams{
				ID: w.ID, Version: w.Version, Number: w.Number, JournalEntryID: w.JournalEntryID, Now: w.At, By: w.By,
			})
		},
		MarkVoided: func(ctx context.Context, tx pgx.Tx, w VoidedWrite) (int64, error) {
			return q.WithTx(tx).VoidManualJournal(ctx, store.VoidManualJournalParams{
				Now: w.At, By: w.By, VoidDate: w.VoidDate, VoidReason: w.Reason,
				ReversalJournalEntryID: w.ReversalID, ID: w.ID, Version: w.Version,
			})
		},
		Delete: func(ctx context.Context, tx pgx.Tx, w DocumentWrite) (int64, error) {
			return q.WithTx(tx).DeleteManualJournal(ctx, store.DeleteManualJournalParams{ID: w.ID, Version: w.Version})
		},
		CountDated: func(ctx context.Context, tx pgx.Tx, status DocumentStatus, from, to time.Time) (int64, error) {
			return q.WithTx(tx).CountManualJournalsDated(ctx, store.CountManualJournalsDatedParams{Status: string(status), FromDate: from, ToDate: to})
		},
		CheckVoid: func(ctx context.Context, tx pgx.Tx, id uuid.UUID, void DocumentVoid) (VoidCheck, error) {
			violations, err := reversedVoidViolations(ctx, q.WithTx(tx), id, void.Date)
			return VoidCheck{Violations: violations}, err
		},
	}
}

// reversalViolations is where the journal id, if it is an accrual reversal, is no longer dated
// after the journal it reverses, or no longer its exact opposite: the same lines by Account, Cost
// Center and Nominal, each on the other side, in any order and with any Keterangan. Its journal is
// POSTED and stays so while the reversal is not VOIDED, so nothing here needs a lock.
func reversalViolations(ctx context.Context, q *store.Queries, id uuid.UUID) ([]PostingViolation, error) {
	header, err := q.GetManualJournal(ctx, id)
	if err != nil {
		return nil, fmt.Errorf("read manual journal: %w", err)
	}
	if header.ReversesManualJournalID == nil {
		return nil, nil
	}
	original, err := q.GetManualJournal(ctx, *header.ReversesManualJournalID)
	if err != nil {
		return nil, fmt.Errorf("read the journal reversed: %w", err)
	}
	lines, err := q.ListManualJournalLines(ctx, id)
	if err != nil {
		return nil, fmt.Errorf("read manual journal lines: %w", err)
	}
	originalLines, err := q.ListManualJournalLines(ctx, original.ID)
	if err != nil {
		return nil, fmt.Errorf("read the lines of the journal reversed: %w", err)
	}
	number := db.TextOf(original.Number)
	var violations []PostingViolation
	if !header.JournalDate.After(original.JournalDate) {
		violations = append(violations, PostingViolation{
			Code: PostingAccrualReversalMismatch, Field: "journal_date",
			Message: "Tanggal pembalikan harus sesudah tanggal Jurnal Umum " + number + ", " + core.FormatDate(original.JournalDate) + ".",
		})
	}
	// How many lines of each Account, Cost Center, side and Nominal are still to be answered.
	type reversedLine struct {
		account, costCenter uuid.UUID
		side                JournalSide
		amount              string
	}
	keyOf := func(l store.ListManualJournalLinesRow, side JournalSide) reversedLine {
		return reversedLine{account: idOf(l.AccountID), costCenter: idOf(l.CostCenterID), side: side, amount: l.Amount.Decimal.String()}
	}
	open := map[reversedLine]int{}
	for _, l := range originalLines {
		open[keyOf(l, oppositeSide(JournalSide(l.Side)))]++
	}
	opposite := len(lines) == len(originalLines)
	for _, l := range lines {
		key := keyOf(l, JournalSide(l.Side))
		opposite = opposite && open[key] > 0
		open[key]--
	}
	if !opposite {
		violations = append(violations, PostingViolation{
			Code: PostingAccrualReversalMismatch, Field: "lines",
			Message: "Baris pembalikan harus tepat kebalikan Jurnal Umum " + number + ": Akun, Pusat Biaya, dan nominal yang sama, dengan sisi ditukar. Koreksi nilai dibuat sebagai Jurnal Umum lain.",
		})
	}
	return violations, nil
}

func idOf(id *uuid.UUID) uuid.UUID {
	if id == nil {
		return uuid.Nil
	}
	return *id
}

// reversedVoidViolations is why the journal id may not be voided on date: an accrual reversal of it
// is not VOIDED, or was voided later, so that between the two dates it would reverse nothing. The
// lifecycle holds the journal's lock, which making a reversal takes too.
func reversedVoidViolations(ctx context.Context, q *store.Queries, id uuid.UUID, date time.Time) ([]PostingViolation, error) {
	reversals, err := q.ListAccrualReversals(ctx, id)
	if err != nil {
		return nil, fmt.Errorf("read accrual reversals: %w", err)
	}
	refusal := func(field, message string) []PostingViolation {
		return []PostingViolation{{Code: PostingAccrualReversalExists, Field: field, Message: message}}
	}
	var lastVoided store.ListAccrualReversalsRow
	for _, r := range reversals {
		link := manualJournalLink(r)
		switch link.Status {
		case DocumentDraft:
			return refusal("accrual_reversal", "Jurnal ini punya pembalikan "+link.Code()+" yang masih Draf. Hapus Draf itu lebih dulu."), nil
		case DocumentSubmitted:
			return refusal("accrual_reversal", "Jurnal ini punya pembalikan "+link.Code()+" yang sudah diajukan. Kembalikan ke Draf lalu hapus lebih dulu."), nil
		case DocumentPosted:
			return refusal("accrual_reversal", "Jurnal ini sudah dibalik oleh "+link.Code()+". Void pembalikan itu lebih dulu."), nil
		case DocumentVoided:
			if r.VoidDate != nil && (lastVoided.VoidDate == nil || r.VoidDate.After(*lastVoided.VoidDate)) {
				lastVoided = r
			}
		}
	}
	if lastVoided.VoidDate != nil && date.Before(*lastVoided.VoidDate) {
		return refusal("void_date", "Pembalikan "+manualJournalLink(lastVoided).Code()+" baru dibatalkan per "+
			core.FormatDate(*lastVoided.VoidDate)+". Tanggal void jurnal ini tidak boleh lebih awal dari itu."), nil
	}
	return nil, nil
}

// journalRequestOf is the stored journal as the Posting Engine checks it, with its description and
// what it still lacks. An incomplete line is left out of the request and named by its own index.
func journalRequestOf(ctx context.Context, q *store.Queries, id uuid.UUID) (JournalRequest, string, []PostingViolation, error) {
	header, err := q.GetManualJournal(ctx, id)
	if err != nil {
		return JournalRequest{}, "", nil, fmt.Errorf("read manual journal: %w", err)
	}
	rows, err := q.ListManualJournalLines(ctx, id)
	if err != nil {
		return JournalRequest{}, "", nil, fmt.Errorf("read manual journal lines: %w", err)
	}
	request := JournalRequest{
		Date: header.JournalDate, CurrencyCode: header.CurrencyCode, ExchangeRate: header.ExchangeRate,
		Lines: make([]JournalRequestLine, 0, len(rows)),
	}
	var missing []PostingViolation
	if header.Description == "" {
		missing = append(missing, PostingViolation{Field: "description", Message: "Deskripsi wajib diisi"})
	}
	for i, row := range rows {
		if row.AccountID == nil {
			missing = append(missing, PostingViolation{Field: LineField(i, "account_id"), Message: "Pilih Akun"})
		}
		if !row.Amount.Valid {
			missing = append(missing, PostingViolation{Field: LineField(i, "amount"), Message: "Nominal wajib diisi"})
		}
		if row.AccountID == nil || !row.Amount.Valid {
			continue
		}
		request.Lines = append(request.Lines, JournalRequestLine{
			AccountID: *row.AccountID, Side: JournalSide(row.Side), AmountTx: row.Amount.Decimal,
			CostCenterID: row.CostCenterID, Memo: db.TextOf(row.Memo),
			Fields: JournalLineFields{Account: LineField(i, "account_id"), CostCenter: LineField(i, "cost_center_id")},
		})
	}
	return request, header.Description, missing, nil
}

func requireVersion(version int) error {
	if fields := core.VersionViolations(version); len(fields) > 0 {
		return &core.ValidationError{Fields: fields}
	}
	return nil
}

func insertLines(ctx context.Context, q *store.Queries, journalID uuid.UUID, lines []ManualJournalDraftLine) error {
	no := 0
	for _, l := range lines {
		if isBlankJournalLine(l) {
			continue
		}
		no++
		rows, err := q.InsertManualJournalLine(ctx, store.InsertManualJournalLineParams{
			ManualJournalID: journalID,
			LineNo:          int32(no), //nolint:gosec // checkDraft caps lines far below int32.
			AccountID:       idOrNil(l.AccountID),
			Side:            string(l.Side),
			Amount:          l.Amount,
			CostCenterID:    l.CostCenterID,
			Memo:            core.OptionalText(l.Memo),
		})
		if err != nil {
			return fmt.Errorf("insert manual journal line %d: %w", no, err)
		}
		if rows != 1 {
			return fmt.Errorf("insert manual journal line %d: journal %s not found", no, journalID)
		}
	}
	return nil
}

// isBlankJournalLine says whether nothing at all is filled in on l, which a save does not keep.
// Its Sisi is not something the User filled in: every line starts with one.
func isBlankJournalLine(l ManualJournalDraftLine) bool {
	return l.AccountID == uuid.Nil && !l.Amount.Valid && l.CostCenterID == nil && l.Memo == ""
}

// checkDraft trims draft and rejects what no draft may hold, with every problem at once, reading
// in tx. A Draf may be saved incomplete (ADR 0019): a line may lack its Account or Nominal, and the
// journal its Keterangan. Whether it is complete and balances, and whether its Accounts and Cost
// Centers may still be posted to, wait for submit.
func (s *service) checkDraft(ctx context.Context, tx pgx.Tx, draft ManualJournalDraft, currency Currency) (ManualJournalDraft, error) {
	var fields []core.FieldError
	draft.Description = strings.TrimSpace(draft.Description)
	draft.ExternalReference = strings.TrimSpace(draft.ExternalReference)
	if draft.JournalDate.IsZero() {
		fields = append(fields, core.FieldError{Field: "journal_date", Message: "wajib diisi"})
	}
	fields = core.AppendTooLong(fields, "description", draft.Description, core.MaxLongText)
	fields = core.AppendTooLong(fields, "external_reference", draft.ExternalReference, core.MaxShortText)
	if len(draft.Lines) > core.MaxDocumentLines {
		fields = append(fields, core.FieldError{Field: "lines", Message: fmt.Sprintf("paling banyak %d baris", core.MaxDocumentLines)})
		return draft, &core.ValidationError{Fields: fields}
	}
	lines := make([]ManualJournalDraftLine, len(draft.Lines))
	for i, l := range draft.Lines {
		l.Memo = strings.TrimSpace(l.Memo)
		lines[i] = l
		at := func(field string) string { return fmt.Sprintf("lines.%d.%s", i, field) }
		if l.Side != JournalSideDebit && l.Side != JournalSideCredit {
			fields = append(fields, core.FieldError{Field: at("side"), Message: "harus DEBIT atau CREDIT"})
		}
		if l.Amount.Valid {
			if message := amountError(l.Amount.Decimal, currency); message != "" {
				fields = append(fields, core.FieldError{Field: at("amount"), Message: message})
			}
		}
		fields = core.AppendTooLong(fields, at("memo"), l.Memo, core.MaxLongText)
	}
	draft.Lines = lines
	missing, err := s.missingReferences(ctx, tx, journalLineRefs(lines))
	if err != nil {
		return draft, err
	}
	fields = append(fields, missing...)
	if len(fields) > 0 {
		return draft, &core.ValidationError{Fields: fields}
	}
	return draft, nil
}

func amountError(amount decimal.Decimal, currency Currency) string {
	switch {
	case !amount.IsPositive():
		return "harus lebih dari 0"
	case !amount.Equal(amount.Truncate(int32(currency.MinorUnit))): //nolint:gosec // ISO 4217 minor units are 0-4.
		return fmt.Sprintf("paling banyak %d desimal untuk %s", currency.MinorUnit, currency.Code)
	case core.IsAmountTooLarge(amount):
		return "terlalu besar"
	}
	return ""
}

// lineRefs are the Account and Cost Center a document line names, the references a draft's
// check finds missing.
type lineRefs struct {
	AccountID    uuid.UUID
	CostCenterID *uuid.UUID
}

func journalLineRefs(lines []ManualJournalDraftLine) []lineRefs {
	refs := make([]lineRefs, 0, len(lines))
	for _, l := range lines {
		refs = append(refs, lineRefs{AccountID: l.AccountID, CostCenterID: l.CostCenterID})
	}
	return refs
}

// missingReferences names the lines whose Account or Cost Center does not exist, reading in tx.
// Neither is ever deleted, so what exists now still exists when the draft is saved.
func (s *service) missingReferences(ctx context.Context, tx pgx.Tx, lines []lineRefs) ([]core.FieldError, error) {
	var accountIDs, costCenterIDs []uuid.UUID
	for _, l := range lines {
		if l.AccountID != uuid.Nil {
			accountIDs = append(accountIDs, l.AccountID)
		}
		if l.CostCenterID != nil {
			costCenterIDs = append(costCenterIDs, *l.CostCenterID)
		}
	}
	accounts := map[uuid.UUID]bool{}
	if len(accountIDs) > 0 {
		rows, err := s.q.WithTx(tx).ListAccountRefs(ctx, accountIDs)
		if err != nil {
			return nil, fmt.Errorf("find line accounts: %w", err)
		}
		for _, row := range rows {
			accounts[row.ID] = true
		}
	}
	costCenters, err := s.core.LockCostCenterRefs(ctx, tx, costCenterIDs)
	if err != nil {
		return nil, fmt.Errorf("look up line cost centers: %w", err)
	}
	var fields []core.FieldError
	for i, l := range lines {
		if l.AccountID != uuid.Nil && !accounts[l.AccountID] {
			fields = append(fields, core.FieldError{Field: fmt.Sprintf("lines.%d.account_id", i), Message: "Akun tidak ditemukan"})
		}
		if l.CostCenterID != nil {
			if _, ok := costCenters[*l.CostCenterID]; !ok {
				fields = append(fields, core.FieldError{Field: fmt.Sprintf("lines.%d.cost_center_id", i), Message: "Pusat Biaya tidak ditemukan"})
			}
		}
	}
	return fields, nil
}

// Get reads one; ErrManualJournalNotFound if none.
func (s manualJournals) Get(ctx context.Context, id uuid.UUID) (ManualJournal, error) {
	return readDocumentOf(ctx, s.service, documentReader[store.FinManualJournal, store.ListManualJournalLinesRow, ManualJournal]{
		kind:     "manual journal",
		notFound: ErrManualJournalNotFound,
		header:   func(q *store.Queries) (store.FinManualJournal, error) { return q.GetManualJournal(ctx, id) },
		lines: func(q *store.Queries) ([]store.ListManualJournalLinesRow, error) {
			return q.ListManualJournalLines(ctx, id)
		},
		build: func(tx pgx.Tx, row store.FinManualJournal, lines []store.ListManualJournalLinesRow) (ManualJournal, error) {
			return s.toManualJournal(ctx, tx, row, lines)
		},
	})
}

func (s *service) toManualJournal(ctx context.Context, tx pgx.Tx, row store.FinManualJournal, rows []store.ListManualJournalLinesRow) (ManualJournal, error) {
	currency, err := CurrencyOf(row.CurrencyCode)
	if err != nil {
		return ManualJournal{}, fmt.Errorf("manual journal %s: %w", row.ID, err)
	}
	required, err := s.ApprovalRequiredIn(ctx, tx, JournalSourceManualJournal)
	if err != nil {
		return ManualJournal{}, fmt.Errorf("manual journal %s: %w", row.ID, err)
	}
	trail, err := s.DocumentTrail(ctx, tx, DocumentTrailRecord{
		CreatedAt: row.CreatedAt, CreatedByUserID: row.CreatedByUserID,
		UpdatedAt: row.UpdatedAt, UpdatedByUserID: row.UpdatedByUserID,
		SubmittedAt: row.SubmittedAt, SubmittedByUserID: row.SubmittedByUserID,
		ApprovedAt: row.ApprovedAt, ApprovedByUserID: row.ApprovedByUserID,
		PostedAt: row.PostedAt, PostedByUserID: row.PostedByUserID, JournalEntryID: row.JournalEntryID,
		VoidedAt: row.VoidedAt, VoidedByUserID: row.VoidedByUserID, VoidDate: row.VoidDate, VoidReason: row.VoidReason,
		ReversalJournalEntryID: row.ReversalJournalEntryID,
		ReturnedAt:             row.ReturnedAt, ReturnedByUserID: row.ReturnedByUserID, ReturnReason: row.ReturnReason,
	})
	if err != nil {
		return ManualJournal{}, fmt.Errorf("manual journal %s: %w", row.ID, err)
	}
	var costCenterIDs []uuid.UUID
	for _, l := range rows {
		if l.CostCenterID != nil {
			costCenterIDs = append(costCenterIDs, *l.CostCenterID)
		}
	}
	costCenters, err := s.core.CostCenterRefsIn(ctx, tx, costCenterIDs)
	if err != nil {
		return ManualJournal{}, fmt.Errorf("look up cost centers of manual journal %s: %w", row.ID, err)
	}
	journal := ManualJournal{
		ID:                row.ID,
		DraftCode:         row.DraftCode,
		Number:            row.Number,
		JournalDate:       row.JournalDate,
		Description:       row.Description,
		ExternalReference: db.TextOf(row.ExternalReference),
		ReverseNextMonth:  row.ReverseNextMonth,
		Status:            DocumentStatus(row.Status), ApprovalState: ApprovalStateOf(required, DocumentStatus(row.Status), row.ApprovedAt != nil),
		Currency:     currency,
		ExchangeRate: row.ExchangeRate,
		Lines:        make([]ManualJournalLine, 0, len(rows)),
		Version:      row.Version,
		Trail:        trail,
	}
	for _, l := range rows {
		line := ManualJournalLine{
			Side:       JournalSide(l.Side),
			Amount:     l.Amount,
			Memo:       db.TextOf(l.Memo),
			Incomplete: l.AccountID == nil || !l.Amount.Valid,
		}
		if l.AccountID != nil {
			line.Account = AccountRef{ID: *l.AccountID, Code: l.AccountCode, Name: l.AccountName}
			line.AccountType = AccountType(l.AccountType)
		}
		if l.CostCenterID != nil {
			ref := costCenters[*l.CostCenterID]
			line.CostCenter = &ref
		}
		switch {
		case line.Incomplete:
		case line.Side == JournalSideDebit:
			journal.TotalDebit = journal.TotalDebit.Add(line.Amount.Decimal)
		default:
			journal.TotalCredit = journal.TotalCredit.Add(line.Amount.Decimal)
		}
		journal.Lines = append(journal.Lines, line)
	}
	journal.Provisional = isProvisionalJournal(journal)
	if row.ReversalMarkRemovedByUserID != nil && row.ReversalMarkRemovedAt != nil {
		users, err := s.core.UserRefsIn(ctx, tx, []uuid.UUID{*row.ReversalMarkRemovedByUserID})
		if err != nil {
			return ManualJournal{}, fmt.Errorf("resolve who removed the mark of manual journal %s: %w", row.ID, err)
		}
		journal.ReversalMarkRemoved = &ReversalMarkRemoval{At: *row.ReversalMarkRemovedAt, By: users[*row.ReversalMarkRemovedByUserID]}
	}
	q := s.q.WithTx(tx)
	if row.ReversesManualJournalID != nil {
		original, err := q.GetManualJournal(ctx, *row.ReversesManualJournalID)
		if err != nil {
			return ManualJournal{}, fmt.Errorf("read the journal manual journal %s reverses: %w", row.ID, err)
		}
		link := journalLink(original.ID, original.DraftCode, original.Number, original.JournalDate, original.Status)
		journal.Reverses = &link
	}
	reversals, err := q.ListAccrualReversals(ctx, row.ID)
	if err != nil {
		return ManualJournal{}, fmt.Errorf("read accrual reversals of manual journal %s: %w", row.ID, err)
	}
	for _, r := range reversals {
		journal.Reversals = append(journal.Reversals, manualJournalLink(r))
	}
	return journal, nil
}

// isProvisionalJournal says whether a DRAFT could not be submitted as it stands: it has no
// Keterangan or line, or an incomplete line. fin_manual_journal_list works it out the same way.
func isProvisionalJournal(journal ManualJournal) bool {
	if journal.Status != DocumentDraft {
		return false
	}
	return journal.Description == "" || len(journal.Lines) == 0 ||
		slices.ContainsFunc(journal.Lines, func(l ManualJournalLine) bool { return l.Incomplete })
}

// List is the Manual Journals matching filter, latest journal date first.
func (s manualJournals) List(ctx context.Context, filter ManualJournalFilter, page core.Page) (ManualJournalPage, error) {
	pattern, amount := Search(filter.Search)
	if pattern != nil {
		filter.DateFrom, filter.DateTo = nil, nil
	}
	if err := CheckDocumentFilter(filter.Status, DateRangeFilter{FromField: "date_from", ToField: "date_to", From: filter.DateFrom, To: filter.DateTo}); err != nil {
		return ManualJournalPage{}, err
	}
	if err := CheckListOrder(filter.Queue, manualJournalQueues, filter.Sort, manualJournalSortKeys...); err != nil {
		return ManualJournalPage{}, err
	}
	match := store.SummarizeManualJournalsParams{
		Status: statusFilterOf(filter.Status), DateFrom: filter.DateFrom, DateTo: filter.DateTo,
		SearchPattern: pattern, SearchAmount: amount,
		CreatedBy: filter.Own.CreatedBy, OnlyReturned: filter.Own.Returned, Viewer: filter.Own.Viewer,
	}
	if filter.Queue != nil {
		match.Queue = string(*filter.Queue)
	}
	// One snapshot for both queries, so the counts and totals always describe the listed items.
	rows, summary, err := db.ReadPage(ctx, s.pool,
		func(tx pgx.Tx) ([]store.ListManualJournalsRow, error) {
			var err error
			if match.ApprovalRequired, match.ForbidOwnPosting, err = s.QueueRulesIn(ctx, tx, JournalSourceManualJournal); err != nil {
				return nil, err
			}
			rows, err := s.q.WithTx(tx).ListManualJournals(ctx, store.ListManualJournalsParams{
				ApprovalRequired: match.ApprovalRequired,
				Status:           match.Status, DateFrom: match.DateFrom, DateTo: match.DateTo, SearchPattern: match.SearchPattern,
				SearchAmount: match.SearchAmount,
				CreatedBy:    match.CreatedBy, OnlyReturned: match.OnlyReturned, Viewer: match.Viewer, ForbidOwnPosting: match.ForbidOwnPosting, Queue: match.Queue, Sort: filter.Sort, PageOffset: page.Offset(),
				PageSize: int32(page.Size), //nolint:gosec // callers bound the page size far below int32.
			})
			if err != nil {
				return nil, fmt.Errorf("list manual journals: %w", err)
			}
			return rows, nil
		},
		func(tx pgx.Tx) (store.SummarizeManualJournalsRow, error) {
			summary, err := s.q.WithTx(tx).SummarizeManualJournals(ctx, match)
			if err != nil {
				return summary, fmt.Errorf("summarize manual journals: %w", err)
			}
			return summary, nil
		},
	)
	if err != nil {
		return ManualJournalPage{}, fmt.Errorf("read manual journal page: %w", err)
	}
	items := make([]ManualJournalSummary, 0, len(rows))
	for _, row := range rows {
		item, err := toManualJournalSummary(match.ApprovalRequired, row)
		if err != nil {
			return ManualJournalPage{}, fmt.Errorf("manual journal %s: %w", row.ID, err)
		}
		items = append(items, item)
	}
	totals := ListSummary{
		ApprovalRequired: match.ApprovalRequired, AwaitingApproval: summary.AwaitingApprovalCount,
		All: summary.AllCount, Submitted: summary.SubmittedCount, Posted: summary.PostedCount, Total: summary.PostedTotal,
		Unreversed: &summary.UnreversedCount,
	}
	return ManualJournalPage{Items: items, Total: totals.Shown(filter.Queue), Summary: totals}, nil
}

func toManualJournalSummary(required bool, row store.ListManualJournalsRow) (ManualJournalSummary, error) {
	currency, err := CurrencyOf(row.CurrencyCode)
	if err != nil {
		return ManualJournalSummary{}, err
	}
	return ManualJournalSummary{
		Returned:          row.Returned,
		Provisional:       row.Provisional,
		ID:                row.ID,
		DraftCode:         row.DraftCode,
		Number:            row.Number,
		JournalDate:       row.JournalDate,
		Description:       row.Description,
		ExternalReference: db.TextOf(row.ExternalReference),
		Status:            DocumentStatus(row.Status), ApprovalState: ApprovalStateOf(required, DocumentStatus(row.Status), row.Approved),
		Currency:    currency,
		TotalDebit:  row.TotalDebit,
		TotalCredit: row.TotalCredit,
	}, nil
}
