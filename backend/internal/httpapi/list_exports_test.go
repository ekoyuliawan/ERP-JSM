package httpapi

import (
	"maps"
	"reflect"
	"strings"
	"testing"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/httpapi/gen"
)

// An export reads its parameters as those of its list (listParamsOf), which drops any it lacks: a
// filter added to a list and not to its export would be lost without a word.
func TestEveryExportTakesTheFiltersOfItsList(t *testing.T) {
	fields := func(params any) map[string]reflect.Type {
		of := reflect.TypeOf(params)
		tags := map[string]reflect.Type{}
		for i := range of.NumField() {
			name, _, _ := strings.Cut(of.Field(i).Tag.Get("json"), ",")
			tags[name] = of.Field(i).Type
		}
		return tags
	}
	for _, pair := range []struct{ list, export any }{
		{gen.ListManualJournalsParams{}, gen.ExportManualJournalsParams{}},
		{gen.ListSalesInvoicesParams{}, gen.ExportSalesInvoicesParams{}},
		{gen.ListSalesInvoicesParams{}, gen.ExportCustomerDepositsParams{}},
		{gen.ListAPBillsParams{}, gen.ExportAPBillsParams{}},
		{gen.ListAPBillsParams{}, gen.ExportVendorDepositsParams{}},
		{gen.ListCashDisbursementsParams{}, gen.ExportCashDisbursementsParams{}},
		{gen.ListCashReceiptsParams{}, gen.ExportCashReceiptsParams{}},
		{gen.ListCashTransfersParams{}, gen.ExportCashTransfersParams{}},
		{gen.ListCustomerPaymentsParams{}, gen.ExportCustomerPaymentsParams{}},
		{gen.ListCustomerRefundsParams{}, gen.ExportCustomerRefundsParams{}},
		{gen.ListCreditNotesParams{}, gen.ExportCreditNotesParams{}},
		{gen.ListOpeningPayablesParams{}, gen.ExportOpeningPayablesParams{}},
		{gen.ListOpeningReceivablesParams{}, gen.ExportOpeningReceivablesParams{}},
		{gen.ListVendorPaymentsParams{}, gen.ExportVendorPaymentsParams{}},
	} {
		want := fields(pair.list)
		delete(want, "page")
		delete(want, "page_size")
		got := fields(pair.export)
		delete(got, "ids")
		if !maps.Equal(got, want) {
			t.Errorf("%T takes %v, want the filters of %T %v", pair.export, got, pair.list, want)
		}
	}
}
