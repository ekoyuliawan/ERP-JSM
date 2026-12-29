package httpserver_test

import (
	"context"
	"net/http"
	"slices"
	"testing"
)

// listed is what the list of d answers under query: the ids of its rows, its total, and how many
// its queues count in all.
func (d documentClient) listed(t *testing.T, baseURL string, cookie *http.Cookie, query string) ([]string, int, int) {
	t.Helper()
	res := d.must(t, http.StatusOK, "list "+query, call(t, http.MethodGet, baseURL+string(d)+"?page_size=200&"+query, nil, cookie))
	page := decodeInto[struct {
		Items []struct {
			ID string `json:"id"`
		} `json:"items"`
		Total   int `json:"total"`
		Summary *struct {
			Queues struct {
				All int `json:"all"`
			} `json:"queues"`
		} `json:"summary"`
	}](t, res)
	ids := make([]string, 0, len(page.Items))
	for _, item := range page.Items {
		ids = append(ids, item.ID)
	}
	all := page.Total
	if page.Summary != nil {
		all = page.Summary.Queues.All
	}
	return ids, page.Total, all
}

// Beranda counts a User's own Draf and the ones sent back to them, and each count opens the list
// filtered to exactly those (#538).
func TestEverySourceDocumentListNarrowsToOwnAndReturnedDocuments(t *testing.T) {
	w := newWorld(t)
	const otherEmail = "lain@jsm.co.id"
	grantUser(t, w.Pool, otherEmail, nil)
	if _, err := w.Pool.Exec(context.Background(), `INSERT INTO core_user_roles (user_id, role_id)
		SELECT u.id, r.id FROM core_users u, core_roles r WHERE u.email = $1 AND r.is_system`, otherEmail); err != nil {
		t.Fatalf("make the other User an Administrator: %v", err)
	}
	base := w.srv.URL
	other := loginAs(t, base, otherEmail)

	for _, kind := range documentKinds {
		t.Run(kind.name, func(t *testing.T) {
			client := kind.client
			draft := decodeInto[returnedDocument](t, client.mustCreate(t, base, w.admin, kind.draft(t, w)))
			wantListed := func(when string, cookie *http.Cookie, query string, want bool) {
				t.Helper()
				ids, total, all := client.listed(t, base, cookie, query)
				if got := slices.Contains(ids, draft.ID); got != want {
					t.Errorf("%s, %s: listed %v, want %v", when, query, got, want)
				}
				if total != len(ids) || all != total {
					t.Errorf("%s, %s: %d rows, total %d, queues count %d; want one number", when, query, len(ids), total, all)
				}
			}

			wantListed("a new Draf", w.admin, "mine=true&status=DRAFT", true)
			wantListed("a new Draf", other, "mine=true&status=DRAFT", false)
			wantListed("a new Draf", other, "mine=false", true)
			wantListed("a new Draf", w.admin, "returned=true", false)

			submitted := decodeInto[returnedDocument](t, client.mustTransition(t, base, w.admin, "submit", draft.ID, draft.Version))
			returned := decodeInto[returnedDocument](t, client.must(t, http.StatusOK, "return",
				client.returnToDraft(t, base, other, draft.ID, submitted.Version, "Salah harga")))
			wantListed("returned", w.admin, "mine=true&returned=true", true)
			// It is its maker's, not the one's who sent it back.
			wantListed("returned", other, "mine=true&returned=true", false)
			wantListed("returned", other, "returned=true", true)

			client.mustTransition(t, base, w.admin, "submit", draft.ID, returned.Version)
			wantListed("submitted again", w.admin, "returned=true", false)
			wantListed("submitted again", w.admin, "mine=true", true)
		})
	}
}
