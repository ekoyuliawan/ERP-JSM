package sales

import (
	"context"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/core"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance"
)

func (s *service) FindDocuments(ctx context.Context, word string, types []core.DocumentType, limit int) ([]finance.FoundDocuments, error) {
	return finance.FindAmong(ctx, map[core.DocumentType]finance.DocumentFinder{
		core.DocumentTypeSalesInvoice:    findInvoices(core.DocumentTypeSalesInvoice, s.SalesInvoices()),
		core.DocumentTypeCustomerDeposit: findInvoices(core.DocumentTypeCustomerDeposit, s.CustomerDeposits()),
		core.DocumentTypeInvoiceHandover: func(ctx context.Context, word string, page core.Page) (finance.FoundDocuments, error) {
			list, err := s.InvoiceHandovers(ctx, InvoiceHandoverFilter{Search: word}, page)
			if err != nil {
				return finance.FoundDocuments{}, err
			}
			return finance.FoundIn(core.DocumentTypeInvoiceHandover, list.Total, list.Items, func(h InvoiceHandoverSummary) finance.FoundDocument {
				return finance.FoundDocument{
					ID: h.ID, Code: h.Number, Subject: h.Customer.Name, Date: h.HandoverDate, Total: h.Total,
					Currency: h.Currency, Voided: h.Status == HandoverCancelled,
				}
			}), nil
		},
		core.DocumentTypeCustomerPayment: func(ctx context.Context, word string, page core.Page) (finance.FoundDocuments, error) {
			list, err := s.CustomerPayments().List(ctx, CustomerPaymentFilter{Search: word}, page)
			if err != nil {
				return finance.FoundDocuments{}, err
			}
			return finance.FoundIn(core.DocumentTypeCustomerPayment, list.Total, list.Items, func(p CustomerPaymentSummary) finance.FoundDocument {
				return finance.FoundDocument{
					ID: p.ID, Code: finance.NumberOr(p.Number, p.DraftCode), Subject: p.Customer.Name, Date: p.DocumentDate,
					Total: p.CashReceived, Currency: p.Currency, Voided: p.Status == finance.DocumentVoided,
				}
			}), nil
		},
		core.DocumentTypeCreditNote: func(ctx context.Context, word string, page core.Page) (finance.FoundDocuments, error) {
			list, err := s.CreditNotes().List(ctx, CreditNoteFilter{Search: word}, page)
			if err != nil {
				return finance.FoundDocuments{}, err
			}
			return finance.FoundIn(core.DocumentTypeCreditNote, list.Total, list.Items, func(n CreditNoteSummary) finance.FoundDocument {
				return finance.FoundDocument{
					ID: n.ID, Code: finance.NumberOr(n.Number, n.DraftCode), Subject: n.Customer.Name, Date: n.DocumentDate,
					Total: n.Total, Currency: n.Currency, Voided: n.Status == finance.DocumentVoided,
				}
			}), nil
		},
		core.DocumentTypeCustomerRefund: func(ctx context.Context, word string, page core.Page) (finance.FoundDocuments, error) {
			list, err := s.CustomerRefunds().List(ctx, CustomerRefundFilter{Search: word}, page)
			if err != nil {
				return finance.FoundDocuments{}, err
			}
			return finance.FoundIn(core.DocumentTypeCustomerRefund, list.Total, list.Items, func(r CustomerRefundSummary) finance.FoundDocument {
				return finance.FoundDocument{
					ID: r.ID, Code: finance.NumberOr(r.Number, r.DraftCode), Subject: r.Customer.Name, Date: r.DocumentDate,
					Total: r.Amount, Currency: r.Currency, Voided: r.Status == finance.DocumentVoided,
				}
			}), nil
		},
		core.DocumentTypeOpeningReceivable: func(ctx context.Context, word string, page core.Page) (finance.FoundDocuments, error) {
			list, err := s.OpeningReceivables().List(ctx, OpeningReceivableFilter{Search: word}, page)
			if err != nil {
				return finance.FoundDocuments{}, err
			}
			return finance.FoundIn(core.DocumentTypeOpeningReceivable, list.Total, list.Items, func(o OpeningReceivableSummary) finance.FoundDocument {
				return finance.FoundDocument{
					ID: o.ID, Code: finance.NumberOr(o.Number, o.DraftCode), Date: o.DocumentDate, Total: o.Total,
					Currency: o.Currency, Voided: o.Status == finance.DocumentVoided,
				}
			}), nil
		},
	}, word, types, limit)
}

func findInvoices(docType core.DocumentType, documents InvoiceDocuments) finance.DocumentFinder {
	return func(ctx context.Context, word string, page core.Page) (finance.FoundDocuments, error) {
		list, err := documents.List(ctx, SalesInvoiceFilter{Search: word}, page)
		if err != nil {
			return finance.FoundDocuments{}, err
		}
		return finance.FoundIn(docType, list.Total, list.Items, func(i SalesInvoiceSummary) finance.FoundDocument {
			return finance.FoundDocument{
				ID: i.ID, Code: finance.NumberOr(i.Number, i.DraftCode), Subject: i.Customer.Name, Date: i.InvoiceDate,
				Total: i.Total, Currency: i.Currency, Voided: i.Status == finance.DocumentVoided,
			}
		}), nil
	}
}
