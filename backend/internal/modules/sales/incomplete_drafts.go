package sales

import (
	"github.com/google/uuid"
	"github.com/shopspring/decimal"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/sales/store"
)

// A Draf may be saved before it is complete (ADR 0019): what a line has not been given is stored as
// NULL, and such a line has no amount and is not in the totals. Submit and Posting refuse it.

// lineValues is what a line needs to be complete, as typed or as stored.
type lineValues struct {
	itemID      *uuid.UUID
	description string
	quantity    decimal.NullDecimal
	unitPrice   decimal.NullDecimal
}

// missing names what keeps a line of the kind from being complete, as the request of the kind names
// its fields. A Uang Muka Pelanggan's one value is its Nominal, with no Item or quantity.
func (d arDocument) missing(l lineValues) []missingField {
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
	if l.itemID == nil {
		out = append(out, missingField{"item_id", "Pilih Barang/Jasa"})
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

type missingField struct{ field, message string }

// isBlank says whether nothing at all is filled in on l, which a save does not keep.
func isBlank(l SalesInvoiceLineInput) bool {
	return l.ItemID == uuid.Nil && l.Description == "" && !l.Quantity.Valid && !l.UnitPrice.Valid &&
		l.TaxCodeID == nil && l.CostCenterID == nil
}

// incompleteViolations names every field the stored lines of a document lack, by the line's index
// among them.
func (d arDocument) incompleteViolations(lines []store.ListSalesInvoiceLinesRow) []finance.PostingViolation {
	var violations []finance.PostingViolation
	// A Uang Muka Pelanggan is its one value: with no line it lacks both of what that needs.
	if d.deposit && len(lines) == 0 {
		lines = []store.ListSalesInvoiceLinesRow{{}}
	}
	for i, l := range lines {
		if l.Amount.Valid {
			continue
		}
		for _, m := range d.missing(storedValues(l)) {
			violations = append(violations, finance.PostingViolation{Field: d.lineField(i, m.field), Message: m.message})
		}
	}
	return violations
}

func storedValues(l store.ListSalesInvoiceLinesRow) lineValues {
	v := lineValues{itemID: l.ItemID, quantity: l.Quantity, unitPrice: l.UnitPrice}
	if l.Description != nil {
		v.description = *l.Description
	}
	return v
}

// isProvisional says whether a DRAFT could not be submitted as it stands: it has no line, or an
// incomplete one. sls_invoice_list works it out the same way for a list.
func isProvisional(status finance.DocumentStatus, lines []SalesInvoiceLine) bool {
	if status != finance.DocumentDraft {
		return false
	}
	if len(lines) == 0 {
		return true
	}
	for _, l := range lines {
		if l.Incomplete {
			return true
		}
	}
	return false
}
