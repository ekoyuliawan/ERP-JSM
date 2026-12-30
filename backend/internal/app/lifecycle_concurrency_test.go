package app_test

import (
	"context"
	"errors"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/shopspring/decimal"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/core"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance"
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
	// Deferred before release, so it runs after it: neither racer outlives the test, even one
	// that failed while they were held.
	var racers sync.WaitGroup
	defer racers.Wait()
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
	racers.Go(func() { actionDone <- action() })
	if done, err := untilWaiting(t, in, 1, actionDone); done {
		t.Fatalf("the action finished before writing %s: %v", table, err)
	}
	contenderDone := make(chan error, 1)
	racers.Go(func() { contenderDone <- contender() })
	// A contender does not wait on the hold itself: it writes another table, or a lock of the action
	// stops it before it reaches this one.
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

// holdRow locks the row query names by id from a connection of its own, until release. Start the actions
// that are to stop behind it with racers.Go: the test's cleanup lets the row go, waits for them and closes
// the connection, so none outlives the test.
func holdRow(t *testing.T, in instance, query string, id uuid.UUID) (racers *sync.WaitGroup, release func()) {
	t.Helper()
	ctx := context.Background()
	conn, err := pgx.ConnectConfig(ctx, in.Pool.Config().ConnConfig.Copy())
	if err != nil {
		t.Fatalf("connect to hold the row: %v", err)
	}
	racers = new(sync.WaitGroup)
	var hold pgx.Tx
	release = func() {
		if hold == nil {
			return
		}
		if err := hold.Rollback(ctx); err != nil {
			t.Errorf("release the row: %v", err)
		}
		hold = nil
	}
	// Registered before anything else can fail, and runs before the Instance's own cleanup.
	t.Cleanup(func() {
		release()
		racers.Wait()
		if err := conn.Close(ctx); err != nil {
			t.Errorf("close the hold's connection: %v", err)
		}
	})
	if hold, err = conn.Begin(ctx); err != nil {
		t.Fatalf("begin hold: %v", err)
	}
	if _, err := hold.Exec(ctx, query, id); err != nil {
		t.Fatalf("hold the row: %v", err)
	}
	return racers, release
}

// heldBack says what is wrong when the contender won the race and the action still went through.
func (r raced) heldBack(t *testing.T, action, contender string) {
	t.Helper()
	if r.contenderFirst && r.contender == nil && r.action == nil {
		t.Errorf("%s finished while %s was under way, and %s then went through: want %s to wait for it, or %s refused",
			contender, action, action, contender, action)
	}
}

// closePeriod closes p as read before the race.
func (in instance) closePeriod(p finance.FiscalPeriod) func() error {
	return func() error {
		_, err := in.Finance.CloseFiscalPeriod(context.Background(), in.By(), p.ID, int(p.Version))
		return err
	}
}

// raceClose races action on the document in state before, from which it moves it to status to,
// against closing March, and checks the end is one that could have happened one after the other.
// A refused action names the date it would have put in March, as dateField FISCAL_PERIOD_CLOSED;
// a close may only be refused for the document still pending in March (ADR 0012).
func raceClose(t *testing.T, in instance, doc sourceDocument, before documentState, to, dateField string, action func(finance.DocumentRef) error) {
	t.Helper()
	r := race(t, in, doc.table, func() error { return action(ref(doc, before.ID, before.Version)) }, in.closePeriod(in.Period(t, time.March)))

	r.heldBack(t, to+" of the document", "closing March")
	after := doc.read(t, in, before.ID)
	if r.action == nil && (after.Status != to || after.Version != before.Version+1) || r.action != nil && after != before {
		t.Errorf("the action answered %v, yet the document is %+v", r.action, after)
	}
	if r.action != nil {
		if got := rejectedFields(t, r.action); !slices.Equal(got, []string{dateField + " FISCAL_PERIOD_CLOSED"}) {
			t.Errorf("the action was refused for %v, want %s FISCAL_PERIOD_CLOSED alone", got, dateField)
		}
	}
	if _, pending := errors.AsType[*finance.FiscalPeriodHasPendingDocumentsError](r.contender); r.contender != nil && !pending {
		t.Errorf("closing March: %v, want it done or refused for the document pending", r.contender)
	}
	if closed := in.Period(t, time.March).Status == finance.FiscalPeriodClosed; closed != (r.contender == nil) {
		t.Errorf("closing March answered %v, yet March is closed: %t", r.contender, closed)
	}
}

func TestAPeriodClosingWhileADocumentDatedInItPostsLeavesNoEntryInTheClosedPeriod(t *testing.T) {
	forEachDocument(t, func(t *testing.T, in instance, doc sourceDocument) {
		in.CloseThrough(t, time.February)
		submitted := inStatus(t, in, doc, "SUBMITTED")

		raceClose(t, in, doc, submitted, "POSTED", doc.dateField, post(in))
	})
}

func TestAPeriodClosingWhileADocumentIsVoidedInItLeavesNoReversalInTheClosedPeriod(t *testing.T) {
	forEachDocument(t, func(t *testing.T, in instance, doc sourceDocument) {
		in.CloseThrough(t, time.February)
		posted := inStatus(t, in, doc, "POSTED")

		raceClose(t, in, doc, posted, "VOIDED", "void_date", voidOn(in, date(time.March, 31)))
	})
}

// masterRecord is a master record a Sales Invoice names.
type masterRecord struct {
	name string
	// field is where a rejection names it on the invoice of the race.
	field      string
	deactivate func(in instance) error
}

var invoiceMasterRecords = []masterRecord{
	{"Pelanggan", "customer_id", func(in instance) error {
		_, err := in.changeCustomerActive(in.Customer, false)
		return err
	}},
	{"Barang/Jasa", "lines.0.item_id", func(in instance) error { return in.changeItemActive(in.Item, false) }},
	{"Kode Pajak", "lines.0.tax_code_id", func(in instance) error {
		_, err := in.Finance.UpdateTaxCode(context.Background(), in.By(), in.PPN.ID, finance.TaxCodeChange{Name: in.PPN.Name, IsActive: false, Version: int(in.PPN.Version)})
		return err
	}},
	{"Pusat Biaya", "lines.1.cost_center_id", func(in instance) error { return in.deactivateCostCenter() }},
}

func TestAnInvoiceIsNeverSubmittedOrPostedNamingAMasterRecordDeactivatedMeanwhile(t *testing.T) {
	for _, action := range []struct {
		name     string
		from, to string
		run      func(in instance) func(finance.DocumentRef) error
	}{
		{"Ajukan", "DRAFT", "SUBMITTED", submit},
		{"Posting", "SUBMITTED", "POSTED", post},
	} {
		for _, master := range invoiceMasterRecords {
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
				free.UnitPrice = decimal.NewNullDecimal(decimal.Zero)
				free.CostCenterID = &in.CostCenter.ID
				draft.Lines = append(draft.Lines, free)
				invoice, err := in.Sales.SalesInvoices().Create(ctx, in.By(), draft)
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
				}, func() error { return master.deactivate(in) })

				r.heldBack(t, action.name, "deactivating the "+master.name)
				if r.contender != nil {
					t.Errorf("deactivate the %s: %v", master.name, r.contender)
				}
				after := salesInvoice.read(t, in, before.ID)
				if r.action == nil && (after.Status != action.to || after.Version != before.Version+1) || r.action != nil && after != before {
					t.Errorf("%s answered %v, yet the invoice is %+v", action.name, r.action, after)
				}
				if r.action != nil && !slices.ContainsFunc(rejectedFields(t, r.action), func(f string) bool { return strings.HasPrefix(f, master.field+" ") }) {
					t.Errorf("%s refused for %v, want the inactive %s on %s", action.name, rejectedFields(t, r.action), master.name, master.field)
				}
			})
		}
	}
}

// A Posting locks in three steps: the Account Mappings its lines name, then the Accounts, then the control
// account mappings. MapAccount locks the target Account and then the mapping, so it must not wait for the
// mapping while it holds the Account. The tests below stop a Posting partway on one held Account, start a
// remapping of Piutang Usaha beside it, and let the Account go.

// startRemap runs MapAccount of code to the Account to among racers, and returns once a lock has stopped
// it: it waits on one, making waiting connections in all, or it rolled back to try again.
func (in instance) startRemap(t *testing.T, racers *sync.WaitGroup, code finance.AccountMappingCode, to finance.Account, waiting int) <-chan error {
	t.Helper()
	ctx := context.Background()
	// Its own connection: a poll through the pool could take the one that has just rolled back and
	// write over the query it is looking for.
	watch, err := pgx.ConnectConfig(ctx, in.Pool.Config().ConnConfig.Copy())
	if err != nil {
		t.Fatalf("connect to watch the remapping: %v", err)
	}
	defer func() {
		if err := watch.Close(ctx); err != nil {
			t.Errorf("close the watching connection: %v", err)
		}
	}()
	var since time.Time
	if err := watch.QueryRow(ctx, "SELECT clock_timestamp()").Scan(&since); err != nil {
		t.Fatalf("read the database clock: %v", err)
	}
	done := make(chan error, 1)
	racers.Go(func() {
		_, err := in.Finance.MapAccount(ctx, in.By(), code, to.ID, 1)
		done <- err
	})
	deadline := time.Now().Add(10 * time.Second)
	for {
		select {
		case err := <-done:
			t.Fatalf("remapping %s finished while the lock was held: %v", code, err)
		default:
		}
		var stopped bool
		if err := watch.QueryRow(ctx,
			`SELECT count(*) FILTER (WHERE wait_event_type = 'Lock') >= $1
			     OR count(*) FILTER (WHERE query = 'rollback' AND state_change > $2) > 0
			 FROM pg_stat_activity WHERE datname = current_database()`, waiting, since,
		).Scan(&stopped); err != nil {
			t.Fatalf("see whether the remapping is stopped: %v", err)
		}
		if stopped {
			return done
		}
		if time.Now().After(deadline) {
			t.Fatalf("remapping %s neither waited on a lock nor rolled back after 10s", code)
		}
		time.Sleep(5 * time.Millisecond)
	}
}

func TestRemappingPiutangUsahaWhileAPostingRunsIsRefusedRatherThanDeadlocked(t *testing.T) {
	for _, c := range []struct {
		doc          sourceDocument
		held, target func(in instance) finance.Account
		refused      string
	}{
		// The invoice names AR_TRADE, so it holds that mapping while it waits for the Account. Asking for
		// the mapping before the Account would not deadlock here, but would with the Jurnal Umum below.
		{
			salesInvoice,
			func(in instance) finance.Account { return in.Receivables },
			func(in instance) finance.Account { return in.Revenue },
			"harus Akun Detail aktif bertipe Aset yang tidak mewajibkan Pusat Biaya",
		},
		// The journal names no mapping: it takes the control account mappings only after its Accounts.
		{
			manualJournal,
			func(in instance) finance.Account { return in.Salaries },
			func(in instance) finance.Account { return in.Cash },
			"sudah memiliki transaksi; Piutang Usaha harus Akun tanpa transaksi agar saldonya hanya dari faktur",
		},
	} {
		t.Run(c.doc.name, func(t *testing.T) {
			t.Parallel()
			in := newInstance(t)
			before := inStatus(t, in, c.doc, "SUBMITTED")

			racers, release := holdRow(t, in, "SELECT 1 FROM fin_accounts WHERE id = $1 FOR UPDATE", c.held(in).ID)
			posted := make(chan error, 1)
			racers.Go(func() { posted <- post(in)(ref(c.doc, before.ID, before.Version)) })
			if done, err := untilWaiting(t, in, 1, posted); done {
				t.Fatalf("the Posting finished while its Account was held: %v", err)
			}
			remapped := in.startRemap(t, racers, finance.AccountMappingARTrade, c.target(in), 2)
			release()

			if err := <-posted; err != nil {
				t.Errorf("the Posting answered %v, want it posted", err)
			}
			err := <-remapped
			invalid, ok := errors.AsType[*core.ValidationError](err)
			if want := []core.FieldError{{Field: "account_id", Message: c.refused}}; !ok || !slices.Equal(invalid.Fields, want) {
				t.Errorf("remapping Piutang Usaha answered %v, want it refused with %+v", err, want)
			}
		})
	}
}

// holdReceivablesMapping holds the AR_TRADE mapping as a Posting does.
func holdReceivablesMapping(t *testing.T, in instance) (racers *sync.WaitGroup, release func()) {
	t.Helper()
	return holdRow(t, in, "SELECT 1 FROM fin_account_mappings WHERE account_id = $1 FOR SHARE", in.Receivables.ID)
}

func TestRemappingAMappingAPostingHoldsGoesThroughOnceItIsLetGo(t *testing.T) {
	t.Parallel()
	in := newInstance(t)
	other := in.Leaf(t, "1202", "Piutang Jasa", finance.AccountTypeAsset, "TRADE_RECEIVABLES")

	racers, release := holdReceivablesMapping(t, in)
	remapped := in.startRemap(t, racers, finance.AccountMappingARTrade, other, 1)
	release()

	if err := <-remapped; err != nil {
		t.Errorf("remapping Piutang Usaha: %v, want it done once the mapping was let go", err)
	}
}

func TestRemappingAMappingThatStaysHeldGivesUp(t *testing.T) {
	t.Parallel()
	in := newInstance(t)
	other := in.Leaf(t, "1202", "Piutang Jasa", finance.AccountTypeAsset, "TRADE_RECEIVABLES")
	holdReceivablesMapping(t, in)
	remap := func(patience time.Duration) error {
		ctx, cancel := context.WithTimeout(context.Background(), patience)
		defer cancel()
		_, err := in.Finance.MapAccount(ctx, in.By(), finance.AccountMappingARTrade, other.ID, 1)
		return err
	}

	// 20 tries again, 50 ms apart, then the database's own answer: lock_not_available.
	start := time.Now()
	err := remap(30 * time.Second)
	if pgErr, ok := errors.AsType[*pgconn.PgError](err); !ok || pgErr.Code != "55P03" {
		t.Errorf("remapping a held mapping answered %v, want SQLSTATE 55P03", err)
	}
	if took := time.Since(start); took < time.Second {
		t.Errorf("remapping a held mapping gave up after %v, want it to keep trying for a second", took)
	}
	// A request that ends first ends the trying with it.
	if err := remap(200 * time.Millisecond); !errors.Is(err, context.DeadlineExceeded) {
		t.Errorf("remapping a held mapping answered %v after its context ended, want the context's error", err)
	}
}
