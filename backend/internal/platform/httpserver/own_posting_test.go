package httpserver_test

import (
	"context"
	"net/http"
	"slices"
	"strings"
	"testing"
)

// The setting that keeps a submitter from posting their own document (#591), for every Source
// Document and for the Administrator too.

// forbidOwnPosting switches the setting on or off, keeping the kinds that need an Approval.
func forbidOwnPosting(t *testing.T, baseURL string, admin *http.Cookie, forbid bool) {
	t.Helper()
	current := readApprovalSettings(t, baseURL, admin)
	res := call(t, http.MethodPut, baseURL+approvalSettingsPath, map[string]any{
		"version": current.Version, "required_document_types": listed(current.Required), "forbid_posting_own_submission": forbid,
	}, admin)
	if res.status != http.StatusOK {
		t.Fatalf("set forbid_posting_own_submission to %v: status %d body %s", forbid, res.status, res.body)
	}
}

func journalEntries(t *testing.T, w world) int {
	t.Helper()
	var count int
	if err := w.Pool.QueryRow(context.Background(), "SELECT count(*) FROM fin_journal_entries").Scan(&count); err != nil {
		t.Fatalf("count journal entries: %v", err)
	}
	return count
}

func TestNobodyPostsTheirOwnSubmissionWhileTheSettingIsOn(t *testing.T) {
	w := newWorld(t)
	url := w.srv.URL
	var permissions []string
	for _, kind := range documentKinds {
		permissions = append(permissions, kind.resource+".read", kind.resource+".post")
	}
	grantUser(t, w.Pool, "finance@jsm.co.id", map[string][]string{"Pemosting": permissions})
	other := loginAs(t, url, "finance@jsm.co.id")

	for _, kind := range documentKinds {
		t.Run(kind.name, func(t *testing.T) {
			// Drafted first, so that whatever it builds on is posted while the setting is off.
			body := kind.draft(t, w)
			forbidOwnPosting(t, url, w.admin, true)
			t.Cleanup(func() { forbidOwnPosting(t, url, w.admin, false) })
			client := kind.client
			draft := approvalOf(t, client.mustCreate(t, url, w.admin, body))
			submitted := approvalOf(t, client.mustTransition(t, url, w.admin, "submit", draft.ID, draft.Version))
			before := journalEntries(t, w)

			wantRejection(t, "post own submission", client.transition(t, url, w.admin, "post", draft.ID, submitted.Version), "POSTING_OWN_SUBMISSION")

			got := approvalOf(t, client.mustGet(t, url, w.admin, draft.ID))
			if got.Version != submitted.Version || got.Status != "SUBMITTED" || got.Number != nil {
				t.Errorf("after the refusal: %+v, want the submitted document unchanged and without a number", got)
			}
			if after := journalEntries(t, w); after != before {
				t.Errorf("journal entries %d after the refusal, want still %d", after, before)
			}
			posted := approvalOf(t, client.mustTransition(t, url, other, "post", draft.ID, submitted.Version))
			if posted.Status != "POSTED" {
				t.Errorf("posted by another = %s, want POSTED", posted.Status)
			}
		})
	}
}

func TestOnlyTheLatestSubmitterIsKeptFromPosting(t *testing.T) {
	w := newApprovalWorld(t)
	url := w.srv.URL
	grantUser(t, w.Pool, "akuntan@jsm.co.id", map[string][]string{"Pengaju dan pemosting": {"sales_invoice.read", "sales_invoice.submit", "sales_invoice.post"}})
	accountant := loginAs(t, url, "akuntan@jsm.co.id")

	// Off, the submitter posts as before.
	own := w.submittedBy(t, w.admin)
	first := approvalOf(t, salesInvoices.mustTransition(t, url, w.admin, "post", own.ID, own.Version))
	forbidOwnPosting(t, url, w.admin, true)

	submitted := w.submittedBy(t, w.admin)
	wantRejection(t, "post own", salesInvoices.transition(t, url, w.admin, "post", submitted.ID, submitted.Version), "POSTING_OWN_SUBMISSION")
	draft := approvalOf(t, salesInvoices.must(t, http.StatusOK, "return", salesInvoices.returnToDraft(t, url, w.admin, submitted.ID, submitted.Version, "")))
	again := approvalOf(t, salesInvoices.mustTransition(t, url, accountant, "submit", submitted.ID, draft.Version))
	wantRejection(t, "the new submitter", salesInvoices.transition(t, url, accountant, "post", again.ID, again.Version), "POSTING_OWN_SUBMISSION")

	posted := approvalOf(t, salesInvoices.mustTransition(t, url, w.admin, "post", again.ID, again.Version))

	// The refused posts took no number.
	if valueOf(first.Number) != "INV/2026/03/0001" || valueOf(posted.Number) != "INV/2026/03/0002" {
		t.Errorf("numbers %s then %s, want INV/2026/03/0001 and 0002", valueOf(first.Number), valueOf(posted.Number))
	}
}

func TestThePostingOfOnesOwnSubmissionIsToldBesideApproval(t *testing.T) {
	w := newApprovalWorld(t)
	url := w.srv.URL
	me := func(cookie *http.Cookie) bool {
		t.Helper()
		res := call(t, http.MethodGet, url+"/api/v1/me", nil, cookie)
		return decodeInto[struct {
			Forbid bool `json:"forbid_posting_own_submission"`
		}](t, res).Forbid
	}
	if me(w.poster) || readApprovalSettings(t, url, w.admin).ForbidOwnPosting {
		t.Error("the setting is on at first, want off")
	}

	requireApproval(t, url, w.admin, "SALES_INVOICE")
	forbidOwnPosting(t, url, w.admin, true)

	if !me(w.poster) || !readApprovalSettings(t, url, w.admin).ForbidOwnPosting {
		t.Error("the setting is off after switching it on")
	}
	// With both on, the submitter may neither approve nor post.
	submitted := w.submittedBy(t, w.admin)
	wantRejection(t, "approve own", salesInvoices.transition(t, url, w.admin, "approve", submitted.ID, submitted.Version), "APPROVAL_OWN_SUBMISSION")
	approved := approvalOf(t, salesInvoices.mustTransition(t, url, w.head, "approve", submitted.ID, submitted.Version))
	wantRejection(t, "post own", salesInvoices.transition(t, url, w.admin, "post", submitted.ID, approved.Version), "POSTING_OWN_SUBMISSION")
	salesInvoices.mustTransition(t, url, w.poster, "post", submitted.ID, approved.Version)
}

// The two queues hold what waits for a step of whoever reads them: nobody approves their own
// submission (#704), nor posts it while that is forbidden.
func TestOnesOwnSubmissionLeavesTheQueueOfAStepOneMayNotTake(t *testing.T) {
	w := newWorld(t)
	url := w.srv.URL
	permissions := everyApproval()
	for _, kind := range documentKinds {
		permissions = append(permissions, kind.resource+".post")
	}
	grantUser(t, w.Pool, "lain@jsm.co.id", map[string][]string{"Penyetuju dan pemosting": permissions})
	other := loginAs(t, url, "lain@jsm.co.id")

	for _, kind := range documentKinds {
		t.Run(kind.name, func(t *testing.T) {
			client := kind.client
			body := kind.draft(t, w)
			t.Cleanup(func() {
				requireApproval(t, url, w.admin)
				forbidOwnPosting(t, url, w.admin, false)
			})
			requireApproval(t, url, w.admin, strings.ToUpper(kind.resource))
			draft := approvalOf(t, client.mustCreate(t, url, w.admin, body))
			submitted := approvalOf(t, client.mustTransition(t, url, w.admin, "submit", draft.ID, draft.Version))

			// wantQueued fails unless the document is in the queue for its submitter and for the other
			// User as said, each count agreeing with its list, and stays among the Diajukan.
			wantQueued := func(when, queue, counted string, own, others bool) {
				t.Helper()
				for who, want := range map[*http.Cookie]bool{w.admin: own, other: others} {
					listed := queuedOf(t, url, who, client, "?queue="+queue)
					count := queuedOf(t, url, who, client, "").Summary.Queues[counted]
					if listed.holds(draft.ID) != want || count != listed.Total {
						t.Errorf("%s: by the submitter %v: in the queue %v (want %v), counted %d, listed %d",
							when, who == w.admin, listed.holds(draft.ID), want, count, listed.Total)
					}
				}
				if !queuedOf(t, url, w.admin, client, "?status=SUBMITTED").holds(draft.ID) {
					t.Errorf("%s: not among the Diajukan", when)
				}
			}
			wantQueued("waiting for approval", "AWAITING_APPROVAL", "awaiting_approval", false, true)
			client.mustTransition(t, url, other, "approve", draft.ID, submitted.Version)
			wantQueued("approved, posting one's own allowed", "SUBMITTED", "submitted", true, true)
			forbidOwnPosting(t, url, w.admin, true)
			wantQueued("approved, posting one's own forbidden", "SUBMITTED", "submitted", false, true)
		})
	}
}

// Who takes neither step of a document reads both queues whole, their own submission with it; who
// takes either one still has it left out (#824).
func TestOwnSubmissionLeavesTheQueuesOnlyOfWhoApprovesOrPostsIt(t *testing.T) {
	w := newWorld(t)
	url := w.srv.URL
	permissions := everyApproval()
	for _, kind := range documentKinds {
		permissions = append(permissions, kind.resource+".post")
	}
	grantUser(t, w.Pool, "lain@jsm.co.id", map[string][]string{"Penyetuju dan pemosting": permissions})
	other := loginAs(t, url, "lain@jsm.co.id")

	for _, kind := range documentKinds {
		t.Run(kind.name, func(t *testing.T) {
			client := kind.client
			body := kind.draft(t, w)
			t.Cleanup(func() {
				requireApproval(t, url, w.admin)
				forbidOwnPosting(t, url, w.admin, false)
			})
			requireApproval(t, url, w.admin, strings.ToUpper(kind.resource))
			forbidOwnPosting(t, url, w.admin, true)
			created := decodeInto[struct {
				ID        string `json:"id"`
				DraftCode string `json:"draft_code"`
				Version   int    `json:"version"`
			}](t, client.mustCreate(t, url, w.admin, body))
			version := created.Version

			for _, submitter := range []struct {
				who, step string
				seesOwn   bool
			}{
				{who: "pengaju", seesOwn: true},
				{who: "penyetuju", step: "approve"},
				{who: "pemosting", step: "post"},
			} {
				// Only this kind's Permissions, so another kind's cannot stand in for them.
				holds := []string{kind.resource + ".read", kind.resource + ".submit"}
				if submitter.step != "" {
					holds = append(holds, kind.resource+"."+submitter.step)
				}
				email := submitter.who + "." + kind.resource + "@jsm.co.id"
				grantUser(t, w.Pool, email, map[string][]string{submitter.who + " " + kind.resource: holds})
				cookie := loginAs(t, url, email)
				wantQueued := func(queue, counted string) {
					t.Helper()
					listed := queuedOf(t, url, cookie, client, "?queue="+queue)
					count := queuedOf(t, url, cookie, client, "").Summary.Queues[counted]
					if listed.holds(created.ID) != submitter.seesOwn || count != listed.Total {
						t.Errorf("%s, %s: in the queue %v (want %v), counted %d, listed %d",
							submitter.who, queue, listed.holds(created.ID), submitter.seesOwn, count, listed.Total)
					}
					rows := mustExportList(t, url, cookie, string(client), "?queue="+queue).tableRows(t)
					exported := slices.ContainsFunc(rows, func(row []string) bool { return slices.Contains(row, created.DraftCode) })
					if exported != submitter.seesOwn {
						t.Errorf("%s, %s: exported %v, want %v", submitter.who, queue, exported, submitter.seesOwn)
					}
				}

				submitted := approvalOf(t, client.mustTransition(t, url, cookie, "submit", created.ID, version))
				wantQueued("AWAITING_APPROVAL", "awaiting_approval")
				approved := approvalOf(t, client.mustTransition(t, url, other, "approve", created.ID, submitted.Version))
				wantQueued("SUBMITTED", "submitted")
				returned := approvalOf(t, client.must(t, http.StatusOK, "return",
					client.returnToDraft(t, url, other, created.ID, approved.Version, "Salah harga")))
				version = returned.Version
			}
		})
	}
}
