package procurement

import (
	"context"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/core"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance"
)

func (s *service) FindDocuments(ctx context.Context, word string, types []core.DocumentType, limit int) ([]finance.FoundDocuments, error) {
	return finance.FindAmong(ctx, map[core.DocumentType]finance.DocumentFinder{
		core.DocumentTypeAPBill:        findBills(core.DocumentTypeAPBill, s.APBills()),
		core.DocumentTypeVendorDeposit: findBills(core.DocumentTypeVendorDeposit, s.VendorDeposits()),
		core.DocumentTypeVendorPayment: func(ctx context.Context, word string, page core.Page) (finance.FoundDocuments, error) {
			list, err := s.VendorPayments().List(ctx, VendorPaymentFilter{Search: word}, page)
			if err != nil {
				return finance.FoundDocuments{}, err
			}
			return finance.FoundIn(core.DocumentTypeVendorPayment, list.Total, list.Items, func(p VendorPaymentSummary) finance.FoundDocument {
				return finance.FoundDocument{
					ID: p.ID, Code: finance.NumberOr(p.Number, p.DraftCode), Subject: p.Vendor.Name, Date: p.DocumentDate,
					Total: p.TotalCash, Currency: p.Currency, Voided: p.Status == finance.DocumentVoided,
				}
			}), nil
		},
		core.DocumentTypeOpeningPayable: func(ctx context.Context, word string, page core.Page) (finance.FoundDocuments, error) {
			list, err := s.OpeningPayables().List(ctx, OpeningPayableFilter{Search: word}, page)
			if err != nil {
				return finance.FoundDocuments{}, err
			}
			return finance.FoundIn(core.DocumentTypeOpeningPayable, list.Total, list.Items, func(o OpeningPayableSummary) finance.FoundDocument {
				return finance.FoundDocument{
					ID: o.ID, Code: finance.NumberOr(o.Number, o.DraftCode), Date: o.DocumentDate, Total: o.Total,
					Currency: o.Currency, Voided: o.Status == finance.DocumentVoided,
				}
			}), nil
		},
	}, word, types, limit)
}

func findBills(docType core.DocumentType, documents BillDocuments) finance.DocumentFinder {
	return func(ctx context.Context, word string, page core.Page) (finance.FoundDocuments, error) {
		list, err := documents.List(ctx, APBillFilter{Search: word}, page)
		if err != nil {
			return finance.FoundDocuments{}, err
		}
		return finance.FoundIn(docType, list.Total, list.Items, func(b APBillSummary) finance.FoundDocument {
			return finance.FoundDocument{
				ID: b.ID, Code: finance.NumberOr(b.Number, b.DraftCode), Subject: b.Vendor.Name, Date: b.PostingDate,
				Total: b.Total, Currency: b.Currency, Voided: b.Status == finance.DocumentVoided,
			}
		}), nil
	}
}
