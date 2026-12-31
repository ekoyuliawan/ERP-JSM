package finance

import (
	"context"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/core"
)

func (s *service) FindDocuments(ctx context.Context, word string, types []core.DocumentType, limit int) ([]FoundDocuments, error) {
	return FindAmong(ctx, map[core.DocumentType]DocumentFinder{
		core.DocumentTypeCashReceipt:      findCashMovements(core.DocumentTypeCashReceipt, s.CashReceipts()),
		core.DocumentTypeCashDisbursement: findCashMovements(core.DocumentTypeCashDisbursement, s.CashDisbursements()),
		core.DocumentTypeCashTransfer: func(ctx context.Context, word string, page core.Page) (FoundDocuments, error) {
			list, err := s.CashTransfers().List(ctx, CashTransferFilter{Search: word}, page)
			if err != nil {
				return FoundDocuments{}, err
			}
			return FoundIn(core.DocumentTypeCashTransfer, list.Total, list.Items, func(t CashTransferSummary) FoundDocument {
				return FoundDocument{
					ID: t.ID, Code: NumberOr(t.Number, t.DraftCode), Date: t.DocumentDate, Total: t.Amount, Currency: t.Currency,
					Subject: t.SourceCashAccount.Name + " ke " + t.DestinationCashAccount.Name, Voided: t.Status == DocumentVoided,
				}
			}), nil
		},
		core.DocumentTypeManualJournal: func(ctx context.Context, word string, page core.Page) (FoundDocuments, error) {
			list, err := s.ManualJournals().List(ctx, ManualJournalFilter{Search: word}, page)
			if err != nil {
				return FoundDocuments{}, err
			}
			return FoundIn(core.DocumentTypeManualJournal, list.Total, list.Items, func(j ManualJournalSummary) FoundDocument {
				return FoundDocument{
					ID: j.ID, Code: NumberOr(j.Number, j.DraftCode), Subject: j.Description, Date: j.JournalDate,
					Total: j.TotalDebit, Currency: j.Currency, Voided: j.Status == DocumentVoided,
				}
			}), nil
		},
	}, word, types, limit)
}

func findCashMovements(docType core.DocumentType, movements CashMovements) DocumentFinder {
	return func(ctx context.Context, word string, page core.Page) (FoundDocuments, error) {
		list, err := movements.List(ctx, CashMovementFilter{Search: word}, page)
		if err != nil {
			return FoundDocuments{}, err
		}
		return FoundIn(docType, list.Total, list.Items, func(m CashMovementSummary) FoundDocument {
			return FoundDocument{
				ID: m.ID, Code: NumberOr(m.Number, m.DraftCode), Subject: m.Counterparty, Date: m.DocumentDate,
				Total: m.NetTotal, Currency: m.Currency, Voided: m.Status == DocumentVoided,
			}
		}), nil
	}
}
