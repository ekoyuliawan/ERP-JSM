package main

import (
	"context"
	"io"
	"slices"
	"strings"
	"testing"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/platform/testdb"
)

// beforeEveryApproval is the schema where the Faktur Penjualan alone takes an Approval.
const beforeEveryApproval = 80

// approvals are the Permissions to approve, one per Source Document.
var approvals = strings.Fields(`sales_invoice.approve customer_deposit.approve customer_payment.approve credit_note.approve
	customer_refund.approve opening_receivable.approve ap_bill.approve vendor_deposit.approve vendor_payment.approve
	opening_payable.approve cash_receipt.approve cash_disbursement.approve cash_transfer.approve manual_journal.approve`)

// Only a Pimpinan as 00078 left it is completed, and only it: down takes the same back, and a
// kind the older application cannot approve is no longer required.
func TestMigratingGivesAPimpinanNobodyChangedThePermissionToApprove(t *testing.T) {
	pool := testdb.NewEmpty(t)
	ctx := context.Background()
	migrateTo(t, pool, beforeEveryApproval)
	before := everyRole(t, pool)

	if err := runMigrate(ctx, pool, []string{"up"}, io.Discard); err != nil {
		t.Fatalf("migrate up: %v", err)
	}
	up := everyRole(t, pool)
	want := append(strings.Fields(before["Pimpinan"].Permissions), approvals...)
	slices.Sort(want)
	if got := up["Pimpinan"]; got.Permissions != strings.Join(want, " ") || got.Version != before["Pimpinan"].Version+1 || got.Saved {
		t.Errorf("Pimpinan = %+v, want the next version holding every Permission to approve, saved by nobody", got)
	}
	for name, role := range before {
		if name != "Pimpinan" && up[name] != role {
			t.Errorf("%s = %+v, want it as it was: %+v", name, up[name], role)
		}
	}

	mustExec(t, pool, `UPDATE fin_approval_settings SET document_types = '{AP_BILL,SALES_INVOICE}'`)
	if _, err := migrationsOf(t, pool).DownTo(ctx, beforeEveryApproval); err != nil {
		t.Fatalf("migrate down: %v", err)
	}
	if got := everyRole(t, pool)["Pimpinan"]; got.Permissions != before["Pimpinan"].Permissions {
		t.Errorf("after down, Pimpinan = %q, want %q", got.Permissions, before["Pimpinan"].Permissions)
	}
	if got := rowsOf(t, pool, `SELECT array_to_string(document_types, ' ') FROM fin_approval_settings`); !slices.Equal(got, []string{"SALES_INVOICE"}) {
		t.Errorf("required after down = %q, want SALES_INVOICE alone", got)
	}

	if err := runMigrate(ctx, pool, []string{"up"}, io.Discard); err != nil {
		t.Fatalf("migrate up again: %v", err)
	}
	if got := everyRole(t, pool)["Pimpinan"]; got.Permissions != up["Pimpinan"].Permissions {
		t.Errorf("up again, Pimpinan = %q, want %q", got.Permissions, up["Pimpinan"].Permissions)
	}
}

func TestMigratingLeavesAPimpinanSomeoneChangedAsItWas(t *testing.T) {
	for name, change := range map[string]string{
		"one Permission less": `DELETE FROM core_role_permissions WHERE permission_code = 'item.read'
			AND role_id = (SELECT id FROM core_roles WHERE name = 'Pimpinan')`,
		"saved as it was": `WITH saver AS (INSERT INTO core_users (email, name, password_hash, created_at)
				VALUES ('admin@jsm.co.id', 'Admin', 'x', now()) RETURNING id)
			UPDATE core_roles SET updated_by_user_id = saver.id, version = version + 1 FROM saver WHERE core_roles.name = 'Pimpinan'`,
	} {
		t.Run(name, func(t *testing.T) {
			pool := testdb.NewEmpty(t)
			ctx := context.Background()
			migrateTo(t, pool, beforeEveryApproval)
			mustExec(t, pool, change)
			before := everyRole(t, pool)["Pimpinan"]

			if err := runMigrate(ctx, pool, []string{"up"}, io.Discard); err != nil {
				t.Fatalf("migrate up: %v", err)
			}

			if got := everyRole(t, pool)["Pimpinan"]; got != before {
				t.Errorf("Pimpinan = %+v, want it as it was: %+v", got, before)
			}
		})
	}
}

// A Pimpinan someone changed once it could approve keeps what 00080 had given it to approve.
func TestMigratingDownKeepsTheInvoiceApprovalOfAPimpinanChangedSince(t *testing.T) {
	pool := testdb.NewEmpty(t)
	ctx := context.Background()
	migrateTo(t, pool, beforeEveryApproval)
	before := everyRole(t, pool)["Pimpinan"]
	if err := runMigrate(ctx, pool, []string{"up"}, io.Discard); err != nil {
		t.Fatalf("migrate up: %v", err)
	}
	mustExec(t, pool, `DELETE FROM core_role_permissions WHERE permission_code = 'item.read'
		AND role_id = (SELECT id FROM core_roles WHERE name = 'Pimpinan')`)

	if _, err := migrationsOf(t, pool).DownTo(ctx, beforeEveryApproval); err != nil {
		t.Fatalf("migrate down: %v", err)
	}

	want := slices.DeleteFunc(strings.Fields(before.Permissions), func(code string) bool { return code == "item.read" })
	want = append(want, "sales_invoice.approve")
	slices.Sort(want)
	if got := everyRole(t, pool)["Pimpinan"].Permissions; got != strings.Join(want, " ") {
		t.Errorf("Pimpinan = %q, want %q", got, strings.Join(want, " "))
	}
}
