package httpserver_test

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"slices"
	"testing"

	"github.com/jackc/pgx/v5/pgconn"
)

type reportLine struct {
	Code        string `json:"code"`
	Label       string `json:"label"`
	Group       string `json:"group"`
	AccountType string `json:"account_type"`
}

func listReportLines(t *testing.T, baseURL string, cookie *http.Cookie) []reportLine {
	t.Helper()
	res := call(t, http.MethodGet, baseURL+"/api/v1/report-lines", nil, cookie)
	if res.status != http.StatusOK {
		t.Fatalf("list report lines: status %d, want 200; body %s", res.status, res.body)
	}
	var catalog struct {
		Items []reportLine `json:"items"`
	}
	if err := json.Unmarshal(res.body, &catalog); err != nil {
		t.Fatalf("decode report lines %s: %v", res.body, err)
	}
	return catalog.Items
}

// The catalog, in display order, as the spec (ekoyuliawan/ERP-JSM#34) lists it.
var wantReportLines = []reportLine{
	{"CASH_AND_CASH_EQUIVALENTS", "Kas dan setara kas", "CURRENT_ASSET", "ASSET"},
	{"TRADE_RECEIVABLES", "Piutang usaha", "CURRENT_ASSET", "ASSET"},
	{"OTHER_RECEIVABLES", "Piutang lain-lain", "CURRENT_ASSET", "ASSET"},
	{"INVENTORIES", "Persediaan", "CURRENT_ASSET", "ASSET"},
	{"PREPAID_EXPENSES", "Biaya dibayar dimuka", "CURRENT_ASSET", "ASSET"},
	{"PREPAID_TAXES", "Pajak dibayar dimuka", "CURRENT_ASSET", "ASSET"},
	{"OTHER_CURRENT_ASSETS", "Aset lancar lainnya", "CURRENT_ASSET", "ASSET"},
	{"PROPERTY_AND_EQUIPMENT", "Aset tetap", "NON_CURRENT_ASSET", "ASSET"},
	{"INTANGIBLE_ASSETS", "Aset takberwujud", "NON_CURRENT_ASSET", "ASSET"},
	{"INVESTMENT_PROPERTY", "Properti investasi", "NON_CURRENT_ASSET", "ASSET"},
	{"LONG_TERM_INVESTMENTS", "Investasi jangka panjang", "NON_CURRENT_ASSET", "ASSET"},
	{"DEFERRED_TAX_ASSETS", "Aset pajak tangguhan", "NON_CURRENT_ASSET", "ASSET"},
	{"OTHER_NON_CURRENT_ASSETS", "Aset tidak lancar lainnya", "NON_CURRENT_ASSET", "ASSET"},
	{"TRADE_PAYABLES", "Utang usaha", "CURRENT_LIABILITY", "LIABILITY"},
	{"OTHER_PAYABLES", "Utang lain-lain", "CURRENT_LIABILITY", "LIABILITY"},
	{"TAXES_PAYABLE", "Utang pajak", "CURRENT_LIABILITY", "LIABILITY"},
	{"ACCRUED_EXPENSES", "Beban akrual", "CURRENT_LIABILITY", "LIABILITY"},
	{"UNEARNED_REVENUE", "Pendapatan diterima dimuka", "CURRENT_LIABILITY", "LIABILITY"},
	{"SHORT_TERM_LOANS", "Pinjaman jangka pendek", "CURRENT_LIABILITY", "LIABILITY"},
	{"OTHER_CURRENT_LIABILITIES", "Liabilitas jangka pendek lainnya", "CURRENT_LIABILITY", "LIABILITY"},
	{"LONG_TERM_LOANS", "Pinjaman jangka panjang", "NON_CURRENT_LIABILITY", "LIABILITY"},
	{"EMPLOYEE_BENEFIT_LIABILITIES", "Liabilitas imbalan kerja", "NON_CURRENT_LIABILITY", "LIABILITY"},
	{"DEFERRED_TAX_LIABILITIES", "Liabilitas pajak tangguhan", "NON_CURRENT_LIABILITY", "LIABILITY"},
	{"OTHER_NON_CURRENT_LIABILITIES", "Liabilitas jangka panjang lainnya", "NON_CURRENT_LIABILITY", "LIABILITY"},
	{"SHARE_CAPITAL", "Modal saham", "EQUITY", "EQUITY"},
	{"ADDITIONAL_PAID_IN_CAPITAL", "Tambahan modal disetor", "EQUITY", "EQUITY"},
	{"RETAINED_EARNINGS", "Saldo laba", "EQUITY", "EQUITY"},
	{"OTHER_EQUITY", "Ekuitas lainnya", "EQUITY", "EQUITY"},
	{"REVENUE", "Pendapatan", "PROFIT_AND_LOSS", "REVENUE"},
	{"COST_OF_REVENUE", "Beban pokok pendapatan", "PROFIT_AND_LOSS", "EXPENSE"},
	{"SELLING_EXPENSES", "Beban penjualan", "PROFIT_AND_LOSS", "EXPENSE"},
	{"GENERAL_AND_ADMINISTRATIVE_EXPENSES", "Beban umum dan administrasi", "PROFIT_AND_LOSS", "EXPENSE"},
	{"OTHER_INCOME", "Pendapatan lain-lain", "PROFIT_AND_LOSS", "REVENUE"},
	{"OTHER_EXPENSES", "Beban lain-lain", "PROFIT_AND_LOSS", "EXPENSE"},
	{"FINANCE_COSTS", "Beban keuangan", "PROFIT_AND_LOSS", "EXPENSE"},
	{"INCOME_TAX_EXPENSE", "Beban pajak penghasilan", "PROFIT_AND_LOSS", "EXPENSE"},
}

func TestTheReportLineCatalogFollowsSAKEPInDisplayOrder(t *testing.T) {
	srv := newServer(t, provisionedInstance(t))
	admin := login(t, srv.URL)

	got := listReportLines(t, srv.URL, admin)
	if len(got) != len(wantReportLines) {
		t.Fatalf("catalog has %d Report Lines, want %d: %+v", len(got), len(wantReportLines), got)
	}
	for i, want := range wantReportLines {
		if got[i] != want {
			t.Errorf("Report Line %d = %+v, want %+v", i, got[i], want)
		}
	}
}

func TestAccountantMapsAnAkunDetailToEveryReportLineOfItsType(t *testing.T) {
	srv := newServer(t, provisionedInstance(t))
	admin := login(t, srv.URL)

	headers := map[string]string{}
	for i, typ := range []string{"ASSET", "LIABILITY", "EQUITY", "REVENUE", "EXPENSE"} {
		headers[typ] = createAccount(t, srv.URL, admin, map[string]any{
			"code": fmt.Sprintf("%d000", i+1), "name": typ, "account_type": typ, "is_postable": false,
		}).ID
	}
	for i, line := range wantReportLines {
		created := createAccount(t, srv.URL, admin, map[string]any{
			"code": fmt.Sprintf("9%03d", i), "name": line.Label, "account_type": line.AccountType,
			"is_postable": true, "parent_id": headers[line.AccountType], "report_line": line.Code,
		})
		if created.ReportLine == nil || *created.ReportLine != line.Code {
			t.Errorf("Account for %s has Report Line %v, want %s", line.Code, created.ReportLine, line.Code)
		}
	}

	tree := listAccounts(t, srv.URL, admin)
	cash := tree.Items[0].Children[0].Account
	if cash.Code != "9000" || cash.ReportLine == nil || *cash.ReportLine != "CASH_AND_CASH_EQUIVALENTS" {
		t.Fatalf("first Akun Detail in the tree = %+v, want 9000 on CASH_AND_CASH_EQUIVALENTS", cash)
	}
	if tree.Items[0].Account.ReportLine != nil {
		t.Fatalf("Akun Header has Report Line %v, want none", *tree.Items[0].Account.ReportLine)
	}
}

func TestAReportLineMustFitTheAkunDetailItIsGivenTo(t *testing.T) {
	srv := newServer(t, provisionedInstance(t))
	admin := login(t, srv.URL)
	assets := createAccount(t, srv.URL, admin, map[string]any{
		"code": "1000", "name": "Aset", "account_type": "ASSET", "is_postable": false,
	})
	leaf := func(extra map[string]any) map[string]any {
		body := map[string]any{
			"code": "1101", "name": "Kas", "account_type": "ASSET", "is_postable": true, "parent_id": assets.ID,
		}
		for k, v := range extra {
			body[k] = v
		}
		return body
	}
	post := func(body map[string]any) response {
		return call(t, http.MethodPost, srv.URL+"/api/v1/accounts", body, admin)
	}

	cases := []struct {
		name string
		body map[string]any
	}{
		{"a new Akun Detail without one", leaf(nil)},
		{"one of another type", leaf(map[string]any{"report_line": "TRADE_PAYABLES"})},
		{"one outside the catalog", leaf(map[string]any{"report_line": "GOODWILL"})},
		{"an Akun Header", map[string]any{
			"code": "2000", "name": "Liabilitas", "account_type": "LIABILITY", "is_postable": false,
			"report_line": "TRADE_PAYABLES",
		}},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			if got := post(c.body).invalidFields(t); !slices.Equal(got, []string{"report_line"}) {
				t.Fatalf("invalid fields = %v, want [report_line]", got)
			}
		})
	}

	cash := createAccount(t, srv.URL, admin, leaf(map[string]any{"report_line": "CASH_AND_CASH_EQUIVALENTS"}))
	t.Run("a mapped Akun Detail cannot lose its Report Line", func(t *testing.T) {
		body := changeOf(cash)
		delete(body, "report_line")
		if got := updateAccount(t, srv.URL, admin, cash.ID, body).invalidFields(t); !slices.Equal(got, []string{"report_line"}) {
			t.Fatalf("invalid fields = %v, want [report_line]", got)
		}
	})
	t.Run("but may move to another line of its type", func(t *testing.T) {
		body := changeOf(cash)
		body["report_line"] = "OTHER_CURRENT_ASSETS"
		res := updateAccount(t, srv.URL, admin, cash.ID, body)
		if res.status != http.StatusOK {
			t.Fatalf("status %d body %s, want 200", res.status, res.body)
		}
		if got := res.account(t).ReportLine; got == nil || *got != "OTHER_CURRENT_ASSETS" {
			t.Fatalf("Report Line = %v, want OTHER_CURRENT_ASSETS", got)
		}
	})
}

func TestAnAkunDetailFromBeforeReportLinesMayStayUnmapped(t *testing.T) {
	pool := provisionedInstance(t)
	srv := newServer(t, pool)
	admin := login(t, srv.URL)
	assets := createAccount(t, srv.URL, admin, map[string]any{
		"code": "1000", "name": "Aset", "account_type": "ASSET", "is_postable": false,
	})
	legacy := createAccount(t, srv.URL, admin, map[string]any{
		"code": "1101", "name": "Kas", "account_type": "ASSET", "is_postable": true,
		"parent_id": assets.ID, "report_line": "CASH_AND_CASH_EQUIVALENTS",
	})
	// Akun Detail created before Report Lines existed were migrated without one.
	if _, err := pool.Exec(context.Background(), "UPDATE fin_accounts SET report_line = NULL WHERE id = $1", legacy.ID); err != nil {
		t.Fatal(err)
	}
	legacy.ReportLine = nil

	body := changeOf(legacy)
	body["name"] = "Kas Besar"
	res := updateAccount(t, srv.URL, admin, legacy.ID, body)
	if res.status != http.StatusOK {
		t.Fatalf("renaming an unmapped Akun Detail: status %d body %s, want 200", res.status, res.body)
	}
	if got := res.account(t); got.Name != "Kas Besar" || got.ReportLine != nil {
		t.Fatalf("after rename = %+v, want Kas Besar still unmapped", got)
	}
}

func TestTheUnmappedFilterKeepsOnlyUnmappedAkunDetailAndTheirHeaders(t *testing.T) {
	pool := provisionedInstance(t)
	srv := newServer(t, pool)
	admin := login(t, srv.URL)
	assets := createAccount(t, srv.URL, admin, map[string]any{
		"code": "1000", "name": "Aset", "account_type": "ASSET", "is_postable": false,
	})
	cashAndBank := createAccount(t, srv.URL, admin, map[string]any{
		"code": "1100", "name": "Kas & Bank", "account_type": "ASSET", "is_postable": false, "parent_id": assets.ID,
	})
	createAccount(t, srv.URL, admin, map[string]any{
		"code": "1101", "name": "Kas", "account_type": "ASSET", "is_postable": true,
		"parent_id": cashAndBank.ID, "report_line": "CASH_AND_CASH_EQUIVALENTS",
	})
	bank := createAccount(t, srv.URL, admin, map[string]any{
		"code": "1102", "name": "Bank", "account_type": "ASSET", "is_postable": true,
		"parent_id": cashAndBank.ID, "report_line": "CASH_AND_CASH_EQUIVALENTS",
	})
	createAccount(t, srv.URL, admin, map[string]any{
		"code": "1201", "name": "Piutang", "account_type": "ASSET", "is_postable": true,
		"parent_id": assets.ID, "report_line": "TRADE_RECEIVABLES",
	})
	liabilities := createAccount(t, srv.URL, admin, map[string]any{
		"code": "2000", "name": "Liabilitas", "account_type": "LIABILITY", "is_postable": false,
	})
	createAccount(t, srv.URL, admin, map[string]any{
		"code": "2101", "name": "Utang Usaha", "account_type": "LIABILITY", "is_postable": true,
		"parent_id": liabilities.ID, "report_line": "TRADE_PAYABLES",
	})
	createAccount(t, srv.URL, admin, map[string]any{
		"code": "3000", "name": "Ekuitas", "account_type": "EQUITY", "is_postable": false,
	})
	// 1102 predates Report Lines.
	if _, err := pool.Exec(context.Background(), "UPDATE fin_accounts SET report_line = NULL WHERE id = $1", bank.ID); err != nil {
		t.Fatal(err)
	}

	res := call(t, http.MethodGet, srv.URL+"/api/v1/accounts?unmapped=true", nil, admin)
	if res.status != http.StatusOK {
		t.Fatalf("status %d body %s, want 200", res.status, res.body)
	}
	var tree accountTree
	if err := json.Unmarshal(res.body, &tree); err != nil {
		t.Fatal(err)
	}
	if got, want := codes(tree.Items), "1000(1100(1102))"; got != want {
		t.Fatalf("unmapped tree = %s, want %s", got, want)
	}
	if got, want := codes(listAccounts(t, srv.URL, admin).Items), "1000(1100(1101,1102),1201),2000(2101),3000"; got != want {
		t.Fatalf("full tree = %s, want %s", got, want)
	}
}

// The database holds the same line as the service, for writes that bypass it.
func TestTheDatabaseRejectsAReportLineThatDoesNotFit(t *testing.T) {
	pool := provisionedInstance(t)
	srv := newServer(t, pool)
	admin := login(t, srv.URL)
	assets := createAccount(t, srv.URL, admin, map[string]any{
		"code": "1000", "name": "Aset", "account_type": "ASSET", "is_postable": false,
	})
	cash := createAccount(t, srv.URL, admin, map[string]any{
		"code": "1101", "name": "Kas", "account_type": "ASSET", "is_postable": true,
		"parent_id": assets.ID, "report_line": "CASH_AND_CASH_EQUIVALENTS",
	})

	cases := []struct{ name, id, line string }{
		{"outside the catalog", cash.ID, "GOODWILL"},
		{"of another type", cash.ID, "TRADE_PAYABLES"},
		{"on an Akun Header", assets.ID, "CASH_AND_CASH_EQUIVALENTS"},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			_, err := pool.Exec(context.Background(), "UPDATE fin_accounts SET report_line = $2 WHERE id = $1", c.id, c.line)
			if pgErr, ok := errors.AsType[*pgconn.PgError](err); !ok || pgErr.Code != "23514" {
				t.Fatalf("setting %s on %s: err %v, want a CHECK violation", c.line, c.id, err)
			}
		})
	}
}
