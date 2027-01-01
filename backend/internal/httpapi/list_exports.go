package httpapi

import (
	"context"
	"encoding/json"
	"fmt"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/shopspring/decimal"
	"github.com/xuri/excelize/v2"

	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/httpapi/gen"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/core"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance"
)

// maxExportRows is the most rows one export of a list writes.
const maxExportRows = 10000

// listColumn is one column of a document list's export, the same as that of its list.
type listColumn[T any] struct {
	column
	cell func(*reportSheet, T) (any, error)
	// amount is what a selection adds up in the column; nil for a column it adds nothing up in.
	amount func(T) decimal.Decimal
	// posted picks the sum of the list's foot that stands under this column; nil for none.
	posted func(finance.ListSummary) decimal.Decimal
}

func textColumn[T any](label string, width float64, of func(T) string) listColumn[T] { //nolint:forbidigo // a width in characters, not money.
	return listColumn[T]{column: column{label, width}, cell: func(_ *reportSheet, item T) (any, error) {
		return of(item), nil
	}}
}

// codeColumn heads a list's rows with the number, or the draft code of a document without one.
func codeColumn[T any](label string, of func(T) (number *string, draftCode string)) listColumn[T] {
	return textColumn(label, 22, func(item T) string {
		number, draftCode := of(item)
		if number != nil {
			return *number
		}
		return draftCode
	})
}

func dateColumnOf[T any](label string, of func(T) time.Time) listColumn[T] {
	return listColumn[T]{column: column{label, 14}, cell: func(s *reportSheet, item T) (any, error) {
		return s.dateCell(of(item)), nil
	}}
}

func countColumn[T any](label string, of func(T) int64) listColumn[T] {
	return listColumn[T]{column: column{label, 14}, cell: func(_ *reportSheet, item T) (any, error) {
		return of(item), nil
	}}
}

// moneyColumn is a column of amounts; `of` answers false where a row has none, such as the Sisa of
// a Draf.
func moneyColumn[T any](label string, of func(T) (decimal.Decimal, bool)) listColumn[T] {
	return listColumn[T]{column: column{label, 20}, cell: func(s *reportSheet, item T) (any, error) {
		amount, has := of(item)
		if !has {
			return nil, nil
		}
		return s.moneyCell(amount)
	}}
}

// amountOf is a moneyColumn every row has.
func amountOf[T any](label string, of func(T) decimal.Decimal) listColumn[T] {
	return moneyColumn(label, func(item T) (decimal.Decimal, bool) { return of(item), true })
}

// summed adds the column up in an export of chosen documents.
func (c listColumn[T]) summed(of func(T) decimal.Decimal) listColumn[T] {
	c.amount = of
	return c
}

// totalled puts the list's posted Total under the column, and its amounts in a selection's.
func (c listColumn[T]) totalled(of func(T) decimal.Decimal) listColumn[T] {
	c = c.summed(of)
	c.posted = func(s finance.ListSummary) decimal.Decimal { return s.Total }
	return c
}

// documentExport is one document list as Excel.
type documentExport[T any] struct {
	// title is the list's Label UI, which names its sheet and file.
	title string
	// noun is what one of its documents is called, such as "faktur".
	noun    string
	period  string
	filters []string
	columns []listColumn[T]
	// ids narrows the export to the documents chosen, among those the filters keep.
	ids    *[]uuid.UUID
	id     func(T) uuid.UUID
	voided func(T) bool
	// read answers one window of the list as its filters keep it.
	read func(core.Page) ([]T, int64, finance.ListSummary, error)
}

// exportDocuments writes e to a workbook headed by its filters, one row per document and the Total
// of the list's foot, or of the documents chosen.
func exportDocuments[T any](ctx context.Context, s *Server, e documentExport[T]) (gen.ReportExportApplicationvndOpenxmlformatsOfficedocumentSpreadsheetmlSheetResponse, error) {
	var none gen.ReportExportApplicationvndOpenxmlformatsOfficedocumentSpreadsheetmlSheetResponse
	var chosen []uuid.UUID
	if e.ids != nil {
		chosen = *e.ids
	}
	rows, summary, err := e.rows(chosen)
	if err != nil {
		return none, err
	}
	header, err := s.newReportHeader(ctx, e.title, e.period, nil)
	if err != nil {
		return none, err
	}
	header.filters = e.filters
	if len(chosen) > 0 {
		header.filters = append(header.filters, fmt.Sprintf("%d %s dipilih", len(rows), e.noun))
	}
	columns := make([]column, len(e.columns))
	for i, c := range e.columns {
		columns[i] = c.column
	}
	// A sheet's name may not hold a slash, as "Transfer Kas/Bank" does.
	name := strings.ReplaceAll(e.title, "/", "-")
	sheet, err := newReportSheet(name, header, columns, landscape)
	if err != nil {
		return none, err
	}
	for _, row := range rows {
		cells := make([]any, len(e.columns))
		for i, c := range e.columns {
			if cells[i], err = c.cell(sheet, row); err != nil {
				return none, err
			}
		}
		if err := sheet.write(cells); err != nil {
			return none, err
		}
	}
	if err := e.total(sheet, rows, summary, len(chosen) > 0); err != nil {
		return none, err
	}
	return sheet.finish(asOfFilename(strings.ReplaceAll(name, " ", "-"), header.printedAt))
}

// total writes the last row: the posted sums of the list's foot, or those of the documents chosen
// other than the Dibatalkan, as the selection bar adds them up. A list without a foot has no such
// row unless documents were chosen.
func (e documentExport[T]) total(sheet *reportSheet, rows []T, summary finance.ListSummary, chosen bool) error {
	cells := make([]any, len(e.columns))
	found := false
	for i, c := range e.columns {
		var sum decimal.Decimal
		switch {
		case chosen && c.amount != nil:
			for _, row := range rows {
				if !e.voided(row) {
					sum = sum.Add(c.amount(row))
				}
			}
		case !chosen && c.posted != nil:
			sum = c.posted(summary)
		default:
			continue
		}
		cell, err := sheet.moneyCell(sum)
		if err != nil {
			return err
		}
		cells[i], found = cell, true
	}
	if !found {
		return nil
	}
	cells[0] = excelize.Cell{StyleID: sheet.bold, Value: "Total"}
	cells[1] = fmt.Sprintf("%d %s diposting", summary.Posted, e.noun)
	if chosen {
		cells[1] = fmt.Sprintf("%d %s dipilih", len(rows), e.noun)
	}
	return sheet.write(cells)
}

// rows are the documents to write: every match of the filters, or those chosen among them, in the
// list's order.
func (e documentExport[T]) rows(chosen []uuid.UUID) ([]T, finance.ListSummary, error) {
	if len(chosen) == 0 {
		items, total, summary, err := e.read(core.Page{Number: 1, Size: maxExportRows})
		if err != nil {
			return nil, summary, err
		}
		if total > maxExportRows {
			return nil, summary, &core.ValidationError{Fields: []core.FieldError{{
				Message: fmt.Sprintf("daftar ini berisi %s baris, sedangkan satu ekspor paling banyak %s. Persempit rentang tanggalnya",
					grouped(total), grouped(maxExportRows)),
			}}}
		}
		return items, summary, nil
	}
	if len(chosen) > maxPageSize {
		return nil, finance.ListSummary{}, &core.ValidationError{Fields: []core.FieldError{{
			Field: "ids", Message: fmt.Sprintf("paling banyak %d dokumen", maxPageSize),
		}}}
	}
	wanted := make(map[uuid.UUID]bool, len(chosen))
	for _, id := range chosen {
		wanted[id] = true
	}
	var found []T
	var summary finance.ListSummary
	for number := 1; len(wanted) > 0; number++ {
		items, total, window, err := e.read(core.Page{Number: number, Size: maxExportRows})
		if err != nil {
			return nil, summary, err
		}
		summary = window
		for _, item := range items {
			if wanted[e.id(item)] {
				found = append(found, item)
				delete(wanted, e.id(item))
			}
		}
		if int64(number)*maxExportRows >= total {
			break
		}
	}
	// Never a file that silently misses what was chosen.
	if len(wanted) > 0 {
		return nil, summary, &core.ValidationError{Fields: []core.FieldError{{
			Field:   "ids",
			Message: fmt.Sprintf("%d %s yang dipilih sudah tidak ada di daftar ini; muat ulang lalu pilih lagi", len(wanted), e.noun),
		}}}
	}
	return found, summary, nil
}

// grouped is n with a "." between its thousands.
func grouped(n int64) string {
	s := fmt.Sprint(n)
	for i := len(s) - 3; i > 0; i -= 3 {
		s = s[:i] + "." + s[i:]
	}
	return s
}

// listParamsOf reads an export's parameters as those of the list it exports, which they are but for
// the page and `ids` (TestEveryExportTakesTheFiltersOfItsList).
func listParamsOf[L any](export any) (L, error) {
	var list L
	raw, err := json.Marshal(export)
	if err != nil {
		return list, fmt.Errorf("read export parameters: %w", err)
	}
	if err := json.Unmarshal(raw, &list); err != nil {
		return list, fmt.Errorf("read export parameters: %w", err)
	}
	return list, nil
}

// periodOf is a date range in words, open on a side that is nil; empty when both are.
func periodOf(from, to *openapi_types.Date) string {
	switch {
	case from != nil && to != nil:
		return rangeLabel(finance.ReportRange{From: from.Time, To: to.Time})
	case from != nil:
		return "sejak " + dateLabel(from.Time)
	case to != nil:
		return "sampai " + dateLabel(to.Time)
	}
	return ""
}

// listNarrowing is what a list is narrowed by besides the records it names, for the kop.
type listNarrowing struct {
	// dateLabel names the dates of from and to, the first of the list's ranges.
	dateLabel string
	from, to  *openapi_types.Date
	// dueFrom and dueTo are a second range, of the Jatuh tempo.
	dueFrom, dueTo     *openapi_types.Date
	search             *gen.DocumentSearch
	queue              *gen.DocumentQueue
	status             *gen.DocumentStatus
	settlement         *gen.SettlementStatus
	taxInvoiceRecorded *bool
	mine, returned     *bool
}

var documentStatusLabels = map[finance.DocumentStatus]string{
	finance.DocumentDraft: "Draf", finance.DocumentSubmitted: "Diajukan",
	finance.DocumentPosted: "Diposting", finance.DocumentVoided: "Dibatalkan",
}

var settlementLabels = map[finance.SettlementStatus]string{
	finance.SettlementUnpaid: "Belum lunas", finance.SettlementPartial: "Lunas sebagian", finance.SettlementPaid: "Lunas",
}

var queueLabels = map[finance.DocumentQueue]string{
	finance.QueueOpen: "Belum lunas", finance.QueueOverdue: "Lewat jatuh tempo",
	finance.QueueSubmitted: "Menunggu Posting", finance.QueueNoTaxInvoice: "Tanpa Faktur Pajak",
	finance.QueueAwaitingApproval: "Menunggu persetujuan", finance.QueueUnreversed: "Belum dibalik",
}

// lines is the kop's period line and the lines of the other filters.
func (n listNarrowing) lines() (period string, filters []string) {
	searched := strings.TrimSpace(textOf(n.search)) != ""
	period = "Semua tanggal"
	// A search reads every date.
	if !searched {
		if words := periodOf(n.from, n.to); words != "" {
			period = n.dateLabel + " " + words
		}
		if words := periodOf(n.dueFrom, n.dueTo); words != "" {
			filters = append(filters, "Jatuh tempo: "+words)
		}
	} else {
		filters = append(filters, "Cari: "+strings.TrimSpace(*n.search))
	}
	if n.queue != nil {
		filters = append(filters, "Antrean: "+queueLabels[finance.DocumentQueue(*n.queue)])
	}
	switch {
	case n.settlement != nil:
		filters = append(filters, "Status: "+settlementLabels[finance.SettlementStatus(*n.settlement)])
	case n.status != nil:
		filters = append(filters, "Status: "+documentStatusLabels[finance.DocumentStatus(*n.status)])
	}
	if n.taxInvoiceRecorded != nil {
		word := "belum dicatat"
		if *n.taxInvoiceRecorded {
			word = "sudah dicatat"
		}
		filters = append(filters, "Faktur Pajak: "+word)
	}
	if n.mine != nil && *n.mine {
		filters = append(filters, "Dibuat oleh: saya")
	}
	if n.returned != nil && *n.returned {
		filters = append(filters, "Hanya Draf yang dikembalikan")
	}
	return period, filters
}

// statusCell is what the list's Status column shows: the Pelunasan of a posted document that is
// owed, else the Document Status.
// incompleteLabel is the status of a Draf saved before it is complete (GLOSSARY, Incomplete Draft).
const incompleteLabel = "Belum lengkap"

// approvedLabel replaces "Diajukan" on a document that holds its Approval (ADR 0026).
const approvedLabel = "Disetujui"

func statusCell(status finance.DocumentStatus, settlement *finance.SettlementStanding) string {
	if settlement != nil {
		return settlementLabels[settlement.Status]
	}
	return documentStatusLabels[status]
}

// namedRecord is the kop's line of a filter by one record, such as "Pelanggan: PT Sinar".
func namedRecord[R any](label string, id *uuid.UUID, records []R, idOf func(R) uuid.UUID, nameOf func(R) string) []string {
	if id == nil {
		return nil
	}
	for _, r := range records {
		if idOf(r) == *id {
			return []string{label + ": " + nameOf(r)}
		}
	}
	return []string{label + ": tidak dikenal"}
}
