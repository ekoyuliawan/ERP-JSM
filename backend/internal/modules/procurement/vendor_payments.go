package procurement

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
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/procurement/store"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/platform/db"
)

var ErrVendorPaymentNotFound = core.NotFound("pembayaran vendor tidak ditemukan")

// VendorPaymentDraft is what a User fills in for a draft Vendor Payment, on create and on every
// change. Allocations are numbered in the order given. The Total Tunai is their sum, never typed.
// Fee is left empty for a payment without Biaya transfer.
type VendorPaymentDraft struct {
	VendorID      uuid.UUID
	CashAccountID uuid.UUID
	DocumentDate  time.Time
	Reference     string
	Notes         string
	Allocations   []VendorAllocationInput
	Fee           VendorPaymentFeeDraft
}

// VendorPaymentFeeDraft is the Biaya transfer the company bears as written: its Account, amount and
// Cost Center, all given together except the Cost Center, which the Account may or may not require.
type VendorPaymentFeeDraft struct {
	AccountID    uuid.UUID
	Amount       *decimal.Decimal
	CostCenterID *uuid.UUID
}

func (f VendorPaymentFeeDraft) isEmpty() bool {
	return f.AccountID == uuid.Nil && f.Amount == nil && f.CostCenterID == nil
}

// VendorPaymentFee is the Biaya transfer of a saved Vendor Payment.
type VendorPaymentFee struct {
	Account    finance.AccountRef
	Amount     decimal.Decimal
	CostCenter *core.CostCenterRef
}

// VendorAllocationInput is the part of a payment that settles one open bill.
type VendorAllocationInput struct {
	APBillID uuid.UUID
	Cash     decimal.Decimal
	// Discount (Potongan) settles besides the cash: an early payment discount or a small difference.
	Discount decimal.Decimal
}

// VendorBankAccount is the Vendor's account a payment goes to.
type VendorBankAccount struct {
	BankName      string
	AccountNumber string
	AccountHolder string
}

// PaymentBillRef names the bill an allocation settles as the bill names itself.
type PaymentBillRef struct {
	ID uuid.UUID
	// Number is the official number of the bill, or its DRAFT code while it has none.
	Number           string
	VendorBillNumber string
	PostingDate      time.Time
	DueDate          time.Time
}

// VendorPayment is a Vendor Payment (GLOSSARY: Vendor Payment, label Pembayaran Vendor).
type VendorPayment struct {
	ID        uuid.UUID
	DraftCode string
	// Number is nil until the document is POSTED.
	Number *string
	Status finance.DocumentStatus
	Vendor VendorRef
	// VendorBank is the account the money goes to: as the Vendor has it now while DRAFT, as frozen
	// once submitted; nil for a Vendor who has none.
	VendorBank   *VendorBankAccount
	CashAccount  finance.CashAccountRef
	DocumentDate time.Time
	Reference    string
	Notes        string
	Currency     finance.Currency
	ExchangeRate decimal.Decimal
	Allocations  []VendorPaymentAllocation
	// TotalCash (Total Tunai) is Σ Cash of the allocations; with Fee it is what leaves the Cash Account.
	TotalCash     decimal.Decimal
	TotalDiscount decimal.Decimal
	// Fee is nil for a payment without Biaya transfer.
	Fee     *VendorPaymentFee
	Version int32
	Trail   finance.DocumentTrail
}

type VendorPaymentAllocation struct {
	LineNo   int32
	Bill     PaymentBillRef
	Cash     decimal.Decimal
	Discount decimal.Decimal
	// Settled (Dilunasi) is Cash + Discount.
	Settled decimal.Decimal
}

// VendorPaymentFilter keeps the Vendor Payments matching every field set; nil fields keep all. Date
// ranges are inclusive.
type VendorPaymentFilter struct {
	Status        *finance.DocumentStatus
	VendorID      *uuid.UUID
	CashAccountID *uuid.UUID
	DateFrom      *time.Time
	DateTo        *time.Time
}

// VendorPaymentSummary is one row of the Vendor Payment list.
type VendorPaymentSummary struct {
	ID           uuid.UUID
	DraftCode    string
	Number       *string
	Status       finance.DocumentStatus
	Vendor       VendorRef
	CashAccount  finance.CashAccountRef
	DocumentDate time.Time
	Currency     finance.Currency
	TotalCash    decimal.Decimal
}

// Total counts every match of the filter, not just this page.
type VendorPaymentPage struct {
	Items []VendorPaymentSummary
	Total int64
}

// VendorPaymentFormOptions is what a Vendor Payment form may choose: the Base Currency, the Vendors
// that are active or still owed, the active Cash Accounts, and for Biaya transfer the Accounts it may
// be booked to and the active Cost Centers, each ordered by code.
type VendorPaymentFormOptions struct {
	Currency     finance.Currency
	Vendors      []VendorRef
	CashAccounts []finance.CashAccountRef
	FeeAccounts  []finance.AccountRef
	CostCenters  []core.CostCenterRef
}

// VendorPaymentFilterOptions is what the Vendor Payment list may filter by: every Vendor and every
// Cash Account, active or not, ordered by code.
type VendorPaymentFilterOptions struct {
	Vendors      []VendorRef
	CashAccounts []finance.CashAccountRef
}

func (s *service) CreateVendorPayment(ctx context.Context, by uuid.UUID, draft VendorPaymentDraft) (VendorPayment, error) {
	var id uuid.UUID
	err := pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		q := s.q.WithTx(tx)
		currency, err := s.finance.DocumentCurrency(ctx, tx)
		if err != nil {
			return err
		}
		if err := s.validateVendorPaymentDraft(ctx, tx, &draft, currency.Currency); err != nil {
			return err
		}
		n, err := q.NextVendorPaymentDraftNumber(ctx)
		if err != nil {
			return fmt.Errorf("next draft code: %w", err)
		}
		id, err = q.InsertVendorPayment(ctx, store.InsertVendorPaymentParams{
			DraftCode:     finance.DraftCode(n),
			VendorID:      draft.VendorID,
			CashAccountID: draft.CashAccountID,
			DocumentDate:  draft.DocumentDate,
			Reference:     core.OptionalText(draft.Reference),
			Notes:         core.OptionalText(draft.Notes),
			CurrencyCode:  currency.Code,
			ExchangeRate:  currency.ExchangeRate,
			Now:           s.now(),
			By:            by,
			FeeAccountID:  optionalID(draft.Fee.AccountID), FeeAmount: nullDecimal(draft.Fee.Amount), FeeCostCenterID: draft.Fee.CostCenterID,
		})
		if err != nil {
			return fmt.Errorf("insert vendor payment: %w", err)
		}
		return insertVendorAllocations(ctx, q, id, draft.Allocations)
	})
	if err != nil {
		return VendorPayment{}, fmt.Errorf("create vendor payment: %w", err)
	}
	return s.VendorPayment(ctx, id)
}

func (s *service) UpdateVendorPayment(ctx context.Context, by uuid.UUID, id uuid.UUID, draft VendorPaymentDraft, version int) (VendorPayment, error) {
	// The draft is validated once the document is locked at its current version, so a stale edit is
	// a version conflict before anything it holds is.
	err := s.finance.UpdateDraft(ctx, by, vendorPaymentRef(id, version), func(ctx context.Context, tx pgx.Tx, w finance.DocumentWrite) (int64, error) {
		q := s.q.WithTx(tx)
		currency, err := s.finance.DocumentCurrency(ctx, tx)
		if err != nil {
			return 0, err
		}
		if err := s.validateVendorPaymentDraft(ctx, tx, &draft, currency.Currency); err != nil {
			return 0, err
		}
		rows, err := q.UpdateVendorPayment(ctx, store.UpdateVendorPaymentParams{
			ID: id, Version: w.Version, VendorID: draft.VendorID, CashAccountID: draft.CashAccountID, DocumentDate: draft.DocumentDate,
			Reference: core.OptionalText(draft.Reference), Notes: core.OptionalText(draft.Notes), Now: w.At, By: w.By,
			FeeAccountID: optionalID(draft.Fee.AccountID), FeeAmount: nullDecimal(draft.Fee.Amount), FeeCostCenterID: draft.Fee.CostCenterID,
		})
		if err != nil || rows != 1 {
			// The lifecycle reads any row count but one as a version conflict.
			return rows, err
		}
		if err := q.DeleteVendorPaymentAllocations(ctx, id); err != nil {
			return 0, fmt.Errorf("delete vendor payment allocations: %w", err)
		}
		return rows, insertVendorAllocations(ctx, q, id, draft.Allocations)
	})
	return s.vendorPaymentAfter(ctx, id, err)
}

func insertVendorAllocations(ctx context.Context, q *store.Queries, id uuid.UUID, allocations []VendorAllocationInput) error {
	for i, a := range allocations {
		if err := q.InsertVendorPaymentAllocation(ctx, store.InsertVendorPaymentAllocationParams{
			VendorPaymentID: id,
			LineNo:          int32(i + 1), //nolint:gosec // a draft holds far fewer allocations than int32.
			ApBillID:        a.APBillID,
			Cash:            a.Cash,
			Discount:        a.Discount,
		}); err != nil {
			return fmt.Errorf("insert vendor payment allocation %d: %w", i+1, err)
		}
	}
	return nil
}

// validateVendorPaymentDraft trims draft and rejects, with every problem at once, what no draft may
// hold: a Vendor or Cash Account that is not a registered one, a bill that does not exist or is
// named twice, an amount no payment can have. Whether the bills are open and the Vendor's, and the
// Cash Account active, waits for submit and post. A deactivated Vendor is still paid what it is owed.
func (s *service) validateVendorPaymentDraft(ctx context.Context, tx pgx.Tx, draft *VendorPaymentDraft, currency finance.Currency) error {
	q := s.q.WithTx(tx)
	var fields []core.FieldError
	draft.Reference, draft.Notes = strings.TrimSpace(draft.Reference), strings.TrimSpace(draft.Notes)
	fields = core.AppendTooLong(fields, "reference", draft.Reference, core.MaxShortText)
	fields = core.AppendTooLong(fields, "notes", draft.Notes, core.MaxLongText)
	if draft.DocumentDate.IsZero() {
		fields = append(fields, core.FieldError{Field: "document_date", Message: "wajib diisi"})
	}
	switch _, err := q.LockVendorToPay(ctx, draft.VendorID); {
	case errors.Is(err, pgx.ErrNoRows):
		fields = append(fields, core.FieldError{Field: "vendor_id", Message: "harus Vendor yang terdaftar"})
	case err != nil:
		return fmt.Errorf("lock vendor: %w", err)
	}
	found, err := s.finance.LockCashAccountRefs(ctx, tx, []uuid.UUID{draft.CashAccountID})
	if err != nil {
		return err
	}
	if _, ok := found[draft.CashAccountID]; !ok {
		fields = append(fields, core.FieldError{Field: "cash_account_id", Message: finance.ErrCashAccountNotFound.Error()})
	}
	if len(draft.Allocations) > core.MaxDocumentLines {
		fields = append(fields, core.FieldError{Field: "allocations", Message: fmt.Sprintf("paling banyak %d baris", core.MaxDocumentLines)})
		return &core.ValidationError{Fields: fields}
	}
	ids := make([]uuid.UUID, 0, len(draft.Allocations))
	for _, a := range draft.Allocations {
		ids = append(ids, a.APBillID)
	}
	bills, err := q.ExistingAPBillIDs(ctx, ids)
	if err != nil {
		return fmt.Errorf("find bills: %w", err)
	}
	exists := map[uuid.UUID]bool{}
	for _, id := range bills {
		exists[id] = true
	}
	seen := map[uuid.UUID]bool{}
	for i, a := range draft.Allocations {
		at := func(field string) string { return fmt.Sprintf("allocations.%d.%s", i, field) }
		switch {
		case !exists[a.APBillID]:
			fields = append(fields, core.FieldError{Field: at("ap_bill_id"), Message: "harus tagihan yang terdaftar"})
		case seen[a.APBillID]:
			fields = append(fields, core.FieldError{Field: at("ap_bill_id"), Message: "tagihan ini sudah ada di dokumen ini"})
		}
		seen[a.APBillID] = true
		cash := finance.AmountFieldErrors(at("cash"), a.Cash, currency)
		discount := finance.AmountFieldErrors(at("discount"), a.Discount, currency)
		if len(cash) == 0 && len(discount) == 0 && a.Cash.IsZero() && a.Discount.IsZero() {
			cash = []core.FieldError{{Field: at("cash"), Message: "harus lebih dari 0"}}
		}
		fields = append(append(fields, cash...), discount...)
	}
	feeFields, err := s.checkFee(ctx, tx, draft, currency)
	if err != nil {
		return err
	}
	if fields = append(fields, feeFields...); len(fields) > 0 {
		return &core.ValidationError{Fields: fields}
	}
	return nil
}

// checkFee is what the Biaya transfer of a draft must satisfy to be saved at all: an Account and a
// positive amount that exist together, and Tunai to go with it.
func (s *service) checkFee(ctx context.Context, tx pgx.Tx, draft *VendorPaymentDraft, currency finance.Currency) ([]core.FieldError, error) {
	fee := draft.Fee
	if fee.isEmpty() {
		return nil, nil
	}
	var fields []core.FieldError
	refuse := func(field, message string) {
		fields = append(fields, core.FieldError{Field: field, Message: message})
	}
	if fee.AccountID == uuid.Nil {
		refuse("fee_account_id", "wajib diisi")
	} else {
		accounts, err := s.finance.LockPostingAccountRefs(ctx, tx, []uuid.UUID{fee.AccountID})
		if err != nil {
			return nil, fmt.Errorf("find the fee account: %w", err)
		}
		if _, found := accounts[fee.AccountID]; !found {
			refuse("fee_account_id", "Akun tidak ditemukan")
		}
	}
	if fee.CostCenterID != nil {
		centers, err := s.core.LockCostCenterRefs(ctx, tx, []uuid.UUID{*fee.CostCenterID})
		if err != nil {
			return nil, fmt.Errorf("find the fee cost center: %w", err)
		}
		if _, found := centers[*fee.CostCenterID]; !found {
			refuse("fee_cost_center_id", "Pusat Biaya tidak ditemukan")
		}
	}
	switch {
	case fee.Amount == nil:
		refuse("fee_amount", "wajib diisi")
	case fee.Amount.IsZero():
		refuse("fee_amount", "harus lebih dari 0")
	default:
		amount := finance.AmountFieldErrors("fee_amount", *fee.Amount, currency)
		fields = append(fields, amount...)
		if len(amount) == 0 && !slices.ContainsFunc(draft.Allocations, func(a VendorAllocationInput) bool { return a.Cash.IsPositive() }) {
			refuse("fee_amount", "Biaya transfer mensyaratkan Total Tunai lebih dari 0")
		}
	}
	return fields, nil
}

func optionalID(id uuid.UUID) *uuid.UUID {
	if id == uuid.Nil {
		return nil
	}
	return &id
}

func nullDecimal(d *decimal.Decimal) decimal.NullDecimal {
	if d == nil {
		return decimal.NullDecimal{}
	}
	return decimal.NewNullDecimal(*d)
}

func (s *service) VendorPayment(ctx context.Context, id uuid.UUID) (VendorPayment, error) {
	var (
		row  store.GetVendorPaymentRow
		rows []store.ListVendorPaymentAllocationsRow
	)
	trail, err := finance.ReadWithTrail(ctx, s.pool, s.finance, "vendor payment", func(tx pgx.Tx) (finance.DocumentTrailRecord, error) {
		var none finance.DocumentTrailRecord
		q := s.q.WithTx(tx)
		var err error
		row, err = q.GetVendorPayment(ctx, id)
		if errors.Is(err, pgx.ErrNoRows) {
			return none, ErrVendorPaymentNotFound
		}
		if err != nil {
			return none, fmt.Errorf("read vendor payment: %w", err)
		}
		if rows, err = q.ListVendorPaymentAllocations(ctx, id); err != nil {
			return none, fmt.Errorf("read vendor payment allocations: %w", err)
		}
		return vendorPaymentTrailRecord(row), nil
	})
	if err != nil {
		return VendorPayment{}, err
	}
	currency, err := finance.CurrencyOf(row.CurrencyCode)
	if err != nil {
		return VendorPayment{}, err
	}
	cashAccounts, err := s.finance.CashAccountRefs(ctx, []uuid.UUID{row.CashAccountID})
	if err != nil {
		return VendorPayment{}, fmt.Errorf("read the cash account of vendor payment %s: %w", id, err)
	}
	cashAccount, ok := cashAccounts[row.CashAccountID]
	if !ok {
		return VendorPayment{}, fmt.Errorf("vendor payment %s: %w", id, finance.ErrCashAccountNotFound)
	}
	allocations := make([]VendorPaymentAllocation, 0, len(rows))
	total, totalDiscount := decimal.Zero, decimal.Zero
	for _, a := range rows {
		allocations = append(allocations, VendorPaymentAllocation{
			LineNo: a.LineNo,
			Bill:   PaymentBillRef{ID: a.ApBillID, Number: a.BillNumber, VendorBillNumber: a.VendorBillNumber, PostingDate: a.PostingDate, DueDate: a.DueDate},
			Cash:   a.Cash, Discount: a.Discount, Settled: a.Settled,
		})
		total, totalDiscount = total.Add(a.Cash), totalDiscount.Add(a.Discount)
	}
	fee, err := s.vendorPaymentFee(ctx, row)
	if err != nil {
		return VendorPayment{}, err
	}
	bankName, number, holder := row.CurrentBankName, row.CurrentBankAccountNumber, row.CurrentBankAccountHolder
	if row.Status != string(finance.DocumentDraft) {
		bankName, number, holder = row.VendorBankName, row.VendorBankAccountNumber, row.VendorBankAccountHolder
	}
	var bank *VendorBankAccount
	if bankName != nil && number != nil && holder != nil {
		bank = &VendorBankAccount{BankName: *bankName, AccountNumber: *number, AccountHolder: *holder}
	}
	return VendorPayment{
		ID:            row.ID,
		DraftCode:     row.DraftCode,
		Number:        row.Number,
		Status:        finance.DocumentStatus(row.Status),
		Vendor:        VendorRef{ID: row.VendorID, Code: row.VendorCode, Name: row.VendorName},
		VendorBank:    bank,
		CashAccount:   cashAccount,
		DocumentDate:  row.DocumentDate,
		Reference:     db.TextOf(row.Reference),
		Notes:         db.TextOf(row.Notes),
		Currency:      currency,
		ExchangeRate:  row.ExchangeRate,
		Allocations:   allocations,
		TotalCash:     total,
		TotalDiscount: totalDiscount,
		Fee:           fee,
		Version:       row.Version,
		Trail:         trail,
	}, nil
}

// vendorPaymentFee is the Biaya transfer of row, nil for none.
func (s *service) vendorPaymentFee(ctx context.Context, row store.GetVendorPaymentRow) (*VendorPaymentFee, error) {
	if row.FeeAccountID == nil {
		return nil, nil
	}
	accounts, err := s.finance.PostingAccountRefs(ctx, []uuid.UUID{*row.FeeAccountID})
	if err != nil {
		return nil, fmt.Errorf("resolve the fee account of vendor payment %s: %w", row.ID, err)
	}
	fee := &VendorPaymentFee{Account: accounts[*row.FeeAccountID].AccountRef, Amount: row.FeeAmount.Decimal}
	if row.FeeCostCenterID != nil {
		centers, err := s.core.CostCenterRefs(ctx, []uuid.UUID{*row.FeeCostCenterID})
		if err != nil {
			return nil, fmt.Errorf("resolve the fee cost center of vendor payment %s: %w", row.ID, err)
		}
		center := centers[*row.FeeCostCenterID]
		fee.CostCenter = &center
	}
	return fee, nil
}

func (s *service) VendorPayments(ctx context.Context, filter VendorPaymentFilter, page core.Page) (VendorPaymentPage, error) {
	if err := finance.CheckDocumentFilter(filter.Status,
		finance.DateRangeFilter{FromField: "date_from", ToField: "date_to", From: filter.DateFrom, To: filter.DateTo},
	); err != nil {
		return VendorPaymentPage{}, err
	}
	var status *string
	if filter.Status != nil {
		value := string(*filter.Status)
		status = &value
	}
	match := store.CountVendorPaymentsParams{
		Status: status, VendorID: filter.VendorID, CashAccountID: filter.CashAccountID, DateFrom: filter.DateFrom, DateTo: filter.DateTo,
	}
	rows, total, err := db.ReadPage(ctx, s.pool,
		func(tx pgx.Tx) ([]store.ListVendorPaymentsRow, error) {
			return s.q.WithTx(tx).ListVendorPayments(ctx, store.ListVendorPaymentsParams{
				Status: match.Status, VendorID: match.VendorID, CashAccountID: match.CashAccountID,
				DateFrom: match.DateFrom, DateTo: match.DateTo, PageOffset: page.Offset(),
				PageSize: int32(page.Size), //nolint:gosec // callers bound the page size far below int32.
			})
		},
		func(tx pgx.Tx) (int64, error) { return s.q.WithTx(tx).CountVendorPayments(ctx, match) },
	)
	if err != nil {
		return VendorPaymentPage{}, fmt.Errorf("read vendor payment page: %w", err)
	}
	ids := make([]uuid.UUID, 0, len(rows))
	for _, row := range rows {
		ids = append(ids, row.CashAccountID)
	}
	cashAccounts, err := s.finance.CashAccountRefs(ctx, ids)
	if err != nil {
		return VendorPaymentPage{}, fmt.Errorf("read the cash accounts of vendor payments: %w", err)
	}
	items := make([]VendorPaymentSummary, 0, len(rows))
	for _, row := range rows {
		currency, err := finance.CurrencyOf(row.CurrencyCode)
		if err != nil {
			return VendorPaymentPage{}, err
		}
		cashAccount, ok := cashAccounts[row.CashAccountID]
		if !ok {
			return VendorPaymentPage{}, fmt.Errorf("vendor payment %s: %w", row.ID, finance.ErrCashAccountNotFound)
		}
		items = append(items, VendorPaymentSummary{
			ID: row.ID, DraftCode: row.DraftCode, Number: row.Number, Status: finance.DocumentStatus(row.Status),
			Vendor:      VendorRef{ID: row.VendorID, Code: row.VendorCode, Name: row.VendorName},
			CashAccount: cashAccount, DocumentDate: row.DocumentDate, Currency: currency, TotalCash: row.TotalCash,
		})
	}
	return VendorPaymentPage{Items: items, Total: total}, nil
}

func (s *service) VendorPaymentFormOptions(ctx context.Context) (VendorPaymentFormOptions, error) {
	var (
		currency finance.Currency
		vendors  []store.ListPayableVendorRefsRow
	)
	// One snapshot, so the currency and the Vendors on offer are of the same moment.
	err := db.ReadSnapshot(ctx, s.pool, func(tx pgx.Tx) error {
		documentCurrency, err := s.finance.DocumentCurrency(ctx, tx)
		if err != nil {
			return fmt.Errorf("vendor payment currency: %w", err)
		}
		currency = documentCurrency.Currency
		if vendors, err = s.q.WithTx(tx).ListPayableVendorRefs(ctx); err != nil {
			return fmt.Errorf("list payable vendors: %w", err)
		}
		return nil
	})
	if err != nil {
		return VendorPaymentFormOptions{}, err
	}
	cashAccounts, err := s.finance.ActiveCashAccounts(ctx)
	if err != nil {
		return VendorPaymentFormOptions{}, fmt.Errorf("list active cash accounts: %w", err)
	}
	feeAccounts, err := s.finance.FeeAccounts(ctx)
	if err != nil {
		return VendorPaymentFormOptions{}, err
	}
	costCenters, err := s.core.ActiveCostCenters(ctx)
	if err != nil {
		return VendorPaymentFormOptions{}, fmt.Errorf("list active cost centers: %w", err)
	}
	options := VendorPaymentFormOptions{
		Currency: currency, Vendors: make([]VendorRef, 0, len(vendors)), CashAccounts: cashAccounts,
		FeeAccounts: feeAccounts, CostCenters: costCenters,
	}
	for _, row := range vendors {
		options.Vendors = append(options.Vendors, VendorRef(row))
	}
	return options, nil
}

func (s *service) VendorPaymentFilterOptions(ctx context.Context) (VendorPaymentFilterOptions, error) {
	vendors, err := s.AllVendors(ctx)
	if err != nil {
		return VendorPaymentFilterOptions{}, err
	}
	cashAccounts, err := s.finance.AllCashAccounts(ctx)
	if err != nil {
		return VendorPaymentFilterOptions{}, fmt.Errorf("list cash accounts: %w", err)
	}
	return VendorPaymentFilterOptions{Vendors: vendors, CashAccounts: cashAccounts}, nil
}

func vendorPaymentTrailRecord(row store.GetVendorPaymentRow) finance.DocumentTrailRecord {
	return finance.DocumentTrailRecord{
		CreatedAt: row.CreatedAt, CreatedByUserID: row.CreatedByUserID,
		UpdatedAt: row.UpdatedAt, UpdatedByUserID: row.UpdatedByUserID,
		SubmittedAt: row.SubmittedAt, SubmittedByUserID: row.SubmittedByUserID,
		PostedAt: row.PostedAt, PostedByUserID: row.PostedByUserID, JournalEntryID: row.JournalEntryID,
		VoidedAt: row.VoidedAt, VoidedByUserID: row.VoidedByUserID, VoidDate: row.VoidDate, VoidReason: row.VoidReason,
		ReversalJournalEntryID: row.ReversalJournalEntryID,
	}
}
