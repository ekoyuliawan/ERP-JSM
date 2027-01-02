package procurement

import (
	"context"
	"errors"
	"fmt"
	"math"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/shopspring/decimal"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/core"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/procurement/store"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/platform/db"
)

// VendorWithholding is the PPh 23 one POSTED AP Bill or Vendor Deposit withholds from its Vendor, and the Bukti
// Potong the company made for it in Coretax, if it has (GLOSSARY: Vendor Withholding Certificate).
type VendorWithholding struct {
	APBillID   uuid.UUID
	Kind       BillKind
	BillNumber string
	// Vendor and NPWP are as frozen on the bill; NPWP is nil for a Vendor without one.
	Vendor      VendorRef
	NPWP        *string
	PostingDate time.Time
	// Base is what the PPh 23 was withheld from: the amounts of the lines that withhold.
	Base  decimal.Decimal
	PPh23 decimal.Decimal
	// CertificateNumber and CertificateDate are nil until the Bukti Potong is recorded.
	CertificateNumber *string
	CertificateDate   *time.Time
}

// VendorWithholdingFilter keeps the rows matching every field set; nil fields keep all. The date
// range is of the posting date and inclusive; Recorded tells those with a Bukti Potong from those
// without.
type VendorWithholdingFilter struct {
	// Kinds are the kinds of document the reader may see (BillKindAPBill, BillKindVendorDeposit).
	Kinds           []BillKind
	VendorID        *uuid.UUID
	Recorded        *bool
	PostingDateFrom *time.Time
	PostingDateTo   *time.Time
	// Search keeps those whose bill number, Vendor code or name, NPWP or Bukti Potong number holds
	// it, and those whose base or PPh 23 is that amount.
	Search string
}

// VendorWithholdingPage counts and totals every match of the filter, not just this page.
type VendorWithholdingPage struct {
	Items      []VendorWithholding
	Total      int64
	TotalBase  decimal.Decimal
	TotalPPh23 decimal.Decimal
	// Currency is the Base Currency, the unit of every amount.
	Currency finance.Currency
}

// VendorWithholdingCertificate is one Bukti Potong: the number and date for the bills it covers.
type VendorWithholdingCertificate struct {
	Number string
	Date   time.Time
}

func (s *service) VendorWithholdings(ctx context.Context, filter VendorWithholdingFilter, page core.Page) (VendorWithholdingPage, error) {
	if err := finance.CheckDocumentFilter(nil, finance.DateRangeFilter{
		FromField: "posting_date_from", ToField: "posting_date_to", From: filter.PostingDateFrom, To: filter.PostingDateTo,
	}); err != nil {
		return VendorWithholdingPage{}, err
	}
	var out VendorWithholdingPage
	// One snapshot for both queries, so the totals always describe the listed rows.
	err := db.ReadSnapshot(ctx, s.pool, func(tx pgx.Tx) error {
		q := s.q.WithTx(tx)
		currency, err := s.finance.DocumentCurrency(ctx, tx)
		if err != nil {
			return err
		}
		pattern, amount := finance.Search(filter.Search)
		rows, err := q.ListVendorWithholdings(ctx, store.ListVendorWithholdingsParams{
			SearchPattern: pattern, SearchAmount: amount,
			Kinds: kindNames(filter.Kinds), VendorID: filter.VendorID, Recorded: filter.Recorded,
			PostingDateFrom: filter.PostingDateFrom, PostingDateTo: filter.PostingDateTo,
			PageOffset: page.Offset(),
			PageSize:   int32(page.Size), //nolint:gosec // callers bound the page size to int32.
		})
		if err != nil {
			return fmt.Errorf("list vendor withholdings: %w", err)
		}
		totals, err := q.TotalVendorWithholdings(ctx, store.TotalVendorWithholdingsParams{
			SearchPattern: pattern, SearchAmount: amount,
			Kinds: kindNames(filter.Kinds), VendorID: filter.VendorID, Recorded: filter.Recorded,
			PostingDateFrom: filter.PostingDateFrom, PostingDateTo: filter.PostingDateTo,
		})
		if err != nil {
			return fmt.Errorf("total vendor withholdings: %w", err)
		}
		out = VendorWithholdingPage{
			Items: make([]VendorWithholding, 0, len(rows)), Total: totals.Rows, TotalBase: totals.Base, TotalPPh23: totals.Pph23,
			Currency: currency.Currency,
		}
		for _, r := range rows {
			out.Items = append(out.Items, VendorWithholding{
				APBillID: r.ID, Kind: BillKind(r.Kind), BillNumber: db.TextOf(r.Number),
				Vendor: VendorRef{ID: r.VendorID, Code: r.VendorCode, Name: db.TextOf(r.VendorName)}, NPWP: r.VendorNpwp,
				PostingDate: r.PostingDate, Base: r.Base, PPh23: r.NetPph23,
				CertificateNumber: r.WithholdingCertificateNumber, CertificateDate: r.WithholdingCertificateDate,
			})
		}
		return nil
	})
	if err != nil {
		return VendorWithholdingPage{}, fmt.Errorf("read vendor withholdings: %w", err)
	}
	return out, nil
}

func (s *service) AllVendorWithholdings(ctx context.Context, filter VendorWithholdingFilter) (VendorWithholdingPage, error) {
	return s.VendorWithholdings(ctx, filter, core.Page{Number: 1, Size: math.MaxInt32})
}

func (s *service) RecordVendorWithholding(ctx context.Context, by uuid.UUID, kinds []BillKind, billIDs []uuid.UUID, certificate VendorWithholdingCertificate) error {
	certificate.Number = strings.TrimSpace(certificate.Number)
	var fields []core.FieldError
	if certificate.Number == "" {
		fields = append(fields, core.FieldError{Field: "number", Message: "wajib diisi"})
	}
	fields = core.AppendTooLong(fields, "number", certificate.Number, core.MaxShortText)
	if certificate.Date.IsZero() {
		fields = append(fields, core.FieldError{Field: "date", Message: "wajib diisi"})
	}
	if len(fields) > 0 {
		return &core.ValidationError{Fields: fields}
	}
	return s.changeVendorWithholding(ctx, kinds, billIDs, func(locked []store.LockAPBillsForWithholdingRow) string {
		vendors := map[uuid.UUID]bool{}
		for _, l := range locked {
			vendors[l.VendorID] = true
			switch {
			case finance.DocumentStatus(l.Status) != finance.DocumentPosted || !l.NetPph23.IsPositive():
				return "semua harus Tagihan Vendor atau Uang Muka Vendor Diposting yang memotong PPh 23"
			case l.WithholdingCertificateNumber != nil:
				return "semua harus tagihan yang Bukti Potongnya belum dibuat"
			}
		}
		if len(vendors) > 1 {
			return "semua harus tagihan satu Vendor"
		}
		return ""
	}, func(q *store.Queries, ids []uuid.UUID) (int64, error) {
		return q.RecordAPBillWithholdingCertificates(ctx, store.RecordAPBillWithholdingCertificatesParams{
			Number: certificate.Number, Date: certificate.Date, Now: s.now(), By: by, Ids: ids, Kinds: kindNames(kinds),
		})
	})
}

func (s *service) CancelVendorWithholding(ctx context.Context, kinds []BillKind, billIDs []uuid.UUID) error {
	return s.changeVendorWithholding(ctx, kinds, billIDs, func(locked []store.LockAPBillsForWithholdingRow) string {
		for _, l := range locked {
			if l.WithholdingCertificateNumber == nil {
				return "semua harus tagihan yang Bukti Potongnya sudah dibuat"
			}
		}
		return ""
	}, func(q *store.Queries, ids []uuid.UUID) (int64, error) {
		return q.CancelAPBillWithholdingCertificates(ctx, store.CancelAPBillWithholdingCertificatesParams{
			Ids: ids, Kinds: kindNames(kinds),
		})
	})
}

// changeVendorWithholding locks the bills, refuses all of them unless refuse answers "", and runs
// change on them.
func (s *service) changeVendorWithholding(
	ctx context.Context, kinds []BillKind, billIDs []uuid.UUID,
	refuse func([]store.LockAPBillsForWithholdingRow) string,
	change func(q *store.Queries, ids []uuid.UUID) (int64, error),
) error {
	ids := core.DistinctIDs(billIDs)
	switch {
	case len(ids) == 0:
		return core.InvalidField("ap_bill_ids", "pilih minimal satu tagihan")
	case len(ids) > core.MaxDocumentLines:
		return core.InvalidField("ap_bill_ids", fmt.Sprintf("paling banyak %d tagihan", core.MaxDocumentLines))
	}
	err := pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		q := s.q.WithTx(tx)
		locked, err := q.LockAPBillsForWithholding(ctx, store.LockAPBillsForWithholdingParams{Ids: ids, Kinds: kindNames(kinds)})
		if err != nil {
			return fmt.Errorf("lock ap bills: %w", err)
		}
		if len(locked) != len(ids) {
			return core.InvalidField("ap_bill_ids", "ada Tagihan Vendor yang tidak ditemukan")
		}
		if message := refuse(locked); message != "" {
			return core.InvalidField("ap_bill_ids", message)
		}
		rows, err := change(q, ids)
		if err != nil {
			return err
		}
		if int(rows) != len(ids) {
			return errors.New("changed fewer bills than were locked")
		}
		return nil
	})
	if err != nil {
		return fmt.Errorf("change vendor withholding certificates: %w", err)
	}
	return nil
}

func kindNames(kinds []BillKind) []string {
	names := make([]string, 0, len(kinds))
	for _, k := range kinds {
		names = append(names, string(k))
	}
	return names
}
