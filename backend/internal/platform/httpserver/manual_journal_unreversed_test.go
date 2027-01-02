package httpserver_test

import (
	"encoding/json"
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

func removeMark(t *testing.T, w world, cookie *http.Cookie, id string) response {
	t.Helper()
	return call(t, http.MethodPost, w.srv.URL+string(manualJournals)+"/"+id+"/remove-reversal-mark", nil, cookie)
}

// unmarkedJournal is what removing the mark changes, beside what it must leave as it was.
type unmarkedJournal struct {
	ReverseNextMonth bool    `json:"reverse_next_month"`
	RemovedAt        *string `json:"reversal_mark_removed_at"`
	RemovedBy        *struct {
		Name string `json:"name"`
	} `json:"reversal_mark_removed_by"`
	Version int             `json:"version"`
	Trail   json.RawMessage `json:"trail"`
}

func TestRemovingTheMarkDropsAJournalFromTheRemindersAndLeavesTheLedger(t *testing.T) {
	w := newWorld(t)
	srv, admin := w.srv, w.admin
	periods := yearOf(t, srv.URL, admin, "TF 2026").Periods
	january, february := periods[0], periods[1]
	wrong := postMarked(t, w, "2026-01-31", "Salah dicentang")
	// A reversal that is still a Draf leaves its journal Belum dibalik.
	drafted := postMarked(t, w, "2026-01-31", "Pembalikan masih Draf")
	mustReverse(t, srv.URL, admin, drafted.ID, "2026-02-01")
	left := postMarked(t, w, "2026-01-31", "Tetap diingatkan")
	before := decodeInto[unmarkedJournal](t, manualJournals.mustGet(t, srv.URL, admin, wrong.ID))
	// The mark goes also once the journal's period is closed: nothing is posted.
	mustTransition(t, srv.URL, admin, "close", january)

	res := manualJournals.must(t, http.StatusOK, "remove mark", removeMark(t, w, admin, wrong.ID))

	got := decodeInto[unmarkedJournal](t, res)
	if got.ReverseNextMonth || got.RemovedAt == nil || got.RemovedBy == nil || got.RemovedBy.Name == "" {
		t.Errorf("removed = %s, want no mark, and when and who", res.body)
	}
	if got.Version != before.Version || string(got.Trail) != string(before.Trail) {
		t.Errorf("version %d trail %s, want %d and %s", got.Version, got.Trail, before.Version, before.Trail)
	}
	manualJournals.must(t, http.StatusOK, "remove mark", removeMark(t, w, admin, drafted.ID))
	if queue := unreversed(t, w, ""); !slices.Equal(queue, []string{numberOf(left)}) {
		t.Errorf("queue = %v, want only %s", queue, numberOf(left))
	}
	warned := decodeInto[closeWarnings](t, closeWarningsOf(t, w, admin, february.ID))
	// The reversal still a Draf is warned of as a draft; only one journal is left to reverse.
	unreversedCount := 0
	for _, warning := range warned.Warnings {
		if warning.Kind == "UNREVERSED_JOURNALS" {
			unreversedCount += warning.Count
		}
	}
	if unreversedCount != 1 {
		t.Errorf("February warns %+v, want one journal not reversed", warned.Warnings)
	}
	// It is reversed like any journal without a mark.
	mustReverse(t, srv.URL, admin, wrong.ID, "2026-02-01")
}

func TestTheMarkIsRemovedOnlyFromAJournalBelumDibalik(t *testing.T) {
	w := newWorld(t)
	srv, admin := w.srv, w.admin
	draft := decodeInto[manualJournal](t, manualJournals.mustCreate(t, srv.URL, admin, markedBody(w, "2026-03-31", "Draf")))
	waiting := decodeInto[manualJournal](t, manualJournals.mustCreate(t, srv.URL, admin, markedBody(w, "2026-03-31", "Diajukan")))
	manualJournals.mustTransition(t, srv.URL, admin, "submit", waiting.ID, waiting.Version)
	voided := postMarked(t, w, "2026-03-31", "Di-void")
	manualJournals.mustVoid(t, srv.URL, admin, voided.ID, voided.Version, "2026-04-02", "Salah")
	unmarked := accrual(t, w, "2026-03-31", "Tidak bertanda")
	done := postMarked(t, w, "2026-03-31", "Sudah dibalik")
	reversal := mustReverse(t, srv.URL, admin, done.ID, "2026-04-01")
	manualJournals.mustSubmitAndPost(t, srv.URL, admin, reversal.ID, reversal.Version)
	twice := postMarked(t, w, "2026-03-31", "Dua kali")
	manualJournals.must(t, http.StatusOK, "remove mark", removeMark(t, w, admin, twice.ID))

	for name, id := range map[string]string{
		"Draf": draft.ID, "Diajukan": waiting.ID, "di-void": voided.ID,
		"tanpa tanda": unmarked.ID, "sudah dibalik": done.ID, "permintaan kedua": twice.ID,
	} {
		t.Run(name, func(t *testing.T) {
			wantProblem(t, removeMark(t, w, admin, id), http.StatusConflict, "VERSION_CONFLICT")
		})
	}
	wantProblem(t, removeMark(t, w, admin, "019fb000-0000-7000-8000-000000000000"), http.StatusNotFound, "NOT_FOUND")

	kept := postMarked(t, w, "2026-03-31", "Tanpa hak")
	grantUser(t, w.Pool, "pembuat@jsm.co.id", map[string][]string{"Pembuat": {"manual_journal.read", "manual_journal.create"}})
	wantProblem(t, removeMark(t, w, loginAs(t, srv.URL, "pembuat@jsm.co.id"), kept.ID), http.StatusForbidden, "PERMISSION_DENIED")
	if got := decodeInto[unmarkedJournal](t, manualJournals.mustGet(t, srv.URL, admin, kept.ID)); !got.ReverseNextMonth || got.RemovedAt != nil {
		t.Errorf("refused = %+v, want the mark kept", got)
	}
}
