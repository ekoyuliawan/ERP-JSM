package httpserver_test

import (
	"fmt"
	"maps"
	"net/http"
	"slices"
	"testing"
)

// documentClient drives one kind of Source Document over HTTP through the routes every Source
// Document shares under its collection path: create, edit and delete a draft, read it, move it
// along its Document Status, and void it.
type documentClient string

const (
	manualJournals documentClient = "/api/v1/manual-journals"
	salesInvoices  documentClient = "/api/v1/sales-invoices"
)

func (d documentClient) create(t *testing.T, baseURL string, cookie *http.Cookie, body map[string]any) response {
	t.Helper()
	return call(t, http.MethodPost, baseURL+string(d), body, cookie)
}

// mustCreate creates body and fails the test unless it answers 201.
func (d documentClient) mustCreate(t *testing.T, baseURL string, cookie *http.Cookie, body map[string]any) response {
	t.Helper()
	return d.must(t, http.StatusCreated, "create", d.create(t, baseURL, cookie, body))
}

// update saves body over the draft id at version.
func (d documentClient) update(t *testing.T, baseURL string, cookie *http.Cookie, id string, version int, body map[string]any) response {
	t.Helper()
	versioned := maps.Clone(body)
	versioned["version"] = version
	return call(t, http.MethodPut, baseURL+string(d)+"/"+id, versioned, cookie)
}

// remove deletes the draft id at version.
func (d documentClient) remove(t *testing.T, baseURL string, cookie *http.Cookie, id string, version int) response {
	t.Helper()
	return call(t, http.MethodDelete, fmt.Sprintf("%s%s/%s?version=%d", baseURL, d, id, version), nil, cookie)
}

func (d documentClient) get(t *testing.T, baseURL string, cookie *http.Cookie, id string) response {
	t.Helper()
	return call(t, http.MethodGet, baseURL+string(d)+"/"+id, nil, cookie)
}

// mustGet reads id and fails the test unless it answers 200.
func (d documentClient) mustGet(t *testing.T, baseURL string, cookie *http.Cookie, id string) response {
	t.Helper()
	return d.must(t, http.StatusOK, "get", d.get(t, baseURL, cookie, id))
}

// transition runs the Document Status action verb (submit, return-to-draft, post) on id at version.
func (d documentClient) transition(t *testing.T, baseURL string, cookie *http.Cookie, verb, id string, version int) response {
	t.Helper()
	return call(t, http.MethodPost, baseURL+string(d)+"/"+id+"/"+verb, map[string]any{"version": version}, cookie)
}

// mustTransition runs verb on id at version and fails the test unless it answers 200.
func (d documentClient) mustTransition(t *testing.T, baseURL string, cookie *http.Cookie, verb, id string, version int) response {
	t.Helper()
	return d.must(t, http.StatusOK, verb, d.transition(t, baseURL, cookie, verb, id, version))
}

// mustSubmitAndPost submits the draft id at version and posts it, failing the test unless both
// answer 200, and answers the post.
func (d documentClient) mustSubmitAndPost(t *testing.T, baseURL string, cookie *http.Cookie, id string, version int) response {
	t.Helper()
	submitted := decodeInto[struct {
		Version int `json:"version"`
	}](t, d.mustTransition(t, baseURL, cookie, "submit", id, version))
	return d.mustTransition(t, baseURL, cookie, "post", id, submitted.Version)
}

// void voids id at version on date for reason.
func (d documentClient) void(t *testing.T, baseURL string, cookie *http.Cookie, id string, version int, date, reason string) response {
	t.Helper()
	body := map[string]any{"version": version, "void_date": date, "reason": reason}
	return call(t, http.MethodPost, baseURL+string(d)+"/"+id+"/void", body, cookie)
}

// mustVoid voids id and fails the test unless it answers 200.
func (d documentClient) mustVoid(t *testing.T, baseURL string, cookie *http.Cookie, id string, version int, date, reason string) response {
	t.Helper()
	return d.must(t, http.StatusOK, "void", d.void(t, baseURL, cookie, id, version, date, reason))
}

// voidRefusal is a void the document must refuse: with VALIDATION_FAILED and its invalid fields,
// or with a Posting Engine code and the fields of its violations.
type voidRefusal struct {
	date, reason string
	code         string
	fields       []string
}

// mustRefuseVoid voids the POSTED document id at version, wants the refusal, and wants the
// document still POSTED at that version afterwards.
func (d documentClient) mustRefuseVoid(t *testing.T, baseURL string, cookie *http.Cookie, id string, version int, want voidRefusal) {
	t.Helper()
	res := d.void(t, baseURL, cookie, id, version, want.date, want.reason)
	var fields []string
	if want.code == "VALIDATION_FAILED" {
		fields = res.invalidFields(t)
	} else {
		problem := res.postingProblem(t)
		if problem.code != want.code {
			t.Errorf("code = %s, want %s", problem.code, want.code)
		}
		fields = problem.fields
	}
	if !slices.Equal(fields, want.fields) {
		t.Errorf("fields = %v, want %v", fields, want.fields)
	}
	after := decodeInto[struct {
		Status  string `json:"status"`
		Version int    `json:"version"`
	}](t, d.mustGet(t, baseURL, cookie, id))
	if after.Status != "POSTED" || after.Version != version {
		t.Errorf("after the rejected void: %s version %d, want it POSTED and unchanged", after.Status, after.Version)
	}
}

func (d documentClient) must(t *testing.T, status int, action string, res response) response {
	t.Helper()
	if res.status != status {
		t.Fatalf("%s %s: status %d, want %d; body %s", action, d, res.status, status, res.body)
	}
	return res
}
