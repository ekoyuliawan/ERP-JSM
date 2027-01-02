package finance

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/core"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance/store"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/platform/db"
)

const (
	minFiscalYear = 1900
	// A Fiscal Year starting in 9998 still ends within the four-digit years dates allow.
	maxFiscalYear = 9998
)

func (s *service) FiscalYears(ctx context.Context, page core.Page) (FiscalYearPage, error) {
	var (
		years          []store.ListFiscalYearsRow
		periods        []store.FinFiscalPeriod
		closingEntries []store.ListClosingEntriesOfYearsRow
		out            FiscalYearPage
	)
	// One snapshot, so the total, the periods and what may change next all agree.
	err := db.ReadSnapshot(ctx, s.pool, func(tx pgx.Tx) error {
		q := s.q.WithTx(tx)
		var err error
		years, err = q.ListFiscalYears(ctx, store.ListFiscalYearsParams{
			PageOffset: page.Offset(),
			PageSize:   int32(page.Size), //nolint:gosec // callers bound the page size far below int32.
		})
		if err != nil {
			return fmt.Errorf("list fiscal years: %w", err)
		}
		if out.Total, err = q.CountFiscalYears(ctx); err != nil {
			return fmt.Errorf("count fiscal years: %w", err)
		}
		// Both may lie on another page, and the newest year only on the first.
		if out.ClosablePeriod, err = optionalID(q.ClosableFiscalPeriod(ctx)); err != nil {
			return fmt.Errorf("find the closable fiscal period: %w", err)
		}
		if out.ReopenablePeriod, err = optionalID(q.ReopenableFiscalPeriod(ctx)); err != nil {
			return fmt.Errorf("find the reopenable fiscal period: %w", err)
		}
		switch last, err := q.LastFiscalYear(ctx); {
		case errors.Is(err, pgx.ErrNoRows):
		case err != nil:
			return fmt.Errorf("read last fiscal year: %w", err)
		default:
			next := dayAfter(last.EndDate).Year()
			out.NextStartYear = &next
		}
		ids := make([]uuid.UUID, 0, len(years))
		for _, y := range years {
			ids = append(ids, y.ID)
		}
		if periods, err = q.ListFiscalPeriodsOfYears(ctx, ids); err != nil {
			return fmt.Errorf("list fiscal periods: %w", err)
		}
		if closingEntries, err = q.ListClosingEntriesOfYears(ctx, ids); err != nil {
			return fmt.Errorf("list closing entries: %w", err)
		}
		return nil
	})
	if err != nil {
		return FiscalYearPage{}, fmt.Errorf("read fiscal year page: %w", err)
	}
	if out.Items, err = s.toFiscalYears(ctx, years, periods, closingEntries); err != nil {
		return FiscalYearPage{}, err
	}
	return out, nil
}

func (s *service) OpenSince(ctx context.Context) (*time.Time, error) {
	start, err := s.q.OpenSince(ctx)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, fmt.Errorf("find the earliest open fiscal period: %w", err)
	}
	return &start, nil
}

// dayAfter is where the Fiscal Year or period ending on end is followed on.
func dayAfter(end time.Time) time.Time {
	return end.AddDate(0, 0, 1)
}

// optionalID turns a query finding no row into a nil id.
func optionalID(id uuid.UUID, err error) (*uuid.UUID, error) {
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return &id, nil
}

func (s *service) CreateFiscalYear(ctx context.Context, by uuid.UUID, startYear int) (FiscalYear, error) {
	if startYear < minFiscalYear || startYear > maxFiscalYear {
		return FiscalYear{}, startYearError(fmt.Sprintf("harus antara %d dan %d", minFiscalYear, maxFiscalYear))
	}
	var (
		year    store.ListFiscalYearsRow
		periods []store.FinFiscalPeriod
	)
	err := pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		// Locking the start month also makes concurrent creators wait for each other, so
		// each sees the year the other created.
		month, err := s.core.LockFiscalYearStart(ctx, tx)
		if err != nil {
			return err
		}
		q := s.q.WithTx(tx)
		start := time.Date(startYear, month, 1, 0, 0, 0, 0, time.UTC)
		last, err := q.LastFiscalYear(ctx)
		switch {
		case errors.Is(err, pgx.ErrNoRows):
		case err != nil:
			return fmt.Errorf("read last fiscal year: %w", err)
		default:
			if next := dayAfter(last.EndDate); !start.Equal(next) {
				return startYearError(fmt.Sprintf("harus %d agar menyambung %s", next.Year(), last.Name))
			}
		}
		end := start.AddDate(1, 0, -1)
		id, err := q.InsertFiscalYear(ctx, store.InsertFiscalYearParams{
			Name:      fiscalYearName(start, end),
			StartDate: start,
			EndDate:   end,
			Now:       s.now(),
			By:        by,
		})
		if err != nil {
			return fmt.Errorf("insert fiscal year: %w", err)
		}
		if err := q.InsertFiscalPeriods(ctx, id); err != nil {
			return fmt.Errorf("insert fiscal periods: %w", err)
		}
		row, err := q.GetFiscalYear(ctx, id)
		if err != nil {
			return fmt.Errorf("read fiscal year: %w", err)
		}
		year = store.ListFiscalYearsRow(row)
		periods, err = q.ListFiscalPeriodsOfYears(ctx, []uuid.UUID{id})
		if err != nil {
			return fmt.Errorf("read fiscal periods: %w", err)
		}
		return nil
	})
	if err != nil {
		return FiscalYear{}, fmt.Errorf("create fiscal year: %w", err)
	}
	years, err := s.toFiscalYears(ctx, []store.ListFiscalYearsRow{year}, periods, nil)
	if err != nil {
		return FiscalYear{}, err
	}
	return years[0], nil
}

func startYearError(message string) error {
	return &core.ValidationError{Fields: []core.FieldError{{Field: "start_year", Message: message}}}
}

// fiscalYearName is "TF 2026" for a calendar year and "TF 2026/2027" otherwise.
func fiscalYearName(start, end time.Time) string {
	if start.Year() == end.Year() {
		return fmt.Sprintf("TF %d", start.Year())
	}
	return fmt.Sprintf("TF %d/%d", start.Year(), end.Year())
}

func (s *service) CloseFiscalPeriod(ctx context.Context, by uuid.UUID, id uuid.UUID, version int) (FiscalPeriod, error) {
	return s.transitionFiscalPeriod(ctx, id, version, func(tx pgx.Tx, q *store.Queries) (int64, error) {
		if err := mustBe(id, ErrCloseOutOfOrder)(optionalID(q.ClosableFiscalPeriod(ctx))); err != nil {
			return 0, err
		}
		// Every period is locked, and a submit holds its period FOR SHARE while it checks the
		// date, so no document can be submitted into this period between the count and the close.
		if err := s.refusePendingDocuments(ctx, tx, q, id); err != nil {
			return 0, err
		}
		// While the period is still open, so the Closing Entry dated in it may post.
		if err := s.closeYearOf(ctx, tx, by, id); err != nil {
			return 0, err
		}
		return q.CloseFiscalPeriod(ctx, store.CloseFiscalPeriodParams{ID: id, Now: s.now(), By: by, Version: int32(version)}) //nolint:gosec // transitionFiscalPeriod checked it is the current version.
	})
}

// FiscalPeriodCloseWarnings leaves out a kind that counts nothing.
func (s *service) FiscalPeriodCloseWarnings(ctx context.Context, id uuid.UUID) ([]CloseWarning, error) {
	warnings := []CloseWarning{}
	warn := func(kind CloseWarningKind, documentType JournalSourceType, count int64) {
		if count > 0 {
			warnings = append(warnings, CloseWarning{Kind: kind, DocumentType: documentType, Count: count})
		}
	}
	// One snapshot, so a document moving between statuses meanwhile is counted once.
	err := db.ReadSnapshot(ctx, s.pool, func(tx pgx.Tx) error {
		q := s.q.WithTx(tx)
		period, err := q.GetFiscalPeriod(ctx, id)
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrFiscalPeriodNotFound
		}
		if err != nil {
			return fmt.Errorf("read fiscal period: %w", err)
		}
		for _, w := range []struct {
			kind   CloseWarningKind
			status DocumentStatus
		}{{CloseWarningSubmittedDocuments, DocumentSubmitted}, {CloseWarningDraftDocuments, DocumentDraft}} {
			for _, doc := range s.documents {
				n, err := doc.CountDated(ctx, tx, w.status, period.StartDate, period.EndDate)
				if err != nil {
					return fmt.Errorf("count %s %s: %w", w.status, doc.Type, err)
				}
				warn(w.kind, doc.Type, n)
			}
		}
		for _, doc := range s.documents {
			if doc.CountAwaitingTaxInvoice == nil {
				continue
			}
			n, err := doc.CountAwaitingTaxInvoice(ctx, tx, period.StartDate, period.EndDate)
			if err != nil {
				return fmt.Errorf("count %s without a Faktur Pajak: %w", doc.Type, err)
			}
			warn(CloseWarningMissingTaxInvoices, doc.Type, n)
		}
		unreversed, err := q.CountUnreversedManualJournals(ctx, period.StartDate)
		if err != nil {
			return fmt.Errorf("count unreversed manual journals: %w", err)
		}
		warn(CloseWarningUnreversedJournals, "", unreversed)
		return nil
	})
	if err != nil {
		return nil, fmt.Errorf("read fiscal period close warnings: %w", err)
	}
	return warnings, nil
}

func (s *service) ReopenFiscalPeriod(ctx context.Context, by uuid.UUID, id uuid.UUID, version int) (FiscalPeriod, error) {
	return s.transitionFiscalPeriod(ctx, id, version, func(_ pgx.Tx, q *store.Queries) (int64, error) {
		if err := mustBe(id, ErrReopenOutOfOrder)(optionalID(q.ReopenableFiscalPeriod(ctx))); err != nil {
			return 0, err
		}
		return q.ReopenFiscalPeriod(ctx, store.ReopenFiscalPeriodParams{ID: id, Now: s.now(), By: by, Version: int32(version)}) //nolint:gosec // transitionFiscalPeriod checked it is the current version.
	})
}

// mustBe checks that the one period a rule allows to change, read with its error, is id.
func mustBe(id uuid.UUID, outOfOrder error) func(*uuid.UUID, error) error {
	return func(allowed *uuid.UUID, err error) error {
		if err != nil {
			return fmt.Errorf("find the fiscal period allowed to change: %w", err)
		}
		if allowed == nil || *allowed != id {
			return outOfOrder
		}
		return nil
	}
}

// transitionFiscalPeriod runs change with every period locked, once the period exists and
// version is current. change reports how many rows it updated. It writes through tx, the transaction
// holding the locks.
func (s *service) transitionFiscalPeriod(
	ctx context.Context, id uuid.UUID, version int,
	change func(tx pgx.Tx, q *store.Queries) (int64, error),
) (FiscalPeriod, error) {
	if fields := core.VersionViolations(version); len(fields) > 0 {
		return FiscalPeriod{}, &core.ValidationError{Fields: fields}
	}
	var row store.FinFiscalPeriod
	err := pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		q := s.q.WithTx(tx)
		periods, err := q.LockFiscalPeriods(ctx)
		if err != nil {
			return fmt.Errorf("lock fiscal periods: %w", err)
		}
		i := slices.IndexFunc(periods, func(p store.LockFiscalPeriodsRow) bool { return p.ID == id })
		if i < 0 {
			return ErrFiscalPeriodNotFound
		}
		if !core.IsCurrentVersion(version, periods[i].Version) {
			return ErrVersionConflict
		}
		rows, err := change(tx, q)
		if err != nil {
			return err
		}
		if rows == 0 {
			return ErrVersionConflict
		}
		got, err := q.GetFiscalPeriod(ctx, id)
		if err != nil {
			return fmt.Errorf("read fiscal period: %w", err)
		}
		row = got
		return nil
	})
	if err != nil {
		return FiscalPeriod{}, fmt.Errorf("change fiscal period status: %w", err)
	}
	periods, err := s.toFiscalPeriods(ctx, []store.FinFiscalPeriod{row})
	if err != nil {
		return FiscalPeriod{}, err
	}
	return periods[0], nil
}

// toFiscalYears attaches each year's periods, ordered by date, and Closing Entries, oldest first.
func (s *service) toFiscalYears(
	ctx context.Context, years []store.ListFiscalYearsRow, rows []store.FinFiscalPeriod, closingEntries []store.ListClosingEntriesOfYearsRow,
) ([]FiscalYear, error) {
	periods, err := s.toFiscalPeriods(ctx, rows)
	if err != nil {
		return nil, err
	}
	byYear := map[uuid.UUID][]FiscalPeriod{}
	for i, row := range rows {
		byYear[row.FiscalYearID] = append(byYear[row.FiscalYearID], periods[i])
	}
	numbers := map[uuid.UUID][]string{}
	for _, c := range closingEntries {
		numbers[c.FiscalYearID] = append(numbers[c.FiscalYearID], c.Number)
	}
	out := make([]FiscalYear, 0, len(years))
	for _, y := range years {
		out = append(out, FiscalYear{
			ID: y.ID, Name: y.Name, StartDate: y.StartDate, EndDate: y.EndDate, Periods: byYear[y.ID],
			ClosingEntryNumbers: numbers[y.ID],
		})
	}
	return out, nil
}

// toFiscalPeriods resolves who last closed and reopened each period through core, in one call.
func (s *service) toFiscalPeriods(ctx context.Context, rows []store.FinFiscalPeriod) ([]FiscalPeriod, error) {
	var ids []uuid.UUID
	for _, row := range rows {
		for _, id := range []*uuid.UUID{row.ClosedByUserID, row.ReopenedByUserID} {
			if id != nil {
				ids = append(ids, *id)
			}
		}
	}
	refs, err := s.core.UserRefs(ctx, ids)
	if err != nil {
		return nil, fmt.Errorf("resolve who changed fiscal periods: %w", err)
	}
	statusChange := func(at *time.Time, by *uuid.UUID) (*StatusChange, error) {
		if at == nil || by == nil {
			return nil, nil
		}
		ref, ok := refs[*by]
		if !ok {
			return nil, fmt.Errorf("fiscal period changed by %s, who is not a User", *by)
		}
		return &StatusChange{At: *at, By: ref}, nil
	}
	out := make([]FiscalPeriod, 0, len(rows))
	for _, row := range rows {
		closed, err := statusChange(row.ClosedAt, row.ClosedByUserID)
		if err != nil {
			return nil, err
		}
		reopened, err := statusChange(row.ReopenedAt, row.ReopenedByUserID)
		if err != nil {
			return nil, err
		}
		out = append(out, FiscalPeriod{
			ID:           row.ID,
			StartDate:    row.StartDate,
			EndDate:      row.EndDate,
			Status:       FiscalPeriodStatus(row.Status),
			Version:      row.Version,
			LastClosed:   closed,
			LastReopened: reopened,
		})
	}
	return out, nil
}

// refusePendingDocuments is a *FiscalPeriodHasPendingDocumentsError naming every kind of
// Source Document still SUBMITTED on a date in the Fiscal Period id, counted in tx.
func (s *service) refusePendingDocuments(ctx context.Context, tx pgx.Tx, q *store.Queries, id uuid.UUID) error {
	period, err := q.GetFiscalPeriod(ctx, id)
	if err != nil {
		return fmt.Errorf("read fiscal period: %w", err)
	}
	var pending []PendingDocuments
	for _, doc := range s.documents {
		n, err := doc.CountDated(ctx, tx, DocumentSubmitted, period.StartDate, period.EndDate)
		if err != nil {
			return fmt.Errorf("count %s awaiting posting: %w", doc.Type, err)
		}
		if n > 0 {
			pending = append(pending, PendingDocuments{DocumentType: doc.Type, Label: doc.Label, Count: n})
		}
	}
	if len(pending) > 0 {
		return &FiscalPeriodHasPendingDocumentsError{Documents: pending}
	}
	return nil
}

// PeriodOpenOn reports whether the Fiscal Period holding date takes postings, as read inside tx. It
// takes no lock: it only tells whoever looks, and a Posting checks again.
func (s *service) PeriodOpenOn(ctx context.Context, tx pgx.Tx, date time.Time) (bool, error) {
	open, err := s.q.WithTx(tx).FiscalPeriodOpenOn(ctx, date)
	if err != nil {
		return false, fmt.Errorf("read fiscal period status: %w", err)
	}
	return open, nil
}
