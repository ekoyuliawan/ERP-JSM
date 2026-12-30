package procurement

import (
	"github.com/google/uuid"
	"github.com/shopspring/decimal"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/procurement/store"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/platform/db"
)

// A Draf may be saved before it is complete (ADR 0019): what a line or a Baris pengurang has not been
// given is stored as NULL, such a line has no amount, and neither is in the totals. The Vendor's
// invoice number may still be empty. Submit and Posting refuse all of it.

// lineValues is what a line needs to be complete, as typed or as stored.
type lineValues struct {
	accountID   *uuid.UUID
	description string
	quantity    decimal.NullDecimal
	unitPrice   decimal.NullDecimal
}

type missingField struct{ field, message string }

// missing names what keeps a line of the kind from being complete, as lineField names fields. A Uang
// Muka Vendor's one value is its Nominal, with no Account or quantity of its own.
func (d apDocument) missing(l lineValues) []missingField {
	var out []missingField
	if d.deposit {
		if l.description == "" {
			out = append(out, missingField{"description", "Keterangan wajib diisi"})
		}
		if !l.unitPrice.Valid {
			out = append(out, missingField{"unit_price", "Nominal wajib diisi"})
		}
		return out
	}
	if l.accountID == nil {
		out = append(out, missingField{"account_id", "Pilih Akun"})
	}
	if l.description == "" {
		out = append(out, missingField{"description", "Deskripsi wajib diisi"})
	}
	if !l.quantity.Valid {
		out = append(out, missingField{"quantity", "Kuantitas wajib diisi"})
	}
	if !l.unitPrice.Valid {
		out = append(out, missingField{"unit_price", "Harga satuan wajib diisi"})
	}
	return out
}

func missingDeduction(description string, accountID *uuid.UUID, amount decimal.NullDecimal) []missingField {
	var out []missingField
	if description == "" {
		out = append(out, missingField{"description", "Keterangan wajib diisi"})
	}
	if accountID == nil {
		out = append(out, missingField{"account_id", "Pilih Akun"})
	}
	if !amount.Valid {
		out = append(out, missingField{"amount", "Nominal wajib diisi"})
	}
	return out
}

// isBlank says whether nothing at all is filled in on l, which a save does not keep. A Uang Muka
// Vendor's quantity is always one, so it does not count.
func (d apDocument) isBlank(l APBillLineInput) bool {
	return l.AccountID == uuid.Nil && l.Description == "" && (d.deposit || !l.Quantity.Valid) && !l.UnitPrice.Valid &&
		l.TaxCodeID == nil && l.CostCenterID == nil && l.PPNAmount == nil && l.PPh23Amount == nil && !l.PPNNotCreditable
}

func isBlankDeduction(d APBillDeductionInput) bool {
	return d.Description == "" && d.AccountID == uuid.Nil && !d.Amount.Valid && d.CostCenterID == nil
}

// incompleteViolations names every field a stored document lacks, by the row's index among those
// stored.
func (d apDocument) incompleteViolations(
	header store.GetAPBillRow, lines []store.ListAPBillLinesRow, deductions []store.ListAPBillDeductionsRow,
) []finance.PostingViolation {
	var violations []finance.PostingViolation
	refuse := func(field, message string) {
		violations = append(violations, finance.PostingViolation{Field: field, Message: message})
	}
	if header.VendorBillNumber == "" {
		refuse("vendor_bill_number", "No. tagihan Vendor wajib diisi")
	}
	// A Uang Muka Vendor is its one value: with no line it lacks both of what that needs.
	if d.deposit && len(lines) == 0 {
		lines = []store.ListAPBillLinesRow{{}}
	}
	for i, l := range lines {
		if l.Amount.Valid {
			continue
		}
		values := lineValues{
			accountID: l.AccountID, description: db.TextOf(l.Description), quantity: l.Quantity, unitPrice: l.UnitPrice,
		}
		for _, m := range d.missing(values) {
			refuse(d.lineField(i, m.field), m.message)
		}
	}
	for i, row := range deductions {
		for _, m := range missingDeduction(db.TextOf(row.Description), row.AccountID, row.Amount) {
			refuse(deductionField(i, m.field), m.message)
		}
	}
	return violations
}

// isProvisionalBill says whether a DRAFT could not be submitted as it stands: it lacks the Vendor's
// number, has no line, or has an incomplete line or Baris pengurang. prc_bill_list works it out the
// same way for a list.
func isProvisionalBill(
	status finance.DocumentStatus, vendorBillNumber string, lines []APBillLine, deductions []APBillDeduction,
) bool {
	if status != finance.DocumentDraft {
		return false
	}
	if vendorBillNumber == "" || len(lines) == 0 {
		return true
	}
	for _, l := range lines {
		if l.Incomplete {
			return true
		}
	}
	for _, d := range deductions {
		if d.Incomplete {
			return true
		}
	}
	return false
}
