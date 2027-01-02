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
	BillKind BillKind
	// BillID is the Tagihan Vendor or Uang Muka Vendor, or the row of the Saldo Awal Utang, as
	// BillKind says.
	BillID uuid.UUID
	Cash   decimal.Decimal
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
	Kind BillKind
	ID   uuid.UUID
	// DocumentID is the document that has a page of its own: the Tagihan Vendor or Uang Muka Vendor
	// itself, or the Saldo Awal Utang of the row.
	DocumentID uuid.UUID
	// Number is the official number of that document, or its DRAFT code while it has none.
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
	// ApprovalState is empty unless the document is SUBMITTED and its kind needs an Approval.
	ApprovalState finance.ApprovalState
	Vendor        VendorRef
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
	// Outstanding is what POSTED payments have left of the bill now. Once the payment is POSTED or
	// VOIDED it is nil and PendingPayments is empty.
	Outstanding *decimal.Decimal
	// PendingPayments are the other SUBMITTED payments naming the bill.
	PendingPayments []PendingPayment
}

// VendorPaymentFilter keeps the Vendor Payments matching every field set; nil fields keep all. Date
// ranges are inclusive.
type VendorPaymentFilter struct {
	Own           finance.OwnFilter
	Status        *finance.DocumentStatus
	VendorID      *uuid.UUID
	CashAccountID *uuid.UUID
	DateFrom      *time.Time
	DateTo        *time.Time
	// Search keeps those whose number, draft code, Vendor, referensi, or a bill or Faktur Pajak number
	// they settle holds it, or whose Total Tunai it writes. While searching, the dates are not applied.
	Search string
	// Queue keeps the documents of one queue, which is Menunggu Posting only.
	Queue *finance.DocumentQueue
	// Sort is one of paymentSortKeys, descending with "-" before it; empty for latest date first.
	Sort string
}

var paymentSortKeys = []string{"code", "vendor", "date", "total"}

// VendorPaymentSummary is one row of the Vendor Payment list.
type VendorPaymentSummary struct {
	// Returned marks a Draf sent back and not submitted since.
	Returned  bool
	ID        uuid.UUID
	DraftCode string
	Number    *string
	Status    finance.DocumentStatus
	// ApprovalState is empty unless the document is SUBMITTED and its kind needs an Approval.
	ApprovalState finance.ApprovalState
	Vendor        VendorRef
	CashAccount   finance.CashAccountRef
	DocumentDate  time.Time
	Currency      finance.Currency
	TotalCash     decimal.Decimal
}

// Total counts every match of the filter, not just this page.
type VendorPaymentPage struct {
	Items   []VendorPaymentSummary
	Total   int64
	Summary finance.ListSummary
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

// VendorPayments are the Pembayaran Vendor, as Service gives them out. Their Document Status steps run
// the checks and write the Journal Entry of the document (finance.SourceDocumentLifecycle).
type VendorPayments interface {
	finance.DocumentKind[VendorPayment, VendorPaymentFilter, VendorPaymentPage, VendorPaymentFormOptions, VendorPaymentDraft]
	// FilterOptions lists every Vendor and Cash Account the list may filter by.
	FilterOptions(ctx context.Context) (VendorPaymentFilterOptions, error)
}

type vendorPayments struct {
	*service
	finance.DocumentSteps[VendorPayment]
}

func (s *service) VendorPayments() VendorPayments {
	docs := vendorPayments{service: s}
	docs.DocumentSteps = finance.StepsOf(s.finance, JournalSourceVendorPayment, docs.Get)
	return docs
}

// Create saves a new DRAFT.
func (s vendorPayments) Create(ctx context.Context, by uuid.UUID, draft VendorPaymentDraft) (VendorPayment, error) {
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
	return s.Get(ctx, id)
}

// Update replaces a DRAFT at version; finance.ErrVersionConflict otherwise.
func (s vendorPayments) Update(ctx context.Context, by uuid.UUID, id uuid.UUID, draft VendorPaymentDraft, version int) (VendorPayment, error) {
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
	if err != nil {
		return VendorPayment{}, err
	}
	return s.Get(ctx, id)
}

func insertVendorAllocations(ctx context.Context, q *store.Queries, id uuid.UUID, allocations []VendorAllocationInput) error {
	for i, a := range allocations {
		params := store.InsertVendorPaymentAllocationParams{
			VendorPaymentID: id,
			LineNo:          int32(i + 1), //nolint:gosec // a draft holds far fewer allocations than int32.
			Cash:            a.Cash,
			Discount:        a.Discount,
		}
		if a.BillKind == BillKindOpening {
			params.OpeningPayableLineID = &a.BillID
		} else {
			params.ApBillID = &a.BillID
		}
		if err := q.InsertVendorPaymentAllocation(ctx, params); err != nil {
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
	exists, err := existingBills(ctx, q, draft.Allocations)
	if err != nil {
		return err
	}
	seen := map[uuid.UUID]bool{}
	for i, a := range draft.Allocations {
		at := func(field string) string { return fmt.Sprintf("allocations.%d.%s", i, field) }
		switch {
		case a.BillKind != BillKindAPBill && a.BillKind != BillKindVendorDeposit && a.BillKind != BillKindOpening:
			fields = append(fields, core.FieldError{Field: at("bill_kind"), Message: "harus AP_BILL, VENDOR_DEPOSIT, atau OPENING_PAYABLE"})
		case !exists[a.BillKind][a.BillID]:
			fields = append(fields, core.FieldError{Field: at("bill_id"), Message: "harus tagihan yang terdaftar"})
		case seen[a.BillID]:
			fields = append(fields, core.FieldError{Field: at("bill_id"), Message: "tagihan ini sudah ada di dokumen ini"})
		}
		seen[a.BillID] = true
		cash := finance.AmountFieldErrors(at("cash"), a.Cash, currency)
		discount := finance.AmountFieldErrors(at("discount"), a.Discount, currency)
		if len(cash) == 0 && len(discount) == 0 && a.Cash.IsZero() && a.Discount.IsZero() {
			cash = []core.FieldError{{Field: at("cash"), Message: "harus lebih dari 0 bila tanpa Potongan"}}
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

// existingBills is which of the bills the allocations name exist, by kind.
func existingBills(ctx context.Context, q *store.Queries, allocations []VendorAllocationInput) (map[BillKind]map[uuid.UUID]bool, error) {
	ids := map[BillKind][]uuid.UUID{}
	for _, a := range allocations {
		ids[a.BillKind] = append(ids[a.BillKind], a.BillID)
	}
	exists := map[BillKind]map[uuid.UUID]bool{BillKindAPBill: {}, BillKindVendorDeposit: {}, BillKindOpening: {}}
	for _, kind := range []BillKind{BillKindAPBill, BillKindVendorDeposit} {
		bills, err := q.ExistingAPBillIDs(ctx, store.ExistingAPBillIDsParams{Ids: ids[kind], Kind: string(kind)})
		if err != nil {
			return nil, fmt.Errorf("find bills: %w", err)
		}
		for _, id := range bills {
			exists[kind][id] = true
		}
	}
	rows, err := q.ExistingOpeningLineIDs(ctx, ids[BillKindOpening])
	if err != nil {
		return nil, fmt.Errorf("find old bills: %w", err)
	}
	for _, id := range rows {
		exists[BillKindOpening][id] = true
	}
	return exists, nil
}

// billIDOf is the bill an allocation names, whichever kind it is.
func billIDOf(a store.ListVendorPaymentAllocationsRow) uuid.UUID {
	if a.OpeningPayableLineID != nil {
		return *a.OpeningPayableLineID
	}
	return *a.ApBillID
}

// billStanding is how a bill stands for a payment not posted yet.
type billStanding struct {
	outstanding decimal.Decimal
	pending     []PendingPayment
}

// billStandings is how each bill the allocations name stands for the payment paymentID.
func billStandings(
	ctx context.Context, q *store.Queries, paymentID uuid.UUID, allocations []store.ListVendorPaymentAllocationsRow,
) (map[uuid.UUID]billStanding, error) {
	ids := make([]uuid.UUID, 0, len(allocations))
	for _, a := range allocations {
		ids = append(ids, billIDOf(a))
	}
	reductions, err := billReductions(ctx, q, paymentID, ids...)
	if err != nil {
		return nil, err
	}
	pending, err := pendingPayments(ctx, q, paymentID, ids)
	if err != nil {
		return nil, err
	}
	standings := make(map[uuid.UUID]billStanding, len(allocations))
	for _, a := range allocations {
		id := billIDOf(a)
		standings[id] = billStanding{outstanding: a.BillTotal.Sub(finance.PostedTotal(reductions[id])), pending: pending[id]}
	}
	return standings, nil
}

// checkFee is what the Biaya transfer of a draft must satisfy to be saved at all: what any
// transfer fee must, and Tunai to go with it.
func (s *service) checkFee(ctx context.Context, tx pgx.Tx, draft *VendorPaymentDraft, currency finance.Currency) ([]core.FieldError, error) {
	fee := draft.Fee
	if fee.isEmpty() {
		return nil, nil
	}
	fields, err := s.finance.TransferFeeErrors(ctx, tx, finance.TransferFee{
		AccountID: fee.AccountID, Amount: fee.Amount, CostCenterID: fee.CostCenterID,
	}, currency)
	if err != nil {
		return nil, err
	}
	if !core.HasFieldError(fields, "fee_amount") && !slices.ContainsFunc(draft.Allocations, func(a VendorAllocationInput) bool { return a.Cash.IsPositive() }) {
		fields = append(fields, core.FieldError{Field: "fee_amount", Message: "Biaya transfer mensyaratkan Total Tunai lebih dari 0"})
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

// Get reads one with its allocations.
func (s vendorPayments) Get(ctx context.Context, id uuid.UUID) (VendorPayment, error) {
	var (
		row      store.GetVendorPaymentRow
		rows     []store.ListVendorPaymentAllocationsRow
		required bool
		standing map[uuid.UUID]billStanding
	)
	trail, err := finance.ReadWithTrail(ctx, s.pool, s.finance, "vendor payment", func(tx pgx.Tx) (finance.DocumentTrailRecord, error) {
		var none finance.DocumentTrailRecord
		q := s.q.WithTx(tx)
		var err error
		if required, err = s.finance.ApprovalRequiredIn(ctx, tx, JournalSourceVendorPayment); err != nil {
			return finance.DocumentTrailRecord{}, err
		}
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
		if status := finance.DocumentStatus(row.Status); status == finance.DocumentDraft || status == finance.DocumentSubmitted {
			if standing, err = billStandings(ctx, q, id, rows); err != nil {
				return none, err
			}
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
		kind := BillKindOpening
		if a.BillKind != nil {
			kind = BillKind(*a.BillKind)
		}
		allocation := VendorPaymentAllocation{
			LineNo: a.LineNo,
			Bill: PaymentBillRef{
				Kind: kind, ID: billIDOf(a), DocumentID: a.DocumentID, Number: a.BillNumber,
				VendorBillNumber: a.VendorBillNumber, PostingDate: a.PostingDate, DueDate: a.DueDate,
			},
			Cash: a.Cash, Discount: a.Discount, Settled: a.Settled,
		}
		if bill, ok := standing[billIDOf(a)]; ok {
			allocation.Outstanding, allocation.PendingPayments = &bill.outstanding, bill.pending
		}
		allocations = append(allocations, allocation)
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
		ApprovalState: finance.ApprovalStateOf(required, finance.DocumentStatus(row.Status), row.ApprovedAt != nil),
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

// List is the Vendor Payments matching filter, newest first, one page at a time.
func (s vendorPayments) List(ctx context.Context, filter VendorPaymentFilter, page core.Page) (VendorPaymentPage, error) {
	pattern, amount := finance.Search(filter.Search)
	if pattern != nil {
		filter.DateFrom, filter.DateTo = nil, nil
	}
	if err := finance.CheckDocumentFilter(filter.Status,
		finance.DateRangeFilter{FromField: "date_from", ToField: "date_to", From: filter.DateFrom, To: filter.DateTo},
	); err != nil {
		return VendorPaymentPage{}, err
	}
	if err := finance.CheckListOrder(filter.Queue, finance.UnowedQueues, filter.Sort, paymentSortKeys...); err != nil {
		return VendorPaymentPage{}, err
	}
	match := store.SummarizeVendorPaymentsParams{
		VendorID: filter.VendorID, CashAccountID: filter.CashAccountID, DateFrom: filter.DateFrom, DateTo: filter.DateTo,
		SearchPattern: pattern, SearchAmount: amount,
		CreatedBy: filter.Own.CreatedBy, OnlyReturned: filter.Own.Returned, Viewer: filter.Own.Viewer,
	}
	if filter.Status != nil {
		status := string(*filter.Status)
		match.Status = &status
	}
	if filter.Queue != nil {
		match.Queue = string(*filter.Queue)
	}
	// One snapshot for both queries, so the counts and totals always describe the listed items.
	rows, summary, err := db.ReadPage(ctx, s.pool,
		func(tx pgx.Tx) ([]store.ListVendorPaymentsRow, error) {
			var err error
			if match.ApprovalRequired, match.ForbidOwnPosting, err = s.finance.QueueRulesIn(ctx, tx, JournalSourceVendorPayment); err != nil {
				return nil, err
			}
			rows, err := s.q.WithTx(tx).ListVendorPayments(ctx, store.ListVendorPaymentsParams{
				ApprovalRequired: match.ApprovalRequired,
				Status:           match.Status, VendorID: match.VendorID, CashAccountID: match.CashAccountID,
				DateFrom: match.DateFrom, DateTo: match.DateTo, SearchPattern: match.SearchPattern,
				SearchAmount: match.SearchAmount,
				CreatedBy:    match.CreatedBy, OnlyReturned: match.OnlyReturned, Viewer: match.Viewer, ForbidOwnPosting: match.ForbidOwnPosting, Queue: match.Queue, Sort: filter.Sort, PageOffset: page.Offset(),
				PageSize: int32(page.Size), //nolint:gosec // callers bound the page size far below int32.
			})
			if err != nil {
				return nil, fmt.Errorf("list vendor payments: %w", err)
			}
			return rows, nil
		},
		func(tx pgx.Tx) (store.SummarizeVendorPaymentsRow, error) {
			summary, err := s.q.WithTx(tx).SummarizeVendorPayments(ctx, match)
			if err != nil {
				return summary, fmt.Errorf("summarize vendor payments: %w", err)
			}
			return summary, nil
		},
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
			Returned: row.Returned,
			ID:       row.ID, DraftCode: row.DraftCode, Number: row.Number, Status: finance.DocumentStatus(row.Status), ApprovalState: finance.ApprovalStateOf(match.ApprovalRequired, finance.DocumentStatus(row.Status), row.Approved),
			Vendor:      VendorRef{ID: row.VendorID, Code: row.VendorCode, Name: row.VendorName},
			CashAccount: cashAccount, DocumentDate: row.DocumentDate, Currency: currency, TotalCash: row.TotalCash,
		})
	}
	totals := finance.ListSummary{
		ApprovalRequired: match.ApprovalRequired, AwaitingApproval: summary.AwaitingApprovalCount,
		All: summary.AllCount, Submitted: summary.SubmittedCount, Posted: summary.PostedCount, Total: summary.PostedTotal,
	}
	return VendorPaymentPage{Items: items, Total: totals.Shown(filter.Queue), Summary: totals}, nil
}

// FormOptions lists what a Vendor Payment form may choose.
func (s vendorPayments) FormOptions(ctx context.Context) (VendorPaymentFormOptions, error) {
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

func (s vendorPayments) FilterOptions(ctx context.Context) (VendorPaymentFilterOptions, error) {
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
		ApprovedAt: row.ApprovedAt, ApprovedByUserID: row.ApprovedByUserID,
		PostedAt: row.PostedAt, PostedByUserID: row.PostedByUserID, JournalEntryID: row.JournalEntryID,
		VoidedAt: row.VoidedAt, VoidedByUserID: row.VoidedByUserID, VoidDate: row.VoidDate, VoidReason: row.VoidReason,
		ReversalJournalEntryID: row.ReversalJournalEntryID,
		ReturnedAt:             row.ReturnedAt, ReturnedByUserID: row.ReturnedByUserID, ReturnReason: row.ReturnReason,
	}
}
