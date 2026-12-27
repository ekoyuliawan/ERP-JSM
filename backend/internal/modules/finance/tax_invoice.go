package finance

import (
	"context"
	"fmt"
	"regexp"
	"strings"
	"time"

	"github.com/google/uuid"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/core"
)

// taxInvoiceNumberFormat is the Kode dan Nomor Seri Faktur Pajak of Coretax: 2 digits transaction
// code, 2 digits status code and the 13 digits serial number DJP gives, with no separator
// (PER-11/PJ/2025 Pasal 37 ayat (1), pajak.go.id).
var taxInvoiceNumberFormat = regexp.MustCompile(`^[0-9]{17}$`)

// TaxInvoice is a Faktur Pajak (GLOSSARY: Faktur Pajak) as recorded on the Source Document it
// levies PPN on. It is a tax note: recording it never changes the document's Document Status,
// version or journal.
type TaxInvoice struct {
	Number     string
	Date       time.Time
	RecordedAt time.Time
	RecordedBy core.UserRef
}

// TaxInvoiceInput is what a User copies from a Faktur Pajak.
type TaxInvoiceInput struct {
	Number string
	Date   time.Time
}

// Trimmed is in without the spaces around its number.
func (in TaxInvoiceInput) Trimmed() TaxInvoiceInput {
	in.Number = strings.TrimSpace(in.Number)
	return in
}

// Violations names what keeps in, as trimmed, from being a Faktur Pajak, on the fields number and
// date.
func (in TaxInvoiceInput) Violations() []core.FieldError {
	var fields []core.FieldError
	switch {
	case in.Number == "":
		fields = append(fields, core.FieldError{Field: "number", Message: "wajib diisi"})
	case !taxInvoiceNumberFormat.MatchString(in.Number):
		fields = append(fields, core.FieldError{Field: "number", Message: "harus 17 digit angka"})
	}
	if in.Date.IsZero() {
		fields = append(fields, core.FieldError{Field: "date", Message: "wajib diisi"})
	}
	return fields
}

// TaxInvoiceOf is the Faktur Pajak the four columns of a document hold, nil when it holds none.
// The columns are all set or all null, which the CHECK constraint of each table keeps.
func TaxInvoiceOf(
	ctx context.Context, users core.Service, number *string, date, recordedAt *time.Time, recordedBy *uuid.UUID,
) (*TaxInvoice, error) {
	if number == nil {
		return nil, nil
	}
	refs, err := users.UserRefs(ctx, []uuid.UUID{*recordedBy})
	if err != nil {
		return nil, fmt.Errorf("resolve tax invoice recorder: %w", err)
	}
	return &TaxInvoice{Number: *number, Date: *date, RecordedAt: *recordedAt, RecordedBy: refs[*recordedBy]}, nil
}
