package app_test

import (
	"context"
	"errors"
	"slices"
	"testing"
	"time"

	"github.com/google/uuid"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/core"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/sales"
)

// An invoice is in one Invoice Handover that is not cancelled (GLOSSARY: Invoice Handover), also
// when two are made of it at once: each finds it free before the other is committed.
func TestTwoInvoiceHandoversMadeAtOnceOfOneInvoiceLeaveOne(t *testing.T) {
	in := newInstance(t)
	invoice := inStatusOn(t, in, salesInvoice, "POSTED", date(time.March, 10))
	create := func() error {
		_, err := in.Sales.CreateInvoiceHandover(context.Background(), in.By(), sales.HandoverKinds{sales.JournalSourceSalesInvoice}, sales.InvoiceHandoverDraft{
			CustomerID: in.Customer.ID, HandoverDate: date(time.March, 12), InvoiceIDs: []uuid.UUID{invoice.ID},
		})
		return err
	}

	r := race(t, in, "sls_invoice_handovers", create, create)

	if r.action != nil {
		t.Fatalf("the first: %v", r.action)
	}
	invalid, ok := errors.AsType[*core.ValidationError](r.contender)
	if !ok || !slices.ContainsFunc(invalid.Fields, func(f core.FieldError) bool { return f.Field == "invoice_ids" }) {
		t.Errorf("the second = %v, want it refused on invoice_ids", r.contender)
	}
	page, err := in.Sales.InvoiceHandovers(context.Background(), sales.InvoiceHandoverFilter{}, core.Page{Number: 1, Size: 10})
	if err != nil {
		t.Fatalf("list: %v", err)
	}
	if page.Total != 1 || page.Items[0].Number != "TTF/2026/03/0001" {
		t.Errorf("handovers = %+v, want TTF/2026/03/0001 alone", page.Items)
	}
}
