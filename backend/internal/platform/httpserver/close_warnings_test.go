package httpserver_test

import (
	"fmt"
	"net/http"
	"slices"
	"strings"
	"testing"
)

// warnedOf renders what closing the period warns of, each as "KIND TYPE n".
func warnedOf(t *testing.T, w world, periodID string) []string {
	t.Helper()
	res := closeWarningsOf(t, w, w.admin, periodID)
	if res.status != http.StatusOK {
		t.Fatalf("close warnings: status %d body %s", res.status, res.body)
	}
	var said []string
	for _, warning := range decodeInto[closeWarnings](t, res).Warnings {
		said = append(said, strings.Join(strings.Fields(fmt.Sprint(warning.Kind, " ", warning.DocumentType, " ", warning.Count)), " "))
	}
	return said
}

// The dialog of a close links each count to its list, so each is what that list holds (#644).
func TestClosingAPeriodWarnsOfEverySourceDocumentNotPostedAsItsListCountsThem(t *testing.T) {
	w := newWorld(t)
	base := w.srv.URL
	march := w.year.Periods[2]
	for _, kind := range documentKinds {
		t.Run(kind.name, func(t *testing.T) {
			client := kind.client
			wantCounted := func(when, drafts, submitted string) {
				t.Helper()
				warned := warnedOf(t, w, march.ID)
				for status, want := range map[string]string{"DRAFT": drafts, "SUBMITTED": submitted} {
					prefix := status + "_DOCUMENTS " + strings.ToUpper(kind.resource) + " "
					got := "0"
					for _, line := range warned {
						if n, ok := strings.CutPrefix(line, prefix); ok {
							got = n
						}
					}
					_, listed, _ := client.listed(t, base, w.admin,
						fmt.Sprintf("status=%s&%s=%s&%s=%s", status, kind.fromField, march.StartDate, kind.toField, march.EndDate))
					if got != want || got != fmt.Sprint(listed) {
						t.Errorf("%s: %s warned %s, listed %d, want %s", when, status, got, listed, want)
					}
				}
			}
			draft := decodeInto[returnedDocument](t, client.mustCreate(t, base, w.admin, kind.draft(t, w)))
			wantCounted("a Draf", "1", "0")
			submitted := decodeInto[returnedDocument](t, client.mustTransition(t, base, w.admin, "submit", draft.ID, draft.Version))
			wantCounted("Diajukan", "0", "1")
			posted := decodeInto[returnedDocument](t, client.mustTransition(t, base, w.admin, "post", draft.ID, submitted.Version))
			wantCounted("posted", "0", "0")
			client.mustVoid(t, base, w.admin, draft.ID, posted.Version, "2026-04-02", "Salah input")
			wantCounted("voided", "0", "0")
		})
	}
}

func TestClosingAPeriodCountsADraftOnItsFirstAndLastDayAndDoesNotHoldTheClose(t *testing.T) {
	w := newWorld(t)
	srv, admin := w.srv, w.admin
	january := w.year.Periods[0]
	if got := warnedOf(t, w, january.ID); len(got) != 0 {
		t.Errorf("an empty January warns %v, want nothing", got)
	}
	for _, date := range []string{"2026-01-01", "2026-01-31", "2026-02-01"} {
		manualJournals.mustCreate(t, srv.URL, admin, journalBody(date, "Draf",
			line(w.salaries, "DEBIT", "10"), line(w.cash, "CREDIT", "10")))
	}
	var submitted []manualJournal
	for _, date := range []string{"2026-01-01", "2026-01-31", "2026-02-01"} {
		submitted = append(submitted, submittedDraft(t, srv.URL, admin, w, date))
	}
	held := []string{"SUBMITTED_DOCUMENTS MANUAL_JOURNAL 2", "DRAFT_DOCUMENTS MANUAL_JOURNAL 2"}
	if got := warnedOf(t, w, january.ID); !slices.Equal(got, held) {
		t.Errorf("January with journals Diajukan warns %v, want %v", got, held)
	}
	for _, journal := range submitted {
		manualJournals.mustTransition(t, srv.URL, admin, "return-to-draft", journal.ID, journal.Version)
	}
	want := []string{"DRAFT_DOCUMENTS MANUAL_JOURNAL 4"}
	if got := warnedOf(t, w, january.ID); !slices.Equal(got, want) {
		t.Errorf("January warns %v, want %v", got, want)
	}
	if got := mustTransition(t, srv.URL, admin, "close", january); got.Status != "CLOSED" {
		t.Errorf("January with only drafts = %s, want CLOSED", got.Status)
	}
}

func TestClosingAPeriodWarnsOfInvoicesWhoseFakturPajakIsNotRecordedAsTheirListsCountThem(t *testing.T) {
	w := newWorld(t)
	srv, admin := w.srv, w.admin
	march := w.year.Periods[2]
	taxed := func(date string) submittedInvoice {
		t.Helper()
		return w.postedInvoice(t, date, invoiceLine(w.jasa, "1", "1000000", &w.ppn))
	}
	taxed("2026-02-28")
	taxed("2026-03-01")
	taxed("2026-03-31")
	taxed("2026-04-01")
	w.withTaxInvoice(t, taxed("2026-03-10"))
	w.postedPlainInvoice(t, "2026-03-11", "1000")
	voided := taxed("2026-03-12")
	salesInvoices.mustVoid(t, srv.URL, admin, voided.ID, voided.Version, "2026-03-13", "Salah input")
	deposit := decodeInto[returnedDocument](t, customerDeposits.mustCreate(t, srv.URL, admin, w.customerDepositBody("2026-03-15", "1000000", &w.ppn)))
	customerDeposits.mustSubmitAndPost(t, srv.URL, admin, deposit.ID, deposit.Version)

	want := []string{"MISSING_TAX_INVOICES SALES_INVOICE 2", "MISSING_TAX_INVOICES CUSTOMER_DEPOSIT 1"}
	if got := warnedOf(t, w, march.ID); !slices.Equal(got, want) {
		t.Errorf("March warns %v, want %v", got, want)
	}
	for client, count := range map[documentClient]int{salesInvoices: 2, customerDeposits: 1} {
		_, listed, _ := client.listed(t, srv.URL, admin, fmt.Sprintf(
			"tax_invoice_recorded=false&invoice_date_from=%s&invoice_date_to=%s", march.StartDate, march.EndDate))
		if listed != count {
			t.Errorf("%s lists %d without a Faktur Pajak in March, want %d", client, listed, count)
		}
	}
}
