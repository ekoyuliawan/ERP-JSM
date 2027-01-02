package httpapi

import (
	"context"
	"time"

	"github.com/google/uuid"
	"github.com/shopspring/decimal"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/httpapi/gen"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/core"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/procurement"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/sales"
)

// The export of each document list: the columns of its list, under the filters it was read with.

type xlsxResponse = gen.ReportExportApplicationvndOpenxmlformatsOfficedocumentSpreadsheetmlSheetResponse

const (
	taxInvoiceStillDue      = "Belum dicatat"
	taxInvoiceStillExpected = "Belum diterima"
)

// overdueColumn is added to a list of the queue of the overdue, as on screen.
func overdueColumn[T any](queue *gen.DocumentQueue, of func(T) *int) []listColumn[T] {
	if queue == nil || finance.DocumentQueue(*queue) != finance.QueueOverdue {
		return nil
	}
	return []listColumn[T]{{column: column{"Lewat (hari)", 14}, cell: func(_ *reportSheet, item T) (any, error) {
		if days := of(item); days != nil {
			return *days, nil
		}
		return nil, nil
	}}}
}

// taxInvoiceColumn is the Faktur Pajak of a row: its number, or that it is still due.
func taxInvoiceColumn[T any](stillDue string, of func(T) (number *string, awaiting bool)) listColumn[T] {
	return textColumn("Faktur Pajak", 22, func(item T) string {
		number, awaiting := of(item)
		switch {
		case awaiting:
			return stillDue
		case number != nil:
			return *number
		}
		return ""
	})
}

// outstandingColumn is the Sisa of a posted document that is owed, and nothing for any other.
func outstandingColumn[T any](of func(T) *finance.SettlementStanding) listColumn[T] {
	c := moneyColumn("Sisa", func(item T) (decimal.Decimal, bool) {
		if s := of(item); s != nil {
			return s.Outstanding, true
		}
		return decimal.Zero, false
	})
	c.amount = func(item T) decimal.Decimal {
		if s := of(item); s != nil {
			return s.Outstanding
		}
		return decimal.Zero
	}
	c.posted = func(s finance.ListSummary) decimal.Decimal { return s.Outstanding }
	return c
}

func statusColumn[T any](of func(T) string) listColumn[T] {
	return textColumn("Status", 16, of)
}

// approvedCell is the status cell of a document as its list shows it, label unless it holds its
// Approval (ADR 0026).
func approvedCell(state finance.ApprovalState, label string) string {
	if state == finance.ApprovalApproved {
		return approvedLabel
	}
	return label
}

// draftStatusCell is the status of a document as its list shows it: an incomplete Draf says so.
func draftStatusCell(status finance.DocumentStatus, provisional bool) string {
	if provisional {
		return incompleteLabel
	}
	return documentStatusLabels[status]
}

func (s *Server) ExportManualJournals(ctx context.Context, request gen.ExportManualJournalsRequestObject) (gen.ExportManualJournalsResponseObject, error) {
	params, err := listParamsOf[gen.ListManualJournalsParams](request.Params)
	if err != nil {
		return nil, err
	}
	period, filters := listNarrowing{
		dateLabel: "Tanggal", from: params.DateFrom, to: params.DateTo,
		search: params.Search, queue: params.Queue, status: params.Status, mine: params.Mine, returned: params.Returned,
	}.lines()
	type row = finance.ManualJournalSummary
	debit := func(j row) decimal.Decimal { return j.TotalDebit }
	credit := func(j row) decimal.Decimal { return j.TotalCredit }
	file, err := exportDocuments(ctx, s, documentExport[row]{
		title: "Jurnal Umum", noun: "jurnal", period: period, filters: filters,
		columns: []listColumn[row]{
			codeColumn("Kode", func(j row) (*string, string) { return j.Number, j.DraftCode }),
			dateColumnOf("Tanggal", func(j row) time.Time { return j.JournalDate }),
			textColumn("Deskripsi", 40, func(j row) string { return j.Description }),
			statusColumn(func(j row) string { return approvedCell(j.ApprovalState, draftStatusCell(j.Status, j.Provisional)) }),
			amountOf("Total Debit", debit).summed(debit),
			amountOf("Total Kredit", credit).summed(credit),
		},
		ids:    request.Params.Ids,
		id:     func(j row) uuid.UUID { return j.ID },
		voided: func(j row) bool { return j.Status == finance.DocumentVoided },
		read: func(window core.Page) ([]row, int64, finance.ListSummary, error) {
			page, err := s.finance.ManualJournals().List(ctx, manualJournalFilter(ctx, params), window)
			return page.Items, page.Total, page.Summary, err
		},
	})
	if err != nil {
		return nil, err
	}
	return gen.ExportManualJournals200ApplicationvndOpenxmlformatsOfficedocumentSpreadsheetmlSheetResponse{ReportExportApplicationvndOpenxmlformatsOfficedocumentSpreadsheetmlSheetResponse: file}, nil
}

// exportInvoices writes the list of a kind of bill to a Customer; both kinds are listed alike but
// for their words.
func (s *Server) exportInvoices(ctx context.Context, docs sales.InvoiceDocuments, steps stepPermissions, params gen.ListSalesInvoicesParams, ids *gen.ExportIds, title, noun, dateLabel, dateHeading string) (xlsxResponse, error) {
	period, filters := listNarrowing{
		dateLabel: dateLabel, from: params.InvoiceDateFrom, to: params.InvoiceDateTo,
		dueFrom: params.DueDateFrom, dueTo: params.DueDateTo,
		search: params.Search, queue: params.Queue, status: params.Status, mine: params.Mine, returned: params.Returned,
		settlement: params.SettlementStatus, taxInvoiceRecorded: params.TaxInvoiceRecorded,
	}.lines()
	customer, err := s.customerLine(ctx, params.CustomerId)
	if err != nil {
		return xlsxResponse{}, err
	}
	filters = append(filters, customer...)
	type row = sales.SalesInvoiceSummary
	total := func(i row) decimal.Decimal { return i.Total }
	columns := []listColumn[row]{
		codeColumn("Kode", func(i row) (*string, string) { return i.Number, i.DraftCode }),
		textColumn("Pelanggan", 36, func(i row) string { return i.Customer.Name }),
		dateColumnOf(dateHeading, func(i row) time.Time { return i.InvoiceDate }),
		dateColumnOf("Jatuh tempo", func(i row) time.Time { return i.DueDate }),
	}
	columns = append(columns, overdueColumn(params.Queue, func(i row) *int { return i.DaysOverdue })...)
	columns = append(columns,
		// An incomplete Draf says so, as in the list: its Total is of its complete lines only.
		statusColumn(func(i row) string {
			if i.Provisional {
				return incompleteLabel
			}
			return approvedCell(i.ApprovalState, statusCell(i.Status, i.Settlement))
		}),
		taxInvoiceColumn(taxInvoiceStillDue, func(i row) (*string, bool) { return i.TaxInvoiceNumber, i.AwaitingTaxInvoice }),
		amountOf("Total", total).totalled(total),
		outstandingColumn(func(i row) *finance.SettlementStanding { return i.Settlement }),
	)
	return exportDocuments(ctx, s, documentExport[row]{
		title: title, noun: noun, period: period, filters: filters, columns: columns,
		ids:    ids,
		id:     func(i row) uuid.UUID { return i.ID },
		voided: func(i row) bool { return i.Status == finance.DocumentVoided },
		read: func(window core.Page) ([]row, int64, finance.ListSummary, error) {
			page, err := docs.List(ctx, salesInvoiceFilter(ctx, params, steps), window)
			return page.Items, page.Total, page.Summary, err
		},
	})
}

func (s *Server) ExportSalesInvoices(ctx context.Context, request gen.ExportSalesInvoicesRequestObject) (gen.ExportSalesInvoicesResponseObject, error) {
	params, err := listParamsOf[gen.ListSalesInvoicesParams](request.Params)
	if err != nil {
		return nil, err
	}
	file, err := s.exportInvoices(ctx, s.sales.SalesInvoices(), salesInvoiceSteps, params, request.Params.Ids, "Faktur Penjualan", "faktur", "Tanggal faktur", "Tanggal")
	if err != nil {
		return nil, err
	}
	return gen.ExportSalesInvoices200ApplicationvndOpenxmlformatsOfficedocumentSpreadsheetmlSheetResponse{ReportExportApplicationvndOpenxmlformatsOfficedocumentSpreadsheetmlSheetResponse: file}, nil
}

func (s *Server) ExportCustomerDeposits(ctx context.Context, request gen.ExportCustomerDepositsRequestObject) (gen.ExportCustomerDepositsResponseObject, error) {
	params, err := listParamsOf[gen.ListSalesInvoicesParams](request.Params)
	if err != nil {
		return nil, err
	}
	file, err := s.exportInvoices(ctx, s.sales.CustomerDeposits(), customerDepositSteps, params, request.Params.Ids, "Uang Muka Pelanggan", "uang muka", "Tanggal uang muka", "Tanggal uang muka")
	if err != nil {
		return nil, err
	}
	return gen.ExportCustomerDeposits200ApplicationvndOpenxmlformatsOfficedocumentSpreadsheetmlSheetResponse{ReportExportApplicationvndOpenxmlformatsOfficedocumentSpreadsheetmlSheetResponse: file}, nil
}

// exportBills writes the list of Tagihan Vendor or Uang Muka Vendor, which differ only in whose
// documents they hold (ADR 0021).
func (s *Server) exportBills(ctx context.Context, docs procurement.BillDocuments, steps stepPermissions, params gen.ListAPBillsParams, ids *gen.ExportIds, title, noun string) (xlsxResponse, error) {
	period, filters := listNarrowing{
		dateLabel: "Tanggal pembukuan", from: params.PostingDateFrom, to: params.PostingDateTo,
		dueFrom: params.DueDateFrom, dueTo: params.DueDateTo,
		search: params.Search, queue: params.Queue, status: params.Status, mine: params.Mine, returned: params.Returned,
		settlement: params.SettlementStatus, taxInvoiceRecorded: params.TaxInvoiceRecorded,
	}.lines()
	vendorFilter, err := s.vendorLine(ctx, params.VendorId)
	if err != nil {
		return xlsxResponse{}, err
	}
	filters = append(filters, vendorFilter...)
	type row = procurement.APBillSummary
	total := func(b row) decimal.Decimal { return b.Total }
	columns := []listColumn[row]{
		codeColumn("Kode", func(b row) (*string, string) { return b.Number, b.DraftCode }),
		textColumn("Vendor", 36, func(b row) string { return b.Vendor.Name }),
		textColumn("No. tagihan Vendor", 22, func(b row) string { return b.VendorBillNumber }),
		dateColumnOf("Tanggal pembukuan", func(b row) time.Time { return b.PostingDate }),
		dateColumnOf("Jatuh tempo", func(b row) time.Time { return b.DueDate }),
	}
	columns = append(columns, overdueColumn(params.Queue, func(b row) *int { return b.DaysOverdue })...)
	columns = append(columns,
		statusColumn(func(b row) string {
			if b.Provisional {
				return incompleteLabel
			}
			return approvedCell(b.ApprovalState, statusCell(b.Status, b.Settlement))
		}),
		taxInvoiceColumn(taxInvoiceStillExpected, func(b row) (*string, bool) { return b.TaxInvoiceNumber, b.AwaitingTaxInvoice }),
		amountOf("Total tagihan", total).totalled(total),
		outstandingColumn(func(b row) *finance.SettlementStanding { return b.Settlement }),
	)
	return exportDocuments(ctx, s, documentExport[row]{
		title: title, noun: noun, period: period, filters: filters, columns: columns,
		ids:    ids,
		id:     func(b row) uuid.UUID { return b.ID },
		voided: func(b row) bool { return b.Status == finance.DocumentVoided },
		read: func(window core.Page) ([]row, int64, finance.ListSummary, error) {
			page, err := docs.List(ctx, apBillFilter(ctx, params, steps), window)
			return page.Items, page.Total, page.Summary, err
		},
	})
}

func (s *Server) ExportAPBills(ctx context.Context, request gen.ExportAPBillsRequestObject) (gen.ExportAPBillsResponseObject, error) {
	params, err := listParamsOf[gen.ListAPBillsParams](request.Params)
	if err != nil {
		return nil, err
	}
	file, err := s.exportBills(ctx, s.procurement.APBills(), apBillSteps, params, request.Params.Ids, "Tagihan Vendor", "tagihan")
	if err != nil {
		return nil, err
	}
	return gen.ExportAPBills200ApplicationvndOpenxmlformatsOfficedocumentSpreadsheetmlSheetResponse{ReportExportApplicationvndOpenxmlformatsOfficedocumentSpreadsheetmlSheetResponse: file}, nil
}

func (s *Server) ExportVendorDeposits(ctx context.Context, request gen.ExportVendorDepositsRequestObject) (gen.ExportVendorDepositsResponseObject, error) {
	params, err := listParamsOf[gen.ListAPBillsParams](request.Params)
	if err != nil {
		return nil, err
	}
	file, err := s.exportBills(ctx, s.procurement.VendorDeposits(), vendorDepositSteps, params, request.Params.Ids, "Uang Muka Vendor", "uang muka")
	if err != nil {
		return nil, err
	}
	return gen.ExportVendorDeposits200ApplicationvndOpenxmlformatsOfficedocumentSpreadsheetmlSheetResponse{ReportExportApplicationvndOpenxmlformatsOfficedocumentSpreadsheetmlSheetResponse: file}, nil
}

func (s *Server) vendorLine(ctx context.Context, id *uuid.UUID) ([]string, error) {
	vendors, err := s.procurement.AllVendors(ctx)
	if err != nil {
		return nil, err
	}
	return namedRecord("Vendor", id, vendors,
		func(v procurement.VendorRef) uuid.UUID { return v.ID }, func(v procurement.VendorRef) string { return v.Name }), nil
}

func (s *Server) customerLine(ctx context.Context, id *uuid.UUID) ([]string, error) {
	customers, err := s.sales.AllCustomers(ctx)
	if err != nil {
		return nil, err
	}
	return namedRecord("Pelanggan", id, customers,
		func(c sales.CustomerRef) uuid.UUID { return c.ID }, func(c sales.CustomerRef) string { return c.Name }), nil
}

func (s *Server) cashAccountLine(ctx context.Context, label string, id *uuid.UUID) ([]string, error) {
	accounts, err := s.finance.AllCashAccounts(ctx)
	if err != nil {
		return nil, err
	}
	return namedRecord(label, id, accounts,
		func(a finance.CashAccountRef) uuid.UUID { return a.ID }, func(a finance.CashAccountRef) string { return a.Name }), nil
}

// exportCashMovements writes the list of Kas Keluar or Kas Masuk, which differ in who is on the other side.
func (s *Server) exportCashMovements(ctx context.Context, kind cashMovementKindAPI, params cashMovementListParams, ids *gen.ExportIds, title, noun, counterparty string) (xlsxResponse, error) {
	period, filters := listNarrowing{
		dateLabel: "Tanggal", from: params.DateFrom, to: params.DateTo,
		search: params.Search, queue: params.Queue, status: params.Status, mine: params.Mine, returned: params.Returned,
	}.lines()
	account, err := s.cashAccountLine(ctx, "Rekening Kas/Bank", params.CashAccountId)
	if err != nil {
		return xlsxResponse{}, err
	}
	type row = finance.CashMovementSummary
	total := func(m row) decimal.Decimal { return m.NetTotal }
	return exportDocuments(ctx, s, documentExport[row]{
		title: title, noun: noun, period: period, filters: append(filters, account...),
		columns: []listColumn[row]{
			codeColumn("Kode", func(m row) (*string, string) { return m.Number, m.DraftCode }),
			textColumn(counterparty, 36, func(m row) string { return m.Counterparty }),
			dateColumnOf("Tanggal", func(m row) time.Time { return m.DocumentDate }),
			textColumn("Rekening Kas/Bank", 28, func(m row) string { return m.CashAccount.Name }),
			statusColumn(func(m row) string { return approvedCell(m.ApprovalState, draftStatusCell(m.Status, m.Provisional)) }),
			amountOf("Total bersih", total).totalled(total),
		},
		ids:    ids,
		id:     func(m row) uuid.UUID { return m.ID },
		voided: func(m row) bool { return m.Status == finance.DocumentVoided },
		read: func(window core.Page) ([]row, int64, finance.ListSummary, error) {
			page, err := kind.book.List(ctx, cashMovementFilter(ctx, params, kind.queueSteps), window)
			return page.Items, page.Total, page.Summary, err
		},
	})
}

func (s *Server) ExportCashDisbursements(ctx context.Context, request gen.ExportCashDisbursementsRequestObject) (gen.ExportCashDisbursementsResponseObject, error) {
	params, err := listParamsOf[cashMovementListParams](request.Params)
	if err != nil {
		return nil, err
	}
	file, err := s.exportCashMovements(ctx, s.cashDisbursements(), params, request.Params.Ids, "Kas Keluar", "kas keluar", "Penerima")
	if err != nil {
		return nil, err
	}
	return gen.ExportCashDisbursements200ApplicationvndOpenxmlformatsOfficedocumentSpreadsheetmlSheetResponse{ReportExportApplicationvndOpenxmlformatsOfficedocumentSpreadsheetmlSheetResponse: file}, nil
}

func (s *Server) ExportCashReceipts(ctx context.Context, request gen.ExportCashReceiptsRequestObject) (gen.ExportCashReceiptsResponseObject, error) {
	params, err := listParamsOf[cashMovementListParams](request.Params)
	if err != nil {
		return nil, err
	}
	file, err := s.exportCashMovements(ctx, s.cashReceipts(), params, request.Params.Ids, "Kas Masuk", "kas masuk", "Pemberi")
	if err != nil {
		return nil, err
	}
	return gen.ExportCashReceipts200ApplicationvndOpenxmlformatsOfficedocumentSpreadsheetmlSheetResponse{ReportExportApplicationvndOpenxmlformatsOfficedocumentSpreadsheetmlSheetResponse: file}, nil
}

func (s *Server) ExportCashTransfers(ctx context.Context, request gen.ExportCashTransfersRequestObject) (gen.ExportCashTransfersResponseObject, error) {
	params, err := listParamsOf[gen.ListCashTransfersParams](request.Params)
	if err != nil {
		return nil, err
	}
	period, filters := listNarrowing{
		dateLabel: "Tanggal", from: params.DateFrom, to: params.DateTo,
		search: params.Search, queue: params.Queue, status: params.Status, mine: params.Mine, returned: params.Returned,
	}.lines()
	account, err := s.cashAccountLine(ctx, "Rekening asal atau tujuan", params.CashAccountId)
	if err != nil {
		return nil, err
	}
	type row = finance.CashTransferSummary
	amount := func(t row) decimal.Decimal { return t.Amount }
	file, err := exportDocuments(ctx, s, documentExport[row]{
		title: "Transfer Kas/Bank", noun: "transfer", period: period, filters: append(filters, account...),
		columns: []listColumn[row]{
			codeColumn("Kode", func(t row) (*string, string) { return t.Number, t.DraftCode }),
			dateColumnOf("Tanggal", func(t row) time.Time { return t.DocumentDate }),
			textColumn("Rekening asal", 28, func(t row) string { return t.SourceCashAccount.Name }),
			textColumn("Rekening tujuan", 28, func(t row) string { return t.DestinationCashAccount.Name }),
			statusColumn(func(t row) string { return approvedCell(t.ApprovalState, documentStatusLabels[t.Status]) }),
			amountOf("Nominal", amount).totalled(amount),
		},
		ids:    request.Params.Ids,
		id:     func(t row) uuid.UUID { return t.ID },
		voided: func(t row) bool { return t.Status == finance.DocumentVoided },
		read: func(window core.Page) ([]row, int64, finance.ListSummary, error) {
			page, err := s.finance.CashTransfers().List(ctx, cashTransferFilter(ctx, params), window)
			return page.Items, page.Total, page.Summary, err
		},
	})
	if err != nil {
		return nil, err
	}
	return gen.ExportCashTransfers200ApplicationvndOpenxmlformatsOfficedocumentSpreadsheetmlSheetResponse{ReportExportApplicationvndOpenxmlformatsOfficedocumentSpreadsheetmlSheetResponse: file}, nil
}

func (s *Server) ExportCustomerPayments(ctx context.Context, request gen.ExportCustomerPaymentsRequestObject) (gen.ExportCustomerPaymentsResponseObject, error) {
	params, err := listParamsOf[gen.ListCustomerPaymentsParams](request.Params)
	if err != nil {
		return nil, err
	}
	period, filters := listNarrowing{
		dateLabel: "Tanggal penerimaan", from: params.DateFrom, to: params.DateTo,
		search: params.Search, queue: params.Queue, status: params.Status, mine: params.Mine, returned: params.Returned,
	}.lines()
	customer, err := s.customerLine(ctx, params.CustomerId)
	if err != nil {
		return nil, err
	}
	account, err := s.cashAccountLine(ctx, "Rekening Kas/Bank", params.CashAccountId)
	if err != nil {
		return nil, err
	}
	type row = sales.CustomerPaymentSummary
	received := func(p row) decimal.Decimal { return p.CashReceived }
	file, err := exportDocuments(ctx, s, documentExport[row]{
		title: "Penerimaan Pelanggan", noun: "penerimaan", period: period, filters: append(append(filters, customer...), account...),
		columns: []listColumn[row]{
			codeColumn("Kode", func(p row) (*string, string) { return p.Number, p.DraftCode }),
			textColumn("Pelanggan", 36, func(p row) string { return p.Customer.Name }),
			dateColumnOf("Tanggal", func(p row) time.Time { return p.DocumentDate }),
			textColumn("Rekening Kas/Bank", 28, func(p row) string { return p.CashAccount.Name }),
			statusColumn(func(p row) string { return approvedCell(p.ApprovalState, documentStatusLabels[p.Status]) }),
			amountOf("Tunai diterima", received).totalled(received),
			amountOf("Total dilunasi", func(p row) decimal.Decimal { return p.TotalSettled }),
		},
		ids:    request.Params.Ids,
		id:     func(p row) uuid.UUID { return p.ID },
		voided: func(p row) bool { return p.Status == finance.DocumentVoided },
		read: func(window core.Page) ([]row, int64, finance.ListSummary, error) {
			page, err := s.sales.CustomerPayments().List(ctx, customerPaymentFilter(ctx, params), window)
			return page.Items, page.Total, page.Summary, err
		},
	})
	if err != nil {
		return nil, err
	}
	return gen.ExportCustomerPayments200ApplicationvndOpenxmlformatsOfficedocumentSpreadsheetmlSheetResponse{ReportExportApplicationvndOpenxmlformatsOfficedocumentSpreadsheetmlSheetResponse: file}, nil
}

// The same columns as the other list of money paid to a party; dupl cannot tell which fields fill them.
//
//nolint:dupl // two lists, one shape: the parts they could share already live in list_exports.go.
func (s *Server) ExportCustomerRefunds(ctx context.Context, request gen.ExportCustomerRefundsRequestObject) (gen.ExportCustomerRefundsResponseObject, error) {
	params, err := listParamsOf[gen.ListCustomerRefundsParams](request.Params)
	if err != nil {
		return nil, err
	}
	period, filters := listNarrowing{
		dateLabel: "Tanggal pengembalian", from: params.DateFrom, to: params.DateTo,
		search: params.Search, queue: params.Queue, status: params.Status, mine: params.Mine, returned: params.Returned,
	}.lines()
	customer, err := s.customerLine(ctx, params.CustomerId)
	if err != nil {
		return nil, err
	}
	account, err := s.cashAccountLine(ctx, "Rekening Kas/Bank", params.CashAccountId)
	if err != nil {
		return nil, err
	}
	type row = sales.CustomerRefundSummary
	amount := func(r row) decimal.Decimal { return r.Amount }
	file, err := exportDocuments(ctx, s, documentExport[row]{
		title: "Pengembalian Dana Pelanggan", noun: "pengembalian", period: period, filters: append(append(filters, customer...), account...),
		columns: []listColumn[row]{
			codeColumn("Kode", func(r row) (*string, string) { return r.Number, r.DraftCode }),
			textColumn("Pelanggan", 36, func(r row) string { return r.Customer.Name }),
			dateColumnOf("Tanggal", func(r row) time.Time { return r.DocumentDate }),
			textColumn("Rekening Kas/Bank", 28, func(r row) string { return r.CashAccount.Name }),
			statusColumn(func(r row) string { return approvedCell(r.ApprovalState, documentStatusLabels[r.Status]) }),
			amountOf("Nominal", amount).totalled(amount),
		},
		ids:    request.Params.Ids,
		id:     func(r row) uuid.UUID { return r.ID },
		voided: func(r row) bool { return r.Status == finance.DocumentVoided },
		read: func(window core.Page) ([]row, int64, finance.ListSummary, error) {
			page, err := s.sales.CustomerRefunds().List(ctx, customerRefundFilter(ctx, params), window)
			return page.Items, page.Total, page.Summary, err
		},
	})
	if err != nil {
		return nil, err
	}
	return gen.ExportCustomerRefunds200ApplicationvndOpenxmlformatsOfficedocumentSpreadsheetmlSheetResponse{ReportExportApplicationvndOpenxmlformatsOfficedocumentSpreadsheetmlSheetResponse: file}, nil
}

func (s *Server) ExportCreditNotes(ctx context.Context, request gen.ExportCreditNotesRequestObject) (gen.ExportCreditNotesResponseObject, error) {
	params, err := listParamsOf[gen.ListCreditNotesParams](request.Params)
	if err != nil {
		return nil, err
	}
	period, filters := listNarrowing{
		dateLabel: "Tanggal Nota Kredit", from: params.DateFrom, to: params.DateTo,
		search: params.Search, queue: params.Queue, status: params.Status, mine: params.Mine, returned: params.Returned,
	}.lines()
	customer, err := s.customerLine(ctx, params.CustomerId)
	if err != nil {
		return nil, err
	}
	type row = sales.CreditNoteSummary
	total := func(n row) decimal.Decimal { return n.Total }
	file, err := exportDocuments(ctx, s, documentExport[row]{
		title: "Nota Kredit", noun: "nota kredit", period: period, filters: append(filters, customer...),
		columns: []listColumn[row]{
			codeColumn("Kode", func(n row) (*string, string) { return n.Number, n.DraftCode }),
			textColumn("Pelanggan", 36, func(n row) string { return n.Customer.Name }),
			dateColumnOf("Tanggal Nota Kredit", func(n row) time.Time { return n.DocumentDate }),
			textColumn("Faktur Penjualan", 22, func(n row) string { return n.SalesInvoice.Number }),
			statusColumn(func(n row) string { return approvedCell(n.ApprovalState, draftStatusCell(n.Status, n.Provisional)) }),
			amountOf("Total", total).totalled(total),
		},
		ids:    request.Params.Ids,
		id:     func(n row) uuid.UUID { return n.ID },
		voided: func(n row) bool { return n.Status == finance.DocumentVoided },
		read: func(window core.Page) ([]row, int64, finance.ListSummary, error) {
			page, err := s.sales.CreditNotes().List(ctx, creditNoteFilter(ctx, params), window)
			return page.Items, page.Total, page.Summary, err
		},
	})
	if err != nil {
		return nil, err
	}
	return gen.ExportCreditNotes200ApplicationvndOpenxmlformatsOfficedocumentSpreadsheetmlSheetResponse{ReportExportApplicationvndOpenxmlformatsOfficedocumentSpreadsheetmlSheetResponse: file}, nil
}

func (s *Server) ExportOpeningPayables(ctx context.Context, request gen.ExportOpeningPayablesRequestObject) (gen.ExportOpeningPayablesResponseObject, error) {
	params, err := listParamsOf[gen.ListOpeningPayablesParams](request.Params)
	if err != nil {
		return nil, err
	}
	period, filters := listNarrowing{
		dateLabel: "Tanggal saldo awal", from: params.DateFrom, to: params.DateTo,
		search: params.Search, queue: params.Queue, status: params.Status, mine: params.Mine, returned: params.Returned,
	}.lines()
	type row = procurement.OpeningPayableSummary
	total := func(d row) decimal.Decimal { return d.Total }
	file, err := exportDocuments(ctx, s, documentExport[row]{
		title: "Saldo Awal Utang", noun: "saldo awal", period: period, filters: filters,
		columns: []listColumn[row]{
			codeColumn("Kode", func(d row) (*string, string) { return d.Number, d.DraftCode }),
			dateColumnOf("Tanggal saldo awal", func(d row) time.Time { return d.DocumentDate }),
			countColumn("Jumlah tagihan", func(d row) int64 { return d.LineCount }),
			statusColumn(func(d row) string { return approvedCell(d.ApprovalState, documentStatusLabels[d.Status]) }),
			amountOf("Total", total).totalled(total),
		},
		ids:    request.Params.Ids,
		id:     func(d row) uuid.UUID { return d.ID },
		voided: func(d row) bool { return d.Status == finance.DocumentVoided },
		read: func(window core.Page) ([]row, int64, finance.ListSummary, error) {
			page, err := s.procurement.OpeningPayables().List(ctx, openingPayableFilter(ctx, params), window)
			return page.Items, page.Total, page.Summary, err
		},
	})
	if err != nil {
		return nil, err
	}
	return gen.ExportOpeningPayables200ApplicationvndOpenxmlformatsOfficedocumentSpreadsheetmlSheetResponse{ReportExportApplicationvndOpenxmlformatsOfficedocumentSpreadsheetmlSheetResponse: file}, nil
}

func (s *Server) ExportOpeningReceivables(ctx context.Context, request gen.ExportOpeningReceivablesRequestObject) (gen.ExportOpeningReceivablesResponseObject, error) {
	params, err := listParamsOf[gen.ListOpeningReceivablesParams](request.Params)
	if err != nil {
		return nil, err
	}
	period, filters := listNarrowing{
		dateLabel: "Tanggal saldo awal", from: params.DateFrom, to: params.DateTo,
		search: params.Search, queue: params.Queue, status: params.Status, mine: params.Mine, returned: params.Returned,
	}.lines()
	type row = sales.OpeningReceivableSummary
	total := func(d row) decimal.Decimal { return d.Total }
	columns := []listColumn[row]{
		codeColumn("Kode", func(d row) (*string, string) { return d.Number, d.DraftCode }),
		dateColumnOf("Tanggal saldo awal", func(d row) time.Time { return d.DocumentDate }),
		countColumn("Jumlah faktur", func(d row) int64 { return d.LineCount }),
	}
	columns = append(columns, overdueColumn(params.Queue, func(d row) *int { return d.DaysOverdue })...)
	columns = append(columns,
		statusColumn(func(d row) string { return approvedCell(d.ApprovalState, documentStatusLabels[d.Status]) }),
		amountOf("Total", total).totalled(total),
	)
	file, err := exportDocuments(ctx, s, documentExport[row]{
		title: "Saldo Awal Piutang", noun: "saldo awal", period: period, filters: filters, columns: columns,
		ids:    request.Params.Ids,
		id:     func(d row) uuid.UUID { return d.ID },
		voided: func(d row) bool { return d.Status == finance.DocumentVoided },
		read: func(window core.Page) ([]row, int64, finance.ListSummary, error) {
			page, err := s.sales.OpeningReceivables().List(ctx, openingReceivableFilter(ctx, params), window)
			return page.Items, page.Total, page.Summary, err
		},
	})
	if err != nil {
		return nil, err
	}
	return gen.ExportOpeningReceivables200ApplicationvndOpenxmlformatsOfficedocumentSpreadsheetmlSheetResponse{ReportExportApplicationvndOpenxmlformatsOfficedocumentSpreadsheetmlSheetResponse: file}, nil
}

// The same columns as the other list of money paid to a party; dupl cannot tell which fields fill them.
//
//nolint:dupl // two lists, one shape: the parts they could share already live in list_exports.go.
func (s *Server) ExportVendorPayments(ctx context.Context, request gen.ExportVendorPaymentsRequestObject) (gen.ExportVendorPaymentsResponseObject, error) {
	params, err := listParamsOf[gen.ListVendorPaymentsParams](request.Params)
	if err != nil {
		return nil, err
	}
	period, filters := listNarrowing{
		dateLabel: "Tanggal pembayaran", from: params.DateFrom, to: params.DateTo,
		search: params.Search, queue: params.Queue, status: params.Status, mine: params.Mine, returned: params.Returned,
	}.lines()
	vendor, err := s.vendorLine(ctx, params.VendorId)
	if err != nil {
		return nil, err
	}
	account, err := s.cashAccountLine(ctx, "Rekening Kas/Bank", params.CashAccountId)
	if err != nil {
		return nil, err
	}
	type row = procurement.VendorPaymentSummary
	cash := func(p row) decimal.Decimal { return p.TotalCash }
	file, err := exportDocuments(ctx, s, documentExport[row]{
		title: "Pembayaran Vendor", noun: "pembayaran", period: period, filters: append(append(filters, vendor...), account...),
		columns: []listColumn[row]{
			codeColumn("Kode", func(p row) (*string, string) { return p.Number, p.DraftCode }),
			textColumn("Vendor", 36, func(p row) string { return p.Vendor.Name }),
			dateColumnOf("Tanggal pembayaran", func(p row) time.Time { return p.DocumentDate }),
			textColumn("Rekening Kas/Bank", 28, func(p row) string { return p.CashAccount.Name }),
			statusColumn(func(p row) string { return approvedCell(p.ApprovalState, documentStatusLabels[p.Status]) }),
			amountOf("Total Tunai", cash).totalled(cash),
		},
		ids:    request.Params.Ids,
		id:     func(p row) uuid.UUID { return p.ID },
		voided: func(p row) bool { return p.Status == finance.DocumentVoided },
		read: func(window core.Page) ([]row, int64, finance.ListSummary, error) {
			page, err := s.procurement.VendorPayments().List(ctx, vendorPaymentFilter(ctx, params), window)
			return page.Items, page.Total, page.Summary, err
		},
	})
	if err != nil {
		return nil, err
	}
	return gen.ExportVendorPayments200ApplicationvndOpenxmlformatsOfficedocumentSpreadsheetmlSheetResponse{ReportExportApplicationvndOpenxmlformatsOfficedocumentSpreadsheetmlSheetResponse: file}, nil
}
