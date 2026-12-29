package finance

import (
	"cmp"
	"context"
	"errors"
	"fmt"
	"slices"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/shopspring/decimal"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance/store"
)

// lateCreditMonths is how many Masa Pajak after that of its Faktur Pajak a PPN Masukan may still be
// credited in (docs/research/pajak-pembelian.md).
const lateCreditMonths = 3

type VATDocumentKind string

const (
	VATSalesInvoice  VATDocumentKind = "SALES_INVOICE"
	VATCreditNote    VATDocumentKind = "CREDIT_NOTE"
	VATAPBill        VATDocumentKind = "AP_BILL"
	VATVendorDeposit VATDocumentKind = "VENDOR_DEPOSIT"
	// VATCustomerDeposit is a Uang Muka Pelanggan, PPN Keluaran.
	VATCustomerDeposit VATDocumentKind = "CUSTOMER_DEPOSIT"
)

// input says the PPN of the kind is PPN Masukan.
func (k VATDocumentKind) input() bool {
	return k == VATAPBill || k == VATVendorDeposit
}

// VATDocument is a posted Source Document carrying PPN, voided or not, as its module reports it to the
// Laporan PPN. Which Masa Pajak it falls in is for finance to say.
type VATDocument struct {
	Kind   VATDocumentKind
	ID     uuid.UUID
	Number string
	// Date is the date of the document's Journal Entry, the Posting Date of a Tagihan Vendor; of a
	// Nota Kredit, the date of the buyer's cancellation note.
	Date      time.Time
	PartyName string
	// PartyNPWP is empty without one.
	PartyNPWP string
	// TaxInvoiceNumber and TaxInvoiceDate are those of the Faktur Pajak, of a Nota Kredit that of its
	// invoice; empty and nil while none is recorded.
	TaxInvoiceNumber string
	TaxInvoiceDate   *time.Time
	VoidDate         *time.Time
	// ReceivedDate is the date the first money for a Uang Muka Pelanggan came in, nil while none has;
	// no other kind has one.
	ReceivedDate *time.Time
	// VoidedReceipt is the Penerimaan that first counted a POSTED Uang Muka Pelanggan and was voided
	// after its month ended, nil of every other document.
	VoidedReceipt *VATVoidedReceipt
	// Counted is what counts: PPN Keluaran, or the PPN Masukan that can be credited. A Nota
	// Kredit's is positive. Net of the Uang Muka Vendor a bill deducted, so it may be negative.
	Counted VATAmounts
	// NotCreditable is the PPN Masukan that cannot be credited.
	NotCreditable VATAmounts
}

// VATVoidedReceipt is the date and void date of a voided Penerimaan Pelanggan.
type VATVoidedReceipt struct {
	Date, VoidDate time.Time
}

// VATSource lists, inside the snapshot's tx, the POSTED and VOIDED Source Documents of one module
// that carry PPN and have a document date or a Faktur Pajak date within r. The composition root
// hands it to finance.New (ADR 0012).
type VATSource func(ctx context.Context, tx pgx.Tx, r ReportRange) ([]VATDocument, error)

// AllVATSources is the VATSource of every module owning documents with PPN.
func AllVATSources(sources ...VATSource) VATSource {
	return func(ctx context.Context, tx pgx.Tx, r ReportRange) ([]VATDocument, error) {
		var all []VATDocument
		for _, source := range sources {
			documents, err := source(ctx, tx, r)
			if err != nil {
				return nil, err
			}
			all = append(all, documents...)
		}
		return all, nil
	}
}

// VATRow is a document in one section of the Laporan PPN.
type VATRow struct {
	VATDocument
	// Amounts are those of the section the row is in.
	Amounts VATAmounts
	// LateCredit says the Masa Pajak it is credited in is more than lateCreditMonths after that of
	// its Faktur Pajak.
	LateCredit bool
	// ReceiptVoided says VoidDate is that of the Penerimaan of a Uang Muka Pelanggan, not of the
	// document, which is still POSTED.
	ReceiptVoided bool
}

type VATAmounts struct {
	DPP, PPN decimal.Decimal
}

type VATSection struct {
	Rows   []VATRow
	Totals VATAmounts
}

// VATLedger compares a section with the mutation of its Account in the month. Account is nil while
// the Account Mapping is not made.
type VATLedger struct {
	Account *AccountRef
	// Reported is what the report sums for the Account.
	Reported decimal.Decimal
	// Movement is Kredit less Debit of PPN Keluaran, Debit less Kredit of PPN Masukan.
	Movement decimal.Decimal
	// Difference is Movement less Reported.
	Difference decimal.Decimal
}

// VATReport is the Laporan PPN of one Masa Pajak.
type VATReport struct {
	Currency Currency
	// Masa is the month reported.
	Masa        ReportRange
	Output      VATSection
	CreditNotes VATSection
	Input       VATSection
	// OutputNotReceived are the Uang Muka Pelanggan booked in the month with neither a Faktur Pajak nor
	// money for them, shown but not summed.
	OutputNotReceived VATSection
	// InputWithoutTaxInvoice and InputNotCreditable are shown but not summed.
	InputWithoutTaxInvoice VATSection
	InputNotCreditable     VATSection
	// VoidedLater are the documents that would be summed had they, or the Penerimaan of a Uang Muka
	// Pelanggan, not been voided after the month ended, so its SPT may need correcting.
	VoidedLater []VATRow
	// Balance is PPN Keluaran less Nota Kredit less PPN Masukan: positive is Kurang bayar.
	Balance      decimal.Decimal
	OutputLedger VATLedger
	InputLedger  VATLedger
}

// monthOf is the first day of the month of t.
func monthOf(t time.Time) time.Time {
	return time.Date(t.Year(), t.Month(), 1, 0, 0, 0, 0, time.UTC)
}

// masaOf is the Masa Pajak that is the month starting at month.
func masaOf(month time.Time) ReportRange {
	return ReportRange{From: month, To: month.AddDate(0, 1, -1)}
}

func monthsBetween(from, to time.Time) int {
	return (to.Year()-from.Year())*12 + int(to.Month()) - int(from.Month())
}

// uncounted is d as month listed it before its VoidedReceipt was voided, false when month still counts
// it or never did: a Faktur Pajak of that month or an earlier one decides the Masa by itself.
func (d VATDocument) uncounted(month time.Time) (VATRow, bool) {
	r := d.VoidedReceipt
	if r == nil || !monthOf(r.Date).Equal(month) || d.Counted.PPN.IsZero() {
		return VATRow{}, false
	}
	if d.TaxInvoiceDate != nil {
		if !monthOf(*d.TaxInvoiceDate).After(month) {
			return VATRow{}, false
		}
	} else if claimed, ok := d.claimMonth(); ok && claimed.Equal(month) {
		return VATRow{}, false
	}
	d.VoidDate = &r.VoidDate
	return VATRow{VATDocument: d, Amounts: d.Counted, ReceiptVoided: true}, true
}

// claimMonth is the Masa Pajak d counts in, false when it counts in none yet: a PPN Masukan needs its
// Faktur Pajak, and takes the later of its Masa Pajak and that of the booking. A Uang Muka Pelanggan is
// owed on its Faktur Pajak or, without one, on the first money received for it. A negative one takes
// back what was claimed for a Uang Muka Vendor, in the month of the booking, with no Faktur Pajak.
func (d VATDocument) claimMonth() (time.Time, bool) {
	booked := monthOf(d.Date)
	switch {
	case d.Kind == VATCreditNote, d.Kind.input() && d.Counted.PPN.IsNegative():
		return booked, true
	case d.Kind == VATCustomerDeposit && d.TaxInvoiceDate == nil:
		if d.ReceivedDate == nil {
			return booked, false
		}
		return monthOf(*d.ReceivedDate), true
	case d.TaxInvoiceDate == nil:
		return booked, !d.Kind.input()
	case !d.Kind.input():
		return monthOf(*d.TaxInvoiceDate), true
	case monthOf(*d.TaxInvoiceDate).After(booked):
		return monthOf(*d.TaxInvoiceDate), true
	}
	return booked, true
}

func (s *VATSection) add(d VATDocument, amounts VATAmounts, late bool) {
	s.Rows = append(s.Rows, VATRow{VATDocument: d, Amounts: amounts, LateCredit: late})
	s.Totals.DPP = s.Totals.DPP.Add(amounts.DPP)
	s.Totals.PPN = s.Totals.PPN.Add(amounts.PPN)
}

// vatReportOf sorts documents into the sections of the Masa Pajak month.
func vatReportOf(month time.Time, documents []VATDocument) VATReport {
	report := VATReport{Masa: masaOf(month)}
	slices.SortStableFunc(documents, func(a, b VATDocument) int {
		return cmp.Or(a.Date.Compare(b.Date), cmp.Compare(a.Number, b.Number))
	})
	for _, d := range documents {
		if row, ok := d.uncounted(month); ok {
			report.VoidedLater = append(report.VoidedLater, row)
			continue
		}
		booked := monthOf(d.Date).Equal(month)
		claimed, ok := d.claimMonth()
		if ok && claimed.Equal(month) && !d.Counted.PPN.IsZero() {
			late := d.Kind.input() && d.TaxInvoiceDate != nil &&
				monthsBetween(monthOf(*d.TaxInvoiceDate), month) > lateCreditMonths
			switch {
			case d.VoidDate != nil:
				if d.VoidDate.After(report.Masa.To) {
					report.VoidedLater = append(report.VoidedLater, VATRow{VATDocument: d, Amounts: d.Counted, LateCredit: late})
				}
			case d.Kind == VATSalesInvoice, d.Kind == VATCustomerDeposit:
				report.Output.add(d, d.Counted, late)
			case d.Kind == VATCreditNote:
				report.CreditNotes.add(d, d.Counted, late)
			default:
				report.Input.add(d, d.Counted, late)
			}
		}
		if d.VoidDate != nil || !booked {
			continue
		}
		if !ok && !d.Counted.PPN.IsZero() {
			if d.Kind == VATCustomerDeposit {
				report.OutputNotReceived.add(d, d.Counted, false)
			} else {
				report.InputWithoutTaxInvoice.add(d, d.Counted, false)
			}
		}
		if !d.NotCreditable.PPN.IsZero() {
			report.InputNotCreditable.add(d, d.NotCreditable, false)
		}
	}
	report.Balance = report.Output.Totals.PPN.Sub(report.CreditNotes.Totals.PPN).Sub(report.Input.Totals.PPN)
	return report
}

// vatLedgerOf compares the mutation of the Account code is mapped to in r with reported, Kredit
// positive when credit.
func vatLedgerOf(ctx context.Context, q *store.Queries, code AccountMappingCode, r ReportRange, credit bool, reported decimal.Decimal) (VATLedger, error) {
	mapped, err := q.MappedAccount(ctx, string(code))
	if errors.Is(err, pgx.ErrNoRows) {
		return VATLedger{Reported: reported}, nil
	}
	if err != nil {
		return VATLedger{}, fmt.Errorf("find account of %s: %w", code, err)
	}
	totals, err := q.LedgerBalances(ctx, store.LedgerBalancesParams{AccountID: mapped.ID, DateFrom: r.From, DateTo: r.To})
	if err != nil {
		return VATLedger{}, fmt.Errorf("sum the mutation of %s: %w", code, err)
	}
	movement := totals.Movement
	if credit {
		movement = movement.Neg()
	}
	return VATLedger{
		Account:  &AccountRef{ID: mapped.ID, Code: mapped.Code, Name: mapped.Name},
		Reported: reported, Movement: movement, Difference: movement.Sub(reported),
	}, nil
}

func (s *service) VATReport(ctx context.Context, month time.Time) (VATReport, error) {
	currency, err := s.baseCurrency(ctx)
	if err != nil {
		return VATReport{}, err
	}
	month = monthOf(month)
	return inSnapshotWith(ctx, s, func(q *store.Queries, tx pgx.Tx) (VATReport, error) {
		documents, err := s.vat(ctx, tx, masaOf(month))
		if err != nil {
			return VATReport{}, fmt.Errorf("list the documents with PPN: %w", err)
		}
		report := vatReportOf(month, documents)
		report.Currency = currency
		if report.OutputLedger, err = vatLedgerOf(ctx, q, AccountMappingPPNOut, report.Masa, true,
			report.Output.Totals.PPN.Sub(report.CreditNotes.Totals.PPN)); err != nil {
			return VATReport{}, err
		}
		if report.InputLedger, err = vatLedgerOf(ctx, q, AccountMappingPPNIn, report.Masa, false, report.Input.Totals.PPN); err != nil {
			return VATReport{}, err
		}
		return report, nil
	})
}
