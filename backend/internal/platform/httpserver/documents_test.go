package httpserver_test

import (
	"encoding/json"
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
	apBills        documentClient = "/api/v1/ap-bills"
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
// document still POSTED at that version afterwards. It answers the refusal, for what want cannot say.
func (d documentClient) mustRefuseVoid(t *testing.T, baseURL string, cookie *http.Cookie, id string, version int, want voidRefusal) response {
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
	return res
}

func (d documentClient) must(t *testing.T, status int, action string, res response) response {
	t.Helper()
	if res.status != status {
		t.Fatalf("%s %s: status %d, want %d; body %s", action, d, res.status, status, res.body)
	}
	return res
}

// documentTrail is the trail object of every Source Document.
type documentTrail struct {
	CreatedAt            string        `json:"created_at"`
	CreatedBy            userRef       `json:"created_by"`
	UpdatedAt            string        `json:"updated_at"`
	UpdatedBy            userRef       `json:"updated_by"`
	SubmittedAt          *string       `json:"submitted_at"`
	SubmittedBy          *userRef      `json:"submitted_by"`
	PostedAt             *string       `json:"posted_at"`
	PostedBy             *userRef      `json:"posted_by"`
	JournalEntry         *journalEntry `json:"journal_entry"`
	VoidedAt             *string       `json:"voided_at"`
	VoidedBy             *userRef      `json:"voided_by"`
	VoidDate             *string       `json:"void_date"`
	VoidReason           *string       `json:"void_reason"`
	ReversalJournalEntry *journalEntry `json:"reversal_journal_entry"`
}

// documentKind is one Source Document as the HTTP tests drive it: its client, a draft that passes
// every check, and the request names of its date range filter.
type documentKind struct {
	name   string
	client documentClient
	// resource is that of its Permissions; in capitals it is the type the Approval Settings name.
	resource           string
	draft              func(t *testing.T, w world) map[string]any
	fromField, toField string
}

var documentKinds = []documentKind{
	{
		name: "Jurnal Umum", client: manualJournals, resource: "manual_journal", fromField: "date_from", toField: "date_to",
		draft: func(t *testing.T, w world) map[string]any {
			return journalBody("2026-03-15", "Gaji", line(w.salaries, "DEBIT", "1000"), line(w.cash, "CREDIT", "1000"))
		},
	},
	{
		name: "Faktur Penjualan", client: salesInvoices, resource: "sales_invoice", fromField: "invoice_date_from", toField: "invoice_date_to",
		draft: func(t *testing.T, w world) map[string]any {
			return w.invoiceBody("2026-03-15", "2026-04-14", invoiceLine(w.jasa, "1", "1000", nil))
		},
	},
	{
		name: "Uang Muka Pelanggan", client: customerDeposits, resource: "customer_deposit", fromField: "invoice_date_from", toField: "invoice_date_to",
		draft: func(t *testing.T, w world) map[string]any {
			return w.customerDepositBody("2026-03-15", "1000", nil)
		},
	},
	{
		name: "Tagihan Vendor", client: apBills, resource: "ap_bill", fromField: "posting_date_from", toField: "posting_date_to",
		draft: func(t *testing.T, w world) map[string]any {
			return apBillBody(w.pkpVendor(t), "INV-1", "2026-03-15", "2026-03-15", apLine(w.salaries, "Jasa", "1", "1000", nil))
		},
	},
	{
		name: "Uang Muka Vendor", client: vendorDeposits, resource: "vendor_deposit", fromField: "posting_date_from", toField: "posting_date_to",
		draft: func(t *testing.T, w world) map[string]any {
			return depositBody(createVendor(t, w.srv.URL, w.admin, vendorBody("UMV-01")), "DP-1", "2026-03-15", "1000", nil)
		},
	},
	{
		name: "Pembayaran Vendor", client: vendorPayments, resource: "vendor_payment", fromField: "date_from", toField: "date_to",
		draft: func(t *testing.T, w world) map[string]any {
			// A Cash Account and a Vendor of its own, as the cases around it claim theirs.
			asset := w.createBankAsset(t, "1109", "Bank CIMB")
			bank := createCashAccount(t, w.served, bca("CIMB", asset))
			w.fund(t, asset, "2026-01-01", enough)
			v := createVendor(t, w.srv.URL, w.admin, vendorBody("PV-01"))
			bill := w.postedAPBill(t, apBillBody(v, "INV-PV", "2026-03-01", "2026-03-01", apLine(w.salaries, "Jasa", "1", "1000", nil)))
			return vendorPaymentBody(v, bank, "2026-03-15", vendorAllocation(bill.ID, "1000"))
		},
	},
	{
		name: "Saldo Awal Utang", client: openingPayables, resource: "opening_payable", fromField: "date_from", toField: "date_to",
		draft: func(t *testing.T, w world) map[string]any {
			v := createVendor(t, w.srv.URL, w.admin, vendorBody("SAU-01"))
			return openingBody("2026-03-15", oldBillLine(v, "LAMA-1", "2026-02-15", "2026-04-14", "1000"))
		},
	},
	{
		name: "Kas Keluar", client: cashDisbursements, resource: "cash_disbursement", fromField: "date_from", toField: "date_to",
		draft: func(t *testing.T, w world) map[string]any {
			bank := createCashAccount(t, w.served, bca("BCA", w.cash))
			w.fundCash(t, "2026-01-01", enough)
			return kasKeluar.body(bank, "2026-03-15", "", kasKeluar.passingLine(w))
		},
	},
	{
		name: "Saldo Awal Piutang", client: openingReceivables, resource: "opening_receivable", fromField: "date_from", toField: "date_to",
		draft: func(t *testing.T, w world) map[string]any {
			return openingBody("2026-03-15", openingLine(w.sinar, "FP-1", "2026-02-10", "2026-03-12", "1000", "0"))
		},
	},
	{
		name: "Kas Masuk", client: cashReceipts, resource: "cash_receipt", fromField: "date_from", toField: "date_to",
		draft: func(t *testing.T, w world) map[string]any {
			// A Cash Account of its own: Kas Keluar's case above already claims BCA over w.cash.
			bank := createCashAccount(t, w.served, bca("BRI", w.createBankAsset(t, "1104", "Bank BRI")))
			return kasMasuk.body(bank, "2026-03-15", "", kasMasuk.passingLine(w))
		},
	},
	{
		name: "Penerimaan Pelanggan", client: customerPayments, resource: "customer_payment", fromField: "date_from", toField: "date_to",
		draft: func(t *testing.T, w world) map[string]any {
			// A Cash Account of its own over a new Account, as the cases around it claim theirs.
			bank := createCashAccount(t, w.served, bca("BTN", w.createBankAsset(t, "1107", "Bank BTN")))
			invoice := w.postedPlainInvoice(t, "2026-03-10", "1000")
			return paymentBody(w.sinar, bank, "2026-03-15", "1000", invoiceAllocation(invoice, "1000"))
		},
	},
	{
		name: "Nota Kredit", client: creditNotes, resource: "credit_note", fromField: "date_from", toField: "date_to",
		draft: func(t *testing.T, w world) map[string]any {
			invoice := w.postedPlainInvoice(t, "2026-03-10", "1000")
			return creditNoteBody(invoice, "2026-03-15", "Jasa dibatalkan", cancelLine(1, "1000"))
		},
	},
	{
		name: "Pengembalian Dana Pelanggan", client: customerRefunds, resource: "customer_refund", fromField: "date_from", toField: "date_to",
		draft: func(t *testing.T, w world) map[string]any {
			// A Cash Account of its own over a new Account, as the cases around it claim theirs.
			bank := createCashAccount(t, w.served, bca("BSI", w.createBankAsset(t, "1108", "Bank BSI")))
			invoice := w.postedPlainInvoice(t, "2026-03-10", "1000")
			w.postedOverpayment(t, bank, "2026-03-12", invoice, "1500", "1000")
			return refundBody(w.sinar, bank, "2026-03-15", "500")
		},
	},
	{
		name: "Transfer Kas/Bank", client: cashTransfers, resource: "cash_transfer", fromField: "date_from", toField: "date_to",
		draft: func(t *testing.T, w world) map[string]any {
			// Two Cash Accounts of their own, the source funded to give what the Transfer takes.
			bniAsset := w.createBankAsset(t, "1105", "Bank BNI")
			source := createCashAccount(t, w.served, bca("BNI", bniAsset))
			destination := createCashAccount(t, w.served, bca("MDR", w.createBankAsset(t, "1106", "Bank Mandiri")))
			w.fund(t, bniAsset, "2026-01-01", enough)
			return transferBody(source, destination, "2026-03-15", "1000")
		},
	},
}

// trailFields are the top-level fields of a document's JSON and of its trail object, by name.
func trailFields(t *testing.T, res response) (top, trail []string) {
	t.Helper()
	var doc map[string]json.RawMessage
	if err := json.Unmarshal(res.body, &doc); err != nil {
		t.Fatalf("decode document %s: %v", res.body, err)
	}
	var nested map[string]json.RawMessage
	if raw, ok := doc["trail"]; ok {
		if err := json.Unmarshal(raw, &nested); err != nil {
			t.Fatalf("decode trail %s: %v", raw, err)
		}
	}
	return slices.Sorted(maps.Keys(doc)), slices.Sorted(maps.Keys(nested))
}

func TestEverySourceDocumentAnswersItsDocumentTrailAsOneNestedObject(t *testing.T) {
	w := newWorld(t)
	audit := []string{
		"created_at", "created_by", "journal_entry", "posted_at", "posted_by", "reversal_journal_entry", "submitted_at",
		"submitted_by", "updated_at", "updated_by", "void_date", "void_reason", "voided_at", "voided_by",
	}
	for _, kind := range documentKinds {
		t.Run(kind.name, func(t *testing.T) {
			draft := kind.client.mustCreate(t, w.srv.URL, w.admin, kind.draft(t, w))
			top, trail := trailFields(t, draft)
			if !slices.Contains(top, "trail") || !slices.Equal(trail, []string{"created_at", "created_by", "updated_at", "updated_by"}) {
				t.Errorf("draft trail = %v, want created and updated alone, nested under trail", trail)
			}
			created := decodeInto[struct {
				ID      string `json:"id"`
				Version int    `json:"version"`
			}](t, draft)
			posted := decodeInto[struct {
				Version int `json:"version"`
			}](t, kind.client.mustSubmitAndPost(t, w.srv.URL, w.admin, created.ID, created.Version))
			voided := kind.client.mustVoid(t, w.srv.URL, w.admin, created.ID, posted.Version, "2026-04-02", "Salah input")

			top, trail = trailFields(t, voided)
			if !slices.Equal(trail, audit) {
				t.Errorf("voided trail = %v, want %v", trail, audit)
			}
			for _, field := range audit {
				if slices.Contains(top, field) {
					t.Errorf("%s is on the document itself, want it in trail alone", field)
				}
			}
			got := decodeInto[struct {
				Status string `json:"status"`
				Trail  struct {
					VoidDate   string  `json:"void_date"`
					VoidReason string  `json:"void_reason"`
					VoidedBy   userRef `json:"voided_by"`
				} `json:"trail"`
			}](t, voided)
			if got.Status != "VOIDED" || got.Trail.VoidDate != "2026-04-02" || got.Trail.VoidReason != "Salah input" || got.Trail.VoidedBy.Email != adminEmail {
				t.Errorf("voided = %+v, want VOIDED on 2026-04-02 for Salah input by the administrator", got)
			}
		})
	}
}

func TestEverySourceDocumentListRejectsABadFilterWithTheSameMessages(t *testing.T) {
	w := newWorld(t)
	for _, kind := range documentKinds {
		t.Run(kind.name, func(t *testing.T) {
			query := fmt.Sprintf("?status=APPROVED&%s=2026-03-02&%s=2026-03-01", kind.fromField, kind.toField)
			res := call(t, http.MethodGet, w.srv.URL+string(kind.client)+query, nil, w.admin)

			if got := res.fieldMessage(t, "status"); got != "harus DRAFT, SUBMITTED, POSTED, atau VOIDED" {
				t.Errorf("status message = %q, want the shared one", got)
			}
			if got, want := res.fieldMessage(t, kind.toField), "tidak boleh sebelum "+kind.fromField; got != want {
				t.Errorf("%s message = %q, want %q", kind.toField, got, want)
			}
		})
	}
}
