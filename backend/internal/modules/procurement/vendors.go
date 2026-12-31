package procurement

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/core"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/procurement/store"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/platform/db"
)

const vendorCodeKey = "prc_vendors_code_key"

// VendorType is what kind of party a Vendor is (GLOSSARY: Vendor).
type VendorType string

const (
	VendorCompany    VendorType = "COMPANY"
	VendorIndividual VendorType = "INDIVIDUAL"
	VendorGovernment VendorType = "GOVERNMENT"
)

// Vendor is a supplier of goods or services (GLOSSARY: Vendor). It is never deleted, only
// deactivated, and its code never changes. The text it does not hold is nil.
type Vendor struct {
	ID          uuid.UUID
	Code        string
	Name        string
	Type        VendorType
	NPWP        *string
	NITKU       *string
	IsPKP       bool
	Address     *string
	PaymentTerm finance.PaymentTermRef
	// The bank account payments go to: all three are set, or none.
	BankName          *string
	BankAccountNumber *string
	BankAccountHolder *string
	IsActive          bool
	Version           int32
	CreatedAt         time.Time
	CreatedBy         core.UserRef
	UpdatedAt         time.Time
	UpdatedBy         core.UserRef
}

type VendorFilter struct {
	// IsActive, when set, keeps only Vendors with that status.
	IsActive *bool
	// Search, when not blank, keeps Vendors whose code, name or NPWP contains it.
	Search string
	// Sort is code or name, "-" before it for downwards; empty is the list's own order.
	Sort string
}

// VendorPage is one page of Vendors; Total counts every match of the filter, not just this page.
type VendorPage struct {
	Items []Vendor
	Total int64
}

// VendorFields is what a User fills in for a Vendor, on create and on every change. A blank text
// means none.
type VendorFields struct {
	Name              string
	Type              VendorType
	NPWP              string
	NITKU             string
	IsPKP             bool
	Address           string
	PaymentTermID     uuid.UUID
	BankName          string
	BankAccountNumber string
	BankAccountHolder string
}

type NewVendor struct {
	Code string
	VendorFields
}

// VendorChange replaces what may change on a Vendor.
type VendorChange struct {
	VendorFields
	IsActive bool
	Version  int
}

type VendorFormOptions struct {
	PaymentTerms []finance.PaymentTermRef
}

func (s *service) Vendors(ctx context.Context, filter VendorFilter, page core.Page) (VendorPage, error) {
	if err := core.CheckSort(filter.Sort, core.CodeAndName); err != nil {
		return VendorPage{}, err
	}
	items, total, err := s.vendorListing().Read(ctx, s.pool, filter.IsActive, filter.Search, filter.Sort, page)
	return VendorPage{Items: items, Total: total}, err
}

func (s *service) vendorListing() core.Listing[*store.Queries, store.ListVendorsRow, store.GetVendorRow, Vendor] {
	return core.Listing[*store.Queries, store.ListVendorsRow, store.GetVendorRow, Vendor]{
		What:    "vendors",
		Queries: s.q.WithTx,
		List: func(ctx context.Context, q *store.Queries, p core.ListParams) ([]store.ListVendorsRow, error) {
			return q.ListVendors(ctx, store.ListVendorsParams(p))
		},
		Count: func(ctx context.Context, q *store.Queries, f core.ListFilter) (int64, error) {
			return q.CountVendors(ctx, store.CountVendorsParams(f))
		},
		AsRow:   func(row store.ListVendorsRow) store.GetVendorRow { return store.GetVendorRow(row) },
		ToItems: s.toVendors,
	}
}

// Vendor reads one Vendor, ErrVendorNotFound when there is none.
func (s *service) Vendor(ctx context.Context, id uuid.UUID) (Vendor, error) {
	row, err := s.q.GetVendor(ctx, id)
	if errors.Is(err, pgx.ErrNoRows) {
		return Vendor{}, ErrVendorNotFound
	}
	if err != nil {
		return Vendor{}, fmt.Errorf("read vendor: %w", err)
	}
	return s.toVendor(ctx, row)
}

func (s *service) CreateVendor(ctx context.Context, by uuid.UUID, in NewVendor) (Vendor, error) {
	in.Code = strings.TrimSpace(in.Code)
	fields, violations := cleanVendorFields(in.VendorFields)
	if in.Code == "" {
		violations = append([]core.FieldError{{Field: "code", Message: "wajib diisi"}}, violations...)
	}
	if len(violations) > 0 {
		return Vendor{}, &core.ValidationError{Fields: violations}
	}
	var row store.GetVendorRow
	err := pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		q := s.q.WithTx(tx)
		if err := finance.RequireActivePaymentTerm(ctx, s.finance, tx, fields.PaymentTermID); err != nil {
			return err
		}
		id, err := q.InsertVendor(ctx, store.InsertVendorParams{
			Code:              in.Code,
			Name:              fields.Name,
			VendorType:        string(fields.Type),
			Npwp:              core.OptionalText(fields.NPWP),
			Nitku:             core.OptionalText(fields.NITKU),
			IsPkp:             fields.IsPKP,
			Address:           core.OptionalText(fields.Address),
			PaymentTermID:     fields.PaymentTermID,
			BankName:          core.OptionalText(fields.BankName),
			BankAccountNumber: core.OptionalText(fields.BankAccountNumber),
			BankAccountHolder: core.OptionalText(fields.BankAccountHolder),
			Now:               s.now(),
			By:                by,
		})
		if db.IsUniqueViolation(err, vendorCodeKey) {
			return &core.ValidationError{Fields: []core.FieldError{{Field: "code", Message: "sudah dipakai Vendor lain"}}}
		}
		if err != nil {
			return fmt.Errorf("insert vendor: %w", err)
		}
		row, err = q.GetVendor(ctx, id)
		if err != nil {
			return fmt.Errorf("read vendor: %w", err)
		}
		return nil
	})
	if err != nil {
		return Vendor{}, fmt.Errorf("create vendor: %w", err)
	}
	return s.toVendor(ctx, row)
}

func (s *service) UpdateVendor(ctx context.Context, by uuid.UUID, id uuid.UUID, change VendorChange) (Vendor, error) {
	fields, violations := cleanVendorFields(change.VendorFields)
	violations = append(violations, core.VersionViolations(change.Version)...)
	if len(violations) > 0 {
		return Vendor{}, &core.ValidationError{Fields: violations}
	}
	var row store.GetVendorRow
	err := pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		q := s.q.WithTx(tx)
		current, err := q.LockVendor(ctx, id)
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrVendorNotFound
		}
		if err != nil {
			return fmt.Errorf("lock vendor: %w", err)
		}
		if !core.IsCurrentVersion(change.Version, current.Version) {
			return core.ErrVersionConflict
		}
		// A Vendor may keep a term that has since been deactivated; it may only move to an active one.
		if fields.PaymentTermID != current.PaymentTermID {
			if err := finance.RequireActivePaymentTerm(ctx, s.finance, tx, fields.PaymentTermID); err != nil {
				return err
			}
		}
		rows, err := q.UpdateVendor(ctx, store.UpdateVendorParams{
			ID:                id,
			Name:              fields.Name,
			VendorType:        string(fields.Type),
			Npwp:              core.OptionalText(fields.NPWP),
			Nitku:             core.OptionalText(fields.NITKU),
			IsPkp:             fields.IsPKP,
			Address:           core.OptionalText(fields.Address),
			PaymentTermID:     fields.PaymentTermID,
			BankName:          core.OptionalText(fields.BankName),
			BankAccountNumber: core.OptionalText(fields.BankAccountNumber),
			BankAccountHolder: core.OptionalText(fields.BankAccountHolder),
			IsActive:          change.IsActive,
			Now:               s.now(),
			By:                by,
			Version:           current.Version,
		})
		if err != nil {
			return fmt.Errorf("update vendor: %w", err)
		}
		if rows == 0 {
			return core.ErrVersionConflict
		}
		row, err = q.GetVendor(ctx, id)
		if err != nil {
			return fmt.Errorf("read vendor: %w", err)
		}
		return nil
	})
	if err != nil {
		return Vendor{}, fmt.Errorf("save vendor: %w", err)
	}
	return s.toVendor(ctx, row)
}

// cleanVendorFields trims in and lists every rule it breaks.
func cleanVendorFields(in VendorFields) (VendorFields, []core.FieldError) {
	out := VendorFields{
		Name:              strings.TrimSpace(in.Name),
		Type:              in.Type,
		NPWP:              strings.TrimSpace(in.NPWP),
		NITKU:             strings.TrimSpace(in.NITKU),
		IsPKP:             in.IsPKP,
		Address:           strings.TrimSpace(in.Address),
		PaymentTermID:     in.PaymentTermID,
		BankName:          strings.TrimSpace(in.BankName),
		BankAccountNumber: strings.TrimSpace(in.BankAccountNumber),
		BankAccountHolder: strings.TrimSpace(in.BankAccountHolder),
	}
	var fields []core.FieldError
	if out.Name == "" {
		fields = append(fields, core.FieldError{Field: "name", Message: "wajib diisi"})
	}
	fields = core.AppendTooLong(fields, "name", out.Name, core.MaxShortText)
	switch out.Type {
	case VendorCompany, VendorIndividual, VendorGovernment:
	default:
		fields = append(fields, core.FieldError{Field: "vendor_type", Message: "harus Perusahaan, Perorangan, atau Pemerintah"})
	}
	fields = core.AppendTaxIdentity(fields, out.NPWP, out.NITKU, "Vendor")
	if out.IsPKP && out.NPWP == "" {
		fields = append(fields, core.FieldError{Field: "is_pkp", Message: "hanya untuk Vendor yang NPWP-nya diisi"})
	}
	fields = core.AppendTooLong(fields, "address", out.Address, core.MaxLongText)
	if out.PaymentTermID == uuid.Nil {
		fields = append(fields, core.FieldError{Field: "payment_term_id", Message: "wajib diisi"})
	}
	return out, appendBankViolations(fields, out)
}

// appendBankViolations holds the bank account to all three of its fields, or none.
func appendBankViolations(fields []core.FieldError, in VendorFields) []core.FieldError {
	if in.BankName == "" && in.BankAccountNumber == "" && in.BankAccountHolder == "" {
		return fields
	}
	for _, f := range []struct{ field, value string }{
		{"bank_name", in.BankName}, {"bank_account_number", in.BankAccountNumber}, {"bank_account_holder", in.BankAccountHolder},
	} {
		if f.value == "" {
			fields = append(fields, core.FieldError{Field: f.field, Message: "wajib diisi bersama isian rekening bank lainnya"})
		}
	}
	if in.BankAccountNumber != "" && !core.IsDigits(in.BankAccountNumber) {
		fields = append(fields, core.FieldError{Field: "bank_account_number", Message: "hanya boleh berisi angka"})
	}
	fields = core.AppendTooLong(fields, "bank_name", in.BankName, core.MaxShortText)
	fields = core.AppendTooLong(fields, "bank_account_number", in.BankAccountNumber, core.MaxAccountNumber)
	return core.AppendTooLong(fields, "bank_account_holder", in.BankAccountHolder, core.MaxShortText)
}

func (s *service) VendorFormOptions(ctx context.Context) (VendorFormOptions, error) {
	terms, err := s.finance.ActivePaymentTerms(ctx)
	if err != nil {
		return VendorFormOptions{}, fmt.Errorf("list active payment terms: %w", err)
	}
	return VendorFormOptions{PaymentTerms: terms}, nil
}

func (s *service) toVendor(ctx context.Context, row store.GetVendorRow) (Vendor, error) {
	vendors, err := s.toVendors(ctx, []store.GetVendorRow{row})
	if err != nil {
		return Vendor{}, err
	}
	return vendors[0], nil
}

// toVendors resolves who made and last changed each Vendor through core and its Payment Term through
// finance, one call each.
func (s *service) toVendors(ctx context.Context, rows []store.GetVendorRow) ([]Vendor, error) {
	editors := make([]uuid.UUID, 0, 2*len(rows))
	termIDs := make([]uuid.UUID, 0, len(rows))
	for _, row := range rows {
		editors = append(editors, row.CreatedByUserID, row.UpdatedByUserID)
		termIDs = append(termIDs, row.PaymentTermID)
	}
	refs, err := s.core.UserRefs(ctx, editors)
	if err != nil {
		return nil, fmt.Errorf("resolve vendor editors: %w", err)
	}
	terms, err := finance.HeldPaymentTerms(ctx, s.finance, termIDs)
	if err != nil {
		return nil, err
	}
	vendors := make([]Vendor, 0, len(rows))
	for _, row := range rows {
		maker, ok := refs[row.CreatedByUserID]
		if !ok {
			return nil, fmt.Errorf("vendor %s: maker %s is not a User", row.ID, row.CreatedByUserID)
		}
		by, ok := refs[row.UpdatedByUserID]
		if !ok {
			return nil, fmt.Errorf("vendor %s: editor %s is not a User", row.ID, row.UpdatedByUserID)
		}
		vendors = append(vendors, Vendor{
			ID:                row.ID,
			Code:              row.Code,
			Name:              row.Name,
			Type:              VendorType(row.VendorType),
			NPWP:              row.Npwp,
			NITKU:             row.Nitku,
			IsPKP:             row.IsPkp,
			Address:           row.Address,
			PaymentTerm:       terms[row.PaymentTermID],
			BankName:          row.BankName,
			BankAccountNumber: row.BankAccountNumber,
			BankAccountHolder: row.BankAccountHolder,
			IsActive:          row.IsActive,
			Version:           row.Version,
			CreatedAt:         row.CreatedAt,
			CreatedBy:         maker,
			UpdatedAt:         row.UpdatedAt,
			UpdatedBy:         by,
		})
	}
	return vendors, nil
}
