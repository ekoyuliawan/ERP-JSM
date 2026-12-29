package httpserver_test

import (
	"net/http"
	"net/url"
	"strconv"
	"testing"
)

// The lists of #530: Penerimaan Pelanggan, Pengembalian Dana, Nota Kredit, Saldo Awal Piutang, Tanda
// Terima Faktur, Kas Masuk, Kas Keluar, Transfer Kas/Bank and Jurnal Umum.

// budiBody is Customer BUDI, without NPWP.
func budiBody() map[string]any {
	body := customerBody("BUDI")
	body["name"], body["npwp"], body["nitku"] = "Budi", nil, nil
	return body
}

// wantSearches fails for every word whose search of path does not list the codes wanted.
func (w world) wantSearches(t *testing.T, path documentClient, words map[string]string) {
	t.Helper()
	for word, want := range words {
		if got := w.searchOf(t, path, word, ""); got != want {
			t.Errorf("%s search %q = %q, want %q", path, word, got, want)
		}
	}
}

// wantSummary fails unless the whole list of path says these queue counts, this posted sum and total.
func (w world) wantSummary(t *testing.T, path documentClient, query, counts, posted string, total int) {
	t.Helper()
	page := w.listOf(t, path, query)
	gotCounts, gotPosted := page.summaryText()
	if gotCounts != counts || gotPosted != posted || page.Total != total {
		t.Errorf("%s%s: %s, posted %s, total %d; want %s, posted %s, total %d",
			path, query, gotCounts, gotPosted, page.Total, counts, posted, total)
	}
}

func submittedCounts(all, submitted string) string {
	return "all " + all + " open 0 overdue 0 submitted " + submitted + " no_tax_invoice 0"
}

func TestTheCustomerPaymentListIsSearchedSortedQueuedAndAddedUp(t *testing.T) {
	w := listWorld(t)
	bank := createCashAccount(t, w.served, bca("BCA", w.cash))
	budi := createCustomer(t, w.srv.URL, w.admin, budiBody())
	old := w.postedOldInvoices(t, openingLine(w.sinar, "FP-LAMA/7", "2025-12-01", "2026-07-15", "100000", "0"))
	invoice := w.withTaxInvoice(t, w.postedInvoice(t, "2026-03-10", invoiceLine(w.jasa, "1", "1000000", &w.ppn)))
	other := w.draftInvoice(t, budi.ID, "2026-03-01", "2026-04-30", "9000")
	otherPosted := decodeInto[submittedInvoice](t, salesInvoices.mustSubmitAndPost(t, w.srv.URL, w.admin, other.ID, other.Version))

	body := paymentBody(w.sinar, bank, "2026-03-20", "320000",
		invoiceAllocation(invoice, "300000"), paymentAllocation("OPENING_RECEIVABLE", old.Lines[0].ID, "20000"))
	body["reference"] = "TRF-Senin"
	draft := decodeInto[customerPayment](t, customerPayments.mustCreate(t, w.srv.URL, w.admin, body))
	first := decodeInto[customerPayment](t, customerPayments.mustSubmitAndPost(t, w.srv.URL, w.admin, draft.ID, draft.Version))
	second := decodeInto[customerPayment](t, customerPayments.mustCreate(t, w.srv.URL, w.admin,
		paymentBody(budi, bank, "2026-03-25", "9000", invoiceAllocation(otherPosted, "9000"))))
	customerPayments.mustTransition(t, w.srv.URL, w.admin, "submit", second.ID, second.Version)
	number, waiting := valueOf(first.Number), second.DraftCode

	w.wantSearches(t, customerPayments, map[string]string{
		number:                  number,
		"budi":                  waiting,
		"sinar":                 number,
		"trf-senin":             number,
		valueOf(invoice.Number): number,
		"fp-lama":               number,
		taxInvoiceNumber[3:]:    number,
		"320.000":               number,
		"9000":                  waiting,
		"300.000":               "",
		"tidak ada":             "",
	})
	if got := w.searchOf(t, customerPayments, "trf", "&date_from=2026-04-01"); got != number {
		t.Errorf("search with a date = %q, want %q", got, number)
	}
	w.wantSorts(t, customerPayments, map[string][]string{
		"":          {waiting, number},
		"date":      {number, waiting},
		"customer":  {waiting, number},
		"-customer": {number, waiting},
		"total":     {waiting, number},
		"-total":    {number, waiting},
		"code":      {waiting, number},
		"-code":     {number, waiting},
	})
	w.wantSummary(t, customerPayments, "?page_size=1", submittedCounts("2", "1"), "1 320000 0", 2)
	w.wantSummary(t, customerPayments, "?queue=SUBMITTED", submittedCounts("2", "1"), "0 0 0", 1)
	w.wantSummary(t, customerPayments, "?date_from=2026-03-21", submittedCounts("1", "1"), "0 0 0", 1)
	w.wantListRefusals(t, customerPayments, "?queue=OPEN", "?sort=due_date", "?sort=outstanding")
}

func TestTheCustomerRefundListIsSearchedSortedQueuedAndAddedUp(t *testing.T) {
	w := listWorld(t)
	bank := w.fundedBank(t)
	budi := createCustomer(t, w.srv.URL, w.admin, budiBody())
	invoice := w.postedPlainInvoice(t, "2026-03-01", "1000")
	w.postedReceipt(t, bank, "2026-03-05", "90000", invoiceAllocation(invoice, "1000"))

	body := refundBody(w.sinar, bank, "2026-03-20", "50000")
	body["reference"] = "TRF-Kembali"
	draft := decodeInto[customerRefund](t, customerRefunds.mustCreate(t, w.srv.URL, w.admin, body))
	first := decodeInto[customerRefund](t, customerRefunds.mustSubmitAndPost(t, w.srv.URL, w.admin, draft.ID, draft.Version))
	second := decodeInto[customerRefund](t, customerRefunds.mustCreate(t, w.srv.URL, w.admin, refundBody(budi, bank, "2026-03-25", "700")))
	number, draftCode := valueOf(first.Number), second.DraftCode

	w.wantSearches(t, customerRefunds, map[string]string{
		number:        number,
		"budi":        draftCode,
		"trf-kembali": number,
		"50.000":      number,
		"700":         draftCode,
		"5.000":       "",
	})
	w.wantSorts(t, customerRefunds, map[string][]string{
		"":         {draftCode, number},
		"date":     {number, draftCode},
		"customer": {draftCode, number},
		"total":    {draftCode, number},
		"-total":   {number, draftCode},
	})
	w.wantSummary(t, customerRefunds, "", submittedCounts("2", "0"), "1 50000 0", 2)
	w.wantListRefusals(t, customerRefunds, "?queue=OVERDUE", "?sort=vendor")
}

func TestTheCreditNoteListIsSearchedSortedQueuedAndAddedUp(t *testing.T) {
	w := listWorld(t)
	budi := createCustomer(t, w.srv.URL, w.admin, budiBody())
	invoice := w.withTaxInvoice(t, w.postedInvoice(t, "2026-03-10", invoiceLine(w.jasa, "1", "1000000", &w.ppn)))
	draftOther := w.draftInvoice(t, budi.ID, "2026-03-01", "2026-04-30", "5000")
	other := decodeInto[submittedInvoice](t, salesInvoices.mustSubmitAndPost(t, w.srv.URL, w.admin, draftOther.ID, draftOther.Version))

	body := withBuyerNote(creditNoteBody(invoice, "2026-03-20", "Retur sebagian", cancelLine(1, "100000")), "NR-77")
	draft := decodeInto[creditNote](t, creditNotes.mustCreate(t, w.srv.URL, w.admin, body))
	first := decodeInto[creditNote](t, creditNotes.mustSubmitAndPost(t, w.srv.URL, w.admin, draft.ID, draft.Version))
	second := decodeInto[creditNote](t, creditNotes.mustCreate(t, w.srv.URL, w.admin,
		creditNoteBody(other, "2026-03-25", "Salah jumlah", cancelLine(1, "700"))))
	number, draftCode := valueOf(first.Number), second.DraftCode
	total := first.Total

	w.wantSearches(t, creditNotes, map[string]string{
		number:                  number,
		"budi":                  draftCode,
		valueOf(invoice.Number): number,
		valueOf(other.Number):   draftCode,
		"retur":                 number,
		"salah":                 draftCode,
		"nr-77":                 number,
		taxInvoiceNumber[3:]:    number,
		total:                   number,
		"700":                   draftCode,
		"tidak ada":             "",
	})
	w.wantSorts(t, creditNotes, map[string][]string{
		"":         {draftCode, number},
		"date":     {number, draftCode},
		"customer": {draftCode, number},
		"total":    {draftCode, number},
		"-total":   {number, draftCode},
	})
	w.wantSummary(t, creditNotes, "", submittedCounts("2", "0"), "1 "+total+" 0", 2)
	w.wantListRefusals(t, creditNotes, "?queue=OPEN", "?sort=due_date")
}

func TestTheOpeningReceivableListIsSearchedSortedQueuedAndAddedUp(t *testing.T) {
	w := listWorld(t) // read on 15 April 2026
	bank := createCashAccount(t, w.served, bca("BCA", w.cash))
	budi := createCustomer(t, w.srv.URL, w.admin, budiBody())
	// Paid in part: still owed, and one of its old invoices is past due.
	late := w.postedOldInvoices(t,
		openingLine(w.sinar, "LAMA-1", "2025-12-01", "2026-04-10", "100000", "0"),
		openingLine(budi, "LAMA-2", "2025-12-02", "2026-05-01", "5000", "0"))
	w.postedReceipt(t, bank, "2026-03-05", "40000", paymentAllocation("OPENING_RECEIVABLE", late.Lines[0].ID, "40000"))
	// Owed, none past due.
	soon := w.postedOldInvoices(t, openingLine(w.sinar, "LAMA-3", "2025-12-03", "2026-05-20", "3000", "0"))
	// Fully paid, long due.
	paid := w.postedOldInvoices(t, openingLine(w.sinar, "LAMA-4", "2025-12-04", "2026-01-15", "2000", "0"))
	w.postedReceipt(t, bank, "2026-03-06", "2000", paymentAllocation("OPENING_RECEIVABLE", paid.Lines[0].ID, "2000"))
	waiting := decodeInto[openingReceivable](t, openingReceivables.mustCreate(t, w.srv.URL, w.admin,
		openingBody("2026-01-02", openingLine(w.sinar, "BARU-5", "2025-12-05", "2026-01-17", "700", "0"))))
	openingReceivables.mustTransition(t, w.srv.URL, w.admin, "submit", waiting.ID, waiting.Version)
	a, b, c, draft := valueOf(late.Number), valueOf(soon.Number), valueOf(paid.Number), waiting.DraftCode

	w.wantSearches(t, openingReceivables, map[string]string{
		a:         a,
		"budi":    a,
		"lama-2":  a,
		"baru":    draft,
		"105.000": a,
		"3000":    b,
		"100.000": "",
	})
	w.wantSorts(t, openingReceivables, map[string][]string{
		"code":     {draft, a, b, c},
		"total":    {draft, c, b, a},
		"-total":   {a, b, c, draft},
		"due_date": {a, b, draft, c},
	})
	counts := "all 4 open 2 overdue 1 submitted 1 no_tax_invoice 0"
	w.wantSummary(t, openingReceivables, "", counts, "3 110000 68000", 4)
	w.wantSummary(t, openingReceivables, "?queue=OPEN", counts, "2 108000 68000", 2)
	w.wantSummary(t, openingReceivables, "?queue=OVERDUE", counts, "1 105000 65000", 1)
	w.wantSummary(t, openingReceivables, "?queue=SUBMITTED", counts, "0 0 0", 1)
	overdue := w.listOf(t, openingReceivables, "?queue=OVERDUE")
	if got := overdue.codes(); got != a {
		t.Errorf("overdue = %q, want %q", got, a)
	} else if days := overdue.Items[0].DaysOverdue; days == nil || *days != 5 {
		t.Errorf("days overdue = %v, want 5", days)
	}
	// Once nothing is left of the past due old invoice, it waits for no one.
	w.postedReceipt(t, bank, "2026-04-14", "60000", paymentAllocation("OPENING_RECEIVABLE", late.Lines[0].ID, "60000"))
	if page := w.listOf(t, openingReceivables, "?queue=OVERDUE"); page.Total != 0 {
		t.Errorf("overdue after it is paid = %d documents, want none", page.Total)
	}
	w.wantListRefusals(t, openingReceivables, "?queue=NO_TAX_INVOICE", "?sort=customer")
}

func TestTheCashMovementListsAreSearchedSortedQueuedAndAddedUpEachOnItsOwn(t *testing.T) {
	forEachCashKind(t, func(t *testing.T, k cashKind) {
		w := listWorld(t)
		bank := w.fundedBank(t)
		other := kasMasuk
		if k.name == kasMasuk.name {
			other = kasKeluar
		}
		// The other kind has one of each, which this list must not count.
		otherDraft := other.body(bank, "2026-03-01", "PT Lain", withCostCenter(other.line(other.passing(w), "111", "Lain"), w.bpo))
		o := decodeInto[cashMovement](t, other.client.mustCreate(t, w.srv.URL, w.admin, otherDraft))
		other.client.mustTransition(t, w.srv.URL, w.admin, "submit", o.ID, o.Version)

		line := func(amount, description string) map[string]any {
			return withCostCenter(k.line(k.passing(w), amount, description), w.bpo)
		}
		body := k.body(bank, "2026-03-20", "PT Sewa Gedung", line("2500", "Sewa gudang"))
		body["reference"] = "CEK-0042"
		draft := decodeInto[cashMovement](t, k.client.mustCreate(t, w.srv.URL, w.admin, body))
		first := decodeInto[cashMovement](t, k.client.mustSubmitAndPost(t, w.srv.URL, w.admin, draft.ID, draft.Version))
		second := decodeInto[cashMovement](t, k.client.mustCreate(t, w.srv.URL, w.admin,
			k.body(bank, "2026-03-25", "Andi", line("700", "Air minum"))))
		k.client.mustTransition(t, w.srv.URL, w.admin, "submit", second.ID, second.Version)
		number, waiting := valueOf(first.Number), second.DraftCode

		w.wantSearches(t, k.client, map[string]string{
			number:        number,
			"andi":        waiting,
			"sewa gedung": number,
			"cek-0042":    number,
			"air minum":   waiting,
			"2.500":       number,
			"700":         waiting,
			"111":         "",
			"lain":        "",
		})
		w.wantSorts(t, k.client, map[string][]string{
			"":             {waiting, number},
			"date":         {number, waiting},
			"counterparty": {waiting, number},
			"total":        {waiting, number},
			"-total":       {number, waiting},
		})
		w.wantSummary(t, k.client, "", submittedCounts("2", "1"), "1 2500 0", 2)
		w.wantSummary(t, k.client, "?queue=SUBMITTED", submittedCounts("2", "1"), "0 0 0", 1)
		w.wantListRefusals(t, k.client, "?queue=OPEN", "?sort=customer")
	})
}

func TestTheCashTransferListIsSearchedSortedQueuedAndAddedUp(t *testing.T) {
	w := listWorld(t)
	bank, mandiri := w.twoBanks(t)
	body := transferBody(bank, mandiri, "2026-03-20", "50000")
	body["reference"] = "PINDAH-01"
	draft := decodeInto[cashTransfer](t, cashTransfers.mustCreate(t, w.srv.URL, w.admin, body))
	first := decodeInto[cashTransfer](t, cashTransfers.mustSubmitAndPost(t, w.srv.URL, w.admin, draft.ID, draft.Version))
	second := w.transferOf(t, mandiri, bank, "2026-03-25", "700")
	number, waiting := valueOf(first.Number), second.DraftCode

	w.wantSearches(t, cashTransfers, map[string]string{
		number:        number,
		"pindah-01":   number,
		"operasional": waiting + " " + number,
		"mdr":         waiting + " " + number,
		"50.000":      number,
		"700":         waiting,
		"5.000":       "",
	})
	w.wantSorts(t, cashTransfers, map[string][]string{
		"":       {waiting, number},
		"date":   {number, waiting},
		"total":  {waiting, number},
		"-total": {number, waiting},
	})
	w.wantSummary(t, cashTransfers, "", submittedCounts("2", "1"), "1 50000 0", 2)
	w.wantListRefusals(t, cashTransfers, "?queue=OPEN", "?sort=customer")
}

func TestTheManualJournalListIsSearchedSortedAndQueued(t *testing.T) {
	w := listWorld(t)
	debit := func(amount, memo string) map[string]any {
		l := line(w.cash, "DEBIT", amount)
		if memo != "" {
			l["memo"] = memo
		}
		return l
	}
	body := journalBody("2026-03-20", "Penyusutan Maret", debit("2500", "Mobil box"), line(w.openingEquity, "CREDIT", "2500"))
	body["external_reference"] = "MEMO-07"
	draft := decodeInto[manualJournal](t, manualJournals.mustCreate(t, w.srv.URL, w.admin, body))
	first := decodeInto[manualJournal](t, manualJournals.mustSubmitAndPost(t, w.srv.URL, w.admin, draft.ID, draft.Version))
	second := decodeInto[manualJournal](t, manualJournals.mustCreate(t, w.srv.URL, w.admin,
		journalBody("2026-03-25", "Akrual sewa", debit("700", ""), line(w.openingEquity, "CREDIT", "700"))))
	manualJournals.mustTransition(t, w.srv.URL, w.admin, "submit", second.ID, second.Version)
	number, waiting := valueOf(first.Number), second.DraftCode

	w.wantSearches(t, manualJournals, map[string]string{
		number:       number,
		"penyusutan": number,
		"memo-07":    number,
		"mobil":      number,
		"akrual":     waiting,
		"2.500":      number,
		"700":        waiting,
		"5.000":      "",
	})
	if got := w.searchOf(t, manualJournals, "akrual", "&date_to=2026-01-01"); got != waiting {
		t.Errorf("search with a date = %q, want %q", got, waiting)
	}
	w.wantSorts(t, manualJournals, map[string][]string{
		"":       {waiting, number},
		"date":   {number, waiting},
		"total":  {waiting, number},
		"-total": {number, waiting},
	})
	w.wantSummary(t, manualJournals, "", submittedCounts("2", "1"), "1 2500 0", 2)
	w.wantSummary(t, manualJournals, "?queue=SUBMITTED", submittedCounts("2", "1"), "0 0 0", 1)
	w.wantListRefusals(t, manualJournals, "?queue=OPEN", "?sort=customer")
}

type handoverListPage struct {
	Items []struct {
		Number string `json:"number"`
	} `json:"items"`
	Total   int `json:"total"`
	Summary struct {
		Queues struct {
			All      int `json:"all"`
			Awaiting int `json:"awaiting"`
		} `json:"queues"`
		Counted struct {
			Count int    `json:"count"`
			Total string `json:"total"`
		} `json:"counted"`
	} `json:"summary"`
}

func (p handoverListPage) text() string {
	s := p.Summary
	return "all " + strconv.Itoa(s.Queues.All) + " awaiting " + strconv.Itoa(s.Queues.Awaiting) +
		" counted " + strconv.Itoa(s.Counted.Count) + " " + s.Counted.Total + " total " + strconv.Itoa(p.Total)
}

func TestTheInvoiceHandoverListIsSearchedSortedQueuedAndAddedUp(t *testing.T) {
	w := listWorld(t)
	invoice := w.withTaxInvoice(t, w.postedInvoice(t, "2026-03-10", invoiceLine(w.jasa, "1", "1000000", &w.ppn))) // net 1110000
	other := w.postedPlainInvoice(t, "2026-03-11", "5000")
	gone := w.postedPlainInvoice(t, "2026-03-12", "700")

	received := mustCreateHandover(t, w.served, w.handoverBody("2026-03-12", invoice.ID))
	mustHandover(t, recordReceipt(t, w.served, w.admin, received, "Wulan", "2026-03-13"))
	waiting := mustCreateHandover(t, w.served, w.handoverBody("2026-04-01", other.ID))
	cancelled := mustCreateHandover(t, w.served, w.handoverBody("2026-04-02", gone.ID))
	mustHandover(t, cancelHandover(t, w.served, w.admin, cancelled, "Salah"))
	a, b, c := received.Number, waiting.Number, cancelled.Number

	list := func(query string) handoverListPage {
		t.Helper()
		res := call(t, http.MethodGet, w.srv.URL+handoversURL+query, nil, w.admin)
		if res.status != http.StatusOK {
			t.Fatalf("list %s: status %d; body %s", query, res.status, res.body)
		}
		return decodeInto[handoverListPage](t, res)
	}
	codes := func(query string) string {
		t.Helper()
		out := ""
		for i, item := range list(query).Items {
			if i > 0 {
				out += " "
			}
			out += item.Number
		}
		return out
	}

	for word, want := range map[string]string{
		a:                       a,
		"sinar":                 c + " " + b + " " + a,
		"wulan":                 a,
		valueOf(invoice.Number): a,
		taxInvoiceNumber[3:]:    a,
		"1.110.000":             a,
		"5000":                  b,
		"tidak ada":             "",
	} {
		if got := codes("?search=" + url.QueryEscape(word)); got != want {
			t.Errorf("search %q = %q, want %q", word, got, want)
		}
	}
	if got := codes("?search=wulan&date_from=2026-04-01"); got != a {
		t.Errorf("search with a date = %q, want %q", got, a)
	}
	for sort, want := range map[string]string{
		"":       c + " " + b + " " + a,
		"date":   a + " " + b + " " + c,
		"code":   a + " " + b + " " + c,
		"-code":  c + " " + b + " " + a,
		"total":  c + " " + b + " " + a,
		"-total": a + " " + b + " " + c,
	} {
		if got := codes("?sort=" + sort); got != want {
			t.Errorf("sort %q = %q, want %q", sort, got, want)
		}
	}
	// A cancelled one's invoices are free again, so it adds nothing up.
	if got, want := list("?page_size=1").text(), "all 3 awaiting 1 counted 2 1115000 total 3"; got != want {
		t.Errorf("summary = %s, want %s", got, want)
	}
	if got, want := list("?queue=AWAITING").text(), "all 3 awaiting 1 counted 1 5000 total 1"; got != want {
		t.Errorf("queue summary = %s, want %s", got, want)
	}
	if got := codes("?queue=AWAITING"); got != b {
		t.Errorf("Menunggu diterima = %q, want %q", got, b)
	}
	if got, want := list("?date_from=2026-04-01").text(), "all 2 awaiting 1 counted 1 5000 total 2"; got != want {
		t.Errorf("summary from April = %s, want %s", got, want)
	}
	for _, query := range []string{"?queue=LATE", "?sort=due_date"} {
		if res := call(t, http.MethodGet, w.srv.URL+handoversURL+query, nil, w.admin); res.status != http.StatusUnprocessableEntity {
			t.Errorf("list %s: status %d body %s, want 422", query, res.status, res.body)
		}
	}
}

func TestSearchingTheOtherListsNeedsTheirReadPermission(t *testing.T) {
	w := newWorld(t)
	grantUser(t, w.Pool, "gudang@jsm.co.id", map[string][]string{"Gudang Uji": {"vendor.read"}})
	other := loginAs(t, w.srv.URL, "gudang@jsm.co.id")
	for _, path := range []documentClient{
		customerPayments, customerRefunds, creditNotes, openingReceivables, cashReceipts, cashDisbursements,
		cashTransfers, manualJournals, handoversURL,
	} {
		res := call(t, http.MethodGet, w.srv.URL+string(path)+"?search=a&sort=-total", nil, other)
		if res.status != http.StatusForbidden {
			t.Errorf("list %s without its permission: status %d, want 403", path, res.status)
		}
	}
}
