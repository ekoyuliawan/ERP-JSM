package httpapi

import (
	"context"

	"github.com/google/uuid"
	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/httpapi/gen"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/procurement"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/sales"
)

// previewJournal answers the Journal Entry posting the SUBMITTED document id of type t would
// write. Each Source Document's own route holds its read Permission.
func previewJournal[R any](
	ctx context.Context, s *Server, t finance.JournalSourceType, id uuid.UUID, respond func(gen.JournalPreview) R,
) (R, error) {
	var none R
	preview, err := s.finance.PreviewDocument(ctx, t, id)
	if err != nil {
		return none, err
	}
	return respond(gen.JournalPreview{
		EntryDate: openapi_types.Date{Time: preview.EntryDate},
		Lines:     mapSlice(preview.Lines, toJournalEntryLine),
	}), nil
}

func (s *Server) PreviewCustomerDepositJournal(ctx context.Context, request gen.PreviewCustomerDepositJournalRequestObject) (gen.PreviewCustomerDepositJournalResponseObject, error) {
	return previewJournal(ctx, s, sales.JournalSourceCustomerDeposit, request.CustomerDepositId, func(p gen.JournalPreview) gen.PreviewCustomerDepositJournalResponseObject {
		return gen.PreviewCustomerDepositJournal200JSONResponse(p)
	})
}

func (s *Server) PreviewSalesInvoiceJournal(ctx context.Context, request gen.PreviewSalesInvoiceJournalRequestObject) (gen.PreviewSalesInvoiceJournalResponseObject, error) {
	return previewJournal(ctx, s, sales.JournalSourceSalesInvoice, request.SalesInvoiceId, func(p gen.JournalPreview) gen.PreviewSalesInvoiceJournalResponseObject {
		return gen.PreviewSalesInvoiceJournal200JSONResponse(p)
	})
}

func (s *Server) PreviewAPBillJournal(ctx context.Context, request gen.PreviewAPBillJournalRequestObject) (gen.PreviewAPBillJournalResponseObject, error) {
	return previewJournal(ctx, s, procurement.JournalSourceAPBill, request.ApBillId, func(p gen.JournalPreview) gen.PreviewAPBillJournalResponseObject {
		return gen.PreviewAPBillJournal200JSONResponse(p)
	})
}

func (s *Server) PreviewVendorDepositJournal(ctx context.Context, request gen.PreviewVendorDepositJournalRequestObject) (gen.PreviewVendorDepositJournalResponseObject, error) {
	return previewJournal(ctx, s, procurement.JournalSourceVendorDeposit, request.VendorDepositId, func(p gen.JournalPreview) gen.PreviewVendorDepositJournalResponseObject {
		return gen.PreviewVendorDepositJournal200JSONResponse(p)
	})
}

func (s *Server) PreviewOpeningReceivableJournal(ctx context.Context, request gen.PreviewOpeningReceivableJournalRequestObject) (gen.PreviewOpeningReceivableJournalResponseObject, error) {
	return previewJournal(ctx, s, sales.JournalSourceOpeningReceivable, request.OpeningReceivableId, func(p gen.JournalPreview) gen.PreviewOpeningReceivableJournalResponseObject {
		return gen.PreviewOpeningReceivableJournal200JSONResponse(p)
	})
}

func (s *Server) PreviewOpeningPayableJournal(ctx context.Context, request gen.PreviewOpeningPayableJournalRequestObject) (gen.PreviewOpeningPayableJournalResponseObject, error) {
	return previewJournal(ctx, s, procurement.JournalSourceOpeningPayable, request.OpeningPayableId, func(p gen.JournalPreview) gen.PreviewOpeningPayableJournalResponseObject {
		return gen.PreviewOpeningPayableJournal200JSONResponse(p)
	})
}

func (s *Server) PreviewCustomerPaymentJournal(ctx context.Context, request gen.PreviewCustomerPaymentJournalRequestObject) (gen.PreviewCustomerPaymentJournalResponseObject, error) {
	return previewJournal(ctx, s, sales.JournalSourceCustomerPayment, request.CustomerPaymentId, func(p gen.JournalPreview) gen.PreviewCustomerPaymentJournalResponseObject {
		return gen.PreviewCustomerPaymentJournal200JSONResponse(p)
	})
}

func (s *Server) PreviewVendorPaymentJournal(ctx context.Context, request gen.PreviewVendorPaymentJournalRequestObject) (gen.PreviewVendorPaymentJournalResponseObject, error) {
	return previewJournal(ctx, s, procurement.JournalSourceVendorPayment, request.VendorPaymentId, func(p gen.JournalPreview) gen.PreviewVendorPaymentJournalResponseObject {
		return gen.PreviewVendorPaymentJournal200JSONResponse(p)
	})
}

func (s *Server) PreviewCustomerRefundJournal(ctx context.Context, request gen.PreviewCustomerRefundJournalRequestObject) (gen.PreviewCustomerRefundJournalResponseObject, error) {
	return previewJournal(ctx, s, sales.JournalSourceCustomerRefund, request.CustomerRefundId, func(p gen.JournalPreview) gen.PreviewCustomerRefundJournalResponseObject {
		return gen.PreviewCustomerRefundJournal200JSONResponse(p)
	})
}

func (s *Server) PreviewCreditNoteJournal(ctx context.Context, request gen.PreviewCreditNoteJournalRequestObject) (gen.PreviewCreditNoteJournalResponseObject, error) {
	return previewJournal(ctx, s, sales.JournalSourceCreditNote, request.CreditNoteId, func(p gen.JournalPreview) gen.PreviewCreditNoteJournalResponseObject {
		return gen.PreviewCreditNoteJournal200JSONResponse(p)
	})
}

func (s *Server) PreviewCashDisbursementJournal(ctx context.Context, request gen.PreviewCashDisbursementJournalRequestObject) (gen.PreviewCashDisbursementJournalResponseObject, error) {
	return previewJournal(ctx, s, finance.JournalSourceCashDisbursement, request.CashDisbursementId, func(p gen.JournalPreview) gen.PreviewCashDisbursementJournalResponseObject {
		return gen.PreviewCashDisbursementJournal200JSONResponse(p)
	})
}

func (s *Server) PreviewCashReceiptJournal(ctx context.Context, request gen.PreviewCashReceiptJournalRequestObject) (gen.PreviewCashReceiptJournalResponseObject, error) {
	return previewJournal(ctx, s, finance.JournalSourceCashReceipt, request.CashReceiptId, func(p gen.JournalPreview) gen.PreviewCashReceiptJournalResponseObject {
		return gen.PreviewCashReceiptJournal200JSONResponse(p)
	})
}

func (s *Server) PreviewCashTransferJournal(ctx context.Context, request gen.PreviewCashTransferJournalRequestObject) (gen.PreviewCashTransferJournalResponseObject, error) {
	return previewJournal(ctx, s, finance.JournalSourceCashTransfer, request.CashTransferId, func(p gen.JournalPreview) gen.PreviewCashTransferJournalResponseObject {
		return gen.PreviewCashTransferJournal200JSONResponse(p)
	})
}

func (s *Server) PreviewManualJournalJournal(ctx context.Context, request gen.PreviewManualJournalJournalRequestObject) (gen.PreviewManualJournalJournalResponseObject, error) {
	return previewJournal(ctx, s, finance.JournalSourceManualJournal, request.ManualJournalId, func(p gen.JournalPreview) gen.PreviewManualJournalJournalResponseObject {
		return gen.PreviewManualJournalJournal200JSONResponse(p)
	})
}
