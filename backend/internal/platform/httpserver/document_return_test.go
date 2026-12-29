package httpserver_test

import (
	"context"
	"net/http"
	"strings"
	"testing"
)

type returnedDocument struct {
	ID      string `json:"id"`
	Status  string `json:"status"`
	Version int    `json:"version"`
	Trail   struct {
		ReturnedAt   string   `json:"returned_at"`
		ReturnedBy   *userRef `json:"returned_by"`
		ReturnReason string   `json:"return_reason"`
	} `json:"trail"`
}

// returnToDraft asks for Kembalikan ke Draf of id at version with reason, left out when empty.
func (d documentClient) returnToDraft(t *testing.T, baseURL string, cookie *http.Cookie, id string, version int, reason string) response {
	t.Helper()
	body := map[string]any{"version": version}
	if reason != "" {
		body["reason"] = reason
	}
	return call(t, http.MethodPost, baseURL+string(d)+"/"+id+"/return-to-draft", body, cookie)
}

// returnedInList is the returned mark of id in the list of d.
func (d documentClient) returnedInList(t *testing.T, baseURL string, cookie *http.Cookie, id string) bool {
	t.Helper()
	res := d.must(t, http.StatusOK, "list", call(t, http.MethodGet, baseURL+string(d)+"?page_size=200", nil, cookie))
	page := decodeInto[struct {
		Items []struct {
			ID       string `json:"id"`
			Returned bool   `json:"returned"`
		} `json:"items"`
	}](t, res)
	for _, item := range page.Items {
		if item.ID == id {
			return item.Returned
		}
	}
	t.Fatalf("%s is not in the list of %s: %s", id, d, res.body)
	return false
}

func TestEverySourceDocumentReturnedToDraftKeepsWhoReturnedItAndWhy(t *testing.T) {
	w := newWorld(t)
	const reviewerEmail = "pemeriksa@jsm.co.id"
	grantUser(t, w.Pool, reviewerEmail, nil)
	if _, err := w.Pool.Exec(context.Background(), `INSERT INTO core_user_roles (user_id, role_id)
		SELECT u.id, r.id FROM core_users u, core_roles r WHERE u.email = $1 AND r.is_system`, reviewerEmail); err != nil {
		t.Fatalf("make the reviewer an Administrator: %v", err)
	}
	base := w.srv.URL
	reviewer := loginAs(t, base, reviewerEmail)

	for _, kind := range documentKinds {
		t.Run(kind.name, func(t *testing.T) {
			client := kind.client
			body := kind.draft(t, w)
			as := func(res response) returnedDocument {
				t.Helper()
				return decodeInto[returnedDocument](t, res)
			}
			draft := as(client.mustCreate(t, base, w.admin, body))
			if draft.Trail.ReturnedBy != nil || client.returnedInList(t, base, w.admin, draft.ID) {
				t.Errorf("a new draft is marked returned: %+v", draft.Trail)
			}
			submitted := as(client.mustTransition(t, base, w.admin, "submit", draft.ID, draft.Version))

			// Anyone but the submitter gives a reason, within the length of a void's.
			for reason, want := range map[string]string{
				"":                       "wajib diisi karena bukan Anda yang mengajukan",
				" \n ":                   "wajib diisi karena bukan Anda yang mengajukan",
				strings.Repeat("a", 501): "paling banyak 500 karakter",
			} {
				res := client.returnToDraft(t, base, reviewer, draft.ID, submitted.Version, reason)
				if got := res.fieldMessage(t, "reason"); got != want {
					t.Errorf("reason %.10q: %q, want %q", reason, got, want)
				}
			}
			if res := client.returnToDraft(t, base, reviewer, draft.ID, draft.Version, "Salah harga"); res.status != http.StatusConflict {
				t.Errorf("return at a stale version: status %d, want 409; body %s", res.status, res.body)
			}
			if after := as(client.mustGet(t, base, w.admin, draft.ID)); after.Status != "SUBMITTED" || after.Version != submitted.Version || after.Trail.ReturnedBy != nil {
				t.Errorf("after the refused returns: %s version %d %+v, want it SUBMITTED and unchanged", after.Status, after.Version, after.Trail)
			}

			returned := as(client.must(t, http.StatusOK, "return", client.returnToDraft(t, base, reviewer, draft.ID, submitted.Version, "  Harga belum sesuai  ")))
			wantReturned := func(when string, doc returnedDocument, by, reason string) {
				t.Helper()
				if doc.Trail.ReturnedBy == nil || doc.Trail.ReturnedBy.Email != by || doc.Trail.ReturnReason != reason || doc.Trail.ReturnedAt == "" {
					t.Errorf("%s: returned by %+v at %q for %q, want %s for %q", when, doc.Trail.ReturnedBy, doc.Trail.ReturnedAt, doc.Trail.ReturnReason, by, reason)
				}
			}
			wantReturned("returned", returned, reviewerEmail, "Harga belum sesuai")
			if !client.returnedInList(t, base, w.admin, draft.ID) {
				t.Error("the returned Draf is not marked in the list")
			}

			saved := returned
			for range 2 {
				saved = as(client.must(t, http.StatusOK, "update", client.update(t, base, w.admin, draft.ID, saved.Version, body)))
			}
			wantReturned("saved twice", saved, reviewerEmail, "Harga belum sesuai")

			again := as(client.mustTransition(t, base, w.admin, "submit", draft.ID, saved.Version))
			wantReturned("submitted again", again, reviewerEmail, "Harga belum sesuai")
			if client.returnedInList(t, base, w.admin, draft.ID) {
				t.Error("a document submitted again is still marked returned in the list")
			}

			// The submitter withdraws their own without saying why; it replaces the last record.
			withdrawn := as(client.must(t, http.StatusOK, "withdraw", client.returnToDraft(t, base, w.admin, draft.ID, again.Version, "")))
			wantReturned("withdrawn", withdrawn, adminEmail, "")

			final := as(client.mustSubmitAndPost(t, base, w.admin, draft.ID, withdrawn.Version))
			wantReturned("posted", final, adminEmail, "")
		})
	}
}
