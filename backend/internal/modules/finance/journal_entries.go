package finance

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/core"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance/store"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/platform/db"
)

// postJournal is the Posting Engine, reached only through the Source Document lifecycle and the
// Closing Entry (ADR 0003, ADR 0015): it checks req against every rule and writes it as an
// ORIGINAL Journal Entry, all inside the caller's tx, so the entry commits or rolls back with the
// caller's own changes. It works out amount_base itself and returns the entry's id. A request no
// ledger could hold is a *core.ValidationError; one breaking a posting rule is a
// *PostingRejectedError.
func (s *service) postJournal(ctx context.Context, tx pgx.Tx, req postJournalRequest) (uuid.UUID, error) {
	if fields := requestErrors(req); len(fields) > 0 {
		return uuid.Nil, &core.ValidationError{Fields: fields}
	}
	lines, err := s.checkJournal(ctx, tx, req.SourceType, req.JournalRequest)
	if err != nil {
		return uuid.Nil, err
	}
	q := s.q.WithTx(tx)
	id, err := q.InsertJournalEntry(ctx, store.InsertJournalEntryParams{
		EntryDate:    req.Date,
		SourceType:   string(req.SourceType),
		SourceID:     req.SourceID,
		SourceNumber: req.SourceNumber,
		Description:  req.Description,
		Now:          s.now(),
		By:           req.By,
	})
	if err != nil {
		return uuid.Nil, fmt.Errorf("write journal entry: %w", err)
	}
	for i, l := range lines {
		err := q.InsertJournalEntryLine(ctx, store.InsertJournalEntryLineParams{
			JournalEntryID: id,
			LineNo:         int32(i + 1), //nolint:gosec // A journal has far fewer lines than int32 holds.
			AccountID:      l.AccountID,
			Side:           string(l.Side),
			CurrencyCode:   req.CurrencyCode,
			ExchangeRate:   req.ExchangeRate,
			AmountTx:       l.AmountTx,
			AmountBase:     amountBase(l.AmountTx, req.ExchangeRate),
			CostCenterID:   l.CostCenterID,
			Memo:           optionalText(l.Memo),
		})
		if err != nil {
			return uuid.Nil, fmt.Errorf("write journal entry line %d: %w", i+1, err)
		}
	}
	return id, nil
}

// reverseJournal is the Posting Engine undoing a Journal Entry: inside the caller's tx it writes a
// REVERSAL entry on req.Date with every line of the original, sides swapped, under the original's
// source document and number. The original is never changed. The date must fall in an OPEN Fiscal
// Period (*PostingRejectedError, FISCAL_PERIOD_CLOSED) on or after the original's date, and a
// reason is required (*core.ValidationError); Accounts and Cost Centers deactivated since do not
// matter. An entry is reversed at most once (ErrJournalEntryAlreadyReversed) and a reversal never
// (ErrJournalEntryIsReversal).
func (s *service) reverseJournal(ctx context.Context, tx pgx.Tx, req reverseJournalRequest) (uuid.UUID, error) {
	q := s.q.WithTx(tx)
	original, err := q.LockJournalEntryToReverse(ctx, req.JournalEntryID)
	switch {
	case errors.Is(err, pgx.ErrNoRows):
		return uuid.Nil, ErrJournalEntryNotFound
	case err != nil:
		return uuid.Nil, fmt.Errorf("lock journal entry to reverse: %w", err)
	case JournalEntryKind(original.EntryKind) == JournalEntryReversal:
		return uuid.Nil, ErrJournalEntryIsReversal
	case original.Reversed:
		return uuid.Nil, ErrJournalEntryAlreadyReversed
	}
	reason := strings.TrimSpace(req.Reason)
	var fields []core.FieldError
	switch {
	case reason == "":
		fields = append(fields, core.FieldError{Field: "reason", Message: "wajib diisi"})
	case utf8.RuneCountInString(reason) > core.MaxLongText:
		fields = append(fields, core.FieldError{Field: "reason", Message: fmt.Sprintf("maksimal %d karakter", core.MaxLongText)})
	}
	if req.Date.Before(original.EntryDate) {
		fields = append(fields, core.FieldError{
			Field: "void_date", Message: "tidak boleh sebelum tanggal jurnal " + original.EntryDate.Format(time.DateOnly),
		})
	}
	if len(fields) > 0 {
		return uuid.Nil, &core.ValidationError{Fields: fields}
	}
	// Only the date is checked: the original's Accounts and Cost Centers were valid when it
	// was posted, and undoing it must stay possible after they are deactivated.
	if v, ok, err := periodViolation(ctx, q, req.Date, "void_date"); err != nil {
		return uuid.Nil, err
	} else if ok {
		return uuid.Nil, &PostingRejectedError{Violations: []PostingViolation{v}}
	}
	id, err := q.InsertReversalJournalEntry(ctx, store.InsertReversalJournalEntryParams{
		EntryDate: req.Date, Description: reason, Now: s.now(), By: req.By, ReversesJournalEntryID: req.JournalEntryID,
	})
	if err != nil {
		return uuid.Nil, fmt.Errorf("write reversing journal entry: %w", err)
	}
	if err := q.InsertReversalJournalEntryLines(ctx, store.InsertReversalJournalEntryLinesParams{
		JournalEntryID: id, ReversesJournalEntryID: req.JournalEntryID,
	}); err != nil {
		return uuid.Nil, fmt.Errorf("write reversing journal entry lines: %w", err)
	}
	return id, nil
}

// requestErrors rejects what no ledger can hold, whatever the posting rules: an entry without
// its source document's official number (the caller takes it from the Document Sequence
// first), a side other than Debit or Kredit, and an amount that is not positive or has more
// decimals than its currency. An unknown currency is left to the CURRENCY_NOT_SUPPORTED rule.
func requestErrors(req postJournalRequest) []core.FieldError {
	currency, currencyErr := CurrencyOf(req.CurrencyCode)
	var fields []core.FieldError
	if req.SourceNumber == "" {
		fields = append(fields, core.FieldError{Field: "source_number", Message: "wajib diisi"})
	}
	for i, l := range req.Lines {
		if l.Side != JournalSideDebit && l.Side != JournalSideCredit {
			fields = append(fields, core.FieldError{Field: fmt.Sprintf("lines.%d.side", i), Message: "harus DEBIT atau CREDIT"})
		}
		message := ""
		if currencyErr == nil {
			message = amountError(l.AmountTx, currency)
		} else if !l.AmountTx.IsPositive() {
			message = "harus lebih dari 0"
		}
		if message != "" {
			fields = append(fields, core.FieldError{Field: fmt.Sprintf("lines.%d.amount_tx", i), Message: message})
		}
	}
	return fields
}

func (s *service) JournalEntry(ctx context.Context, id uuid.UUID) (JournalEntry, error) {
	var record journalEntryRecord
	// One snapshot, so the header and its lines are read together.
	err := db.ReadSnapshot(ctx, s.pool, func(tx pgx.Tx) error {
		var err error
		record, err = readJournalEntry(ctx, s.q.WithTx(tx), id)
		return err
	})
	if err != nil {
		return JournalEntry{}, fmt.Errorf("read journal entry: %w", err)
	}
	return s.toJournalEntry(ctx, record)
}

// journalEntryRecord is a Journal Entry as stored, before the Users and Cost Centers it
// names are looked up in core.
type journalEntryRecord struct {
	header store.FinJournalEntry
	lines  []store.ListJournalEntryLinesRow
}

// readJournalEntry reads a Journal Entry with its lines through q.
func readJournalEntry(ctx context.Context, q *store.Queries, id uuid.UUID) (journalEntryRecord, error) {
	header, err := q.GetJournalEntry(ctx, id)
	if errors.Is(err, pgx.ErrNoRows) {
		return journalEntryRecord{}, ErrJournalEntryNotFound
	}
	if err != nil {
		return journalEntryRecord{}, fmt.Errorf("read journal entry %s: %w", id, err)
	}
	lines, err := q.ListJournalEntryLines(ctx, id)
	if err != nil {
		return journalEntryRecord{}, fmt.Errorf("read journal entry lines: %w", err)
	}
	return journalEntryRecord{header: header, lines: lines}, nil
}

// toJournalEntry looks up the Users and Cost Centers record names. It takes connections of
// its own, so it runs after the transaction that read record has ended: holding one
// connection while waiting for another deadlocks once every connection does the same.
func (s *service) toJournalEntry(ctx context.Context, record journalEntryRecord) (JournalEntry, error) {
	row, rows, id := record.header, record.lines, record.header.ID
	users, err := s.core.UserRefs(ctx, []uuid.UUID{row.CreatedByUserID})
	if err != nil {
		return JournalEntry{}, fmt.Errorf("resolve who posted journal entry %s: %w", id, err)
	}
	var costCenterIDs []uuid.UUID
	for _, l := range rows {
		if l.CostCenterID != nil {
			costCenterIDs = append(costCenterIDs, *l.CostCenterID)
		}
	}
	costCenters, err := s.core.CostCenterRefs(ctx, costCenterIDs)
	if err != nil {
		return JournalEntry{}, fmt.Errorf("look up cost centers of journal entry %s: %w", id, err)
	}
	entry := JournalEntry{
		ID:                     row.ID,
		EntryDate:              row.EntryDate,
		Kind:                   JournalEntryKind(row.EntryKind),
		SourceType:             JournalSourceType(row.SourceType),
		SourceID:               row.SourceID,
		SourceNumber:           row.SourceNumber,
		Description:            row.Description,
		Lines:                  make([]JournalEntryLine, 0, len(rows)),
		CreatedAt:              row.CreatedAt,
		CreatedBy:              users[row.CreatedByUserID],
		ReversesJournalEntryID: row.ReversesJournalEntryID,
	}
	for _, l := range rows {
		entry.Lines = append(entry.Lines, journalEntryLineOf(l, costCenters))
	}
	return entry, nil
}

func journalEntryLineOf(row store.ListJournalEntryLinesRow, costCenters map[uuid.UUID]core.CostCenterRef) JournalEntryLine {
	line := JournalEntryLine{
		Account:      AccountRef{ID: row.AccountID, Code: row.AccountCode, Name: row.AccountName},
		Side:         JournalSide(row.Side),
		CurrencyCode: row.CurrencyCode,
		ExchangeRate: row.ExchangeRate,
		AmountTx:     row.AmountTx,
		AmountBase:   row.AmountBase,
		Memo:         textOf(row.Memo),
	}
	if row.CostCenterID != nil {
		ref := costCenters[*row.CostCenterID]
		line.CostCenter = &ref
	}
	return line
}
