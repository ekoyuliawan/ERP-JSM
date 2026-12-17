package app_test

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/shopspring/decimal"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/core"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/sales"
)

// The lifecycle holds FOR SHARE what an action checked, the Fiscal Period of its date and the
// master records its document names, until the action commits (ADR 0015). These tests race each
// action against what those locks keep out: closing the period, deactivating a master record.
//
// A race is made to happen rather than hoped for: the test holds the document's table so the
// action stops just before it writes the document, its checks done and its locks taken, and only
// then starts the contender. The contender either waits for the action, or finishes while the
// action is held; in the second case the action must then be refused, or it would commit what the
// contender already made untrue.

// raced is how a race between an action and a contender ended.
type raced struct {
	action, contender error
	// contenderFirst says the contender finished while the action was held before its write.
	contenderFirst bool
}

// race runs action until it stops before writing table, the document's table, then contender
// alongside it, and lets the action go once the contender finished or waits on a lock.
func race(t *testing.T, in instance, table string, action, contender func() error) raced {
	t.Helper()
	ctx := context.Background()
	// Its own connection, so the hold never takes one of the pool's few from the racers.
	conn, err := pgx.ConnectConfig(ctx, in.Pool.Config().ConnConfig.Copy())
	if err != nil {
		t.Fatalf("connect to hold %s: %v", table, err)
	}
	defer func() {
		if err := conn.Close(ctx); err != nil {
			t.Errorf("close the hold's connection: %v", err)
		}
	}()
	hold, err := conn.Begin(ctx)
	if err != nil {
		t.Fatalf("begin hold: %v", err)
	}
	// SHARE MODE lets the action lock its document row FOR UPDATE but not write it.
	if _, err := hold.Exec(ctx, "LOCK TABLE "+pgx.Identifier{table}.Sanitize()+" IN SHARE MODE"); err != nil {
		t.Fatalf("hold %s: %v", table, err)
	}
	released := false
	release := func() {
		if !released {
			released = true
			if err := hold.Rollback(ctx); err != nil {
				t.Errorf("release %s: %v", table, err)
			}
		}
	}
	defer release()

	actionDone := make(chan error, 1)
	go func() { actionDone <- action() }()
	if done, err := untilWaiting(t, in, 1, actionDone); done {
		t.Fatalf("the action finished before writing %s: %v", table, err)
	}
	contenderDone := make(chan error, 1)
	go func() { contenderDone <- contender() }()
	var r raced
	r.contenderFirst, r.contender = untilWaiting(t, in, 2, contenderDone)
	release()
	r.action = <-actionDone
	if !r.contenderFirst {
		r.contender = <-contenderDone
	}
	return r
}

// untilWaiting waits until n connections of the Instance wait on a lock, or done answers first,
// and says which happened, with done's answer.
func untilWaiting(t *testing.T, in instance, n int, done <-chan error) (bool, error) {
	t.Helper()
	deadline := time.Now().Add(10 * time.Second)
	for {
		select {
		case err := <-done:
			return true, err
		default:
		}
		var waiting int
		if err := in.Pool.QueryRow(context.Background(),
			"SELECT count(*) FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'",
		).Scan(&waiting); err != nil {
			t.Fatalf("count lock waits: %v", err)
		}
		if waiting >= n {
			return false, nil
		}
		if time.Now().After(deadline) {
			t.Fatalf("%d connections wait on a lock after 10s, want %d", waiting, n)
		}
		time.Sleep(5 * time.Millisecond)
	}
}

// heldBack says what is wrong when the contender won the race and the action still went through.
func (r raced) heldBack(t *testing.T, action, contender string) {
	t.Helper()
	if r.contenderFirst && r.contender == nil && r.action == nil {
		t.Errorf("%s finished while %s was under way, and %s then went through: want %s to wait for it, or %s refused",
			contender, action, action, contender, action)
	}
}

func TestAPeriodClosingWhileADocumentDatedInItPostsLeavesNoEntryInTheClosedPeriod(t *testing.T) {
	forEachDocument(t, func(t *testing.T, in instance, doc sourceDocument) {
		in.CloseThrough(t, time.February)
		submitted := inStatus(t, in, doc, "SUBMITTED")
		march := in.Period(t, time.March)

		r := race(t, in, doc.table, func() error { return post(in)(ref(doc, submitted.ID, submitted.Version)) }, func() error {
			_, err := in.Finance.CloseFiscalPeriod(context.Background(), in.By(), march.ID, int(march.Version))
			return err
		})

		r.heldBack(t, "the post", "closing March")
		after := doc.read(t, in, submitted.ID)
		if r.action == nil && after.Status != "POSTED" || r.action != nil && after != submitted {
			t.Errorf("post answered %v, yet the document is %+v", r.action, after)
		}
		if r.contender != nil && !errors.As(r.contender, new(*finance.FiscalPeriodHasPendingDocumentsError)) {
			t.Errorf("closing March: %v, want it done or refused for the document pending", r.contender)
		}
	})
}

func TestAPeriodClosingWhileADocumentIsVoidedInItLeavesNoReversalInTheClosedPeriod(t *testing.T) {
	forEachDocument(t, func(t *testing.T, in instance, doc sourceDocument) {
		in.CloseThrough(t, time.February)
		posted := inStatus(t, in, doc, "POSTED")
		march := in.Period(t, time.March)

		r := race(t, in, doc.table, func() error { return voidOn(in, date(time.March, 31))(ref(doc, posted.ID, posted.Version)) }, func() error {
			_, err := in.Finance.CloseFiscalPeriod(context.Background(), in.By(), march.ID, int(march.Version))
			return err
		})

		r.heldBack(t, "the void", "closing March")
		after := doc.read(t, in, posted.ID)
		if r.action == nil && after.Status != "VOIDED" || r.action != nil && after != posted {
			t.Errorf("void answered %v, yet the document is %+v", r.action, after)
		}
		if r.action != nil {
			if got := rejectedFields(t, r.action); len(got) != 1 || got[0] != "void_date FISCAL_PERIOD_CLOSED" {
				t.Errorf("void refused for %v, want void_date FISCAL_PERIOD_CLOSED alone", got)
			}
		}
	})
}

// masterRecords are the master records a Sales Invoice names, each with how to deactivate it.
func masterRecords(in instance) []struct {
	name       string
	deactivate func() error
} {
	ctx := context.Background()
	return []struct {
		name       string
		deactivate func() error
	}{
		{"Pelanggan", func() error {
			c := in.Customer
			_, err := in.Sales.UpdateCustomer(ctx, in.By(), c.ID, sales.CustomerChange{
				CustomerFields: sales.CustomerFields{
					Name: c.Name, NPWP: textOf(c.NPWP), NITKU: textOf(c.NITKU), BillingAddress: c.BillingAddress, PaymentTermDays: int(c.PaymentTermDays),
				},
				Version: int(c.Version),
			})
			return err
		}},
		{"Barang/Jasa", func() error {
			i := in.Item
			_, err := in.Sales.UpdateItem(ctx, in.By(), i.ID, sales.ItemChange{
				Name: i.Name, Unit: i.Unit, Version: int(i.Version),
				ItemSalesSettingsInput: sales.ItemSalesSettingsInput{RevenueAccountID: in.Revenue.ID, DefaultTaxCodeID: &in.PPN.ID},
			})
			return err
		}},
		{"Kode Pajak", func() error {
			_, err := in.Finance.UpdateTaxCode(ctx, in.By(), in.PPN.ID, finance.TaxCodeChange{Name: in.PPN.Name, Version: int(in.PPN.Version)})
			return err
		}},
		{"Pusat Biaya", func() error {
			cc := in.CostCenter
			_, err := in.Core.UpdateCostCenter(ctx, in.By(), cc.ID, core.CostCenterChange{Name: cc.Name, Version: int(cc.Version)})
			return err
		}},
	}
}

func TestAnInvoiceIsNeverSubmittedOrPostedNamingAMasterRecordDeactivatedMeanwhile(t *testing.T) {
	for _, action := range []struct {
		name string
		// from is the status the action runs from.
		from string
		run  func(in instance) func(finance.DocumentRef) error
	}{
		{"Ajukan", "DRAFT", submit},
		{"Posting", "SUBMITTED", post},
	} {
		for i, master := range masterRecords(instance{}) {
			t.Run(action.name+" vs "+master.name, func(t *testing.T) {
				t.Parallel()
				ctx := context.Background()
				in := newInstance(t)
				// Both lines name the PPN Tax Code. BPO is on the second, of no amount, alone: the
				// invoice checks it there itself, before a submit's first write, while a Cost Center
				// on a line with an amount is checked again by the Posting Engine and, once posted,
				// held by the Journal Entry line naming it.
				draft := in.invoiceDraft(date(time.March, 15), decimal.NewFromInt(1))
				draft.Lines[0].TaxCodeID = &in.PPN.ID
				free := draft.Lines[0]
				free.UnitPrice = decimal.Zero
				free.CostCenterID = &in.CostCenter.ID
				draft.Lines = append(draft.Lines, free)
				invoice, err := in.Sales.CreateSalesInvoice(ctx, in.By(), draft)
				if err != nil {
					t.Fatalf("create sales invoice: %v", err)
				}
				before := salesInvoiceState(invoice)
				if action.from == "SUBMITTED" {
					if err := submit(in)(ref(salesInvoice, before.ID, before.Version)); err != nil {
						t.Fatalf("submit: %v", err)
					}
					before = salesInvoice.read(t, in, before.ID)
				}

				r := race(t, in, salesInvoice.table, func() error {
					return action.run(in)(ref(salesInvoice, before.ID, before.Version))
				}, masterRecords(in)[i].deactivate)

				r.heldBack(t, action.name, "deactivating the "+master.name)
				if r.contender != nil {
					t.Errorf("deactivate the %s: %v", master.name, r.contender)
				}
				after := salesInvoice.read(t, in, before.ID)
				if r.action == nil && after.Version != before.Version+1 || r.action != nil && after != before {
					t.Errorf("%s answered %v, yet the invoice is %+v", action.name, r.action, after)
				}
				if r.action != nil {
					if _, ok := errors.AsType[*finance.PostingRejectedError](r.action); !ok {
						t.Errorf("%s: %v, want it refused for the inactive %s", action.name, r.action, master.name)
					}
				}
			})
		}
	}
}
