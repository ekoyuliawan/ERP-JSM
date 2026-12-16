package app_test

import (
	"context"
	"errors"
	"slices"
	"testing"
	"time"

	"github.com/shopspring/decimal"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/core"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/sales"
)

// What only the Sales Invoice does on the lifecycle: its submit check freezes the Customer on it
// and copies each line's Revenue Account from its Item again (ADR 0015).

func TestARejectedSubmitNeitherFreezesTheCustomerNorCopiesTheRevenueAccounts(t *testing.T) {
	t.Parallel()
	ctx := context.Background()
	in := newInstance(t)
	draft, err := in.Sales.CreateSalesInvoice(ctx, in.by, in.invoiceDraft(date(time.March, 15), decimal.NewFromInt(1)))
	if err != nil {
		t.Fatalf("create sales invoice: %v", err)
	}
	other := in.mustCreateAccount(t, finance.NewAccount{Code: "4102", Name: "Pendapatan Fee", Type: finance.AccountTypeRevenue, IsPostable: true, ReportLine: reportLine("REVENUE")})
	if _, err := in.Sales.UpdateItem(ctx, in.by, in.item.ID, sales.ItemChange{
		Name: in.item.Name, Unit: in.item.Unit, IsActive: true, Version: int(in.item.Version),
		ItemSalesSettingsInput: sales.ItemSalesSettingsInput{RevenueAccountID: other.ID},
	}); err != nil {
		t.Fatalf("move the item to 4102: %v", err)
	}
	inactive := in.setCustomerActive(t, in.customer, false)

	err = in.Finance.SubmitDocument(ctx, in.by, ref(salesInvoice, draft.ID, int(draft.Version)))

	if fields := rejectedFields(t, err); len(fields) != 1 || fields[0] != "customer_id " {
		t.Fatalf("submit rejected for %v, want the inactive Customer alone", fields)
	}
	rejected, err := in.Sales.SalesInvoice(ctx, draft.ID)
	if err != nil {
		t.Fatalf("read invoice: %v", err)
	}
	if rejected.BilledCustomer != nil || rejected.Lines[0].RevenueAccount.ID != in.revenue.ID {
		t.Errorf("after the rejected submit: billed %+v, revenue account %s; want none frozen and still 4101",
			rejected.BilledCustomer, rejected.Lines[0].RevenueAccount.Code)
	}

	in.setCustomerActive(t, inactive, true)
	submitted, err := in.Sales.SubmitSalesInvoice(ctx, in.by, draft.ID, int(rejected.Version))
	if err != nil {
		t.Fatalf("submit once the customer is active: %v", err)
	}
	if submitted.BilledCustomer == nil || submitted.BilledCustomer.Name != "PT Sinar Jaya" || submitted.Lines[0].RevenueAccount.ID != other.ID {
		t.Errorf("after the submit: billed %+v, revenue account %s; want PT Sinar Jaya frozen and 4102 copied",
			submitted.BilledCustomer, submitted.Lines[0].RevenueAccount.Code)
	}
}

// A line of no amount posts nothing, so the Posting Engine never sees its Cost Center; the
// invoice still may not name one no longer active, whatever the line's amount (#80).
func TestALineOfNoAmountNamingAnInactiveCostCenterIsRejectedOnSubmitAndPost(t *testing.T) {
	t.Parallel()
	ctx := context.Background()
	in := newInstance(t)
	costCenter, err := in.Core.CreateCostCenter(ctx, in.by, core.NewCostCenter{Code: "BPO", Name: "Divisi BPO"})
	if err != nil {
		t.Fatalf("create cost center: %v", err)
	}
	setCostCenterActive := func(active bool) {
		t.Helper()
		changed, err := in.Core.UpdateCostCenter(ctx, in.by, costCenter.ID, core.CostCenterChange{Name: costCenter.Name, IsActive: active, Version: int(costCenter.Version)})
		if err != nil {
			t.Fatalf("set cost center active %t: %v", active, err)
		}
		costCenter = changed
	}
	invoice := in.invoiceDraft(date(time.March, 15), decimal.NewFromInt(1))
	invoice.Lines = append(invoice.Lines, sales.SalesInvoiceLineInput{
		ItemID: in.item.ID, Description: "Konsultasi gratis", Quantity: decimal.NewFromInt(1), UnitPrice: decimal.Zero, CostCenterID: &costCenter.ID,
	})
	draft, err := in.Sales.CreateSalesInvoice(ctx, in.by, invoice)
	if err != nil {
		t.Fatalf("create sales invoice: %v", err)
	}
	// The invoice's own violation, so uncoded: the problem's code stays the Posting Engine's (#80).
	want := finance.PostingViolation{Field: "lines.1.cost_center_id", Message: "Pusat Biaya BPO nonaktif"}
	rejectedFor := func(action string, err error) {
		t.Helper()
		rejected, ok := errors.AsType[*finance.PostingRejectedError](err)
		if !ok || !slices.Equal(rejected.Violations, []finance.PostingViolation{want}) {
			t.Errorf("%s: %v, want it rejected for %+v alone", action, err, want)
		}
	}

	setCostCenterActive(false)
	rejectedFor("submit", in.Finance.SubmitDocument(ctx, in.by, ref(salesInvoice, draft.ID, int(draft.Version))))

	setCostCenterActive(true)
	submitted, err := in.Sales.SubmitSalesInvoice(ctx, in.by, draft.ID, int(draft.Version))
	if err != nil {
		t.Fatalf("submit with the cost center active: %v", err)
	}
	setCostCenterActive(false)
	rejectedFor("post", in.Finance.PostDocument(ctx, in.by, ref(salesInvoice, draft.ID, int(submitted.Version))))
}
