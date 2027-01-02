package finance

import (
	"cmp"
	"context"
	"errors"
	"fmt"
	"maps"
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
// the Customer hands over its Bukti Potong, then RECEIVED; CORRECTION_PENDING once a Credit Note
// corrected a RECEIVED one, until the Customer hands over the corrected Bukti Potong.
type WithholdingCertificateStatus string

const (
	WithholdingPending  WithholdingCertificateStatus = "PENDING"
	WithholdingReceived WithholdingCertificateStatus = "RECEIVED"
	// WithholdingCorrectionPending (Menunggu pembetulan) keeps the number and date of the Bukti Potong
	// the Customer handed over, which no longer matches the amount.
	WithholdingCorrectionPending WithholdingCertificateStatus = "CORRECTION_PENDING"
)

// WithholdingCertificate is the PPh 23 a Customer withheld from one invoice in one Customer
// Payment. The Customer, payment and invoice are named by id and by the number each answers to,
// because they belong to another module.
type WithholdingCertificate struct {
	ID                    uuid.UUID
	CustomerID            uuid.UUID
	CustomerPaymentID     uuid.UUID
	CustomerPaymentNumber string
	// InvoiceKind is SALES_INVOICE, CUSTOMER_DEPOSIT or OPENING_RECEIVABLE, as the Customer Payment names it.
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
	// PreviousNumbers are the Bukti Potong the certificate had before each corrected one, oldest first.
	PreviousNumbers []WithholdingPreviousNumber
}

// WithholdingPreviousNumber is the number and date of a Bukti Potong a corrected one replaced.
type WithholdingPreviousNumber struct {
	Number       string
	ReceivedDate time.Time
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
	// Search keeps those whose Bukti Potong, now or before a correction, Customer Payment or invoice
	// number holds it, those of that amount, and those of SearchCustomers: the Customers whose name
	// or code holds it, which only their owner can say.
	Search          string
	SearchCustomers []uuid.UUID
}

// WithholdingCertificatePage counts every match of the filter, not just this page.
type WithholdingCertificatePage struct {
	Items []WithholdingCertificate
	Total int64
	// TotalAmount is the PPh 23 of every match, as Total counts them.
	TotalAmount decimal.Decimal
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

// WithholdingReduction is what a posted Credit Note takes off certificates: Amount off those of the Sales Invoice
// it cancels part of, then Deposits off those of the Uang Muka Pelanggan it deducts, each newest first.
type WithholdingReduction struct {
	InvoiceID        uuid.UUID
	CreditNoteID     uuid.UUID
	CreditNoteNumber string
	Amount           decimal.Decimal
	Deposits         DepositReduction
}

// DepositReduction is Amount taken off the certificates of the Uang Muka Pelanggan in Most, newest first, and no
// more than Most off those of one of them.
type DepositReduction struct {
	Amount decimal.Decimal
	Most   map[uuid.UUID]decimal.Decimal
}

// DepositWithholding is what the certificates of one Uang Muka Pelanggan still hold (Left), and what Credit Notes
// hold off them.
type DepositWithholding struct {
	Left decimal.Decimal
	// Taken is by Credit Note, of those asked about.
	Taken map[uuid.UUID]decimal.Decimal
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

func (s *service) LockWithholdingCertificatesOfSale(ctx context.Context, tx pgx.Tx, invoiceID uuid.UUID, depositIDs []uuid.UUID) error {
	if _, err := s.q.WithTx(tx).LockWithholdingCertificatesOfSale(ctx, store.LockWithholdingCertificatesOfSaleParams{InvoiceID: invoiceID, DepositIds: depositIDs}); err != nil {
		return fmt.Errorf("lock withholding certificates of sales invoice %s: %w", invoiceID, err)
	}
	return nil
}

func (s *service) DepositWithholdings(ctx context.Context, tx pgx.Tx, depositIDs, creditNoteIDs []uuid.UUID) (map[uuid.UUID]DepositWithholding, error) {
	q := s.q.WithTx(tx)
	left, err := q.SumWithholdingCertificatesOfDeposits(ctx, depositIDs)
	if err != nil {
		return nil, fmt.Errorf("sum the withholding certificates of customer deposits: %w", err)
	}
	out := make(map[uuid.UUID]DepositWithholding, len(left))
	for _, r := range left {
		out[r.DepositID] = DepositWithholding{Left: r.Amount, Taken: map[uuid.UUID]decimal.Decimal{}}
	}
	taken, err := q.SumWithholdingReductionsOfDeposits(ctx, store.SumWithholdingReductionsOfDepositsParams{DepositIds: depositIDs, CreditNoteIds: creditNoteIDs})
	if err != nil {
		return nil, fmt.Errorf("sum what credit notes took off the withholding certificates of customer deposits: %w", err)
	}
	for _, r := range taken {
		out[r.DepositID].Taken[r.CreditNoteID] = r.Amount
	}
	return out, nil
}

func (s *service) ReduceWithholdingCertificates(ctx context.Context, tx pgx.Tx, reduction WithholdingReduction) error {
	q := s.q.WithTx(tx)
	depositIDs := slices.Collect(maps.Keys(reduction.Deposits.Most))
	certificates, err := q.LockWithholdingCertificatesOfSale(ctx, store.LockWithholdingCertificatesOfSaleParams{InvoiceID: reduction.InvoiceID, DepositIds: depositIDs})
	if err != nil {
		return fmt.Errorf("lock withholding certificates of sales invoice %s: %w", reduction.InvoiceID, err)
	}
	// Newest receipt of money first: what the customer withheld last is what the cancelled services were most likely
	// withheld in.
	slices.SortFunc(certificates, func(a, b store.LockWithholdingCertificatesOfSaleRow) int {
		return cmp.Or(
			b.WithheldDate.Compare(a.WithheldDate),
			b.CreatedAt.Compare(a.CreatedAt),
			cmp.Compare(b.LineNo, a.LineNo),
			strings.Compare(b.ID.String(), a.ID.String()),
		)
	})
	take := func(certificateID uuid.UUID, amount decimal.Decimal) error {
		if err := q.ReduceWithholdingCertificate(ctx, store.ReduceWithholdingCertificateParams{ID: certificateID, Reduction: amount}); err != nil {
			return fmt.Errorf("reduce withholding certificate %s: %w", certificateID, err)
		}
		err := q.InsertWithholdingCertificateReduction(ctx, store.InsertWithholdingCertificateReductionParams{
			CertificateID: certificateID, CreditNoteID: reduction.CreditNoteID, CreditNoteNumber: reduction.CreditNoteNumber, Amount: amount, Now: s.now(),
		})
		if err != nil {
			return fmt.Errorf("record the reduction of withholding certificate %s: %w", certificateID, err)
		}
		return nil
	}
	left, depositLeft := reduction.Amount, reduction.Deposits.Amount
	most := maps.Clone(reduction.Deposits.Most)
	for _, c := range certificates {
		if c.InvoiceID == reduction.InvoiceID {
			if taken := decimal.Min(left, c.Amount); taken.IsPositive() {
				if err := take(c.ID, taken); err != nil {
					return err
				}
				left = left.Sub(taken)
			}
			continue
		}
		if taken := decimal.Min(depositLeft, c.Amount, most[c.InvoiceID]); taken.IsPositive() {
			if err := take(c.ID, taken); err != nil {
				return err
			}
			depositLeft = depositLeft.Sub(taken)
			most[c.InvoiceID] = most[c.InvoiceID].Sub(taken)
		}
	}
	if short := left.Add(depositLeft); short.IsPositive() {
		return fmt.Errorf("withholding certificates of sales invoice %s and its deposits hold %s less than credit note %s corrects", reduction.InvoiceID, short, reduction.CreditNoteNumber)
	}
	return nil
}

func (s *service) ReducedWithholdingCreditNoteNumbers(ctx context.Context, tx pgx.Tx, customerPaymentID uuid.UUID) ([]string, error) {
	numbers, err := s.q.WithTx(tx).ListActiveWithholdingReductionsOfPayment(ctx, customerPaymentID)
	if err != nil {
		return nil, fmt.Errorf("list the credit notes that corrected the withholding certificates of customer payment %s: %w", customerPaymentID, err)
	}
	return numbers, nil
}

func (s *service) CorrectedWithholdingNumbers(ctx context.Context, tx pgx.Tx, creditNoteID uuid.UUID) ([]string, error) {
	reductions, err := s.q.WithTx(tx).LockActiveWithholdingReductionsOfCreditNote(ctx, creditNoteID)
	if err != nil {
		return nil, fmt.Errorf("lock the withholding certificates credit note %s corrected: %w", creditNoteID, err)
	}
	var numbers []string
	for _, r := range reductions {
		if r.CorrectedAt != nil && r.CertificateNumber != nil && !slices.Contains(numbers, *r.CertificateNumber) {
			numbers = append(numbers, *r.CertificateNumber)
		}
	}
	slices.Sort(numbers)
	return numbers, nil
}

func (s *service) RestoreWithholdingCertificates(ctx context.Context, tx pgx.Tx, creditNoteID uuid.UUID) error {
	q := s.q.WithTx(tx)
	reductions, err := q.LockActiveWithholdingReductionsOfCreditNote(ctx, creditNoteID)
	if err != nil {
		return fmt.Errorf("lock the withholding certificates credit note %s corrected: %w", creditNoteID, err)
	}
	now := s.now()
	ids := make([]uuid.UUID, 0, len(reductions))
	for _, r := range reductions {
		// A reduction in a corrected Bukti Potong the Customer still holds is refused before; one whose receipt was
		// cancelled since is given back with the certificate, which is not received then.
		if r.CorrectedAt != nil && r.CertificateNumber != nil {
			return fmt.Errorf("credit note %s corrected withholding certificate %s, whose corrected Bukti Potong is recorded", creditNoteID, r.CertificateID)
		}
		if err := q.AddBackToWithholdingCertificate(ctx, store.AddBackToWithholdingCertificateParams{ID: r.CertificateID, Amount: r.Amount}); err != nil {
			return fmt.Errorf("give back the amount of withholding certificate %s: %w", r.CertificateID, err)
		}
		if err := q.RestoreWithholdingReduction(ctx, store.RestoreWithholdingReductionParams{ID: r.ID, Now: &now}); err != nil {
			return fmt.Errorf("mark the reduction of withholding certificate %s restored: %w", r.CertificateID, err)
		}
		ids = append(ids, r.CertificateID)
	}
	if err := q.ReceiveBackWithholdingCertificates(ctx, ids); err != nil {
		return fmt.Errorf("receive back the withholding certificates of credit note %s: %w", creditNoteID, err)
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
		rows   []store.ListWithholdingCertificatesRow
		totals store.TotalWithholdingCertificatesRow
	)
	pattern, amount := Search(filter.Search)
	// One snapshot for both queries, so the total always describes the listed items.
	err := db.ReadSnapshot(ctx, s.pool, func(tx pgx.Tx) error {
		q := s.q.WithTx(tx)
		listed, err := q.ListWithholdingCertificates(ctx, store.ListWithholdingCertificatesParams{
			Status: status, CustomerID: filter.CustomerID, DateFrom: filter.DateFrom, DateTo: filter.DateTo,
			SearchPattern: pattern, SearchAmount: amount, SearchCustomerIds: filter.SearchCustomers,
			PageOffset: page.Offset(),
			PageSize:   int32(page.Size), //nolint:gosec // callers bound the page size far below int32.
		})
		if err != nil {
			return fmt.Errorf("list withholding certificates: %w", err)
		}
		rows = append(rows, listed...)
		if totals, err = q.TotalWithholdingCertificates(ctx, store.TotalWithholdingCertificatesParams{
			Status: status, CustomerID: filter.CustomerID, DateFrom: filter.DateFrom, DateTo: filter.DateTo,
			SearchPattern: pattern, SearchAmount: amount, SearchCustomerIds: filter.SearchCustomers,
		}); err != nil {
			return fmt.Errorf("total withholding certificates: %w", err)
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
	if err := s.keepHistory(ctx, s.q, items); err != nil {
		return WithholdingCertificatePage{}, err
	}
	currency, err := s.baseCurrency(ctx)
	if err != nil {
		return WithholdingCertificatePage{}, err
	}
	return WithholdingCertificatePage{Items: items, Total: totals.Certificates, TotalAmount: totals.Amount, Currency: currency}, nil
}

func checkWithholdingFilter(filter WithholdingCertificateFilter) error {
	var fields []core.FieldError
	if filter.Status != nil && *filter.Status != WithholdingPending && *filter.Status != WithholdingReceived && *filter.Status != WithholdingCorrectionPending {
		fields = append(fields, core.FieldError{Field: "status", Message: "harus PENDING, RECEIVED, atau CORRECTION_PENDING"})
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

func checkReceipt(receipt *WithholdingReceipt) error {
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
		return &core.ValidationError{Fields: fields}
	}
	return nil
}

func (s *service) ReceiveWithholdingCorrections(ctx context.Context, by uuid.UUID, ids []uuid.UUID, receipt WithholdingReceipt) ([]WithholdingCertificate, error) {
	if err := checkReceipt(&receipt); err != nil {
		return nil, err
	}
	now := s.now()
	return s.changeReceipt(ctx, ids, WithholdingCorrectionPending, "Menunggu pembetulan (CORRECTION_PENDING)", func(ctx context.Context, q *store.Queries, ids []uuid.UUID) (int64, error) {
		if err := q.KeepWithholdingCertificateNumbers(ctx, store.KeepWithholdingCertificateNumbersParams{Now: now, Ids: ids}); err != nil {
			return 0, fmt.Errorf("keep the replaced Bukti Potong: %w", err)
		}
		if err := q.MarkWithholdingReductionsCorrected(ctx, store.MarkWithholdingReductionsCorrectedParams{Now: &now, Ids: ids}); err != nil {
			return 0, fmt.Errorf("mark the reductions corrected: %w", err)
		}
		return q.ReceiveWithholdingCorrections(ctx, store.ReceiveWithholdingCorrectionsParams{
			Number: &receipt.Number, ReceivedDate: &receipt.Date, Now: &now, By: &by, Ids: ids,
		})
	}, true)
}

func (s *service) ReceiveWithholdingCertificates(ctx context.Context, by uuid.UUID, ids []uuid.UUID, receipt WithholdingReceipt) ([]WithholdingCertificate, error) {
	if err := checkReceipt(&receipt); err != nil {
		return nil, err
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
	ids = core.DistinctIDs(ids)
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
		return s.keepHistory(ctx, q, changed)
	})
	return changed, err
}

func (s *service) keepHistory(ctx context.Context, q *store.Queries, items []WithholdingCertificate) error {
	ids := make([]uuid.UUID, 0, len(items))
	for _, c := range items {
		ids = append(ids, c.ID)
	}
	rows, err := q.ListWithholdingCertificateNumbers(ctx, ids)
	if err != nil {
		return fmt.Errorf("list the replaced Bukti Potong: %w", err)
	}
	for _, r := range rows {
		i := slices.IndexFunc(items, func(c WithholdingCertificate) bool { return c.ID == r.CertificateID })
		items[i].PreviousNumbers = append(items[i].PreviousNumbers, WithholdingPreviousNumber{Number: r.Number, ReceivedDate: r.ReceivedDate})
	}
	return nil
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
