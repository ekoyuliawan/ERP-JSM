// The starting Roles (spec #390, completed by issue #590) walk a document from its Draft to its
// Posting without an Administrator: who makes and submits it is not who posts it.
package httpserver_test

import (
	"net/http"
	"testing"
)

// staff adds a User holding the starting Role named role and logs them in with a password of
// their own.
func (w world) staff(t *testing.T, role, email string) *http.Cookie {
	t.Helper()
	added := addUser(t, w.srv.URL, w.admin, role, email, roleNamed(t, w.srv.URL, w.admin, role).ID)
	cookie := loginWith(t, w.srv.URL, email, added.TemporaryPassword)
	replaceTemporaryPassword(t, w.srv.URL, cookie, added.TemporaryPassword)
	return cookie
}

// submitted is a Draft of client made and submitted by maker, who is refused the Posting, then
// posted by poster. It answers the id of the document.
func submittedByOnePostedByAnother(t *testing.T, url string, client documentClient, maker, poster *http.Cookie, body map[string]any) string {
	t.Helper()
	type saved struct {
		ID      string `json:"id"`
		Status  string `json:"status"`
		Version int    `json:"version"`
	}
	draft := decodeInto[saved](t, client.mustCreate(t, url, maker, body))
	submitted := decodeInto[saved](t, client.mustTransition(t, url, maker, "submit", draft.ID, draft.Version))
	if res := client.transition(t, url, maker, "post", draft.ID, submitted.Version); res.status != http.StatusForbidden || res.problemCode(t) != "PERMISSION_DENIED" {
		t.Errorf("post %s by its maker: status %d body %s, want 403 PERMISSION_DENIED", client, res.status, res.body)
	}
	posted := decodeInto[saved](t, client.mustTransition(t, url, poster, "post", draft.ID, submitted.Version))
	if posted.Status != "POSTED" {
		t.Errorf("%s = %s, want POSTED", client, posted.Status)
	}
	return posted.ID
}

func TestTheStartingRolesBuyAndPayWithoutAnAdministrator(t *testing.T) {
	p := newPaying(t)
	purchasing := p.staff(t, "Staf Pembelian", "beli@jsm.co.id")
	cashier := p.staff(t, "Staf Kas & Bank", "kas@jsm.co.id")
	accountant := p.staff(t, "Akuntan", "akun@jsm.co.id")

	v := createVendor(t, p.srv.URL, purchasing, vendorBody("BARU"))
	bill := submittedByOnePostedByAnother(t, p.srv.URL, apBills, purchasing, accountant,
		apBillBody(v, "INV-1", "2026-03-10", "2026-03-10", apLine(p.salaries, "Jasa", "1", "1000000", nil)))
	submittedByOnePostedByAnother(t, p.srv.URL, vendorDeposits, purchasing, accountant,
		depositBody(v, "DP-1", "2026-03-10", "500000", nil))
	submittedByOnePostedByAnother(t, p.srv.URL, vendorPayments, cashier, accountant,
		vendorPaymentBody(v, p.bank, "2026-03-20", vendorAllocation(bill, "1000000")))
}

func TestTheStartingRolesAskForAndHandOverACustomerDepositWithoutAnAdministrator(t *testing.T) {
	w := newWorld(t, marchClock())
	sales := w.staff(t, "Staf Penjualan", "jual@jsm.co.id")
	accountant := w.staff(t, "Akuntan", "akun@jsm.co.id")

	deposit := submittedByOnePostedByAnother(t, w.srv.URL, customerDeposits, sales, accountant,
		w.customerDepositBody("2026-03-10", "1000000", nil))

	res := createHandover(t, w.served, sales, w.handoverBody("2026-03-12", deposit))
	if res.status != http.StatusCreated {
		t.Fatalf("create handover: status %d, want 201; body %s", res.status, res.body)
	}
	handover := decodeInto[invoiceHandover](t, res)
	handover = mustHandover(t, recordReceipt(t, w.served, sales, handover, "Sari", "2026-03-13"))
	if res := cancelHandover(t, w.served, sales, handover, "salah kirim"); res.status != http.StatusForbidden {
		t.Errorf("cancel by Staf Penjualan: status %d body %s, want 403", res.status, res.body)
	}
	mustHandover(t, cancelHandover(t, w.served, accountant, handover, "salah kirim"))
}

func TestThePimpinanApprovesWhatStaffBuyBeforeTheAccountantPostsIt(t *testing.T) {
	p := newPaying(t)
	url := p.srv.URL
	purchasing := p.staff(t, "Staf Pembelian", "beli@jsm.co.id")
	accountant := p.staff(t, "Akuntan", "akun@jsm.co.id")
	head := p.staff(t, "Pimpinan", "pimpinan@jsm.co.id")
	requireApproval(t, url, p.admin, "AP_BILL")

	v := createVendor(t, url, purchasing, vendorBody("BARU"))
	draft := approvalOf(t, apBills.mustCreate(t, url, purchasing,
		apBillBody(v, "INV-1", "2026-03-10", "2026-03-10", apLine(p.salaries, "Jasa", "1", "1000000", nil))))
	submitted := approvalOf(t, apBills.mustTransition(t, url, purchasing, "submit", draft.ID, draft.Version))
	wantRejection(t, "the accountant posting it unapproved", apBills.transition(t, url, accountant, "post", draft.ID, submitted.Version), "APPROVAL_REQUIRED")
	approved := approvalOf(t, apBills.mustTransition(t, url, head, "approve", draft.ID, submitted.Version))
	posted := approvalOf(t, apBills.mustTransition(t, url, accountant, "post", draft.ID, approved.Version))
	if posted.Status != "POSTED" || posted.Trail.ApprovedBy == nil || posted.Trail.ApprovedBy.Email != "pimpinan@jsm.co.id" {
		t.Errorf("posted = %s approved by %v, want POSTED approved by the head", posted.Status, posted.Trail.ApprovedBy)
	}
}
