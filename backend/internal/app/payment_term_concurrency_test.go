package app_test

import (
	"context"
	"errors"
	"testing"

	"github.com/google/uuid"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/core"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/procurement"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/sales"
)

// A Payment Term's numbers never change once a Customer or a Vendor refers to it (GLOSSARY: Payment
// Term), also when the change and the choice run at once. finance asks the module that holds the
// record whether the term is in use under the term's lock, which choosing it takes too, although
// finance shares no foreign key with either.
func TestAPaymentTermNeverChangesItsNumbersOnceACustomerOrVendorChoosesIt(t *testing.T) {
	ctx := context.Background()
	type chooser struct {
		// table is what the choice writes, held by the race while the choice is under way.
		table  string
		choose func(t *testing.T, in instance, term finance.PaymentTerm) func() error
	}
	vendor := func(term uuid.UUID) procurement.VendorFields {
		return procurement.VendorFields{Name: "PT Mitra", Type: procurement.VendorCompany, PaymentTermID: term}
	}
	for name, by := range map[string]chooser{
		"by a new Customer": {"sls_customers", func(_ *testing.T, in instance, term finance.PaymentTerm) func() error {
			return func() error {
				_, err := in.Sales.CreateCustomer(ctx, in.By(), sales.NewCustomer{Code: "BARU", CustomerFields: sales.CustomerFields{
					Name: "PT Baru", BillingAddress: "Jakarta", PaymentTermID: term.ID,
				}})
				return err
			}
		}},
		"by a Customer moving to it": {"sls_customers", func(_ *testing.T, in instance, term finance.PaymentTerm) func() error {
			return func() error {
				c := in.Customer
				_, err := in.Sales.UpdateCustomer(ctx, in.By(), c.ID, sales.CustomerChange{
					CustomerFields: sales.CustomerFields{
						Name: c.Name, NPWP: textOf(c.NPWP), NITKU: textOf(c.NITKU), BillingAddress: c.BillingAddress, PaymentTermID: term.ID,
					},
					IsActive: true, Version: int(c.Version),
				})
				return err
			}
		}},
		"by a new Vendor": {"prc_vendors", func(_ *testing.T, in instance, term finance.PaymentTerm) func() error {
			return func() error {
				_, err := in.Procurement.CreateVendor(ctx, in.By(), procurement.NewVendor{Code: "BARU", VendorFields: vendor(term.ID)})
				return err
			}
		}},
		"by a Vendor moving to it": {"prc_vendors", func(t *testing.T, in instance, term finance.PaymentTerm) func() error {
			t.Helper()
			v, err := in.Procurement.CreateVendor(ctx, in.By(), procurement.NewVendor{Code: "LAMA", VendorFields: vendor(in.Net30.ID)})
			if err != nil {
				t.Fatalf("create vendor: %v", err)
			}
			return func() error {
				_, err := in.Procurement.UpdateVendor(ctx, in.By(), v.ID, procurement.VendorChange{
					VendorFields: vendor(term.ID), IsActive: true, Version: int(v.Version),
				})
				return err
			}
		}},
	} {
		setUp := func(t *testing.T) (in instance, choosing, renumbering func() error) {
			t.Helper()
			in = newInstance(t)
			term, err := in.Finance.CreatePaymentTerm(ctx, in.By(), finance.NewPaymentTerm{
				PaymentTermFields: finance.PaymentTermFields{Name: "Net 14", NetDays: 14},
			})
			if err != nil {
				t.Fatalf("create payment term: %v", err)
			}
			return in, by.choose(t, in, term), func() error {
				_, err := in.Finance.UpdatePaymentTerm(ctx, in.By(), term.ID, finance.PaymentTermChange{
					PaymentTermFields: finance.PaymentTermFields{Name: "Net 14", NetDays: 45},
					IsActive:          true, Version: int(term.Version),
				})
				return err
			}
		}

		t.Run(name+", chosen first", func(t *testing.T) {
			t.Parallel()
			in, choosing, renumbering := setUp(t)

			r := race(t, in, by.table, choosing, renumbering)

			if r.action != nil || r.contenderFirst {
				t.Errorf("choosing: %v; the change finished first: %t, want the choice done and the change waiting for it", r.action, r.contenderFirst)
			}
			refused, ok := errors.AsType[*core.ValidationError](r.contender)
			if !ok || len(refused.Fields) != 1 || refused.Fields[0].Field != "net_days" {
				t.Errorf("changing the term just chosen: %v, want it refused on net_days", r.contender)
			}
		})

		t.Run(name+", changed first", func(t *testing.T) {
			t.Parallel()
			in, choosing, renumbering := setUp(t)

			r := race(t, in, "fin_payment_terms", renumbering, choosing)

			if r.contenderFirst {
				t.Errorf("the term was chosen while its change was under way (%v), want the choice waiting for it", r.contender)
			}
			if r.action != nil || r.contender != nil {
				t.Errorf("change: %v, choice: %v, want both done, one after the other", r.action, r.contender)
			}
		})
	}
}
