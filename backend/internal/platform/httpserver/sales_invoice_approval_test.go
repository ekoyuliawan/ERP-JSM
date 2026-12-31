package httpserver_test

import (
	"net/http"
	"slices"
	"strings"
	"testing"
)

// Approval (ADR 0026) through the HTTP API: the Approval Settings an Administrator keeps, and the
// Faktur Penjualan they hold back from Posting.

const approvalSettingsPath = "/api/v1/approval-settings"

type approvalSettings struct {
	Version    int      `json:"version"`
	Required   []string `json:"required_document_types"`
	Approvable []string `json:"approvable_document_types"`
	// ForbidOwnPosting keeps a submitter from posting their own document (#591).
	ForbidOwnPosting bool     `json:"forbid_posting_own_submission"`
	UpdatedAt        *string  `json:"updated_at"`
	UpdatedBy        *userRef `json:"updated_by"`
}

type approvalDocument struct {
	ID            string  `json:"id"`
	Status        string  `json:"status"`
	Version       int     `json:"version"`
	Number        *string `json:"number"`
	ApprovalState *string `json:"approval_state"`
	Trail         struct {
		ApprovedAt *string  `json:"approved_at"`
		ApprovedBy *userRef `json:"approved_by"`
	} `json:"trail"`
}

func readApprovalSettings(t *testing.T, baseURL string, cookie *http.Cookie) approvalSettings {
	t.Helper()
	res := call(t, http.MethodGet, baseURL+approvalSettingsPath, nil, cookie)
	if res.status != http.StatusOK {
		t.Fatalf("read approval settings: status %d body %s", res.status, res.body)
	}
	return decodeInto[approvalSettings](t, res)
}

func saveApprovalSettings(t *testing.T, baseURL string, cookie *http.Cookie, version int, types ...string) response {
	t.Helper()
	return call(t, http.MethodPut, baseURL+approvalSettingsPath,
		map[string]any{"version": version, "required_document_types": listed(types), "forbid_posting_own_submission": false}, cookie)
}

// requireApproval makes the kinds of types need an Approval, and no other kind.
func requireApproval(t *testing.T, baseURL string, admin *http.Cookie, types ...string) {
	t.Helper()
	res := saveApprovalSettings(t, baseURL, admin, readApprovalSettings(t, baseURL, admin).Version, types...)
	if res.status != http.StatusOK {
		t.Fatalf("require approval of %v: status %d body %s", types, res.status, res.body)
	}
}

func approvalOf(t *testing.T, res response) approvalDocument {
	t.Helper()
	return decodeInto[approvalDocument](t, res)
}

// stateOf is the approval state the document answers, or "" for none.
func stateOf(i approvalDocument) string {
	if i.ApprovalState == nil {
		return ""
	}
	return *i.ApprovalState
}

func wantRejection(t *testing.T, action string, res response, code string) {
	t.Helper()
	if res.status != http.StatusUnprocessableEntity || res.problemCode(t) != code {
		t.Errorf("%s: status %d body %s, want 422 %s", action, res.status, res.body, code)
	}
}

// approvalWorld is a world with a staff member who makes and submits invoices, a head who only
// approves them, and a finance User who only posts them.
type approvalWorld struct {
	world
	staff, head, poster, reader *http.Cookie
}

func newApprovalWorld(t *testing.T) approvalWorld {
	t.Helper()
	w := newWorld(t)
	for email, role := range map[string][]string{
		"staf@jsm.co.id":     {"sales_invoice.read", "sales_invoice.create", "sales_invoice.submit"},
		"pimpinan@jsm.co.id": {"sales_invoice.read", "sales_invoice.approve"},
		"finance@jsm.co.id":  {"sales_invoice.read", "sales_invoice.post"},
		"pembaca@jsm.co.id":  {"sales_invoice.read"},
	} {
		grantUser(t, w.Pool, email, map[string][]string{email: role})
	}
	url := w.srv.URL
	return approvalWorld{
		world: w, staff: loginAs(t, url, "staf@jsm.co.id"), head: loginAs(t, url, "pimpinan@jsm.co.id"),
		poster: loginAs(t, url, "finance@jsm.co.id"), reader: loginAs(t, url, "pembaca@jsm.co.id"),
	}
}

// submittedBy saves a draft and submits it as cookie.
func (w approvalWorld) submittedBy(t *testing.T, cookie *http.Cookie) approvalDocument {
	t.Helper()
	body := w.invoiceBody("2026-03-10", "2026-04-09", invoiceLine(w.jasa, "1", "1000000", &w.ppn))
	body["lines"].([]map[string]any)[0]["cost_center_id"] = w.bpo.ID
	draft := approvalOf(t, salesInvoices.mustCreate(t, w.srv.URL, cookie, body))
	return approvalOf(t, salesInvoices.mustTransition(t, w.srv.URL, cookie, "submit", draft.ID, draft.Version))
}

func TestAnInvoiceThatNeedsApprovalIsNotPostedUntilSomeoneElseApprovesIt(t *testing.T) {
	w := newApprovalWorld(t)
	url := w.srv.URL
	requireApproval(t, url, w.admin, "SALES_INVOICE")

	submitted := w.submittedBy(t, w.staff)
	if stateOf(submitted) != "WAITING" {
		t.Errorf("submitted approval state = %q, want WAITING", stateOf(submitted))
	}

	early := salesInvoices.transition(t, url, w.poster, "post", submitted.ID, submitted.Version)
	wantRejection(t, "post before approval", early, "APPROVAL_REQUIRED")
	if got := approvalOf(t, salesInvoices.mustGet(t, url, w.admin, submitted.ID)); got.Status != "SUBMITTED" || got.Version != submitted.Version || got.Number != nil {
		t.Errorf("after the refused post: %s version %d number %v, want unchanged and without a number", got.Status, got.Version, got.Number)
	}

	approved := approvalOf(t, salesInvoices.mustTransition(t, url, w.head, "approve", submitted.ID, submitted.Version))
	if approved.Status != "SUBMITTED" || approved.Version != submitted.Version+1 || stateOf(approved) != "APPROVED" {
		t.Errorf("approved = %s version %d state %q, want SUBMITTED, one version on, APPROVED", approved.Status, approved.Version, stateOf(approved))
	}
	if approved.Trail.ApprovedBy == nil || approved.Trail.ApprovedBy.Email != "pimpinan@jsm.co.id" || approved.Trail.ApprovedAt == nil {
		t.Errorf("approved by %v at %v, want the head and a time", approved.Trail.ApprovedBy, approved.Trail.ApprovedAt)
	}
	if res := salesInvoices.transition(t, url, w.admin, "approve", submitted.ID, approved.Version); res.status != http.StatusConflict {
		t.Errorf("approve twice: status %d body %s, want 409", res.status, res.body)
	}

	// The export names it as the list does (spec #675, 23).
	rows := mustExportList(t, url, w.admin, "/api/v1/sales-invoices", "").tableRows(t)
	if !slices.Contains(rows[1], "Disetujui") {
		t.Errorf("exported row = %v, want it Disetujui", rows[1])
	}

	posted := approvalOf(t, salesInvoices.mustTransition(t, url, w.poster, "post", submitted.ID, approved.Version))
	// The refused post took no number.
	if posted.Status != "POSTED" || valueOf(posted.Number) != "INV/2026/03/0001" {
		t.Errorf("posted = %s %s, want POSTED as INV/2026/03/0001", posted.Status, valueOf(posted.Number))
	}
	if stateOf(posted) != "" || posted.Trail.ApprovedBy == nil {
		t.Errorf("posted approval state %q by %v, want no state and the approver kept", stateOf(posted), posted.Trail.ApprovedBy)
	}
	voided := approvalOf(t, salesInvoices.mustVoid(t, url, w.admin, submitted.ID, posted.Version, "2026-03-20", "Salah"))
	if voided.Trail.ApprovedBy == nil {
		t.Error("the voided invoice lost its approver")
	}
}

func TestNobodyApprovesTheirOwnSubmission(t *testing.T) {
	w := newApprovalWorld(t)
	url := w.srv.URL
	requireApproval(t, url, w.admin, "SALES_INVOICE")
	own := w.submittedBy(t, w.admin)

	res := salesInvoices.transition(t, url, w.admin, "approve", own.ID, own.Version)

	wantRejection(t, "the Administrator approving their own", res, "APPROVAL_OWN_SUBMISSION")
	if got := approvalOf(t, salesInvoices.mustGet(t, url, w.admin, own.ID)); got.Version != own.Version || got.Trail.ApprovedBy != nil {
		t.Errorf("after the refusal: version %d approved by %v, want unchanged", got.Version, got.Trail.ApprovedBy)
	}
}

func TestOnlySalesInvoiceApproveApproves(t *testing.T) {
	w := newApprovalWorld(t)
	url := w.srv.URL
	requireApproval(t, url, w.admin, "SALES_INVOICE")
	submitted := w.submittedBy(t, w.staff)

	for name, cookie := range map[string]*http.Cookie{"reader": w.reader, "poster": w.poster, "submitter": w.staff} {
		if res := salesInvoices.transition(t, url, cookie, "approve", submitted.ID, submitted.Version); res.status != http.StatusForbidden {
			t.Errorf("approve by the %s: status %d, want 403", name, res.status)
		}
	}
	if res := salesInvoices.transition(t, url, w.head, "approve", submitted.ID, submitted.Version+1); res.status != http.StatusConflict {
		t.Errorf("approve at another version: status %d, want 409", res.status)
	}
	// The head rejects by sending it back, and says why.
	if got := salesInvoices.returnToDraft(t, url, w.head, submitted.ID, submitted.Version, "").invalidFields(t); !slices.Equal(got, []string{"reason"}) {
		t.Errorf("rejecting without a reason names %v, want reason", got)
	}
	salesInvoices.must(t, http.StatusOK, "reject", salesInvoices.returnToDraft(t, url, w.head, submitted.ID, submitted.Version, "Salah harga"))
}

func TestAnInvoiceSentBackMustBeApprovedAgain(t *testing.T) {
	w := newApprovalWorld(t)
	url := w.srv.URL
	requireApproval(t, url, w.admin, "SALES_INVOICE")
	submitted := w.submittedBy(t, w.staff)
	approved := approvalOf(t, salesInvoices.mustTransition(t, url, w.head, "approve", submitted.ID, submitted.Version))

	// The staff withdraws what was approved.
	draft := approvalOf(t, salesInvoices.mustTransition(t, url, w.staff, "return-to-draft", submitted.ID, approved.Version))

	if stateOf(draft) != "" || draft.Trail.ApprovedBy != nil || draft.Trail.ApprovedAt != nil {
		t.Errorf("draft state %q approved by %v at %v, want none", stateOf(draft), draft.Trail.ApprovedBy, draft.Trail.ApprovedAt)
	}
	again := approvalOf(t, salesInvoices.mustTransition(t, url, w.staff, "submit", submitted.ID, draft.Version))
	if stateOf(again) != "WAITING" {
		t.Errorf("resubmitted state %q, want WAITING", stateOf(again))
	}
	wantRejection(t, "post the resubmitted", salesInvoices.transition(t, url, w.poster, "post", again.ID, again.Version), "APPROVAL_REQUIRED")
}

func TestApprovalSettingsReachTheInvoicesAlreadySubmitted(t *testing.T) {
	w := newApprovalWorld(t)
	url := w.srv.URL
	waiting := w.submittedBy(t, w.staff)
	other := w.submittedBy(t, w.staff)

	if stateOf(waiting) != "" {
		t.Errorf("state %q while nothing needs approval, want none", stateOf(waiting))
	}
	wantRejection(t, "approve what needs none", salesInvoices.transition(t, url, w.head, "approve", waiting.ID, waiting.Version), "APPROVAL_NOT_REQUIRED")

	requireApproval(t, url, w.admin, "SALES_INVOICE")
	if got := approvalOf(t, salesInvoices.mustGet(t, url, w.reader, waiting.ID)); stateOf(got) != "WAITING" {
		t.Errorf("state %q once switched on, want WAITING", stateOf(got))
	}
	approved := approvalOf(t, salesInvoices.mustTransition(t, url, w.head, "approve", waiting.ID, waiting.Version))
	states := listedApprovalStates(t, url, w.reader, salesInvoices)
	if states[approved.ID] != "APPROVED" || states[other.ID] != "WAITING" {
		t.Errorf("list states = %v, want %s APPROVED and %s WAITING", states, approved.ID, other.ID)
	}

	requireApproval(t, url, w.admin)
	if got := approvalOf(t, salesInvoices.mustGet(t, url, w.reader, other.ID)); stateOf(got) != "" {
		t.Errorf("state %q once switched off, want none", stateOf(got))
	}
	salesInvoices.mustTransition(t, url, w.poster, "post", other.ID, other.Version)
}

func listedApprovalStates(t *testing.T, baseURL string, cookie *http.Cookie, client documentClient) map[string]string {
	t.Helper()
	page := decodeInto[struct {
		Items []struct {
			ID            string  `json:"id"`
			ApprovalState *string `json:"approval_state"`
		} `json:"items"`
	}](t, client.must(t, http.StatusOK, "list", call(t, http.MethodGet, baseURL+string(client), nil, cookie)))
	states := map[string]string{}
	for _, i := range page.Items {
		states[i.ID] = stateOf(approvalDocument{ApprovalState: i.ApprovalState})
	}
	return states
}

func TestApprovalSettingsStartEmptyAndKeepWhoChangedThem(t *testing.T) {
	in := newInstance(t)
	url, admin := in.srv.URL, in.admin

	empty := readApprovalSettings(t, url, admin)
	kinds := make([]string, 0, len(documentKinds))
	for _, kind := range documentKinds {
		kinds = append(kinds, strings.ToUpper(kind.resource))
	}
	slices.Sort(kinds)
	if len(empty.Required) != 0 || !slices.Equal(slices.Sorted(slices.Values(empty.Approvable)), kinds) || empty.UpdatedBy != nil {
		t.Errorf("settings at first = %+v, want nothing required, every Source Document approvable, unchanged by anyone", empty)
	}

	res := saveApprovalSettings(t, url, admin, empty.Version, "SALES_INVOICE")
	if res.status != http.StatusOK {
		t.Fatalf("save: status %d body %s", res.status, res.body)
	}
	saved := readApprovalSettings(t, url, admin)
	if saved.Version != empty.Version+1 || !slices.Equal(saved.Required, []string{"SALES_INVOICE"}) ||
		saved.UpdatedBy == nil || saved.UpdatedBy.Email != adminEmail || saved.UpdatedAt == nil {
		t.Errorf("saved = %+v, want the next version, Faktur Penjualan, by the administrator", saved)
	}
	if res := saveApprovalSettings(t, url, admin, empty.Version); res.status != http.StatusConflict || res.problemCode(t) != "VERSION_CONFLICT" {
		t.Errorf("save at the old version: status %d body %s, want 409", res.status, res.body)
	}
	// A Closing Entry is no Source Document.
	for _, types := range [][]string{{"CLOSING_ENTRY"}, {"SALES_INVOICE", "CLOSING_ENTRY"}, {"GUDANG"}} {
		res := saveApprovalSettings(t, url, admin, saved.Version, types...)
		if got := res.invalidFields(t); !slices.Equal(got, []string{"required_document_types"}) {
			t.Errorf("save %v: fields %v body %s, want required_document_types refused", types, got, res.body)
		}
	}
	if got := readApprovalSettings(t, url, admin); got.Version != saved.Version {
		t.Errorf("version %d after the refusals, want still %d", got.Version, saved.Version)
	}
}

func TestOnlyTheAdministratorReachesTheApprovalSettings(t *testing.T) {
	in := newInstance(t)
	url, admin := in.srv.URL, in.admin
	// Who may change the logo may not switch approval off (ADR 0026).
	grantUser(t, in.Pool, "logo@jsm.co.id", map[string][]string{"Pengatur": {"company_settings.read", "company_settings.update"}})
	other := loginAs(t, url, "logo@jsm.co.id")

	for name, res := range map[string]response{
		"read": call(t, http.MethodGet, url+approvalSettingsPath, nil, other),
		"save": saveApprovalSettings(t, url, other, 1, "SALES_INVOICE"),
	} {
		if res.status != http.StatusForbidden || res.problemCode(t) != "PERMISSION_DENIED" {
			t.Errorf("%s: status %d body %s, want 403", name, res.status, res.body)
		}
	}
	for _, p := range []string{"approval_settings.read", "approval_settings.update"} {
		res := call(t, http.MethodPost, url+"/api/v1/roles", map[string]any{"name": p, "permissions": []string{p, "approval_settings.read"}}, admin)
		if got := res.invalidFields(t); !slices.Equal(got, []string{"permissions"}) {
			t.Errorf("a Role holding %s: status %d body %s, want permissions refused", p, res.status, res.body)
		}
	}
	// Approving is an ordinary Permission, so that the head need not be Administrator.
	createRole(t, url, admin, "Kepala", "sales_invoice.read", "sales_invoice.approve")
}
