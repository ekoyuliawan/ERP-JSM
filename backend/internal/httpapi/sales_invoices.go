package httpapi

import (
	"context"
	"time"

	"github.com/google/uuid"
	openapi_types "github.com/oapi-codegen/runtime/types"
	"github.com/shopspring/decimal"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/httpapi/gen"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/core"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/sales"
)

func (s *Server) CreateSalesInvoice(ctx context.Context, request gen.CreateSalesInvoiceRequestObject) (gen.CreateSalesInvoiceResponseObject, error) {
	user, err := currentUser(ctx)
	if err != nil {
		return nil, err
	}
	if request.Body == nil {
		return nil, errMissingBody
	}
	draft, err := salesInvoiceDraftOf(*request.Body)
	if err != nil {
		return nil, err
	}
	created, err := s.sales.SalesInvoices().Create(ctx, user.ID, draft)
	if err != nil {
		return nil, err
	}
	return gen.CreateSalesInvoice201JSONResponse(toSalesInvoice(created)), nil
}

func (s *Server) GetSalesInvoice(ctx context.Context, request gen.GetSalesInvoiceRequestObject) (gen.GetSalesInvoiceResponseObject, error) {
	invoice, err := s.sales.SalesInvoices().Get(ctx, request.SalesInvoiceId)
	if err != nil {
		return nil, err
	}
	return gen.GetSalesInvoice200JSONResponse(toSalesInvoice(invoice)), nil
}

func (s *Server) UpdateSalesInvoice(ctx context.Context, request gen.UpdateSalesInvoiceRequestObject) (gen.UpdateSalesInvoiceResponseObject, error) {
	user, err := currentUser(ctx)
	if err != nil {
		return nil, err
	}
	if request.Body == nil {
		return nil, errMissingBody
	}
	body := request.Body
	draft, err := salesInvoiceDraftOf(gen.SalesInvoiceInput{
		CustomerId: body.CustomerId, InvoiceDate: body.InvoiceDate, DueDate: body.DueDate,
		CustomerReference: body.CustomerReference, Notes: body.Notes, Lines: body.Lines, Deposits: body.Deposits,
		Subject: body.Subject, ServicePeriodFrom: body.ServicePeriodFrom, ServicePeriodTo: body.ServicePeriodTo,
		PpnCollectedByCustomer: body.PpnCollectedByCustomer,
	})
	if err != nil {
		return nil, err
	}
	updated, err := s.sales.SalesInvoices().Update(ctx, user.ID, request.SalesInvoiceId, draft, body.Version)
	if err != nil {
		return nil, err
	}
	return gen.UpdateSalesInvoice200JSONResponse(toSalesInvoice(updated)), nil
}

// ppnCollectedByCustomer is flag, which is never read as false when left out: it decides what the
// Customer is billed.
func ppnCollectedByCustomer(flag *bool) (bool, error) {
	if flag == nil {
		return false, &core.ValidationError{Fields: []core.FieldError{{Field: "ppn_collected_by_customer", Message: "wajib diisi"}}}
	}
	return *flag, nil
}

func salesInvoiceDraftOf(body gen.SalesInvoiceInput) (sales.SalesInvoiceDraft, error) {
	collected, err := ppnCollectedByCustomer(body.PpnCollectedByCustomer)
	if err != nil {
		return sales.SalesInvoiceDraft{}, err
	}
	lines := make([]sales.SalesInvoiceLineInput, 0, len(body.Lines))
	for _, l := range body.Lines {
		lines = append(lines, sales.SalesInvoiceLineInput{
			ItemID:       valueOfOptionalID(l.ItemId),
			Description:  valueOr(l.Description),
			Quantity:     nullDecimalOf(l.Quantity),
			UnitPrice:    nullDecimalOf(l.UnitPrice),
			TaxCodeID:    l.TaxCodeId,
			CostCenterID: l.CostCenterId,
		})
	}
	var deposits []sales.CustomerDepositInput
	if body.Deposits != nil {
		deposits = mapSlice(*body.Deposits, func(d gen.CustomerDepositDeductionInput) sales.CustomerDepositInput {
			return sales.CustomerDepositInput{CustomerDepositID: d.CustomerDepositId, Amount: d.Amount}
		})
	}
	return sales.SalesInvoiceDraft{
		PPNCollectedByCustomer: collected,

		Deposits:          deposits,
		CustomerID:        body.CustomerId,
		InvoiceDate:       body.InvoiceDate.Time,
		DueDate:           body.DueDate.Time,
		CustomerReference: valueOr(body.CustomerReference),
		Notes:             valueOr(body.Notes),
		Subject:           valueOr(body.Subject),
		ServicePeriod:     sales.ServicePeriod{From: dateOrZero(body.ServicePeriodFrom), To: dateOrZero(body.ServicePeriodTo)},
		Lines:             lines,
	}, nil
}

func toSalesInvoice(i sales.SalesInvoice) gen.SalesInvoice {
	lines := make([]gen.SalesInvoiceLine, 0, len(i.Lines))
	for _, l := range i.Lines {
		line := gen.SalesInvoiceLine{
			LineNo:      int(l.LineNo),
			Incomplete:  l.Incomplete,
			Description: l.Description,
			Quantity:    optionalDecimal(l.Quantity),
			Unit:        l.Unit,
			UnitPrice:   optionalDecimal(l.UnitPrice),
			Amount:      optionalDecimal(l.Amount),
			DppAmount:   optionalDecimal(l.DPPAmount),
			PpnAmount:   optionalDecimal(l.PPNAmount),
			Cancelled:   l.Cancelled,
		}
		// A line without its Item yet has no Revenue Account either.
		if l.Item.ID != uuid.Nil {
			line.Item = &gen.ItemRef{Id: l.Item.ID, Code: l.Item.Code, Name: l.Item.Name}
			account := toAccountRef(l.RevenueAccount)
			line.RevenueAccount = &account
		}
		if l.TaxCode != nil {
			ref := toTaxCodeRef(*l.TaxCode)
			line.TaxCode = &ref
		}
		if l.CostCenter != nil {
			ref := toCostCenterRef(*l.CostCenter)
			line.CostCenter = &ref
		}
		lines = append(lines, line)
	}
	out := gen.SalesInvoice{
		Id:                i.ID,
		DraftCode:         i.DraftCode,
		Number:            i.Number,
		Status:            gen.DocumentStatus(i.Status),
		ApprovalState:     approvalStateOf(i.ApprovalState),
		Provisional:       i.Provisional,
		Customer:          gen.CustomerRef{Id: i.Customer.ID, Code: i.Customer.Code, Name: i.Customer.Name},
		InvoiceDate:       openapi_types.Date{Time: i.InvoiceDate},
		DueDate:           openapi_types.Date{Time: i.DueDate},
		CustomerReference: optionalString(i.CustomerReference),
		Notes:             optionalString(i.Notes),
		Subject:           optionalString(i.Subject),
		Currency:          toCurrency(i.Currency),
		ExchangeRate:      i.ExchangeRate,
		Lines:             lines,
		Subtotal:          i.Subtotal,
		TotalDpp:          i.TotalDPP,
		TotalPpn:          i.TotalPPN,
		Total:             i.Total,
		EstimatedPph23:    i.EstimatedPPh23,
		Version:           int(i.Version),
		BilledCustomer:    toBilledCustomer(i.BilledCustomer),
		PaymentTerm:       toInvoicePaymentTerm(i.PaymentTerm),
		TaxInvoice:        toTaxInvoice(i.TaxInvoice),
		Settlement:        toSettlement(i.Settlement),
		Trail:             toDocumentTrail(i.Trail),

		TotalAfterCreditNotes: i.TotalAfterCreditNotes,

		Deposits: mapSlice(i.Deposits, func(d sales.SalesInvoiceDeposit) gen.CustomerDepositDeduction {
			return gen.CustomerDepositDeduction{
				CustomerDepositId: d.CustomerDepositID, Number: d.Number, Amount: d.Amount,
				PpnAmount: d.PPNAmount, Pph23Amount: d.PPh23Amount,
				PpnCollectedByCustomer: d.PPNCollectedByCustomer,
			}
		}),
		TotalDeposit:    i.TotalDeposit,
		TotalDepositPpn: i.TotalDepositPPN,
		NetTotal:        i.NetTotal,

		VatCollector:           gen.VATCollector(i.VATCollector),
		PpnCollectedByCustomer: i.PPNCollectedByCustomer,
		PpnCollected:           i.PPNCollected,
	}
	if i.ServicePeriod != nil {
		out.ServicePeriodFrom = &openapi_types.Date{Time: i.ServicePeriod.From}
		out.ServicePeriodTo = &openapi_types.Date{Time: i.ServicePeriod.To}
	}
	return out
}

func (s *Server) ListOpenCustomerDeposits(ctx context.Context, request gen.ListOpenCustomerDepositsRequestObject) (gen.ListOpenCustomerDepositsResponseObject, error) {
	deposits, err := s.sales.OpenCustomerDeposits(ctx, request.Params.CustomerId)
	if err != nil {
		return nil, err
	}
	items := mapSlice(deposits, func(d sales.OpenCustomerDeposit) gen.OpenCustomerDeposit {
		out := gen.OpenCustomerDeposit{
			Id: d.ID, Number: d.Number, Description: d.Description, InvoiceDate: openapi_types.Date{Time: d.InvoiceDate},
			Amount: d.Amount, PpnAmount: d.PPNAmount, Pph23Amount: d.PPh23Amount,
			Remaining: d.Remaining, RemainingPpn: d.RemainingPPN, RemainingPph23: d.RemainingPPh23,
			PpnCollectedByCustomer: d.PPNCollectedByCustomer,
		}
		if d.PaidOn != nil {
			out.PaidOn = &openapi_types.Date{Time: *d.PaidOn}
		}
		return out
	})
	return gen.ListOpenCustomerDeposits200JSONResponse{Items: items}, nil
}

// toInvoiceCustomer is a Customer as a document form previews it.
func toInvoiceCustomer(c sales.InvoiceCustomer) gen.InvoiceCustomer {
	return gen.InvoiceCustomer{
		Id: c.ID, Code: c.Code, Name: c.Name, Npwp: c.NPWP, Nitku: c.NITKU, BillingAddress: c.BillingAddress, PaymentTerm: toPaymentTermRef(c.PaymentTerm),
		WithholdsPph23: c.WithholdsPPh23,
		VatCollector:   gen.VATCollector(c.VATCollector),
	}
}

// toInvoiceTaxCode is a Tax Code as a document form previews it.
func toInvoiceTaxCode(t finance.TaxCodeRef) gen.InvoiceTaxCode {
	return gen.InvoiceTaxCode{
		Id: t.ID, Code: t.Code, Name: t.Name,
		DppNumerator: int(t.DPPNumerator), DppDenominator: int(t.DPPDenominator), PpnRate: t.PPNRate, Pph23Rate: t.PPh23Rate,
	}
}

func taxInvoiceRecordOf(body *gen.TaxInvoiceInput) finance.TaxInvoiceInput {
	return taxInvoiceInputOf(&body.Number, &body.Date, body.FirstDate)
}

func toTaxInvoice(t *finance.TaxInvoice) *gen.TaxInvoice {
	if t == nil {
		return nil
	}
	return &gen.TaxInvoice{
		Number: t.Number, Date: openapi_types.Date{Time: t.Date}, FirstDate: openapi_types.Date{Time: t.FirstDate},
		RecordedAt: t.RecordedAt, RecordedBy: *toUserRef(t.RecordedBy),
	}
}

// dateOrZero is d, or the zero time for none.
func dateOrZero(d *openapi_types.Date) time.Time {
	if d == nil {
		return time.Time{}
	}
	return d.Time
}

func optionalDate(d *time.Time) *openapi_types.Date {
	if d == nil {
		return nil
	}
	return &openapi_types.Date{Time: *d}
}

func optionalJournalEntry(e *finance.JournalEntry) *gen.JournalEntry {
	if e == nil {
		return nil
	}
	entry := toJournalEntry(*e)
	return &entry
}

func (s *Server) DeleteSalesInvoice(ctx context.Context, request gen.DeleteSalesInvoiceRequestObject) (gen.DeleteSalesInvoiceResponseObject, error) {
	user, err := currentUser(ctx)
	if err != nil {
		return nil, err
	}
	if err := s.sales.SalesInvoices().Delete(ctx, user.ID, request.SalesInvoiceId, request.Params.Version); err != nil {
		return nil, err
	}
	return gen.DeleteSalesInvoice204Response{}, nil
}

func (s *Server) GetSalesInvoiceFormOptions(ctx context.Context, _ gen.GetSalesInvoiceFormOptionsRequestObject) (gen.GetSalesInvoiceFormOptionsResponseObject, error) {
	options, err := s.sales.SalesInvoices().FormOptions(ctx)
	if err != nil {
		return nil, err
	}
	body := gen.SalesInvoiceFormOptions{
		Currency:    toCurrency(options.Currency),
		Items:       make([]gen.InvoiceItem, 0, len(options.Items)),
		CostCenters: make([]gen.CostCenterRef, 0, len(options.CostCenters)),
	}
	body.Customers = mapSlice(options.Customers, toInvoiceCustomer)
	for _, i := range options.Items {
		body.Items = append(body.Items, gen.InvoiceItem{
			Id: i.ID, Code: i.Code, Name: i.Name, Unit: i.Unit, DefaultTaxCodeId: i.DefaultTaxCodeID,
		})
	}
	body.TaxCodes = mapSlice(options.TaxCodes, toInvoiceTaxCode)
	for _, c := range options.CostCenters {
		body.CostCenters = append(body.CostCenters, toCostCenterRef(c))
	}
	return gen.GetSalesInvoiceFormOptions200JSONResponse(body), nil
}

func (s *Server) ListSalesInvoices(ctx context.Context, request gen.ListSalesInvoicesRequestObject) (gen.ListSalesInvoicesResponseObject, error) {
	page, err := listInvoices(ctx, s.sales.SalesInvoices(), salesInvoiceSteps, request.Params)
	if err != nil {
		return nil, err
	}
	return gen.ListSalesInvoices200JSONResponse(page), nil
}

// listInvoices is one page of a kind of bill to a Customer; both kinds ask and answer alike.
func listInvoices(ctx context.Context, docs sales.InvoiceDocuments, steps stepPermissions, params gen.ListSalesInvoicesParams) (gen.SalesInvoicePage, error) {
	window, err := pageOf(params.Page, params.PageSize)
	if err != nil {
		return gen.SalesInvoicePage{}, err
	}
	filter := salesInvoiceFilter(ctx, params, steps)
	page, err := docs.List(ctx, filter, window)
	if err != nil {
		return gen.SalesInvoicePage{}, err
	}
	items := make([]gen.SalesInvoiceSummary, 0, len(page.Items))
	for _, i := range page.Items {
		outstanding, settlementStatus := standingFields(i.Settlement)
		items = append(items, gen.SalesInvoiceSummary{
			Returned:           i.Returned,
			Provisional:        i.Provisional,
			Id:                 i.ID,
			DraftCode:          i.DraftCode,
			Number:             i.Number,
			Status:             gen.DocumentStatus(i.Status),
			ApprovalState:      approvalStateOf(i.ApprovalState),
			Customer:           gen.CustomerRef{Id: i.Customer.ID, Code: i.Customer.Code, Name: i.Customer.Name},
			InvoiceDate:        openapi_types.Date{Time: i.InvoiceDate},
			DueDate:            openapi_types.Date{Time: i.DueDate},
			Currency:           toCurrency(i.Currency),
			Total:              i.Total,
			TaxInvoiceNumber:   i.TaxInvoiceNumber,
			AwaitingTaxInvoice: i.AwaitingTaxInvoice,
			Outstanding:        outstanding,
			SettlementStatus:   settlementStatus,
			DaysOverdue:        i.DaysOverdue,
		})
	}
	return gen.SalesInvoicePage{Items: items, Total: int(page.Total), Summary: toListSummary(page.Summary)}, nil
}

func (s *Server) GetSalesInvoiceFilterOptions(ctx context.Context, _ gen.GetSalesInvoiceFilterOptionsRequestObject) (gen.GetSalesInvoiceFilterOptionsResponseObject, error) {
	customers, err := s.sales.AllCustomers(ctx)
	if err != nil {
		return nil, err
	}
	body := gen.SalesInvoiceFilterOptions{Customers: make([]gen.CustomerRef, 0, len(customers))}
	for _, c := range customers {
		body.Customers = append(body.Customers, gen.CustomerRef{Id: c.ID, Code: c.Code, Name: c.Name})
	}
	return gen.GetSalesInvoiceFilterOptions200JSONResponse(body), nil
}

func toBilledCustomer(c *sales.BilledCustomer) *gen.BilledCustomer {
	if c == nil {
		return nil
	}
	return &gen.BilledCustomer{Name: c.Name, Npwp: c.NPWP, Nitku: c.NITKU, BillingAddress: c.BillingAddress}
}

func optionalUserRef(u *core.UserRef) *gen.UserRef {
	if u == nil {
		return nil
	}
	return toUserRef(*u)
}

func (s *Server) SubmitSalesInvoice(ctx context.Context, request gen.SubmitSalesInvoiceRequestObject) (gen.SubmitSalesInvoiceResponseObject, error) {
	return transition(ctx, request.SalesInvoiceId, request.Body, s.sales.SalesInvoices().Submit, func(i sales.SalesInvoice) gen.SubmitSalesInvoiceResponseObject {
		return gen.SubmitSalesInvoice200JSONResponse(toSalesInvoice(i))
	})
}

func (s *Server) RecordSalesInvoiceTaxInvoice(ctx context.Context, request gen.RecordSalesInvoiceTaxInvoiceRequestObject) (gen.RecordSalesInvoiceTaxInvoiceResponseObject, error) {
	recorded, err := recordInvoiceTaxInvoice(ctx, s.sales.SalesInvoices(), request.SalesInvoiceId, request.Body)
	if err != nil {
		return nil, err
	}
	return gen.RecordSalesInvoiceTaxInvoice200JSONResponse(toSalesInvoice(recorded)), nil
}

func recordInvoiceTaxInvoice(ctx context.Context, docs sales.InvoiceDocuments, id uuid.UUID, body *gen.TaxInvoiceInput) (sales.SalesInvoice, error) {
	user, err := currentUser(ctx)
	if err != nil {
		return sales.SalesInvoice{}, err
	}
	if body == nil {
		return sales.SalesInvoice{}, errMissingBody
	}
	return docs.RecordTaxInvoice(ctx, user.ID, id, taxInvoiceRecordOf(body))
}

func (s *Server) ApproveSalesInvoice(ctx context.Context, request gen.ApproveSalesInvoiceRequestObject) (gen.ApproveSalesInvoiceResponseObject, error) {
	return transition(ctx, request.SalesInvoiceId, request.Body, s.sales.SalesInvoices().Approve, func(i sales.SalesInvoice) gen.ApproveSalesInvoiceResponseObject {
		return gen.ApproveSalesInvoice200JSONResponse(toSalesInvoice(i))
	})
}

func (s *Server) ReturnSalesInvoiceToDraft(ctx context.Context, request gen.ReturnSalesInvoiceToDraftRequestObject) (gen.ReturnSalesInvoiceToDraftResponseObject, error) {
	return returnToDraft(ctx, request.SalesInvoiceId, request.Body, s.sales.SalesInvoices().ReturnToDraft, func(i sales.SalesInvoice) gen.ReturnSalesInvoiceToDraftResponseObject {
		return gen.ReturnSalesInvoiceToDraft200JSONResponse(toSalesInvoice(i))
	})
}

func (s *Server) PostSalesInvoice(ctx context.Context, request gen.PostSalesInvoiceRequestObject) (gen.PostSalesInvoiceResponseObject, error) {
	return transition(ctx, request.SalesInvoiceId, request.Body, s.sales.SalesInvoices().Post, func(i sales.SalesInvoice) gen.PostSalesInvoiceResponseObject {
		return gen.PostSalesInvoice200JSONResponse(toSalesInvoice(i))
	})
}

func (s *Server) VoidSalesInvoice(ctx context.Context, request gen.VoidSalesInvoiceRequestObject) (gen.VoidSalesInvoiceResponseObject, error) {
	return voidDocument(ctx, request.SalesInvoiceId, (*gen.DocumentVoidRequest)(request.Body), s.sales.SalesInvoices().Void, func(i sales.SalesInvoice) gen.VoidSalesInvoiceResponseObject {
		return gen.VoidSalesInvoice200JSONResponse(toSalesInvoice(i))
	})
}

// salesInvoiceFilter is what the list and its export keep.
func salesInvoiceFilter(ctx context.Context, p gen.ListSalesInvoicesParams, steps stepPermissions) sales.SalesInvoiceFilter {
	return sales.SalesInvoiceFilter{
		Own:                ownFilterOf(ctx, p.Mine, p.Returned, steps),
		CustomerID:         p.CustomerId,
		Status:             documentStatusOf(p.Status),
		InvoiceDateFrom:    dateOf(p.InvoiceDateFrom),
		InvoiceDateTo:      dateOf(p.InvoiceDateTo),
		DueDateFrom:        dateOf(p.DueDateFrom),
		DueDateTo:          dateOf(p.DueDateTo),
		TaxInvoiceRecorded: p.TaxInvoiceRecorded,
		SettlementStatus:   settlementStatusOf(p.SettlementStatus),
		Queue:              documentQueueOf(p.Queue),
		Search:             textOf(p.Search),
		Sort:               textOf(p.Sort),
	}
}

func (s *Server) ListLastPrices(ctx context.Context, request gen.ListLastPricesRequestObject) (gen.ListLastPricesResponseObject, error) {
	prices, err := s.sales.LastPrices(ctx, request.Params.CustomerId)
	if err != nil {
		return nil, err
	}
	items := mapSlice(prices, func(p sales.LastPrice) gen.LastPrice {
		return gen.LastPrice{
			ItemId: p.ItemID, Unit: p.Unit, UnitPrice: p.UnitPrice,
			InvoiceId: p.InvoiceID, InvoiceNumber: p.InvoiceNumber, InvoiceDate: openapi_types.Date{Time: p.InvoiceDate},
		}
	})
	return gen.ListLastPrices200JSONResponse{Items: items}, nil
}

func (s *Server) ReviewSalesInvoice(ctx context.Context, request gen.ReviewSalesInvoiceRequestObject) (gen.ReviewSalesInvoiceResponseObject, error) {
	review, err := s.sales.ReviewSalesInvoice(ctx, request.SalesInvoiceId)
	if err != nil {
		return nil, err
	}
	differences := mapSlice(review.PriceDifferences, func(d sales.PriceDifference) gen.PriceDifference {
		return gen.PriceDifference{
			LineNo: int(d.LineNo), ItemName: d.ItemName, UnitPrice: d.UnitPrice, LastPrice: d.LastPrice,
			Percent: d.Percent, Invoice: toReviewedInvoice(d.Invoice),
		}
	})
	return gen.ReviewSalesInvoice200JSONResponse{
		PeriodOpen:           review.PeriodOpen,
		CustomerNpwpRecorded: review.CustomerNPWPRecorded,
		PoMissingUsual:       review.POMissingUsual,
		PriceDifferences:     differences,
		PoUsed:               mapSlice(review.POUsed, toReviewedInvoice),
		Duplicates:           mapSlice(review.Duplicates, toReviewedInvoice),
		DepositTaxDifferences: mapSlice(review.DepositTaxDifferences, func(d sales.DepositTaxDifference) gen.DepositTaxDifference {
			return gen.DepositTaxDifference{
				CustomerDepositId: d.CustomerDepositID, Number: d.Number, TaxCode: d.TaxCode, LineTaxCode: d.LineTaxCode,
				LineNos: mapSlice(d.LineNos, func(n int32) int { return int(n) }),
			}
		}),
	}, nil
}

func toReviewedInvoice(i sales.ReviewedInvoice) gen.ReviewedInvoice {
	return gen.ReviewedInvoice{Id: i.ID, Code: i.Code, InvoiceDate: openapi_types.Date{Time: i.InvoiceDate}}
}

// nullDecimalOf is a number a request may leave out.
func nullDecimalOf(d *decimal.Decimal) decimal.NullDecimal {
	if d == nil {
		return decimal.NullDecimal{}
	}
	return decimal.NewNullDecimal(*d)
}

func optionalDecimal(d decimal.NullDecimal) *decimal.Decimal {
	if !d.Valid {
		return nil
	}
	return &d.Decimal
}

func valueOfOptionalID(id *uuid.UUID) uuid.UUID {
	if id == nil {
		return uuid.Nil
	}
	return *id
}
