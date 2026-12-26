package app_test

import (
	"context"
	"errors"
	"testing"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/core"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/sales"
)

// A Payment Term's numbers never change once a Customer refers to it (GLOSSARY: Payment Term),
// also when the change and the choice run at once. finance asks sales whether the term is in use
// under the term's lock, which choosing it takes too, although the two modules share no foreign key.
func TestAPaymentTermNeverChangesItsNumbersOnceACustomerChoosesIt(t *testing.T) {
	ctx := context.Background()
	for name, choose := range map[string]func(t *testing.T, in instance, term finance.PaymentTerm) func() error{
		"by a new Customer": func(_ *testing.T, in instance, term finance.PaymentTerm) func() error {
			return func() error {
				_, err := in.Sales.CreateCustomer(ctx, in.By(), sales.NewCustomer{Code: "BARU", CustomerFields: sales.CustomerFields{
					Name: "PT Baru", BillingAddress: "Jakarta", PaymentTermID: term.ID,
				}})
				return err
			}
		},
		"by a Customer moving to it": func(_ *testing.T, in instance, term finance.PaymentTerm) func() error {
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
		},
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
			return in, choose(t, in, term), func() error {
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

			r := race(t, in, "sls_customers", choosing, renumbering)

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
