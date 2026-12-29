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
	Number string
	Date   time.Time
	// FirstDate is the date of the first Faktur Pajak, which decides the Masa Pajak: Date, unless
	// this one is a Faktur Pajak Pengganti.
	FirstDate  time.Time
	RecordedAt time.Time
	RecordedBy core.UserRef
}

// TaxInvoiceInput is what a User copies from a Faktur Pajak.
type TaxInvoiceInput struct {
	Number string
	Date   time.Time
	// FirstDate is the date of the Faktur Pajak a Pengganti replaces, zero when not typed. Against
	// settles it.
	FirstDate time.Time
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

// Against is in, without violations, with its FirstDate settled against the number and FirstDate the
// document holds, nil when it holds none, and what keeps it from being recorded there.
//
// A Faktur Pajak Pengganti keeps the serial number of the one it replaces, only its status code
// changes, and is reported in that one's Masa Pajak (PER-11/PJ/2025 Pasal 48 ayat (6)): the document
// that holds its serial number keeps the first date. The same number recorded again may correct that
// date, and a Pengganti whose predecessor the document does not hold has to name it.
func (in TaxInvoiceInput) Against(number *string, firstDate *time.Time) (TaxInvoiceInput, []core.FieldError) {
	if in.Number == "" {
		return in, nil
	}
	if statusCodeOf(in.Number) == normalStatusCode {
		in.FirstDate = in.Date
		return in, nil
	}
	typed := !in.FirstDate.IsZero()
	if number != nil && serialNumberOf(*number) == serialNumberOf(in.Number) && (*number != in.Number || !typed) {
		in.FirstDate, typed = *firstDate, false
	}
	switch {
	case in.FirstDate.IsZero():
		return in, []core.FieldError{{Field: "first_date", Message: "wajib diisi bagi Faktur Pajak Pengganti"}}
	case !in.FirstDate.After(in.Date):
		return in, nil
	case typed:
		return in, []core.FieldError{{Field: "first_date", Message: "tidak boleh sesudah tanggal Faktur Pajak Pengganti"}}
	}
	return in, []core.FieldError{{
		Field:   "date",
		Message: "tidak boleh sebelum tanggal Faktur Pajak yang diganti, " + in.FirstDate.Format("02-01-2006"),
	}}
}

// The parts of a Kode dan Nomor Seri of 17 digits (taxInvoiceNumberFormat).
const normalStatusCode = "00"

func statusCodeOf(number string) string   { return number[2:4] }
func serialNumberOf(number string) string { return number[4:] }

// TaxInvoiceOf is the Faktur Pajak the columns of a document hold, nil when it holds none.
// The columns are all set or all null, which the CHECK constraint of each table keeps.
func TaxInvoiceOf(
	ctx context.Context, users core.Service, number *string, date, firstDate, recordedAt *time.Time, recordedBy *uuid.UUID,
) (*TaxInvoice, error) {
	if number == nil {
		return nil, nil
	}
	refs, err := users.UserRefs(ctx, []uuid.UUID{*recordedBy})
	if err != nil {
		return nil, fmt.Errorf("resolve tax invoice recorder: %w", err)
	}
	return &TaxInvoice{Number: *number, Date: *date, FirstDate: *firstDate, RecordedAt: *recordedAt, RecordedBy: refs[*recordedBy]}, nil
}
