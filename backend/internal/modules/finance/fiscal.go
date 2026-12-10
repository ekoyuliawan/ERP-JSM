package finance

import (
	"context"
	"errors"
	"fmt"
	"math"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/core"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance/store"
)

const (
	minFiscalYear = 1900
	// A Fiscal Year starting in 9998 still ends within the four-digit years dates allow.
	maxFiscalYear = 9998
)

func (s *service) FiscalYears(ctx context.Context, page core.Page) (FiscalYearPage, error) {
	var (
		years   []store.ListFiscalYearsRow
		periods []store.FinFiscalPeriod
		total   int64
	)
	// One snapshot, so the total and the periods always describe the listed years.
	err := pgx.BeginTxFunc(ctx, s.pool, pgx.TxOptions{IsoLevel: pgx.RepeatableRead, AccessMode: pgx.ReadOnly}, func(tx pgx.Tx) error {
		q := s.q.WithTx(tx)
		var err error
		years, err = q.ListFiscalYears(ctx, store.ListFiscalYearsParams{
			PageOffset: page.Offset(),
			PageSize:   int32(page.Size), //nolint:gosec // callers bound the page size far below int32.
		})
		if err != nil {
			return fmt.Errorf("list fiscal years: %w", err)
		}
		if total, err = q.CountFiscalYears(ctx); err != nil {
			return fmt.Errorf("count fiscal years: %w", err)
		}
		ids := make([]uuid.UUID, 0, len(years))
		for _, y := range years {
			ids = append(ids, y.ID)
		}
		if periods, err = q.ListFiscalPeriodsOfYears(ctx, ids); err != nil {
			return fmt.Errorf("list fiscal periods: %w", err)
		}
		return nil
	})
	if err != nil {
		return FiscalYearPage{}, fmt.Errorf("read fiscal year page: %w", err)
	}
	items, err := s.toFiscalYears(ctx, years, periods)
	if err != nil {
		return FiscalYearPage{}, err
	}
	return FiscalYearPage{Items: items, Total: total}, nil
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
			if next := last.EndDate.AddDate(0, 0, 1); !start.Equal(next) {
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
	years, err := s.toFiscalYears(ctx, []store.ListFiscalYearsRow{year}, periods)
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
	return s.transitionFiscalPeriod(ctx, id, version, func(q *store.Queries, periods []store.LockFiscalPeriodsRow) (int64, error) {
		if !isFirst(periods, id, FiscalPeriodOpen) {
			return 0, ErrCloseOutOfOrder
		}
		return q.CloseFiscalPeriod(ctx, store.CloseFiscalPeriodParams{ID: id, Now: s.now(), By: by, Version: int32(version)}) //nolint:gosec // transitionFiscalPeriod bounds version to int32.
	})
}

func (s *service) ReopenFiscalPeriod(ctx context.Context, by uuid.UUID, id uuid.UUID, version int) (FiscalPeriod, error) {
	return s.transitionFiscalPeriod(ctx, id, version, func(q *store.Queries, periods []store.LockFiscalPeriodsRow) (int64, error) {
		reversed := make([]store.LockFiscalPeriodsRow, 0, len(periods))
		for i := len(periods) - 1; i >= 0; i-- {
			reversed = append(reversed, periods[i])
		}
		if !isFirst(reversed, id, FiscalPeriodClosed) {
			return 0, ErrReopenOutOfOrder
		}
		return q.ReopenFiscalPeriod(ctx, store.ReopenFiscalPeriodParams{ID: id, Now: s.now(), By: by, Version: int32(version)}) //nolint:gosec // transitionFiscalPeriod bounds version to int32.
	})
}

// isFirst says whether id is the first period with the given status in periods' order.
func isFirst(periods []store.LockFiscalPeriodsRow, id uuid.UUID, status FiscalPeriodStatus) bool {
	for _, p := range periods {
		if FiscalPeriodStatus(p.Status) == status {
			return p.ID == id
		}
	}
	return false
}

// transitionFiscalPeriod runs change with every period locked, once the period exists and
// version is current. change reports how many rows it updated.
func (s *service) transitionFiscalPeriod(
	ctx context.Context, id uuid.UUID, version int,
	change func(q *store.Queries, periods []store.LockFiscalPeriodsRow) (int64, error),
) (FiscalPeriod, error) {
	// Versions start at 1, so 0 means the client did not send the version it saw.
	if version < 1 {
		return FiscalPeriod{}, &core.ValidationError{Fields: []core.FieldError{
			{Field: "version", Message: "wajib diisi dengan version yang sedang diubah"},
		}}
	}
	// No stored version lies beyond int32, so such a version can only be stale.
	if version > math.MaxInt32 {
		return FiscalPeriod{}, ErrVersionConflict
	}
	var row store.FinFiscalPeriod
	err := pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		q := s.q.WithTx(tx)
		periods, err := q.LockFiscalPeriods(ctx)
		if err != nil {
			return fmt.Errorf("lock fiscal periods: %w", err)
		}
		i := slicesIndex(periods, id)
		if i < 0 {
			return ErrFiscalPeriodNotFound
		}
		if periods[i].Version != int32(version) {
			return ErrVersionConflict
		}
		rows, err := change(q, periods)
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

func slicesIndex(periods []store.LockFiscalPeriodsRow, id uuid.UUID) int {
	for i, p := range periods {
		if p.ID == id {
			return i
		}
	}
	return -1
}

// toFiscalYears attaches each year's periods; periods come ordered by date.
func (s *service) toFiscalYears(ctx context.Context, years []store.ListFiscalYearsRow, rows []store.FinFiscalPeriod) ([]FiscalYear, error) {
	periods, err := s.toFiscalPeriods(ctx, rows)
	if err != nil {
		return nil, err
	}
	byYear := map[uuid.UUID][]FiscalPeriod{}
	for i, row := range rows {
		byYear[row.FiscalYearID] = append(byYear[row.FiscalYearID], periods[i])
	}
	out := make([]FiscalYear, 0, len(years))
	for _, y := range years {
		out = append(out, FiscalYear{ID: y.ID, Name: y.Name, StartDate: y.StartDate, EndDate: y.EndDate, Periods: byYear[y.ID]})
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
