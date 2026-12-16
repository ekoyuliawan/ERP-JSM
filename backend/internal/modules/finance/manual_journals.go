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
	"github.com/moov-io/iso4217"
	"github.com/shopspring/decimal"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/core"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance/store"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/platform/db"
)

// CurrencyOf is the ISO 4217 currency code, with its minor unit, e.g. for a module that
// rounds amounts in it. The minor unit comes from ISO 4217 rather than CLDR
// (golang.org/x/text): CLDR gives IDR no decimals because cash has no sen, but the ledger
// keeps the ISO 4217 two, and rounding to whole rupiah belongs to tax documents.
func CurrencyOf(code string) (Currency, error) {
	cc, ok := iso4217.Lookup(code)
	if !ok {
		return Currency{}, fmt.Errorf("currency %q is not in ISO 4217", code)
	}
	return Currency{Code: cc.Code, MinorUnit: int(cc.DecimalPlaces)}, nil
}

func (s *service) baseCurrency(ctx context.Context) (Currency, error) {
	settings, err := s.core.CompanySettings(ctx)
	if err != nil {
		return Currency{}, fmt.Errorf("read base currency: %w", err)
	}
	return CurrencyOf(settings.BaseCurrencyCode)
}

func (s *service) ManualJournalFormOptions(ctx context.Context) (ManualJournalFormOptions, error) {
	currency, err := s.baseCurrency(ctx)
	if err != nil {
		return ManualJournalFormOptions{}, err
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
	return ManualJournalFormOptions{Currency: currency, Accounts: accounts, CostCenters: costCenters}, nil
}

func (s *service) CreateManualJournal(ctx context.Context, by uuid.UUID, draft ManualJournalDraft) (ManualJournal, error) {
	currency, err := s.baseCurrency(ctx)
	if err != nil {
		return ManualJournal{}, err
	}
	var id uuid.UUID
	err = pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		draft, err := s.checkDraft(ctx, tx, draft, currency)
		if err != nil {
			return err
		}
		q := s.q.WithTx(tx)
		n, err := q.NextManualJournalDraftNumber(ctx)
		if err != nil {
			return fmt.Errorf("next draft code: %w", err)
		}
		id, err = q.InsertManualJournal(ctx, store.InsertManualJournalParams{
			DraftCode:         fmt.Sprintf("DRAFT-%04d", n),
			JournalDate:       draft.JournalDate,
			Description:       draft.Description,
			ExternalReference: optionalText(draft.ExternalReference),
			CurrencyCode:      currency.Code,
			// Slice 1 accepts only the Base Currency, whose rate to itself is 1.
			ExchangeRate: "1",
			Now:          s.now(),
			By:           by,
		})
		if err != nil {
			return fmt.Errorf("insert manual journal: %w", err)
		}
		return insertLines(ctx, q, id, draft.Lines)
	})
	if err != nil {
		return ManualJournal{}, fmt.Errorf("create manual journal: %w", err)
	}
	return s.ManualJournal(ctx, id)
}

func (s *service) UpdateManualJournal(ctx context.Context, by uuid.UUID, id uuid.UUID, draft ManualJournalDraft, version int) (ManualJournal, error) {
	currency, err := s.baseCurrency(ctx)
	if err != nil {
		return ManualJournal{}, err
	}
	// The draft is checked once the journal is locked at its current version, so a stale edit is
	// a version conflict before anything it holds is.
	err = s.UpdateDraft(ctx, by, s.journalRef(id, version), func(ctx context.Context, tx pgx.Tx, w DocumentWrite) (int64, error) {
		draft, err := s.checkDraft(ctx, tx, draft, currency)
		if err != nil {
			return 0, err
		}
		q := s.q.WithTx(tx)
		rows, err := q.UpdateManualJournal(ctx, store.UpdateManualJournalParams{
			ID:                id,
			Version:           w.Version,
			JournalDate:       draft.JournalDate,
			Description:       draft.Description,
			ExternalReference: optionalText(draft.ExternalReference),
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
	return s.journalAfter(ctx, id, err)
}

func (s *service) DeleteManualJournal(ctx context.Context, by uuid.UUID, id uuid.UUID, version int) error {
	return s.DeleteDraft(ctx, by, s.journalRef(id, version))
}

func (s *service) journalRef(id uuid.UUID, version int) DocumentRef {
	return DocumentRef{Type: JournalSourceManualJournal, ID: id, Version: version}
}

// journalAfter is the journal id read again once the action that answered err committed, or err.
func (s *service) journalAfter(ctx context.Context, id uuid.UUID, err error) (ManualJournal, error) {
	if err != nil {
		return ManualJournal{}, err
	}
	return s.ManualJournal(ctx, id)
}

func (s *service) SubmitManualJournal(ctx context.Context, by uuid.UUID, id uuid.UUID, version int) (ManualJournal, error) {
	return s.journalAfter(ctx, id, s.SubmitDocument(ctx, by, s.journalRef(id, version)))
}

func (s *service) PostManualJournal(ctx context.Context, by uuid.UUID, id uuid.UUID, version int) (ManualJournal, error) {
	return s.journalAfter(ctx, id, s.PostDocument(ctx, by, s.journalRef(id, version)))
}

func (s *service) VoidManualJournal(ctx context.Context, by uuid.UUID, id uuid.UUID, version int, void ManualJournalVoid) (ManualJournal, error) {
	return s.journalAfter(ctx, id, s.VoidDocument(ctx, by, s.journalRef(id, version), DocumentVoid(void)))
}

func (s *service) ReturnManualJournalToDraft(ctx context.Context, by uuid.UUID, id uuid.UUID, version int) (ManualJournal, error) {
	return s.journalAfter(ctx, id, s.ReturnDocumentToDraft(ctx, by, s.journalRef(id, version)))
}

// manualJournalDocument is the Manual Journal as a Source Document of the lifecycle. Its own
// check finds nothing the Posting Engine does not: a Manual Journal names only Accounts and Cost
// Centers, which the engine checks.
func manualJournalDocument(q *store.Queries) SourceDocument {
	statusWrite := func(from, to DocumentStatus) func(ctx context.Context, tx pgx.Tx, w DocumentWrite) (int64, error) {
		return func(ctx context.Context, tx pgx.Tx, w DocumentWrite) (int64, error) {
			change := store.ChangeManualJournalStatusParams{
				ID: w.ID, Version: w.Version, FromStatus: string(from), ToStatus: string(to), Now: w.At, By: w.By,
			}
			if to == DocumentSubmitted {
				change.SubmittedAt, change.SubmittedByUserID = &w.At, &w.By
			}
			return q.WithTx(tx).ChangeManualJournalStatus(ctx, change)
		}
	}
	return SourceDocument{
		Type:        JournalSourceManualJournal,
		Label:       "Jurnal Umum",
		Sequence:    core.DocumentTypeManualJournal,
		ErrNotFound: ErrManualJournalNotFound,
		Lock: func(ctx context.Context, tx pgx.Tx, id uuid.UUID) (LockedDocument, error) {
			row, err := q.WithTx(tx).LockManualJournal(ctx, id)
			return LockedDocument{Status: DocumentStatus(row.Status), Version: row.Version, JournalEntryID: row.JournalEntryID}, err
		},
		Check: func(ctx context.Context, tx pgx.Tx, id uuid.UUID, _ CheckStage) (DocumentCheck, error) {
			request, description, err := journalRequestOf(ctx, q.WithTx(tx), id)
			if err != nil {
				return DocumentCheck{}, err
			}
			return DocumentCheck{Journal: request, Describe: func(string) string { return description }}, nil
		},
		MarkSubmitted: statusWrite(DocumentDraft, DocumentSubmitted),
		MarkDraft:     statusWrite(DocumentSubmitted, DocumentDraft),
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
		CountSubmitted: func(ctx context.Context, tx pgx.Tx, from, to time.Time) (int64, error) {
			return q.WithTx(tx).CountPendingManualJournals(ctx, store.CountPendingManualJournalsParams{FromDate: from, ToDate: to})
		},
	}
}

// journalRequestOf is the stored journal as the Posting Engine checks it, with its description.
func journalRequestOf(ctx context.Context, q *store.Queries, id uuid.UUID) (JournalRequest, string, error) {
	header, err := q.GetManualJournal(ctx, id)
	if err != nil {
		return JournalRequest{}, "", fmt.Errorf("read manual journal: %w", err)
	}
	rate, err := decimal.NewFromString(header.ExchangeRate)
	if err != nil {
		return JournalRequest{}, "", fmt.Errorf("read exchange rate: %w", err)
	}
	rows, err := q.ListManualJournalLines(ctx, id)
	if err != nil {
		return JournalRequest{}, "", fmt.Errorf("read manual journal lines: %w", err)
	}
	request := JournalRequest{
		Date: header.JournalDate, CurrencyCode: header.CurrencyCode, ExchangeRate: rate,
		Lines: make([]JournalRequestLine, 0, len(rows)),
	}
	for _, row := range rows {
		amount, err := decimal.NewFromString(row.Amount)
		if err != nil {
			return JournalRequest{}, "", fmt.Errorf("read line amount: %w", err)
		}
		request.Lines = append(request.Lines, JournalRequestLine{
			AccountID: row.AccountID, Side: JournalSide(row.Side), AmountTx: amount,
			CostCenterID: row.CostCenterID, Memo: textOf(row.Memo),
		})
	}
	return request, header.Description, nil
}

// userRefOf is the User id names among users, or nil when id is.
func userRefOf(users map[uuid.UUID]core.UserRef, id *uuid.UUID) *core.UserRef {
	if id == nil {
		return nil
	}
	ref := users[*id]
	return &ref
}

func requireVersion(version int) error {
	if fields := core.VersionViolations(version); len(fields) > 0 {
		return &core.ValidationError{Fields: fields}
	}
	return nil
}

func insertLines(ctx context.Context, q *store.Queries, journalID uuid.UUID, lines []ManualJournalDraftLine) error {
	for i, l := range lines {
		rows, err := q.InsertManualJournalLine(ctx, store.InsertManualJournalLineParams{
			ManualJournalID: journalID,
			LineNo:          int32(i + 1), //nolint:gosec // checkDraft caps lines far below int32.
			AccountID:       l.AccountID,
			Side:            string(l.Side),
			Amount:          l.Amount.String(),
			CostCenterID:    l.CostCenterID,
			Memo:            optionalText(l.Memo),
		})
		if err != nil {
			return fmt.Errorf("insert manual journal line %d: %w", i+1, err)
		}
		if rows != 1 {
			return fmt.Errorf("insert manual journal line %d: journal %s not found", i+1, journalID)
		}
	}
	return nil
}

func optionalText(s string) *string {
	if s == "" {
		return nil
	}
	return &s
}

func textOf(s *string) string {
	if s == nil {
		return ""
	}
	return *s
}

// checkDraft trims draft and rejects what no draft may hold, with every problem at once, reading
// in tx. Whether the journal balances, and whether its Accounts and Cost Centers may still be
// posted to, are the Posting Engine's rules and wait for submit.
func (s *service) checkDraft(ctx context.Context, tx pgx.Tx, draft ManualJournalDraft, currency Currency) (ManualJournalDraft, error) {
	var fields []core.FieldError
	draft.Description = strings.TrimSpace(draft.Description)
	draft.ExternalReference = strings.TrimSpace(draft.ExternalReference)
	if draft.JournalDate.IsZero() {
		fields = append(fields, core.FieldError{Field: "journal_date", Message: "wajib diisi"})
	}
	if draft.Description == "" {
		fields = append(fields, core.FieldError{Field: "description", Message: "wajib diisi"})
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
		if l.AccountID == uuid.Nil {
			fields = append(fields, core.FieldError{Field: at("account_id"), Message: "wajib diisi"})
		}
		if l.Side != JournalSideDebit && l.Side != JournalSideCredit {
			fields = append(fields, core.FieldError{Field: at("side"), Message: "harus DEBIT atau CREDIT"})
		}
		if message := amountError(l.Amount, currency); message != "" {
			fields = append(fields, core.FieldError{Field: at("amount"), Message: message})
		}
		fields = core.AppendTooLong(fields, at("memo"), l.Memo, core.MaxLongText)
	}
	draft.Lines = lines
	missing, err := s.missingReferences(ctx, tx, lines)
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

// missingReferences names the lines whose Account or Cost Center does not exist, reading in tx.
// Neither is ever deleted, so what exists now still exists when the draft is saved.
func (s *service) missingReferences(ctx context.Context, tx pgx.Tx, lines []ManualJournalDraftLine) ([]core.FieldError, error) {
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

func (s *service) ManualJournal(ctx context.Context, id uuid.UUID) (ManualJournal, error) {
	var (
		row             store.GetManualJournalRow
		lines           []store.ListManualJournalLinesRow
		entry, reversal *journalEntryRecord
	)
	// One snapshot, so the header and its lines are of the same save.
	err := db.ReadSnapshot(ctx, s.pool, func(tx pgx.Tx) error {
		q := s.q.WithTx(tx)
		var err error
		row, err = q.GetManualJournal(ctx, id)
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrManualJournalNotFound
		}
		if err != nil {
			return fmt.Errorf("read manual journal: %w", err)
		}
		if lines, err = q.ListManualJournalLines(ctx, id); err != nil {
			return fmt.Errorf("read manual journal lines: %w", err)
		}
		if entry, err = readOptionalJournalEntry(ctx, q, row.JournalEntryID); err != nil {
			return err
		}
		reversal, err = readOptionalJournalEntry(ctx, q, row.ReversalJournalEntryID)
		return err
	})
	if err != nil {
		return ManualJournal{}, fmt.Errorf("read manual journal: %w", err)
	}
	journal, err := s.toManualJournal(ctx, row, lines)
	if err != nil {
		return ManualJournal{}, err
	}
	if journal.JournalEntry, err = s.toOptionalJournalEntry(ctx, entry); err != nil {
		return ManualJournal{}, err
	}
	if journal.ReversalEntry, err = s.toOptionalJournalEntry(ctx, reversal); err != nil {
		return ManualJournal{}, err
	}
	return journal, nil
}

// readOptionalJournalEntry reads the Journal Entry id names, if it names one.
func readOptionalJournalEntry(ctx context.Context, q *store.Queries, id *uuid.UUID) (*journalEntryRecord, error) {
	if id == nil {
		return nil, nil //nolint:nilnil // No entry is not an error: the journal is not that far yet.
	}
	record, err := readJournalEntry(ctx, q, *id)
	if err != nil {
		return nil, err
	}
	return &record, nil
}

func (s *service) toOptionalJournalEntry(ctx context.Context, record *journalEntryRecord) (*JournalEntry, error) {
	if record == nil {
		return nil, nil //nolint:nilnil // No record, no entry.
	}
	entry, err := s.toJournalEntry(ctx, *record)
	if err != nil {
		return nil, err
	}
	return &entry, nil
}

func (s *service) toManualJournal(ctx context.Context, row store.GetManualJournalRow, rows []store.ListManualJournalLinesRow) (ManualJournal, error) {
	currency, err := CurrencyOf(row.CurrencyCode)
	if err != nil {
		return ManualJournal{}, fmt.Errorf("manual journal %s: %w", row.ID, err)
	}
	rate, err := decimal.NewFromString(row.ExchangeRate)
	if err != nil {
		return ManualJournal{}, fmt.Errorf("read exchange rate: %w", err)
	}
	userIDs := []uuid.UUID{row.CreatedByUserID, row.UpdatedByUserID}
	for _, id := range []*uuid.UUID{row.SubmittedByUserID, row.PostedByUserID, row.VoidedByUserID} {
		if id != nil {
			userIDs = append(userIDs, *id)
		}
	}
	users, err := s.core.UserRefs(ctx, userIDs)
	if err != nil {
		return ManualJournal{}, fmt.Errorf("resolve who changed the manual journal: %w", err)
	}
	var costCenterIDs []uuid.UUID
	for _, l := range rows {
		if l.CostCenterID != nil {
			costCenterIDs = append(costCenterIDs, *l.CostCenterID)
		}
	}
	costCenters, err := s.core.CostCenterRefs(ctx, costCenterIDs)
	if err != nil {
		return ManualJournal{}, fmt.Errorf("look up cost centers of manual journal %s: %w", row.ID, err)
	}
	journal := ManualJournal{
		ID:                row.ID,
		DraftCode:         row.DraftCode,
		Number:            row.Number,
		JournalDate:       row.JournalDate,
		Description:       row.Description,
		ExternalReference: textOf(row.ExternalReference),
		Status:            ManualJournalStatus(row.Status),
		Currency:          currency,
		ExchangeRate:      rate,
		Lines:             make([]ManualJournalLine, 0, len(rows)),
		Version:           row.Version,
		CreatedAt:         row.CreatedAt,
		CreatedBy:         users[row.CreatedByUserID],
		UpdatedAt:         row.UpdatedAt,
		UpdatedBy:         users[row.UpdatedByUserID],
		SubmittedAt:       row.SubmittedAt,
		SubmittedBy:       userRefOf(users, row.SubmittedByUserID),
		PostedAt:          row.PostedAt,
		PostedBy:          userRefOf(users, row.PostedByUserID),
		VoidedAt:          row.VoidedAt,
		VoidedBy:          userRefOf(users, row.VoidedByUserID),
		VoidDate:          row.VoidDate,
		VoidReason:        textOf(row.VoidReason),
	}
	for _, l := range rows {
		amount, err := decimal.NewFromString(l.Amount)
		if err != nil {
			return ManualJournal{}, fmt.Errorf("read line amount: %w", err)
		}
		line := ManualJournalLine{
			Account: AccountRef{ID: l.AccountID, Code: l.AccountCode, Name: l.AccountName},
			Side:    JournalSide(l.Side),
			Amount:  amount,
			Memo:    textOf(l.Memo),
		}
		if l.CostCenterID != nil {
			ref := costCenters[*l.CostCenterID]
			line.CostCenter = &ref
		}
		if line.Side == JournalSideDebit {
			journal.TotalDebit = journal.TotalDebit.Add(amount)
		} else {
			journal.TotalCredit = journal.TotalCredit.Add(amount)
		}
		journal.Lines = append(journal.Lines, line)
	}
	return journal, nil
}

func (s *service) ManualJournals(ctx context.Context, filter ManualJournalFilter, page core.Page) (ManualJournalPage, error) {
	var fields []core.FieldError
	if st := filter.Status; st != nil && !slices.Contains(manualJournalStatuses, *st) {
		fields = append(fields, core.FieldError{Field: "status", Message: "harus DRAFT, SUBMITTED, POSTED, atau VOIDED"})
	}
	if filter.DateFrom != nil && filter.DateTo != nil && filter.DateTo.Before(*filter.DateFrom) {
		fields = append(fields, core.FieldError{Field: "date_to", Message: "tidak boleh sebelum date_from"})
	}
	if len(fields) > 0 {
		return ManualJournalPage{}, &core.ValidationError{Fields: fields}
	}
	var status *string
	if filter.Status != nil {
		st := string(*filter.Status)
		status = &st
	}
	var (
		rows  []store.ListManualJournalsRow
		total int64
	)
	// One snapshot for both queries, so the total always describes the listed items.
	err := db.ReadSnapshot(ctx, s.pool, func(tx pgx.Tx) error {
		q := s.q.WithTx(tx)
		var err error
		rows, err = q.ListManualJournals(ctx, store.ListManualJournalsParams{
			Status:     status,
			DateFrom:   filter.DateFrom,
			DateTo:     filter.DateTo,
			PageOffset: page.Offset(),
			PageSize:   int32(page.Size), //nolint:gosec // callers bound the page size far below int32.
		})
		if err != nil {
			return fmt.Errorf("list manual journals: %w", err)
		}
		total, err = q.CountManualJournals(ctx, store.CountManualJournalsParams{Status: status, DateFrom: filter.DateFrom, DateTo: filter.DateTo})
		if err != nil {
			return fmt.Errorf("count manual journals: %w", err)
		}
		return nil
	})
	if err != nil {
		return ManualJournalPage{}, fmt.Errorf("read manual journal page: %w", err)
	}
	items := make([]ManualJournalSummary, 0, len(rows))
	for _, row := range rows {
		item, err := toManualJournalSummary(row)
		if err != nil {
			return ManualJournalPage{}, fmt.Errorf("manual journal %s: %w", row.ID, err)
		}
		items = append(items, item)
	}
	return ManualJournalPage{Items: items, Total: total}, nil
}

var manualJournalStatuses = []ManualJournalStatus{
	ManualJournalStatusDraft, ManualJournalStatusSubmitted, ManualJournalStatusPosted, ManualJournalStatusVoided,
}

func toManualJournalSummary(row store.ListManualJournalsRow) (ManualJournalSummary, error) {
	currency, err := CurrencyOf(row.CurrencyCode)
	if err != nil {
		return ManualJournalSummary{}, err
	}
	debit, err := decimal.NewFromString(row.TotalDebit)
	if err != nil {
		return ManualJournalSummary{}, fmt.Errorf("read total debit: %w", err)
	}
	credit, err := decimal.NewFromString(row.TotalCredit)
	if err != nil {
		return ManualJournalSummary{}, fmt.Errorf("read total credit: %w", err)
	}
	return ManualJournalSummary{
		ID:                row.ID,
		DraftCode:         row.DraftCode,
		Number:            row.Number,
		JournalDate:       row.JournalDate,
		Description:       row.Description,
		ExternalReference: textOf(row.ExternalReference),
		Status:            ManualJournalStatus(row.Status),
		Currency:          currency,
		TotalDebit:        debit,
		TotalCredit:       credit,
	}, nil
}
