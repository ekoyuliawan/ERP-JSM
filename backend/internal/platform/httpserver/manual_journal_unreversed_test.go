package httpserver_test

import (
	"net/http"
	"slices"
	"strings"
	"testing"
)

type markedJournal struct {
	reversedJournal

	ReverseNextMonth bool `json:"reverse_next_month"`
}

// markedBody is a journal body marked Perlu dibalik bulan berikutnya.
func markedBody(w world, date, description string) map[string]any {
	body := journalBody(date, description, line(w.salaries, "DEBIT", "100"), line(w.cash, "CREDIT", "100"))
	body["reverse_next_month"] = true
	return body
}

// postMarked posts a marked journal dated date.
func postMarked(t *testing.T, w world, date, description string) manualJournal {
	t.Helper()
	draft := decodeInto[manualJournal](t, manualJournals.mustCreate(t, w.srv.URL, w.admin, markedBody(w, date, description)))
	return decodeInto[manualJournal](t, manualJournals.mustSubmitAndPost(t, w.srv.URL, w.admin, draft.ID, draft.Version))
}

// unreversed is the numbers of the queue Belum dibalik, narrowed by more, sorted, after checking
// that the tab counts as many as it lists.
func unreversed(t *testing.T, w world, more string) []string {
	t.Helper()
	res := call(t, http.MethodGet, w.srv.URL+string(manualJournals)+"?queue=UNREVERSED"+more, nil, w.admin)
	if res.status != http.StatusOK {
		t.Fatalf("queue UNREVERSED%s: status %d body %s", more, res.status, res.body)
	}
	page := decodeInto[struct {
		Items []struct {
			Number string `json:"number"`
		} `json:"items"`
		Total   int `json:"total"`
		Summary struct {
			Queues struct {
				Unreversed *int `json:"unreversed"`
			} `json:"queues"`
		} `json:"summary"`
	}](t, res)
	numbers := make([]string, 0, len(page.Items))
	for _, item := range page.Items {
		numbers = append(numbers, item.Number)
	}
	slices.Sort(numbers)
	if got := page.Summary.Queues.Unreversed; got == nil || *got != len(numbers) || page.Total != len(numbers) {
		t.Errorf("queue UNREVERSED%s: tab %v, total %d, listed %d", more, got, page.Total, len(numbers))
	}
	return numbers
}

func TestTheQueueBelumDibalikHoldsMarkedPostedJournalsWithoutAPostedReversal(t *testing.T) {
	w := newWorld(t)
	srv, admin := w.srv, w.admin
	none := postMarked(t, w, "2026-03-31", "Tanpa pembalikan")
	withDraft := postMarked(t, w, "2026-03-31", "Pembalikan Draf")
	withSubmitted := postMarked(t, w, "2026-03-31", "Pembalikan Diajukan")
	withVoided := postMarked(t, w, "2026-03-31", "Pembalikan di-void")
	withPosted := postMarked(t, w, "2026-03-31", "Pembalikan diposting")
	voided := postMarked(t, w, "2026-03-31", "Jurnalnya di-void")
	// Neither a marked Draf nor a marked submitted journal is posted yet.
	manualJournals.mustCreate(t, srv.URL, admin, markedBody(w, "2026-03-31", "Draf"))
	waiting := decodeInto[manualJournal](t, manualJournals.mustCreate(t, srv.URL, admin, markedBody(w, "2026-03-31", "Diajukan")))
	manualJournals.mustTransition(t, srv.URL, admin, "submit", waiting.ID, waiting.Version)
	accrual(t, w, "2026-03-31", "Tidak bertanda")
	later := postMarked(t, w, "2026-04-30", "Akrual April")

	mustReverse(t, srv.URL, admin, withDraft.ID, "2026-04-01")
	submitted := mustReverse(t, srv.URL, admin, withSubmitted.ID, "2026-04-01")
	manualJournals.mustTransition(t, srv.URL, admin, "submit", submitted.ID, submitted.Version)
	dropped := mustReverse(t, srv.URL, admin, withVoided.ID, "2026-04-01")
	droppedPosted := decodeInto[manualJournal](t, manualJournals.mustSubmitAndPost(t, srv.URL, admin, dropped.ID, dropped.Version))
	manualJournals.mustVoid(t, srv.URL, admin, droppedPosted.ID, droppedPosted.Version, "2026-04-02", "Salah")
	done := mustReverse(t, srv.URL, admin, withPosted.ID, "2026-04-01")
	manualJournals.mustSubmitAndPost(t, srv.URL, admin, done.ID, done.Version)
	manualJournals.mustVoid(t, srv.URL, admin, voided.ID, voided.Version, "2026-04-02", "Salah")

	want := []string{numberOf(none), numberOf(withDraft), numberOf(withSubmitted), numberOf(withVoided), numberOf(later)}
	slices.Sort(want)
	if got := unreversed(t, w, ""); !slices.Equal(got, want) {
		t.Errorf("queue = %v, want %v", got, want)
	}
	// Beranda and the Tutup dialog narrow it by date.
	want = slices.DeleteFunc(want, func(n string) bool { return n == numberOf(later) })
	if got := unreversed(t, w, "&date_to=2026-03-31"); !slices.Equal(got, want) {
		t.Errorf("queue to March = %v, want %v", got, want)
	}
}

type closeWarnings struct {
	Warnings []struct {
		Kind         string `json:"kind"`
		DocumentType string `json:"document_type"`
		Count        int    `json:"count"`
	} `json:"warnings"`
}

func closeWarningsOf(t *testing.T, w world, cookie *http.Cookie, periodID string) response {
	t.Helper()
	return call(t, http.MethodGet, w.srv.URL+"/api/v1/fiscal-periods/"+periodID+"/close-warnings", nil, cookie)
}

func TestClosingAPeriodWarnsOfEarlierJournalsNotReversedAndStillCloses(t *testing.T) {
	w := newWorld(t)
	srv, admin := w.srv, w.admin
	periods := yearOf(t, srv.URL, admin, "TF 2026").Periods
	january, february := periods[0], periods[1]
	said := func(periodID string) string {
		t.Helper()
		res := closeWarningsOf(t, w, admin, periodID)
		if res.status != http.StatusOK {
			t.Fatalf("close warnings: status %d body %s", res.status, res.body)
		}
		got := decodeInto[closeWarnings](t, res)
		if got.Warnings == nil {
			t.Errorf("body = %s, want a list", res.body)
		}
		var said []string
		for _, warning := range got.Warnings {
			said = append(said, warning.Kind+" "+strings.Repeat("|", warning.Count))
		}
		return strings.Join(said, "; ")
	}
	postMarked(t, w, "2026-01-31", "Akrual Januari")
	postMarked(t, w, "2026-02-01", "Akrual Februari")

	// A journal of the period itself is not late yet.
	if got := said(january.ID); got != "" {
		t.Errorf("January warns %q, want nothing", got)
	}
	if got := said(february.ID); got != "UNREVERSED_JOURNALS |" {
		t.Errorf("February warns %q, want one journal", got)
	}
	mustTransition(t, srv.URL, admin, "close", january)
	mustTransition(t, srv.URL, admin, "close", february)

	wantProblem(t, closeWarningsOf(t, w, admin, "019fb000-0000-7000-8000-000000000000"), http.StatusNotFound, "NOT_FOUND")
	grantUser(t, w.Pool, "pembaca@jsm.co.id", map[string][]string{"Pembaca": {"fiscal_period.read", "manual_journal.read"}})
	reader := loginAs(t, srv.URL, "pembaca@jsm.co.id")
	wantProblem(t, closeWarningsOf(t, w, reader, january.ID), http.StatusForbidden, "PERMISSION_DENIED")
}

func TestTheMarkIsKeptByADraftLockedAfterSubmitAndRefusedOnAReversal(t *testing.T) {
	w := newWorld(t)
	srv, admin := w.srv, w.admin
	draft := decodeInto[markedJournal](t, manualJournals.mustCreate(t, srv.URL, admin, markedBody(w, "2026-03-31", "Akrual")))
	if !draft.ReverseNextMonth {
		t.Fatalf("created = %+v, want it marked", draft)
	}
	body := markedBody(w, "2026-03-31", "Akrual")
	body["reverse_next_month"] = false
	saved := decodeInto[markedJournal](t, manualJournals.must(t, http.StatusOK, "save",
		manualJournals.update(t, srv.URL, admin, draft.ID, draft.Version, body)))
	if saved.ReverseNextMonth {
		t.Errorf("saved = %+v, want the mark lifted", saved)
	}
	saved = decodeInto[markedJournal](t, manualJournals.must(t, http.StatusOK, "save",
		manualJournals.update(t, srv.URL, admin, draft.ID, saved.Version, markedBody(w, "2026-03-31", "Akrual"))))
	submitted := decodeInto[markedJournal](t, manualJournals.mustTransition(t, srv.URL, admin, "submit", draft.ID, saved.Version))
	body = markedBody(w, "2026-03-31", "Akrual")
	body["reverse_next_month"] = false
	wantProblem(t, manualJournals.update(t, srv.URL, admin, draft.ID, submitted.Version, body), http.StatusConflict, "VERSION_CONFLICT")
	posted := decodeInto[markedJournal](t, manualJournals.mustTransition(t, srv.URL, admin, "post", draft.ID, submitted.Version))
	if !posted.ReverseNextMonth {
		t.Errorf("posted = %+v, want the mark kept", posted)
	}

	reversal := mustReverse(t, srv.URL, admin, posted.ID, "2026-04-01")
	if got := decodeInto[markedJournal](t, manualJournals.mustGet(t, srv.URL, admin, reversal.ID)); got.ReverseNextMonth {
		t.Errorf("reversal = %+v, want no mark", got)
	}
	body = journalBody("2026-04-01", "Balik", line(w.salaries, "CREDIT", "100"), line(w.cash, "DEBIT", "100"))
	body["reverse_next_month"] = true
	got := manualJournals.update(t, srv.URL, admin, reversal.ID, reversal.Version, body).invalidFields(t)
	if !slices.Equal(got, []string{"reverse_next_month"}) {
		t.Errorf("marking a reversal: fields = %v, want [reverse_next_month]", got)
	}
}
