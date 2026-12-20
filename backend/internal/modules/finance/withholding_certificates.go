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

// WithholdingCertificateStatus is where a Withholding Certificate (Bukti Potong) is: PENDING until
// the Customer hands over its Bukti Potong, then RECEIVED.
type WithholdingCertificateStatus string

const (
	WithholdingPending  WithholdingCertificateStatus = "PENDING"
	WithholdingReceived WithholdingCertificateStatus = "RECEIVED"
)

// WithholdingCertificate is the PPh 23 a Customer withheld from one invoice in one Customer
// Payment. The Customer, payment and invoice are named by id and by the number each answers to,
// because they belong to another module.
type WithholdingCertificate struct {
	ID                    uuid.UUID
	CustomerID            uuid.UUID
	CustomerPaymentID     uuid.UUID
	CustomerPaymentNumber string
	// InvoiceKind is SALES_INVOICE or OPENING_RECEIVABLE, as the Customer Payment names it.
	InvoiceKind   string
	InvoiceID     uuid.UUID
	InvoiceNumber string
	// Amount is what the Customer withheld, not what the system estimated.
	Amount       decimal.Decimal
	WithheldDate time.Time
	Status       WithholdingCertificateStatus
	// Number, ReceivedDate and ReceivedAt are nil while the certificate is PENDING.
	Number       *string
	ReceivedDate *time.Time
	ReceivedAt   *time.Time
}

// NewWithholdingCertificate is the certificate a posted Customer Payment makes for one allocation.
type NewWithholdingCertificate struct {
	CustomerID            uuid.UUID
	CustomerPaymentID     uuid.UUID
	CustomerPaymentNumber string
	LineNo                int
	InvoiceKind           string
	InvoiceID             uuid.UUID
	InvoiceNumber         string
	Amount                decimal.Decimal
	WithheldDate          time.Time
}

// WithholdingCertificateFilter keeps the certificates matching every field set; nil fields keep
// all. The date range is of the Customer Payment's date and inclusive.
type WithholdingCertificateFilter struct {
	Status     *WithholdingCertificateStatus
	CustomerID *uuid.UUID
	DateFrom   *time.Time
	DateTo     *time.Time
}

// WithholdingCertificatePage counts every match of the filter, not just this page.
type WithholdingCertificatePage struct {
	Items []WithholdingCertificate
	Total int64
	// Currency is the Base Currency, the unit of every amount.
	Currency Currency
}

// WithholdingReceipt is the Bukti Potong a Customer handed over: one number and date for the
// certificates it covers.
type WithholdingReceipt struct {
	Number string
	Date   time.Time
}

// WithholdingAging is the PENDING certificates of one Customer, or of all, by the days from the
// receipt of the money to the report date.
type WithholdingAging struct {
	Certificates                                     int64
	Total, Age0To30, Age31To60, Age61To90, AgeOver90 decimal.Decimal
}

// UnreceivedWithholdingCertificates is the report of Bukti Potong not yet received, per Customer.
// Rows carry no order: the Customer is another module's, so the caller names and sorts them.
type UnreceivedWithholdingCertificates struct {
	AsOf   time.Time
	Rows   []UnreceivedWithholdingCertificateRow
	Totals WithholdingAging
	// Currency is the Base Currency, the unit of every amount.
	Currency Currency
}

type UnreceivedWithholdingCertificateRow struct {
	CustomerID uuid.UUID
	Aging      WithholdingAging
}

func withholdingCertificateOf(row store.ListWithholdingCertificatesRow) WithholdingCertificate {
	return WithholdingCertificate{
		ID: row.ID, CustomerID: row.CustomerID, CustomerPaymentID: row.CustomerPaymentID,
		CustomerPaymentNumber: row.CustomerPaymentNumber, InvoiceKind: row.InvoiceKind, InvoiceID: row.InvoiceID,
		InvoiceNumber: row.InvoiceNumber, Amount: row.Amount, WithheldDate: row.WithheldDate,
		Status: WithholdingCertificateStatus(row.Status), Number: row.Number, ReceivedDate: row.ReceivedDate, ReceivedAt: row.ReceivedAt,
	}
}

func (s *service) CreateWithholdingCertificates(ctx context.Context, tx pgx.Tx, certificates []NewWithholdingCertificate) error {
	q := s.q.WithTx(tx)
	for _, c := range certificates {
		err := q.InsertWithholdingCertificate(ctx, store.InsertWithholdingCertificateParams{
			CustomerID: c.CustomerID, CustomerPaymentID: c.CustomerPaymentID, CustomerPaymentNumber: c.CustomerPaymentNumber,
			LineNo:      int32(c.LineNo), //nolint:gosec // a payment holds far fewer allocations than int32.
			InvoiceKind: c.InvoiceKind, InvoiceID: c.InvoiceID, InvoiceNumber: c.InvoiceNumber, Amount: c.Amount,
			WithheldDate: c.WithheldDate, Now: s.now(),
		})
		if err != nil {
			return fmt.Errorf("insert withholding certificate of %s: %w", c.InvoiceNumber, err)
		}
	}
	return nil
}

func (s *service) ReceivedWithholdingCertificateNumbers(ctx context.Context, tx pgx.Tx, customerPaymentID uuid.UUID) ([]string, error) {
	rows, err := s.q.WithTx(tx).LockWithholdingCertificatesOfPayment(ctx, customerPaymentID)
	if err != nil {
		return nil, fmt.Errorf("lock withholding certificates of customer payment %s: %w", customerPaymentID, err)
	}
	var numbers []string
	for _, r := range rows {
		if r.Status == string(WithholdingReceived) && r.Number != nil && !slices.Contains(numbers, *r.Number) {
			numbers = append(numbers, *r.Number)
		}
	}
	slices.Sort(numbers)
	return numbers, nil
}

func (s *service) DeletePendingWithholdingCertificates(ctx context.Context, tx pgx.Tx, customerPaymentID uuid.UUID) error {
	if err := s.q.WithTx(tx).DeletePendingWithholdingCertificatesOfPayment(ctx, customerPaymentID); err != nil {
		return fmt.Errorf("delete pending withholding certificates of customer payment %s: %w", customerPaymentID, err)
	}
	return nil
}

func (s *service) WithholdingCertificates(ctx context.Context, filter WithholdingCertificateFilter, page core.Page) (WithholdingCertificatePage, error) {
	if err := checkWithholdingFilter(filter); err != nil {
		return WithholdingCertificatePage{}, err
	}
	var status *string
	if filter.Status != nil {
		value := string(*filter.Status)
		status = &value
	}
	var (
		rows  []store.ListWithholdingCertificatesRow
		total int64
	)
	// One snapshot for both queries, so the total always describes the listed items.
	err := db.ReadSnapshot(ctx, s.pool, func(tx pgx.Tx) error {
		q := s.q.WithTx(tx)
		listed, err := q.ListWithholdingCertificates(ctx, store.ListWithholdingCertificatesParams{
			Status: status, CustomerID: filter.CustomerID, DateFrom: filter.DateFrom, DateTo: filter.DateTo,
			PageOffset: page.Offset(),
			PageSize:   int32(page.Size), //nolint:gosec // callers bound the page size far below int32.
		})
		if err != nil {
			return fmt.Errorf("list withholding certificates: %w", err)
		}
		rows = append(rows, listed...)
		if total, err = q.CountWithholdingCertificates(ctx, store.CountWithholdingCertificatesParams{
			Status: status, CustomerID: filter.CustomerID, DateFrom: filter.DateFrom, DateTo: filter.DateTo,
		}); err != nil {
			return fmt.Errorf("count withholding certificates: %w", err)
		}
		return nil
	})
	if err != nil {
		return WithholdingCertificatePage{}, fmt.Errorf("read withholding certificate page: %w", err)
	}
	items := make([]WithholdingCertificate, 0, len(rows))
	for _, r := range rows {
		items = append(items, withholdingCertificateOf(r))
	}
	currency, err := s.baseCurrency(ctx)
	if err != nil {
		return WithholdingCertificatePage{}, err
	}
	return WithholdingCertificatePage{Items: items, Total: total, Currency: currency}, nil
}

func checkWithholdingFilter(filter WithholdingCertificateFilter) error {
	var fields []core.FieldError
	if filter.Status != nil && *filter.Status != WithholdingPending && *filter.Status != WithholdingReceived {
		fields = append(fields, core.FieldError{Field: "status", Message: "harus PENDING atau RECEIVED"})
	}
	if rangeErr := CheckDocumentFilter(nil, DateRangeFilter{FromField: "date_from", ToField: "date_to", From: filter.DateFrom, To: filter.DateTo}); rangeErr != nil {
		var validation *core.ValidationError
		if errors.As(rangeErr, &validation) {
			fields = append(fields, validation.Fields...)
		}
	}
	if len(fields) > 0 {
		return &core.ValidationError{Fields: fields}
	}
	return nil
}

func (s *service) ReceiveWithholdingCertificates(ctx context.Context, by uuid.UUID, ids []uuid.UUID, receipt WithholdingReceipt) ([]WithholdingCertificate, error) {
	receipt.Number = strings.TrimSpace(receipt.Number)
	var fields []core.FieldError
	if receipt.Number == "" {
		fields = append(fields, core.FieldError{Field: "number", Message: "wajib diisi"})
	}
	fields = core.AppendTooLong(fields, "number", receipt.Number, core.MaxShortText)
	if receipt.Date.IsZero() {
		fields = append(fields, core.FieldError{Field: "received_date", Message: "wajib diisi"})
	}
	if len(fields) > 0 {
		return nil, &core.ValidationError{Fields: fields}
	}
	now := s.now()
	return s.changeReceipt(ctx, ids, WithholdingPending, "belum diterima (PENDING)", func(ctx context.Context, q *store.Queries, ids []uuid.UUID) (int64, error) {
		return q.ReceiveWithholdingCertificates(ctx, store.ReceiveWithholdingCertificatesParams{
			Number: &receipt.Number, ReceivedDate: &receipt.Date, Now: &now, By: &by, Ids: ids,
		})
	}, true)
}

func (s *service) CancelWithholdingReceipt(ctx context.Context, ids []uuid.UUID) ([]WithholdingCertificate, error) {
	return s.changeReceipt(ctx, ids, WithholdingReceived, "sudah diterima (RECEIVED)", func(ctx context.Context, q *store.Queries, ids []uuid.UUID) (int64, error) {
		return q.CancelWithholdingCertificateReceipts(ctx, ids)
	}, false)
}

// changeReceipt locks the certificates ids, refuses all of them unless each is of one status
// (and, when onePayer, of one Customer), runs change on them, and reads them as they are then.
func (s *service) changeReceipt(ctx context.Context, ids []uuid.UUID, from WithholdingCertificateStatus, fromLabel string,
	change func(ctx context.Context, q *store.Queries, ids []uuid.UUID) (int64, error), onePayer bool,
) ([]WithholdingCertificate, error) {
	ids = slices.Compact(slices.SortedFunc(slices.Values(ids), func(a, b uuid.UUID) int { return strings.Compare(a.String(), b.String()) }))
	if len(ids) == 0 {
		return nil, &core.ValidationError{Fields: []core.FieldError{{Field: "certificate_ids", Message: "pilih minimal satu Bukti Potong"}}}
	}
	if len(ids) > core.MaxDocumentLines {
		return nil, &core.ValidationError{Fields: []core.FieldError{{Field: "certificate_ids", Message: fmt.Sprintf("paling banyak %d Bukti Potong", core.MaxDocumentLines)}}}
	}
	var changed []WithholdingCertificate
	err := pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		q := s.q.WithTx(tx)
		locked, err := q.LockWithholdingCertificates(ctx, ids)
		if err != nil {
			return fmt.Errorf("lock withholding certificates: %w", err)
		}
		if len(locked) != len(ids) {
			return &core.ValidationError{Fields: []core.FieldError{{Field: "certificate_ids", Message: "ada Bukti Potong yang tidak ditemukan"}}}
		}
		customers := map[uuid.UUID]bool{}
		for _, l := range locked {
			customers[l.CustomerID] = true
			if l.Status != string(from) {
				return &core.ValidationError{Fields: []core.FieldError{{Field: "certificate_ids", Message: "semua Bukti Potong harus " + fromLabel}}}
			}
		}
		if onePayer && len(customers) > 1 {
			return &core.ValidationError{Fields: []core.FieldError{{Field: "certificate_ids", Message: "semua Bukti Potong harus dipotong oleh satu Pelanggan"}}}
		}
		rows, err := change(ctx, q, ids)
		if err != nil {
			return fmt.Errorf("change withholding certificate receipts: %w", err)
		}
		if int(rows) != len(ids) {
			return fmt.Errorf("change withholding certificate receipts: changed %d of %d", rows, len(ids))
		}
		read, err := q.ListWithholdingCertificatesByID(ctx, ids)
		if err != nil {
			return fmt.Errorf("read withholding certificates: %w", err)
		}
		for _, r := range read {
			changed = append(changed, withholdingCertificateOf(store.ListWithholdingCertificatesRow(r)))
		}
		return nil
	})
	return changed, err
}

func (s *service) UnreceivedWithholdingCertificates(ctx context.Context, asOf time.Time) (UnreceivedWithholdingCertificates, error) {
	if asOf.IsZero() {
		return UnreceivedWithholdingCertificates{}, &core.ValidationError{Fields: []core.FieldError{{Field: "as_of", Message: "wajib diisi"}}}
	}
	rows, err := s.q.UnreceivedWithholdingCertificateAging(ctx, asOf)
	if err != nil {
		return UnreceivedWithholdingCertificates{}, fmt.Errorf("read unreceived withholding certificates: %w", err)
	}
	currency, err := s.baseCurrency(ctx)
	if err != nil {
		return UnreceivedWithholdingCertificates{}, err
	}
	report := UnreceivedWithholdingCertificates{AsOf: asOf, Currency: currency, Rows: make([]UnreceivedWithholdingCertificateRow, 0, len(rows))}
	for _, r := range rows {
		aging := WithholdingAging{Certificates: r.Certificates, Total: r.Total, Age0To30: r.Age030, Age31To60: r.Age3160, Age61To90: r.Age6190, AgeOver90: r.AgeOver90}
		report.Rows = append(report.Rows, UnreceivedWithholdingCertificateRow{CustomerID: r.CustomerID, Aging: aging})
		report.Totals.Certificates += aging.Certificates
		report.Totals.Total = report.Totals.Total.Add(aging.Total)
		report.Totals.Age0To30 = report.Totals.Age0To30.Add(aging.Age0To30)
		report.Totals.Age31To60 = report.Totals.Age31To60.Add(aging.Age31To60)
		report.Totals.Age61To90 = report.Totals.Age61To90.Add(aging.Age61To90)
		report.Totals.AgeOver90 = report.Totals.AgeOver90.Add(aging.AgeOver90)
	}
	return report, nil
}
