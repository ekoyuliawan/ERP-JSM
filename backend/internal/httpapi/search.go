package httpapi

import (
	"cmp"
	"context"
	"slices"
	"strings"
	"unicode/utf8"

	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/httpapi/gen"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/core"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/procurement"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/sales"
)

// What Ctrl K answers with at most (issue #537).
const (
	minSearchedRunes = 2
	foundParties     = 5
	// The lists answer by code, so the one typed in full can stand far down: rank from this many.
	rankedParties  = 500
	foundDocuments = 8
)

// searched are the kinds of document Ctrl K finds, each under the Permission that reads it.
var searched = []struct {
	docType core.DocumentType
	read    core.Permission
}{
	{core.DocumentTypeSalesInvoice, "sales_invoice.read"},
	{core.DocumentTypeCustomerDeposit, "customer_deposit.read"},
	{core.DocumentTypeInvoiceHandover, "invoice_handover.read"},
	{core.DocumentTypeCustomerPayment, "customer_payment.read"},
	{core.DocumentTypeCreditNote, "credit_note.read"},
	{core.DocumentTypeCustomerRefund, "customer_refund.read"},
	{core.DocumentTypeOpeningReceivable, "opening_receivable.read"},
	{core.DocumentTypeAPBill, "ap_bill.read"},
	{core.DocumentTypeVendorDeposit, "vendor_deposit.read"},
	{core.DocumentTypeVendorPayment, "vendor_payment.read"},
	{core.DocumentTypeOpeningPayable, "opening_payable.read"},
	{core.DocumentTypeCashReceipt, "cash_receipt.read"},
	{core.DocumentTypeCashDisbursement, "cash_disbursement.read"},
	{core.DocumentTypeCashTransfer, "cash_transfer.read"},
	{core.DocumentTypeManualJournal, "manual_journal.read"},
}

func (s *Server) Search(ctx context.Context, request gen.SearchRequestObject) (gen.SearchResponseObject, error) {
	user, err := currentUser(ctx)
	if err != nil {
		return nil, err
	}
	word := strings.TrimSpace(request.Params.Q)
	if utf8.RuneCountInString(word) < minSearchedRunes {
		return nil, &core.ValidationError{Fields: []core.FieldError{{Field: "q", Message: "minimal 2 huruf"}}}
	}
	results := gen.SearchResults{
		Parties: []gen.SearchParty{}, Documents: []gen.SearchDocument{}, Counts: []gen.SearchCount{},
	}
	if err := s.searchParties(ctx, user, word, &results); err != nil {
		return nil, err
	}
	if err := s.searchDocuments(ctx, user, word, &results); err != nil {
		return nil, err
	}
	return gen.Search200JSONResponse(results), nil
}

func (s *Server) searchParties(ctx context.Context, user core.User, word string, results *gen.SearchResults) error {
	page := core.Page{Number: 1, Size: rankedParties}
	var customers, vendors []gen.SearchParty
	if user.Can("customer.read") {
		found, err := s.sales.Customers(ctx, sales.CustomerFilter{Search: word}, page)
		if err != nil {
			return err
		}
		for _, c := range found.Items {
			customers = append(customers, gen.SearchParty{Kind: gen.SearchKindCustomer, Id: c.ID, Code: c.Code, Name: c.Name, IsActive: c.IsActive})
		}
		addCount(results, gen.SearchKindCustomer, found.Total)
	}
	if user.Can("vendor.read") {
		found, err := s.procurement.Vendors(ctx, procurement.VendorFilter{Search: word}, page)
		if err != nil {
			return err
		}
		for _, v := range found.Items {
			vendors = append(vendors, gen.SearchParty{Kind: gen.SearchKindVendor, Id: v.ID, Code: v.Code, Name: v.Name, IsActive: v.IsActive})
		}
		addCount(results, gen.SearchKindVendor, found.Total)
	}
	parties := append(customers, vendors...)
	slices.SortStableFunc(parties, func(a, b gen.SearchParty) int {
		return cmp.Compare(closeness(word, a.Name, a.Code), closeness(word, b.Name, b.Code))
	})
	results.Parties = append(results.Parties, parties[:min(len(parties), foundParties)]...)
	return nil
}

// closeness ranks a party: the one typed in full, then those beginning with what was typed.
func closeness(word, name, code string) int {
	typed := strings.ToLower(word)
	name, code = strings.ToLower(name), strings.ToLower(code)
	switch {
	case name == typed || code == typed:
		return 0
	case strings.HasPrefix(name, typed) || strings.HasPrefix(code, typed):
		return 1
	}
	return 2
}

func (s *Server) searchDocuments(ctx context.Context, user core.User, word string, results *gen.SearchResults) error {
	var types []core.DocumentType
	for _, kind := range searched {
		if user.Can(kind.read) {
			types = append(types, kind.docType)
		}
	}
	var found []finance.FoundDocuments
	for _, find := range []func(context.Context, string, []core.DocumentType, int) ([]finance.FoundDocuments, error){
		s.sales.FindDocuments, s.procurement.FindDocuments, s.finance.FindDocuments,
	} {
		kinds, err := find(ctx, word, types, foundDocuments)
		if err != nil {
			return err
		}
		found = append(found, kinds...)
	}
	var documents []finance.FoundDocument
	for _, kind := range found {
		documents = append(documents, kind.Items...)
		addCount(results, gen.SearchKind(kind.Type), kind.Count)
	}
	// The number typed in full stands first; the rest latest first, equals in the order of searched.
	exact := func(d finance.FoundDocument) int {
		if strings.EqualFold(d.Code, word) {
			return 0
		}
		return 1
	}
	slices.SortStableFunc(documents, func(a, b finance.FoundDocument) int {
		return cmp.Or(cmp.Compare(exact(a), exact(b)), b.Date.Compare(a.Date))
	})
	for _, d := range documents[:min(len(documents), foundDocuments)] {
		results.Documents = append(results.Documents, gen.SearchDocument{
			Kind: gen.SearchKind(d.Type), Id: d.ID, Code: d.Code, Subject: d.Subject,
			Date: openapi_types.Date{Time: d.Date}, Total: d.Total, Currency: toCurrency(d.Currency), Voided: d.Voided,
		})
	}
	return nil
}

func addCount(results *gen.SearchResults, kind gen.SearchKind, count int64) {
	if count > 0 {
		results.Counts = append(results.Counts, gen.SearchCount{Kind: kind, Count: count})
	}
}
