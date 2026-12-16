package httpserver_test

import (
	"encoding/json"
	"net/http"
	"testing"
)

// Every module's "not found" reaches the client the same way, through one case: 404, NOT_FOUND,
// and the entity's own message as the detail.
func TestEveryEntityNotFoundIsA404NamingTheEntity(t *testing.T) {
	srv := newServer(t, provisionedInstance(t))
	admin := login(t, srv.URL)
	const unknown = "0190f1d2-7a3b-7c4d-8e5f-000000000000"
	version := map[string]any{"version": 1}
	master := map[string]any{"name": "X", "is_active": true, "version": 1}

	for _, tc := range []struct {
		name, method, path string
		body               any
		detail             string
	}{
		{"a Cost Center", http.MethodPut, "/api/v1/cost-centers/" + unknown, master, "pusat biaya tidak ditemukan"},
		{"a Tax Code", http.MethodPut, "/api/v1/tax-codes/" + unknown, master, "kode pajak tidak ditemukan"},
		{"a Customer", http.MethodPut, "/api/v1/customers/" + unknown, map[string]any{
			"name": "X", "billing_address": "X", "payment_term_days": 0, "is_active": true, "version": 1,
		}, "pelanggan tidak ditemukan"},
		{"an Account", http.MethodPut, "/api/v1/accounts/" + unknown, map[string]any{
			"code": "1101", "name": "Kas", "account_type": "ASSET", "is_postable": true, "is_active": true,
			"is_cost_center_required": false, "is_project_required": false, "version": 1,
		}, "akun tidak ditemukan"},
		{"an Item", http.MethodPut, "/api/v1/items/" + unknown, map[string]any{
			"name": "X", "unit": "Jam", "revenue_account_id": unknown, "is_active": true, "version": 1,
		}, "barang/jasa tidak ditemukan"},
		{"a Fiscal Period", http.MethodPost, "/api/v1/fiscal-periods/" + unknown + "/close", version, "periode fiskal tidak ditemukan"},
		{"a Manual Journal", http.MethodGet, "/api/v1/manual-journals/" + unknown, nil, "jurnal umum tidak ditemukan"},
		{"a Manual Journal submitted", http.MethodPost, "/api/v1/manual-journals/" + unknown + "/submit", version, "jurnal umum tidak ditemukan"},
		{"a Sales Invoice", http.MethodGet, "/api/v1/sales-invoices/" + unknown, nil, "faktur penjualan tidak ditemukan"},
		{"a Sales Invoice submitted", http.MethodPost, "/api/v1/sales-invoices/" + unknown + "/submit", version, "faktur penjualan tidak ditemukan"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			res := call(t, tc.method, srv.URL+tc.path, tc.body, admin)
			if res.status != http.StatusNotFound || res.problemCode(t) != "NOT_FOUND" {
				t.Fatalf("status %d body %s, want 404 NOT_FOUND", res.status, res.body)
			}
			var problem struct {
				Detail string `json:"detail"`
			}
			if err := json.Unmarshal(res.body, &problem); err != nil {
				t.Fatalf("decode problem %s: %v", res.body, err)
			}
			if problem.Detail != tc.detail {
				t.Errorf("detail = %q, want %q", problem.Detail, tc.detail)
			}
		})
	}
}
