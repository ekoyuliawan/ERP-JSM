package procurement

import (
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
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/procurement/store"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/platform/db"
)

var ErrAPBillNotFound = core.NotFound("tagihan vendor tidak ditemukan")

// billLineAccountTypes are the types of the Accounts an AP Bill line may debit, and
// deductionAccountTypes those a Bill Deduction may credit (spec #436).
var (
	billLineAccountTypes  = []finance.AccountType{finance.AccountTypeExpense, finance.AccountTypeAsset, finance.AccountTypeLiability}
	deductionAccountTypes = []finance.AccountType{finance.AccountTypeAsset, finance.AccountTypeLiability}
)

// VendorRef identifies a Vendor where an AP Bill names it.
type VendorRef struct {
	ID   uuid.UUID
	Code string
	Name string
}

// APBillDraft is what a User fills in for a draft AP Bill, on create and on every change. Lines are
// numbered in the order given.
type APBillDraft struct {
	VendorID uuid.UUID
	// VendorBillNumber is the number on the Vendor's own invoice.
	VendorBillNumber string
	BillDate         time.Time
	PostingDate      time.Time
	DueDate          time.Time
	Notes            string
	// TaxInvoice is the Vendor's Faktur Pajak; the zero value when the bill holds none yet.
	TaxInvoice finance.TaxInvoiceInput
	Lines      []APBillLineInput
	Deductions []APBillDeductionInput
	// Deposits are the Uang Muka Vendor the bill deducts; a Uang Muka Vendor takes none.
	Deposits []APBillDepositInput
}

// APBillLineInput is a line as typed. A Draf may lack its Account (uuid.Nil), Description, quantity or
// price (ADR 0019).
type APBillLineInput struct {
	Description string
	AccountID   uuid.UUID
	Quantity    decimal.NullDecimal
	UnitPrice   decimal.NullDecimal
	// TaxCodeID is nil for a line that bears neither PPN nor PPh 23.
	TaxCodeID    *uuid.UUID
	CostCenterID *uuid.UUID
	// PPNAmount and PPh23Amount are what the User made of the line's taxes; nil, or what the
	// server works out itself, leaves them to the Tax Code.
	PPNAmount   *decimal.Decimal
	PPh23Amount *decimal.Decimal
	// PPNNotCreditable adds the line's PPN to what the line costs instead of to PPN Masukan.
	PPNNotCreditable bool
}

// APBillDeductionInput is a Bill Deduction (GLOSSARY, label Baris pengurang): an amount taken off
// what is owed to the Vendor, credited to the Account the User chose.
type APBillDeductionInput struct {
	Description  string
	AccountID    uuid.UUID
	Amount       decimal.NullDecimal
	CostCenterID *uuid.UUID
}

// APBill is an AP Bill (GLOSSARY: AP Bill, label Tagihan Vendor) with every amount as the server
// worked it out.
type APBill struct {
	ID        uuid.UUID
	DraftCode string
	// Number is nil until the bill is POSTED.
	Number *string
	// Status is DRAFT → SUBMITTED → POSTED → VOIDED; only a DRAFT may be changed or deleted.
	Status finance.DocumentStatus
	// ApprovalState is empty unless the document is SUBMITTED and its kind needs an Approval.
	ApprovalState    finance.ApprovalState
	Vendor           VendorRef
	VendorBillNumber string
	BillDate         time.Time
	PostingDate      time.Time
	DueDate          time.Time
	Notes            string
	Currency         finance.Currency
	ExchangeRate     decimal.Decimal
	// TaxInvoice is the Vendor's Faktur Pajak; nil until it is recorded.
	TaxInvoice *finance.TaxInvoice
	Lines      []APBillLine
	// Subtotal is Σ Amount, TotalDPP Σ DPPAmount, TotalPPN Σ PPNAmount, Total (Total tagihan)
	// Subtotal + TotalPPN, TotalPPh23 Σ PPh23Amount, TotalDeductions Σ Deductions, TotalDeposit,
	// TotalDepositPPN and TotalDepositPPh23 the sums of Deposits, and NetPayable (Utang ke Vendor)
	// netPayable of them.
	Subtotal        decimal.Decimal
	TotalDPP        decimal.Decimal
	TotalPPN        decimal.Decimal
	Total           decimal.Decimal
	TotalPPh23      decimal.Decimal
	Deductions      []APBillDeduction
	TotalDeductions decimal.Decimal
	Deposits        []APBillDeposit
	TotalDeposit    decimal.Decimal

	TotalDepositPPN   decimal.Decimal
	TotalDepositPPh23 decimal.Decimal
	NetPayable        decimal.Decimal
	// Balance is what is left of a POSTED Uang Muka Vendor; nil for any other document.
	Balance *DepositBalance
	// BilledVendor is the Vendor as the bill names it: as it is now while the bill is a DRAFT, and
	// as frozen once submitted.
	BilledVendor BilledVendor
	// Duplicates are the other bills of the Vendor with the same number, so a DRAFT can be warned
	// about them; empty for any other status.
	Duplicates []APBillRef
	// Settlement is what is left of a POSTED bill and the payments that settled the rest; nil for
	// any other status.
	Settlement *Settlement
	// Provisional says the DRAFT could not be submitted as it stands; its amounts are those of the
	// complete lines only.
	Provisional bool
	Version     int32
	Trail       finance.DocumentTrail
}

// BilledVendor is the Vendor and Payment Term a bill is worked out from.
type BilledVendor struct {
	Name  string
	Type  VendorType
	NPWP  *string
	NITKU *string
	IsPKP bool
	Term  BillTerm
}

// BillTerm is the Payment Term of a bill: the due date a bill starts from is the bill date plus
// NetDays, and Discount is what paying early takes off.
type BillTerm struct {
	NetDays int32
	// Discount is nil when the term has none.
	Discount *BillDiscount
}

// BillDiscount is Percent off when paid by Deadline, the bill date plus Days.
type BillDiscount struct {
	Percent  decimal.Decimal
	Days     int32
	Deadline time.Time
}

// APBillRef names another Tagihan Vendor or Uang Muka Vendor.
type APBillRef struct {
	ID        uuid.UUID
	Kind      BillKind
	DraftCode string
	Number    *string
	Status    finance.DocumentStatus
}

type APBillLine struct {
	LineNo      int32
	Description string
	Account     finance.AccountRef
	Quantity    decimal.NullDecimal
	UnitPrice   decimal.NullDecimal
	// Amount is Quantity × UnitPrice rounded half-up to the currency's minor unit. It is absent, with
	// DPPAmount, on an Incomplete line, whose PPNAmount and PPh23Amount are only what the User typed.
	Amount      decimal.NullDecimal
	TaxCode     *finance.TaxCodeRef
	DPPAmount   decimal.NullDecimal
	PPNAmount   decimal.NullDecimal
	PPh23Amount decimal.NullDecimal
	Incomplete  bool
	// PPNComputed and PPh23Computed are what the Tax Code gives the line, which PPNAmount and
	// PPh23Amount differ from once the User changed them (PPNOverridden, PPh23Overridden).
	PPNComputed     decimal.Decimal
	PPh23Computed   decimal.Decimal
	PPNOverridden   bool
	PPh23Overridden bool
	PPNCreditable   bool
	CostCenter      *core.CostCenterRef
}

type APBillDeduction struct {
	LineNo      int32
	Description string
	Account     finance.AccountRef
	Amount      decimal.NullDecimal
	CostCenter  *core.CostCenterRef
	Incomplete  bool
}

func (s billDocuments) Create(ctx context.Context, by uuid.UUID, draft APBillDraft) (APBill, error) {
	var id uuid.UUID
	err := pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		q := s.q.WithTx(tx)
		currency, err := s.finance.DocumentCurrency(ctx, tx)
		if err != nil {
			return err
		}
		priced, err := s.priceAPBill(ctx, tx, &draft, currency.Currency, store.LockAPBillRow{})
		if err != nil {
			return err
		}
		n, err := s.doc.nextDraftNumber(ctx, q)
		if err != nil {
			return err
		}
		id, err = q.InsertAPBill(ctx, store.InsertAPBillParams{
			Kind:             string(s.doc.source),
			DraftCode:        finance.DraftCode(n),
			VendorID:         draft.VendorID,
			VendorBillNumber: draft.VendorBillNumber,
			BillDate:         draft.BillDate,
			PostingDate:      draft.PostingDate,
			DueDate:          draft.DueDate,
			Notes:            core.OptionalText(draft.Notes),
			CurrencyCode:     currency.Code,
			ExchangeRate:     currency.ExchangeRate,
			Subtotal:         priced.totals.Subtotal,
			TotalDpp:         priced.totals.TotalDPP,
			TotalPpn:         priced.totals.TotalPPN,
			Total:            priced.totals.Total,
			TotalPph23:       priced.totals.EstimatedPPh23,
			TotalDeductions:  priced.totalDeductions,
			TotalDeposit:     priced.deposits.total,
			TaxInvoiceNumber: core.OptionalText(draft.TaxInvoice.Number),
			TaxInvoiceDate:   optionalDate(draft.TaxInvoice.Date),
			Now:              s.now(),

			TaxInvoiceFirstDate: optionalDate(draft.TaxInvoice.FirstDate),

			TotalDepositPpn:   priced.deposits.ppn,
			TotalDepositPph23: priced.deposits.pph23,
			By:                by,
		})
		if db.IsUniqueViolation(err, taxInvoiceNumberKey) {
			return core.InvalidField("tax_invoice_number", taxInvoiceTaken)
		}
		if err != nil {
			return fmt.Errorf("insert %s: %w", s.doc.source, err)
		}
		return insertAPBillRows(ctx, q, id, priced)
	})
	if err != nil {
		return APBill{}, fmt.Errorf("create %s: %w", s.doc.source, err)
	}
	return s.Get(ctx, id)
}

func (s billDocuments) Update(ctx context.Context, by uuid.UUID, id uuid.UUID, draft APBillDraft, version int) (APBill, error) {
	// The draft is priced once the bill is locked at its current version, so a stale edit is a
	// version conflict before anything it holds is.
	err := s.finance.UpdateDraft(ctx, by, s.doc.ref(id, version), func(ctx context.Context, tx pgx.Tx, w finance.DocumentWrite) (int64, error) {
		q := s.q.WithTx(tx)
		currency, err := s.finance.DocumentCurrency(ctx, tx)
		if err != nil {
			return 0, err
		}
		// Already locked at its version by the lifecycle; this reads what it holds.
		saved, err := q.LockAPBill(ctx, store.LockAPBillParams{ID: id, Kind: string(s.doc.source)})
		if err != nil {
			return 0, fmt.Errorf("read ap bill: %w", err)
		}
		priced, err := s.priceAPBill(ctx, tx, &draft, currency.Currency, saved)
		if err != nil {
			return 0, err
		}
		rows, err := q.UpdateAPBill(ctx, store.UpdateAPBillParams{
			ID:               id,
			Kind:             string(s.doc.source),
			Version:          w.Version,
			VendorID:         draft.VendorID,
			VendorBillNumber: draft.VendorBillNumber,
			BillDate:         draft.BillDate,
			PostingDate:      draft.PostingDate,
			DueDate:          draft.DueDate,
			Notes:            core.OptionalText(draft.Notes),
			Subtotal:         priced.totals.Subtotal,
			TotalDpp:         priced.totals.TotalDPP,
			TotalPpn:         priced.totals.TotalPPN,
			Total:            priced.totals.Total,
			TotalPph23:       priced.totals.EstimatedPPh23,
			TotalDeductions:  priced.totalDeductions,
			TotalDeposit:     priced.deposits.total,
			TaxInvoiceNumber: core.OptionalText(draft.TaxInvoice.Number),
			TaxInvoiceDate:   optionalDate(draft.TaxInvoice.Date),
			Now:              w.At,

			TaxInvoiceFirstDate: optionalDate(draft.TaxInvoice.FirstDate),

			TotalDepositPpn:   priced.deposits.ppn,
			TotalDepositPph23: priced.deposits.pph23,
			By:                w.By,
		})
		if db.IsUniqueViolation(err, taxInvoiceNumberKey) {
			return 0, core.InvalidField("tax_invoice_number", taxInvoiceTaken)
		}
		if err != nil || rows != 1 {
			// The lifecycle reads any row count but one as a version conflict.
			return rows, err
		}
		if err := q.DeleteAPBillLines(ctx, id); err != nil {
			return 0, fmt.Errorf("delete ap bill lines: %w", err)
		}
		if err := q.DeleteAPBillDeductions(ctx, id); err != nil {
			return 0, fmt.Errorf("delete ap bill deductions: %w", err)
		}
		if err := q.DeleteAPBillDeposits(ctx, id); err != nil {
			return 0, fmt.Errorf("delete ap bill deposits: %w", err)
		}
		return rows, insertAPBillRows(ctx, q, id, priced)
	})
	if err != nil {
		return APBill{}, err
	}
	return s.Get(ctx, id)
}

func insertAPBillRows(ctx context.Context, q *store.Queries, id uuid.UUID, bill pricedAPBill) error {
	for _, l := range bill.lines {
		l.ApBillID = id
		if err := q.InsertAPBillLine(ctx, l); err != nil {
			return fmt.Errorf("insert ap bill line %d: %w", l.LineNo, err)
		}
	}
	for _, d := range bill.deductions {
		d.ApBillID = id
		if err := q.InsertAPBillDeduction(ctx, d); err != nil {
			return fmt.Errorf("insert ap bill deduction %d: %w", d.LineNo, err)
		}
	}
	for _, d := range bill.deposits.rows {
		d.ApBillID = id
		if err := q.InsertAPBillDeposit(ctx, d); err != nil {
			return fmt.Errorf("insert ap bill deposit %d: %w", d.LineNo, err)
		}
	}
	return nil
}

// pricedAPBill is a draft as it is stored: its lines and deductions, and the totals its header
// carries. totals.EstimatedPPh23 is what the bill withholds from its Vendor.
type pricedAPBill struct {
	lines           []store.InsertAPBillLineParams
	totals          finance.DocumentTotals
	deductions      []store.InsertAPBillDeductionParams
	totalDeductions decimal.Decimal
	deposits        pricedDeposits
}

// priceAPBill trims draft, rejects what no draft may hold with every problem at once, and works
// out each line as it is stored: its amount, DPP, PPN and the PPh 23 withheld from the Vendor, twice
// the rate from one without NPWP, or the PPN and PPh 23 the User made of them. Whether the Accounts, Tax Codes and Cost Centers are still fit
// for the bill waits for submit.
func (s billDocuments) priceAPBill(
	ctx context.Context, tx pgx.Tx, draft *APBillDraft, currency finance.Currency, saved store.LockAPBillRow,
) (pricedAPBill, error) {
	if s.doc.deposit {
		if len(draft.Lines) != 1 {
			return pricedAPBill{}, fmt.Errorf("a %s is one value, not %d lines", s.doc.source, len(draft.Lines))
		}
		// One value: its Account is the mapping's, and it has nothing to take off.
		draft.Lines = []APBillLineInput{draft.Lines[0]}
		draft.Lines[0].Quantity, draft.Lines[0].AccountID, draft.Lines[0].CostCenterID = decimal.NewNullDecimal(decimal.NewFromInt(1)), uuid.Nil, nil
		draft.Deductions, draft.Deposits = nil, nil
	}
	var fields []core.FieldError
	draft.VendorBillNumber, draft.Notes = strings.TrimSpace(draft.VendorBillNumber), strings.TrimSpace(draft.Notes)
	fields = core.AppendTooLong(fields, "vendor_bill_number", draft.VendorBillNumber, core.MaxShortText)
	fields = core.AppendTooLong(fields, "notes", draft.Notes, core.MaxLongText)
	counts := map[string]int{"lines": len(draft.Lines), "deductions": len(draft.Deductions), "deposits": len(draft.Deposits)}
	for field, count := range counts {
		if count > core.MaxDocumentLines {
			fields = append(fields, core.FieldError{Field: field, Message: fmt.Sprintf("paling banyak %d baris", core.MaxDocumentLines)})
		}
	}
	if slices.Max(slices.Collect(maps.Values(counts))) > core.MaxDocumentLines {
		return pricedAPBill{}, &core.ValidationError{Fields: fields}
	}
	fields = append(fields, billDateViolations(*draft)...)

	// hasNPWP and isPKP stay true for a Vendor not found, so one mistake is not told twice.
	hasNPWP, isPKP := true, true
	switch vendor, err := s.q.WithTx(tx).LockVendorToBill(ctx, draft.VendorID); {
	case errors.Is(err, pgx.ErrNoRows):
		fields = append(fields, core.FieldError{Field: "vendor_id", Message: "harus Vendor yang terdaftar"})
	case err != nil:
		return pricedAPBill{}, fmt.Errorf("lock vendor: %w", err)
	default:
		hasNPWP, isPKP = vendor.Npwp != nil, vendor.IsPkp
		if !vendor.IsActive {
			fields = append(fields, core.FieldError{Field: "vendor_id", Message: "harus Vendor yang aktif"})
		}
	}

	refs, err := s.lockBillRefs(ctx, tx, *draft)
	if err != nil {
		return pricedAPBill{}, err
	}
	pricing := make([]finance.DraftPricingLine, 0, len(draft.Lines))
	for i := range draft.Lines {
		l := &draft.Lines[i]
		l.Description = strings.TrimSpace(l.Description)
		values := lineValues{description: l.Description, quantity: l.Quantity, unitPrice: l.UnitPrice}
		if l.AccountID != uuid.Nil {
			values.accountID = &l.AccountID
		}
		line := finance.DraftPricingLine{Quantity: l.Quantity, UnitPrice: l.UnitPrice, Incomplete: len(s.doc.missing(values)) > 0}
		if l.TaxCodeID != nil {
			if ref, found := refs.taxCodes[*l.TaxCodeID]; found {
				rule := ref.ForPayee(hasNPWP)
				line.Tax = &rule
			}
		}
		pricing = append(pricing, line)
	}
	priced := finance.PriceDraftLines(pricing, currency)
	out := pricedAPBill{lines: make([]store.InsertAPBillLineParams, 0, len(draft.Lines))}
	for i, l := range draft.Lines {
		if s.doc.isBlank(l) {
			continue
		}
		at := func(field string) string { return s.doc.lineField(i, field) }
		fields = core.AppendTooLong(fields, at("description"), l.Description, core.MaxLongText)
		var accountID *uuid.UUID
		if !s.doc.deposit && l.AccountID != uuid.Nil {
			accountID = &l.AccountID
			if _, found := refs.accounts[l.AccountID]; !found {
				fields = append(fields, core.FieldError{Field: at("account_id"), Message: "harus Akun yang terdaftar"})
			}
		}
		fields = append(fields, s.doc.pricingViolations(i, priced.LineViolations(i))...)
		if l.TaxCodeID != nil {
			switch {
			case pricing[i].Tax == nil:
				fields = append(fields, core.FieldError{Field: at("tax_code_id"), Message: "harus Kode Pajak yang terdaftar"})
			case !isPKP && pricing[i].Tax.PPNRate.IsPositive():
				fields = append(fields, core.FieldError{Field: at("tax_code_id"), Message: notPKPMessage})
			}
		}
		if l.CostCenterID != nil {
			if _, found := refs.costCenters[*l.CostCenterID]; !found {
				fields = append(fields, core.FieldError{Field: at("cost_center_id"), Message: "harus Pusat Biaya yang terdaftar"})
			}
		}
		params := store.InsertAPBillLineParams{
			LineNo:       int32(len(out.lines) + 1), //nolint:gosec // a draft holds far fewer lines than int32.
			Description:  core.OptionalText(l.Description),
			AccountID:    accountID,
			Quantity:     l.Quantity,
			UnitPrice:    l.UnitPrice,
			TaxCodeID:    l.TaxCodeID,
			CostCenterID: l.CostCenterID,
		}
		tax := pricing[i].Tax
		bearsPPN, bearsPPh23 := tax != nil && tax.PPNRate.IsPositive(), tax != nil && tax.PPh23Rate.IsPositive()
		// A line without PPN has none to credit or not; an incomplete one without a Tax Code keeps the
		// choice, since its code may still come.
		params.PpnCreditable = !l.PPNNotCreditable || !bearsPPN && (tax != nil || !pricing[i].Incomplete)
		// What is said about a tax of a Tax Code not found would repeat what is said of the code.
		refuseTax := func(field, message string) {
			if message != "" && (l.TaxCodeID == nil || tax != nil) {
				fields = append(fields, core.FieldError{Field: at(field), Message: message})
			}
		}
		if pricing[i].Incomplete {
			// Its amounts wait; only what the User typed of the taxes is kept.
			var message string
			params.PpnAmount, message = keptTax(l.PPNAmount, bearsPPN, "PPN", currency)
			refuseTax("ppn_amount", message)
			params.Pph23Amount, message = keptTax(l.PPh23Amount, bearsPPh23, "PPh 23", currency)
			refuseTax("pph23_amount", message)
			params.PpnOverridden, params.Pph23Overridden = params.PpnAmount.Valid, params.Pph23Amount.Valid
		} else {
			line := priced.Lines[i]
			// What the Tax Code gives, unless the User made something else of it.
			ppn, ppnOverridden, message := overriddenTax(l.PPNAmount, line.PPN, bearsPPN, "PPN", currency)
			refuseTax("ppn_amount", message)
			pph23, pph23Overridden, message := overriddenTax(l.PPh23Amount, line.PPh23, bearsPPh23, "PPh 23", currency)
			if message == "" && pph23Overridden && pph23.GreaterThan(line.Amount) {
				message = "tidak boleh melebihi Jumlah baris"
				if s.doc.deposit {
					message = "tidak boleh melebihi Nominal"
				}
			}
			refuseTax("pph23_amount", message)
			priced.Lines[i].PPN, priced.Lines[i].PPh23 = ppn, pph23
			params.Amount = decimal.NewNullDecimal(line.Amount)
			params.DppAmount = decimal.NewNullDecimal(line.DPP)
			params.PpnAmount = decimal.NewNullDecimal(ppn)
			params.Pph23Amount = decimal.NewNullDecimal(pph23)
			params.PpnOverridden, params.Pph23Overridden = ppnOverridden, pph23Overridden
		}
		out.lines = append(out.lines, params)
	}
	out.totals = finance.TotalsOf(priced.Lines)
	var violations []core.FieldError
	out.deductions, out.totalDeductions, violations = priceDeductions(draft.Deductions, refs, currency)
	fields = append(fields, violations...)
	out.deposits, violations, err = priceDeposits(ctx, s.q.WithTx(tx), draft.VendorID, draft.Deposits, currency)
	if err != nil {
		return pricedAPBill{}, err
	}
	fields = append(fields, violations...)
	fields = append(fields, draftTaxInvoiceViolations(draft, saved.TaxInvoiceNumber, saved.TaxInvoiceFirstDate)...)
	if len(fields) > 0 {
		return pricedAPBill{}, &core.ValidationError{Fields: fields}
	}
	return out, nil
}

// overriddenTax is what a line holds of one of its taxes: typed when the User made it differ from
// computed, computed otherwise. message says why typed cannot be that; bears is whether the line's
// Tax Code gives the tax at all.
func overriddenTax(
	typed *decimal.Decimal, computed decimal.Decimal, bears bool, name string, currency finance.Currency,
) (amount decimal.Decimal, overridden bool, message string) {
	if typed == nil || typed.Equal(computed) {
		return computed, false, ""
	}
	if message := typedTaxRefusal(*typed, bears, name, currency); message != "" {
		return computed, false, message
	}
	return *typed, true, ""
}

// keptTax is what an incomplete line holds of one of its taxes: what the User typed, if anything.
func keptTax(typed *decimal.Decimal, bears bool, name string, currency finance.Currency) (decimal.NullDecimal, string) {
	if typed == nil || !bears && typed.IsZero() {
		return decimal.NullDecimal{}, ""
	}
	if message := typedTaxRefusal(*typed, bears, name, currency); message != "" {
		return decimal.NullDecimal{}, message
	}
	return decimal.NewNullDecimal(*typed), ""
}

// typedTaxRefusal says why a line cannot hold typed as one of its taxes, or "".
func typedTaxRefusal(typed decimal.Decimal, bears bool, name string, currency finance.Currency) string {
	decimals := currency.TaxDecimals()
	switch {
	case !bears:
		return "Kode Pajak baris ini tidak mengenakan " + name
	case typed.IsNegative():
		return "tidak boleh negatif"
	case !typed.Equal(typed.Truncate(decimals)):
		if decimals == 0 {
			return "harus rupiah penuh"
		}
		return fmt.Sprintf("paling banyak %d desimal", decimals)
	case core.IsAmountTooLarge(typed):
		return "terlalu besar"
	}
	return ""
}

func deductionField(i int, field string) string {
	return fmt.Sprintf("deductions.%d.%s", i, field)
}

// priceDeductions trims the Bill Deductions of a draft and answers them as stored, with their sum
// and every field no draft may hold.
func priceDeductions(
	deductions []APBillDeductionInput, refs billRefs, currency finance.Currency,
) (stored []store.InsertAPBillDeductionParams, total decimal.Decimal, fields []core.FieldError) {
	minorUnit := int32(currency.MinorUnit) //nolint:gosec // ISO 4217 minor units are 0 to 4.
	stored = make([]store.InsertAPBillDeductionParams, 0, len(deductions))
	for i, d := range deductions {
		d.Description = strings.TrimSpace(d.Description)
		if isBlankDeduction(d) {
			continue
		}
		refuse := func(field, message string) {
			fields = append(fields, core.FieldError{Field: deductionField(i, field), Message: message})
		}
		fields = core.AppendTooLong(fields, deductionField(i, "description"), d.Description, core.MaxLongText)
		var accountID *uuid.UUID
		if d.AccountID != uuid.Nil {
			accountID = &d.AccountID
			if _, found := refs.accounts[d.AccountID]; !found {
				refuse("account_id", "harus Akun yang terdaftar")
			}
		}
		if amount := d.Amount.Decimal; d.Amount.Valid {
			switch {
			case !amount.IsPositive():
				refuse("amount", "harus lebih dari 0")
			case !amount.Equal(amount.Truncate(minorUnit)):
				refuse("amount", fmt.Sprintf("paling banyak %d desimal", minorUnit))
			case core.IsAmountTooLarge(amount):
				refuse("amount", "terlalu besar")
			}
		}
		if d.CostCenterID != nil {
			if _, found := refs.costCenters[*d.CostCenterID]; !found {
				refuse("cost_center_id", "harus Pusat Biaya yang terdaftar")
			}
		}
		if len(missingDeduction(d.Description, accountID, d.Amount)) == 0 {
			total = total.Add(d.Amount.Decimal)
		}
		stored = append(stored, store.InsertAPBillDeductionParams{
			LineNo:       int32(len(stored) + 1), //nolint:gosec // a draft holds far fewer lines than int32.
			Description:  core.OptionalText(d.Description),
			AccountID:    accountID,
			Amount:       d.Amount,
			CostCenterID: d.CostCenterID,
		})
	}
	return stored, total, fields
}

// notPKPMessage refuses a Tax Code with PPN on a line of a Vendor who is not PKP.
const notPKPMessage = "Vendor bukan PKP tidak memungut PPN; pilih Kode Pajak tanpa PPN"

func billDateViolations(draft APBillDraft) []core.FieldError {
	var fields []core.FieldError
	if draft.BillDate.IsZero() {
		fields = append(fields, core.FieldError{Field: "bill_date", Message: "wajib diisi"})
	}
	for _, d := range []struct {
		field string
		date  time.Time
	}{{"posting_date", draft.PostingDate}, {"due_date", draft.DueDate}} {
		switch {
		case d.date.IsZero():
			fields = append(fields, core.FieldError{Field: d.field, Message: "wajib diisi"})
		case !draft.BillDate.IsZero() && d.date.Before(draft.BillDate):
			fields = append(fields, core.FieldError{Field: d.field, Message: "tidak boleh lebih awal dari tanggal tagihan"})
		}
	}
	return fields
}

// billRefs is what the lines and deductions of a draft name, as they exist now, locked until tx
// ends. Ids of nothing are absent.
type billRefs struct {
	accounts    map[uuid.UUID]finance.PostingAccountRef
	taxCodes    map[uuid.UUID]finance.TaxCodeRef
	costCenters map[uuid.UUID]core.CostCenterRef
}

func (s *service) lockBillRefs(ctx context.Context, tx pgx.Tx, draft APBillDraft) (billRefs, error) {
	var accountIDs, taxCodeIDs, costCenterIDs []uuid.UUID
	for _, d := range draft.Deductions {
		if d.AccountID != uuid.Nil {
			accountIDs = append(accountIDs, d.AccountID)
		}
		if d.CostCenterID != nil {
			costCenterIDs = append(costCenterIDs, *d.CostCenterID)
		}
	}
	for _, l := range draft.Lines {
		if l.AccountID != uuid.Nil {
			accountIDs = append(accountIDs, l.AccountID)
		}
		if l.TaxCodeID != nil {
			taxCodeIDs = append(taxCodeIDs, *l.TaxCodeID)
		}
		if l.CostCenterID != nil {
			costCenterIDs = append(costCenterIDs, *l.CostCenterID)
		}
	}
	var (
		refs billRefs
		err  error
	)
	if refs.accounts, err = s.finance.LockPostingAccountRefs(ctx, tx, accountIDs); err != nil {
		return refs, fmt.Errorf("resolve accounts: %w", err)
	}
	if refs.taxCodes, err = s.finance.LockTaxCodeRefs(ctx, tx, taxCodeIDs); err != nil {
		return refs, fmt.Errorf("resolve tax codes: %w", err)
	}
	if refs.costCenters, err = s.core.LockCostCenterRefs(ctx, tx, costCenterIDs); err != nil {
		return refs, fmt.Errorf("resolve cost centers: %w", err)
	}
	return refs, nil
}

func (s billDocuments) Get(ctx context.Context, id uuid.UUID) (APBill, error) {
	var (
		row        store.GetAPBillRow
		rows       []store.ListAPBillLinesRow
		deducted   []store.ListAPBillDeductionsRow
		duplicates []store.ListAPBillsOfVendorNumberRow
		settlement *Settlement
		deposits   []store.ListAPBillDepositsRow
		balance    *DepositBalance
		required   bool
	)
	trail, err := finance.ReadWithTrail(ctx, s.pool, s.finance, s.doc.label, func(tx pgx.Tx) (finance.DocumentTrailRecord, error) {
		var none finance.DocumentTrailRecord
		q := s.q.WithTx(tx)
		var err error
		if required, err = s.finance.ApprovalRequiredIn(ctx, tx, s.doc.source); err != nil {
			return finance.DocumentTrailRecord{}, err
		}
		row, err = q.GetAPBill(ctx, store.GetAPBillParams{ID: id, Kind: string(s.doc.source)})
		if errors.Is(err, pgx.ErrNoRows) {
			return none, s.doc.notFound
		}
		if err != nil {
			return none, fmt.Errorf("read ap bill: %w", err)
		}
		if rows, err = billLines(ctx, q, id); err != nil {
			return none, err
		}
		if deducted, err = billDeductions(ctx, q, id); err != nil {
			return none, err
		}
		if row.Status == string(finance.DocumentDraft) && row.VendorBillNumber != "" {
			duplicates, err = q.ListAPBillsOfVendorNumber(ctx, store.ListAPBillsOfVendorNumberParams{
				VendorID: row.VendorID, VendorBillNumber: row.VendorBillNumber, ExcludedID: id,
			})
			if err != nil {
				return none, fmt.Errorf("read the bills with the same number: %w", err)
			}
		}
		if deposits, err = q.ListAPBillDeposits(ctx, id); err != nil {
			return none, fmt.Errorf("read the deposits of ap bill: %w", err)
		}
		if row.Status == string(finance.DocumentPosted) {
			reductions, err := billReductions(ctx, q, uuid.Nil, id)
			if err != nil {
				return none, fmt.Errorf("ap bill: %w", err)
			}
			settled := settlementOf(netPayable(row, row.TotalPph23), reductions[id])
			pending, err := pendingPayments(ctx, q, uuid.Nil, []uuid.UUID{id})
			if err != nil {
				return none, fmt.Errorf("ap bill: %w", err)
			}
			settled.PendingPayments = pending[id]
			settlement = &settled
			if s.doc.deposit {
				left, err := depositBalanceOf(ctx, q, id, row.Subtotal)
				if err != nil {
					return none, err
				}
				balance = &left
			}
		}
		return apBillTrailRecord(row), nil
	})
	if err != nil {
		return APBill{}, err
	}
	billed, err := s.billedVendorOf(ctx, row)
	if err != nil {
		return APBill{}, err
	}
	lines, err := s.toAPBillLines(ctx, rows)
	if err != nil {
		return APBill{}, err
	}
	deductions, err := s.toAPBillDeductions(ctx, deducted)
	if err != nil {
		return APBill{}, err
	}
	currency, err := finance.CurrencyOf(row.CurrencyCode)
	if err != nil {
		return APBill{}, err
	}
	taxInvoice, err := finance.TaxInvoiceOf(ctx, s.core, row.TaxInvoiceNumber, row.TaxInvoiceDate, row.TaxInvoiceFirstDate, row.TaxInvoiceRecordedAt, row.TaxInvoiceRecordedByUserID)
	if err != nil {
		return APBill{}, err
	}
	workOutTaxes(lines, billed.NPWP != nil, currency)
	withheld := row.TotalPph23
	// A DRAFT withholds what the Vendor's NPWP says now, not what it said when the draft was saved.
	if row.Status == string(finance.DocumentDraft) {
		withheld = decimal.Zero
		for i := range lines {
			if lines[i].Incomplete {
				continue
			}
			if !lines[i].PPh23Overridden {
				lines[i].PPh23Amount = decimal.NewNullDecimal(lines[i].PPh23Computed)
			}
			withheld = withheld.Add(lines[i].PPh23Amount.Decimal)
		}
	}
	bill := APBill{
		ID:               row.ID,
		DraftCode:        row.DraftCode,
		Number:           row.Number,
		Status:           finance.DocumentStatus(row.Status),
		ApprovalState:    finance.ApprovalStateOf(required, finance.DocumentStatus(row.Status), row.ApprovedAt != nil),
		Vendor:           VendorRef{ID: row.VendorID, Code: row.VendorCode, Name: billed.Name},
		VendorBillNumber: row.VendorBillNumber,
		BillDate:         row.BillDate,
		PostingDate:      row.PostingDate,
		DueDate:          row.DueDate,
		Notes:            db.TextOf(row.Notes),
		Currency:         currency,
		ExchangeRate:     row.ExchangeRate,
		TaxInvoice:       taxInvoice,
		Lines:            lines,
		Subtotal:         row.Subtotal,
		TotalDPP:         row.TotalDpp,
		TotalPPN:         row.TotalPpn,
		Total:            row.Total,
		TotalPPh23:       withheld,
		Deductions:       deductions,
		TotalDeductions:  row.TotalDeductions,
		Deposits:         toAPBillDeposits(deposits),
		TotalDeposit:     row.TotalDeposit,
		NetPayable:       netPayable(row, withheld),
		Balance:          balance,
		BilledVendor:     billed,

		TotalDepositPPN:   row.TotalDepositPpn,
		TotalDepositPPh23: row.TotalDepositPph23,
		Settlement:        settlement,
		Provisional:       isProvisionalBill(finance.DocumentStatus(row.Status), row.VendorBillNumber, lines, deductions),
		Version:           row.Version,
		Trail:             trail,
	}
	for _, d := range duplicates {
		bill.Duplicates = append(bill.Duplicates, APBillRef{ID: d.ID, Kind: BillKind(d.Kind), DraftCode: d.DraftCode, Number: d.Number, Status: finance.DocumentStatus(d.Status)})
	}
	return bill, nil
}

// netPayable is the Utang ke Vendor of the bill row as it withholds withheld: the generated column
// net_payable, for the PPh 23 a DRAFT works out from the Vendor as it is now.
func netPayable(row store.GetAPBillRow, withheld decimal.Decimal) decimal.Decimal {
	return row.Total.Sub(withheld).Sub(row.TotalDeductions).Sub(row.TotalDeposit).Sub(row.TotalDepositPpn).Add(row.TotalDepositPph23)
}

func toAPBillDeposits(rows []store.ListAPBillDepositsRow) []APBillDeposit {
	deposits := make([]APBillDeposit, 0, len(rows))
	for _, r := range rows {
		deposits = append(deposits, APBillDeposit{
			LineNo: r.LineNo, VendorDepositID: r.VendorDepositID, Number: r.Number, VendorBillNumber: r.VendorBillNumber,
			Amount: r.Amount, PPNAmount: r.PpnAmount, PPh23Amount: r.Pph23Amount,
		})
	}
	return deposits
}

func billLines(ctx context.Context, q *store.Queries, id uuid.UUID) ([]store.ListAPBillLinesRow, error) {
	rows, err := q.ListAPBillLines(ctx, id)
	if err != nil {
		return nil, fmt.Errorf("read ap bill lines: %w", err)
	}
	return rows, nil
}

// workOutTaxes sets on each line what its Tax Code gives it, for a Vendor with or without NPWP.
func workOutTaxes(lines []APBillLine, hasNPWP bool, currency finance.Currency) {
	pricing := make([]finance.DraftPricingLine, 0, len(lines))
	for _, l := range lines {
		line := finance.DraftPricingLine{Quantity: l.Quantity, UnitPrice: l.UnitPrice, Incomplete: l.Incomplete}
		if l.TaxCode != nil {
			rule := l.TaxCode.ForPayee(hasNPWP)
			line.Tax = &rule
		}
		pricing = append(pricing, line)
	}
	for i, priced := range finance.PriceDraftLines(pricing, currency).Lines {
		lines[i].PPNComputed, lines[i].PPh23Computed = priced.PPN, priced.PPh23
	}
}

func billDeductions(ctx context.Context, q *store.Queries, id uuid.UUID) ([]store.ListAPBillDeductionsRow, error) {
	rows, err := q.ListAPBillDeductions(ctx, id)
	if err != nil {
		return nil, fmt.Errorf("read ap bill deductions: %w", err)
	}
	return rows, nil
}

func (s *service) toAPBillDeductions(ctx context.Context, rows []store.ListAPBillDeductionsRow) ([]APBillDeduction, error) {
	var accountIDs, costCenterIDs []uuid.UUID
	for _, row := range rows {
		if row.AccountID != nil {
			accountIDs = append(accountIDs, *row.AccountID)
		}
		if row.CostCenterID != nil {
			costCenterIDs = append(costCenterIDs, *row.CostCenterID)
		}
	}
	accounts, err := s.finance.PostingAccountRefs(ctx, accountIDs)
	if err != nil {
		return nil, fmt.Errorf("resolve accounts: %w", err)
	}
	costCenters, err := s.core.CostCenterRefs(ctx, costCenterIDs)
	if err != nil {
		return nil, fmt.Errorf("resolve cost centers: %w", err)
	}
	deductions := make([]APBillDeduction, 0, len(rows))
	for _, row := range rows {
		d := APBillDeduction{
			LineNo: row.LineNo, Description: db.TextOf(row.Description), Amount: row.Amount,
			Incomplete: len(missingDeduction(db.TextOf(row.Description), row.AccountID, row.Amount)) > 0,
		}
		if row.AccountID != nil {
			d.Account = accounts[*row.AccountID].AccountRef
		}
		if row.CostCenterID != nil {
			ref := costCenters[*row.CostCenterID]
			d.CostCenter = &ref
		}
		deductions = append(deductions, d)
	}
	return deductions, nil
}

// billedVendorOf is the Vendor the bill is worked out from: as frozen on it, or as it is now while
// it is a DRAFT.
func (s *service) billedVendorOf(ctx context.Context, row store.GetAPBillRow) (BilledVendor, error) {
	if row.Status != string(finance.DocumentDraft) {
		return frozenVendorOf(row), nil
	}
	terms, err := finance.HeldPaymentTerms(ctx, s.finance, []uuid.UUID{row.CurrentTermID})
	if err != nil {
		return BilledVendor{}, err
	}
	return BilledVendor{
		Name: row.CurrentVendorName, Type: VendorType(row.CurrentVendorType), NPWP: row.CurrentVendorNpwp,
		NITKU: row.CurrentVendorNitku, IsPKP: row.CurrentVendorIsPkp, Term: billTermOf(terms[row.CurrentTermID], row.BillDate),
	}, nil
}

func frozenVendorOf(row store.GetAPBillRow) BilledVendor {
	vendor := BilledVendor{
		NPWP: row.VendorNpwp, NITKU: row.VendorNitku,
		Term: BillTerm{NetDays: row.TermNetDays.Int32},
	}
	if row.VendorName != nil && row.VendorType != nil && row.VendorIsPkp != nil {
		vendor.Name, vendor.Type, vendor.IsPKP = *row.VendorName, VendorType(*row.VendorType), *row.VendorIsPkp
	}
	if row.TermDiscountPercent.Valid && row.TermDiscountDays.Valid {
		days := row.TermDiscountDays.Int32
		vendor.Term.Discount = &BillDiscount{
			Percent: row.TermDiscountPercent.Decimal, Days: days, Deadline: row.BillDate.AddDate(0, 0, int(days)),
		}
	}
	return vendor
}

func billTermOf(term finance.PaymentTermRef, billDate time.Time) BillTerm {
	out := BillTerm{NetDays: term.NetDays}
	if term.Discount != nil {
		out.Discount = &BillDiscount{
			Percent: term.Discount.Percent, Days: term.Discount.Days, Deadline: billDate.AddDate(0, 0, int(term.Discount.Days)),
		}
	}
	return out
}

// toAPBillLines resolves what each line names through core and finance, in one call each.
func (s *service) toAPBillLines(ctx context.Context, rows []store.ListAPBillLinesRow) ([]APBillLine, error) {
	var accountIDs, taxCodeIDs, costCenterIDs []uuid.UUID
	for _, row := range rows {
		if row.AccountID != nil {
			accountIDs = append(accountIDs, *row.AccountID)
		}
		if row.TaxCodeID != nil {
			taxCodeIDs = append(taxCodeIDs, *row.TaxCodeID)
		}
		if row.CostCenterID != nil {
			costCenterIDs = append(costCenterIDs, *row.CostCenterID)
		}
	}
	accounts, err := s.finance.PostingAccountRefs(ctx, accountIDs)
	if err != nil {
		return nil, fmt.Errorf("resolve accounts: %w", err)
	}
	taxCodes, err := s.finance.TaxCodeRefs(ctx, taxCodeIDs)
	if err != nil {
		return nil, fmt.Errorf("resolve tax codes: %w", err)
	}
	costCenters, err := s.core.CostCenterRefs(ctx, costCenterIDs)
	if err != nil {
		return nil, fmt.Errorf("resolve cost centers: %w", err)
	}
	lines := make([]APBillLine, 0, len(rows))
	for _, row := range rows {
		l := APBillLine{
			LineNo:      row.LineNo,
			Description: db.TextOf(row.Description),
			Incomplete:  !row.Amount.Valid,
			Quantity:    row.Quantity,
			UnitPrice:   row.UnitPrice,
			Amount:      row.Amount,
			DPPAmount:   row.DppAmount,
			PPNAmount:   row.PpnAmount,
			PPh23Amount: row.Pph23Amount,

			PPNOverridden:   row.PpnOverridden,
			PPh23Overridden: row.Pph23Overridden,
			PPNCreditable:   row.PpnCreditable,
		}
		if row.AccountID != nil {
			l.Account = accounts[*row.AccountID].AccountRef
		}
		if row.TaxCodeID != nil {
			ref := taxCodes[*row.TaxCodeID]
			l.TaxCode = &ref
		}
		if row.CostCenterID != nil {
			ref := costCenters[*row.CostCenterID]
			l.CostCenter = &ref
		}
		lines = append(lines, l)
	}
	return lines, nil
}

func apBillTrailRecord(row store.GetAPBillRow) finance.DocumentTrailRecord {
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

// BillableVendor is a Vendor a bill form may choose, with what the form works a bill out from.
type BillableVendor struct {
	VendorRef
	Type  VendorType
	NPWP  *string
	NITKU *string
	// IsPKP false refuses a Tax Code with PPN on every line.
	IsPKP       bool
	PaymentTerm finance.PaymentTermRef
}

// APBillFormOptions is what an AP Bill form may choose: the Base Currency, the active Vendors, the
// Accounts a line may debit and a deduction may credit, and the active Tax Codes and Cost Centers,
// each ordered by code. A Uang Muka Vendor form chooses no Account and no Cost Center.
type APBillFormOptions struct {
	Currency          finance.Currency
	Vendors           []BillableVendor
	Accounts          []finance.AccountRef
	DeductionAccounts []finance.AccountRef
	TaxCodes          []finance.TaxCodeRef
	CostCenters       []core.CostCenterRef
}

func (s billDocuments) FormOptions(ctx context.Context) (APBillFormOptions, error) {
	// A short read-only tx of its own, so the currency is read the one way a saved bill reads it,
	// without holding a connection while the other options are read.
	var currency finance.Currency
	err := db.ReadSnapshot(ctx, s.pool, func(tx pgx.Tx) error {
		documentCurrency, err := s.finance.DocumentCurrency(ctx, tx)
		currency = documentCurrency.Currency
		return err
	})
	if err != nil {
		return APBillFormOptions{}, fmt.Errorf("bill currency: %w", err)
	}
	vendors, err := s.billableVendors(ctx)
	if err != nil {
		return APBillFormOptions{}, err
	}
	taxCodes, err := s.finance.ActiveTaxCodes(ctx)
	if err != nil {
		return APBillFormOptions{}, fmt.Errorf("list active tax codes: %w", err)
	}
	options := APBillFormOptions{Currency: currency, Vendors: vendors, TaxCodes: taxCodes}
	if s.doc.deposit {
		return options, nil
	}
	if options.Accounts, err = s.billAccounts(ctx, billLineAccountTypes); err != nil {
		return APBillFormOptions{}, err
	}
	if options.DeductionAccounts, err = s.billAccounts(ctx, deductionAccountTypes); err != nil {
		return APBillFormOptions{}, err
	}
	if options.CostCenters, err = s.core.ActiveCostCenters(ctx); err != nil {
		return APBillFormOptions{}, fmt.Errorf("list active cost centers: %w", err)
	}
	return options, nil
}

func (s *service) billableVendors(ctx context.Context) ([]BillableVendor, error) {
	rows, err := s.q.ListBillableVendors(ctx)
	if err != nil {
		return nil, fmt.Errorf("list active vendors: %w", err)
	}
	termIDs := make([]uuid.UUID, 0, len(rows))
	for _, row := range rows {
		termIDs = append(termIDs, row.PaymentTermID)
	}
	terms, err := finance.HeldPaymentTerms(ctx, s.finance, termIDs)
	if err != nil {
		return nil, err
	}
	vendors := make([]BillableVendor, 0, len(rows))
	for _, row := range rows {
		vendors = append(vendors, BillableVendor{
			VendorRef: VendorRef{ID: row.ID, Code: row.Code, Name: row.Name}, Type: VendorType(row.VendorType),
			NPWP: row.Npwp, NITKU: row.Nitku, IsPKP: row.IsPkp, PaymentTerm: terms[row.PaymentTermID],
		})
	}
	return vendors, nil
}

// billAccounts are the active Akun Detail of types that nothing else claims.
func (s *service) billAccounts(ctx context.Context, types []finance.AccountType) ([]finance.AccountRef, error) {
	var accounts []finance.AccountRef
	for _, accountType := range types {
		refs, err := s.finance.ActiveLeafAccounts(ctx, accountType)
		if err != nil {
			return nil, fmt.Errorf("list accounts a bill may post: %w", err)
		}
		accounts = append(accounts, refs...)
	}
	ids := make([]uuid.UUID, 0, len(accounts))
	for _, a := range accounts {
		ids = append(ids, a.ID)
	}
	holdings, err := s.finance.AccountHoldings(ctx, ids)
	if err != nil {
		return nil, fmt.Errorf("list what the accounts are set aside for: %w", err)
	}
	accounts = slices.DeleteFunc(accounts, func(a finance.AccountRef) bool { return refusedHolding(holdings[a.ID]) != "" })
	slices.SortFunc(accounts, func(a, b finance.AccountRef) int {
		return strings.Compare(strings.ToLower(a.Code), strings.ToLower(b.Code))
	})
	return accounts, nil
}

// billFilledMappings are the mappings, besides the control accounts, whose Accounts a bill fills by
// itself, so no line or deduction may name one.
var billFilledMappings = []finance.AccountMappingCode{
	finance.AccountMappingPPNIn, finance.AccountMappingPPh23Payable, finance.AccountMappingPurchaseDeposit,
}

// refusedHolding says why a bill may not post an Account set aside as holding says, or ""
// when it may.
func refusedHolding(holding finance.AccountHolding) string {
	if holding.CashAccountCode != "" {
		return "milik Rekening Kas/Bank " + holding.CashAccountCode + ", yang hanya diisi oleh dokumen kas"
	}
	for _, m := range holding.Mappings {
		if m.ControlAccount || slices.Contains(billFilledMappings, m.Code) {
			return "dipetakan ke " + m.Label + ", yang diisi otomatis oleh dokumennya"
		}
	}
	return ""
}

// APBillFilter keeps the AP Bills matching every field set; nil fields keep all. Date ranges are
// inclusive.
type APBillFilter struct {
	Own             finance.OwnFilter
	VendorID        *uuid.UUID
	Status          *finance.DocumentStatus
	PostingDateFrom *time.Time
	PostingDateTo   *time.Time
	DueDateFrom     *time.Time
	DueDateTo       *time.Time
	// TaxInvoiceRecorded keeps the bills whose Faktur Pajak is recorded (true) or still due from
	// the Vendor (false): POSTED with PPN and none recorded.
	TaxInvoiceRecorded *bool
	// SettlementStatus keeps the POSTED bills settled that far.
	SettlementStatus *finance.SettlementStatus
	// Search keeps those whose number, draft code, Vendor, No. tagihan Vendor or Faktur Pajak number
	// holds it, or whose Total it writes. While searching, the date ranges are not applied.
	Search string
	// Queue keeps the documents of one queue.
	Queue *finance.DocumentQueue
	// Sort is one of billSortKeys, descending with "-" before it; empty for latest posting date first.
	Sort string
}

var billSortKeys = []string{"code", "vendor", "date", "due_date", "total", "outstanding"}

// APBillSummary is one row of the AP Bill list.
type APBillSummary struct {
	// Returned marks a Draf sent back and not submitted since.
	Returned bool
	// Provisional marks a DRAFT that could not be submitted as it stands; its Total is not final.
	Provisional bool
	ID          uuid.UUID
	DraftCode   string
	Number      *string
	Status      finance.DocumentStatus
	// ApprovalState is empty unless the document is SUBMITTED and its kind needs an Approval.
	ApprovalState    finance.ApprovalState
	Vendor           VendorRef
	VendorBillNumber string
	BillDate         time.Time
	PostingDate      time.Time
	DueDate          time.Time
	Currency         finance.Currency
	Total            decimal.Decimal
	TaxInvoiceNumber *string
	// AwaitingTaxInvoice marks the rows the filter TaxInvoiceRecorded = false keeps.
	AwaitingTaxInvoice bool
	// Settlement is nil unless the bill is POSTED.
	Settlement *finance.SettlementStanding
	// DaysOverdue is nil unless the bill has a Sisa past its due date.
	DaysOverdue *int
}

// APBillPage is one page of AP Bills; Total counts every match of the filter, not just this page.
type APBillPage struct {
	Items   []APBillSummary
	Total   int64
	Summary finance.ListSummary
}

func (s billDocuments) List(ctx context.Context, filter APBillFilter, page core.Page) (APBillPage, error) {
	pattern, amount := finance.Search(filter.Search)
	if pattern != nil {
		filter.PostingDateFrom, filter.PostingDateTo, filter.DueDateFrom, filter.DueDateTo = nil, nil, nil, nil
	}
	if err := finance.CheckDocumentFilter(filter.Status,
		finance.DateRangeFilter{FromField: "posting_date_from", ToField: "posting_date_to", From: filter.PostingDateFrom, To: filter.PostingDateTo},
		finance.DateRangeFilter{FromField: "due_date_from", ToField: "due_date_to", From: filter.DueDateFrom, To: filter.DueDateTo},
	); err != nil {
		return APBillPage{}, err
	}
	if err := finance.CheckSettlementFilter(filter.SettlementStatus); err != nil {
		return APBillPage{}, err
	}
	if err := finance.CheckListOrder(filter.Queue, finance.DocumentQueues, filter.Sort, billSortKeys...); err != nil {
		return APBillPage{}, err
	}
	today := core.Today(s.now())
	params := store.SummarizeAPBillsParams{
		Kind:               string(s.doc.source),
		VendorID:           filter.VendorID,
		PostingDateFrom:    filter.PostingDateFrom,
		PostingDateTo:      filter.PostingDateTo,
		DueDateFrom:        filter.DueDateFrom,
		DueDateTo:          filter.DueDateTo,
		TaxInvoiceRecorded: filter.TaxInvoiceRecorded,
		SearchPattern:      pattern,
		SearchAmount:       amount,
		CreatedBy:          filter.Own.CreatedBy, OnlyReturned: filter.Own.Returned, Viewer: filter.Own.Viewer,
		Today: today,
	}
	if filter.Status != nil {
		status := string(*filter.Status)
		params.Status = &status
	}
	if filter.SettlementStatus != nil {
		settlementStatus := string(*filter.SettlementStatus)
		params.SettlementStatus = &settlementStatus
	}
	if filter.Queue != nil {
		params.Queue = string(*filter.Queue)
	}
	// One snapshot for both queries, so the counts and totals always describe the listed items.
	rows, summary, err := db.ReadPage(ctx, s.pool,
		func(tx pgx.Tx) ([]store.ListAPBillsRow, error) {
			var err error
			if params.ApprovalRequired, params.ForbidOwnPosting, err = s.finance.QueueRulesIn(ctx, tx, s.doc.source); err != nil {
				return nil, err
			}
			rows, err := s.q.WithTx(tx).ListAPBills(ctx, store.ListAPBillsParams{
				ApprovalRequired:   params.ApprovalRequired,
				Kind:               params.Kind,
				VendorID:           params.VendorID,
				Status:             params.Status,
				PostingDateFrom:    params.PostingDateFrom,
				PostingDateTo:      params.PostingDateTo,
				DueDateFrom:        params.DueDateFrom,
				DueDateTo:          params.DueDateTo,
				TaxInvoiceRecorded: params.TaxInvoiceRecorded,
				SettlementStatus:   params.SettlementStatus,
				SearchPattern:      params.SearchPattern,
				SearchAmount:       params.SearchAmount,
				CreatedBy:          params.CreatedBy, OnlyReturned: params.OnlyReturned, Viewer: params.Viewer, ForbidOwnPosting: params.ForbidOwnPosting,
				Queue:      params.Queue,
				Today:      params.Today,
				Sort:       filter.Sort,
				PageOffset: page.Offset(),
				PageSize:   int32(page.Size), //nolint:gosec // callers bound the page size far below int32.
			})
			if err != nil {
				return nil, fmt.Errorf("list ap bills: %w", err)
			}
			return rows, nil
		},
		func(tx pgx.Tx) (store.SummarizeAPBillsRow, error) {
			summary, err := s.q.WithTx(tx).SummarizeAPBills(ctx, params)
			if err != nil {
				return summary, fmt.Errorf("summarize ap bills: %w", err)
			}
			return summary, nil
		},
	)
	if err != nil {
		return APBillPage{}, fmt.Errorf("read ap bill page: %w", err)
	}
	items := make([]APBillSummary, 0, len(rows))
	for _, row := range rows {
		currency, err := finance.CurrencyOf(row.CurrencyCode)
		if err != nil {
			return APBillPage{}, err
		}
		items = append(items, APBillSummary{
			Returned:         row.Returned,
			Provisional:      row.Provisional,
			ID:               row.ID,
			DraftCode:        row.DraftCode,
			Number:           row.Number,
			Status:           finance.DocumentStatus(row.Status),
			ApprovalState:    finance.ApprovalStateOf(params.ApprovalRequired, finance.DocumentStatus(row.Status), row.Approved),
			Vendor:           VendorRef{ID: row.VendorID, Code: row.VendorCode, Name: row.VendorName},
			VendorBillNumber: row.VendorBillNumber,
			BillDate:         row.BillDate,
			PostingDate:      row.PostingDate,
			DueDate:          row.DueDate,
			Currency:         currency,
			Total:            row.Total,

			TaxInvoiceNumber:   row.TaxInvoiceNumber,
			AwaitingTaxInvoice: row.AwaitingTaxInvoice,
			Settlement:         finance.StandingOf(finance.DocumentStatus(row.Status), row.Outstanding, row.Settled),
			DaysOverdue:        finance.DaysOverdue(finance.DocumentStatus(row.Status), row.Outstanding, row.DueDate, today),
		})
	}
	totals := finance.ListSummary{
		ApprovalRequired: params.ApprovalRequired, AwaitingApproval: summary.AwaitingApprovalCount,
		All: summary.AllCount, Open: summary.OpenCount, Overdue: summary.OverdueCount,
		Submitted: summary.SubmittedCount, NoTaxInvoice: summary.NoTaxInvoiceCount,
		Posted: summary.PostedCount, Total: summary.PostedTotal, Outstanding: summary.PostedOutstanding,
	}
	return APBillPage{Items: items, Total: totals.Shown(filter.Queue), Summary: totals}, nil
}

func (s *service) AllVendors(ctx context.Context) ([]VendorRef, error) {
	rows, err := s.q.ListAllVendorRefs(ctx)
	if err != nil {
		return nil, fmt.Errorf("list vendors: %w", err)
	}
	refs := make([]VendorRef, 0, len(rows))
	for _, row := range rows {
		refs = append(refs, VendorRef(row))
	}
	return refs, nil
}
