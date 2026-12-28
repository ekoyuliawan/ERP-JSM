package httpserver_test

import (
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/app/apptest"
)

// worldLeafCodes are the active Akun Detail of apptest.World in code order, the one list that a
// form or report offering every postable Account is held against. A new World Account is added
// here and nowhere else; a test that retires or adds an Account of its own says so beside its want.
var worldLeafCodes = []string{"1101", "1201", "1301", "1401", "1402", "2001", "2101", "2110", "2130", "3201", "3901", "4101", "4201", "4301", "6101", "6201"}

// served is an apptest Instance behind a test server, with its administrator's session cookie.
type served struct {
	apptest.Instance
	srv   *httptest.Server
	admin *http.Cookie
}

func serve(t *testing.T, in apptest.Instance) served {
	t.Helper()
	return served{
		Instance: in,
		srv:      newServerWithDeps(t, depsWith(in.Pool, in.Modules, true)),
		admin:    &http.Cookie{Name: sessionCookie, Value: string(in.Admin.Token)},
	}
}

// newInstance is a provisioned Instance with nothing else in it, served.
func newInstance(t *testing.T, opts ...apptest.Option) served {
	t.Helper()
	t.Parallel()
	return serve(t, apptest.Provisioned(t, opts...))
}

// world is the shared apptest.World served, each of its records as the API reads it.
type world struct {
	served
	// cash 1101, receivables 1201 (AR_TRADE), outputVAT 2101 (PPN_OUT), retained 3201
	// (RETAINED_EARNINGS), 3901 openingEquity (OPENING_BALANCE_EQUITY), revenue 4101, purchaseDiscount 4301 (PURCHASE_DISCOUNT), purchaseDeposit 1402 (PURCHASE_DEPOSIT), salesDeposit 2130 (SALES_DEPOSIT), salaries 6101 and rent 6201, which requires a Cost Center.
	cash, receivables, outputVAT, openingEquity, retained, revenue, salaries, rent account
	payables, inputVAT, pph23Payable, purchaseDiscount, purchaseDeposit            account
	salesDeposit                                                                   account
	// bpo is Cost Center BPO.
	bpo costCenter
	// year is Fiscal Year 2026.
	year fiscalYear
	// ppn is Kode Pajak PPN12: 11/12 and 12%.
	ppn taxCode
	// sinar is Customer SINAR, PT Sinar Jaya, Net 30.
	sinar customer
	// jasa is Item JASA, sold per Orang to 4101 with PPN12.
	jasa item
}

func newWorld(t *testing.T, opts ...apptest.Option) world {
	t.Helper()
	t.Parallel()
	fixture := apptest.New(t, opts...)
	s := serve(t, fixture.Instance)
	accounts := accountsByID(listAccounts(t, s.srv.URL, s.admin).Items)
	w := world{
		served:           s,
		cash:             accounts[fixture.Cash.ID.String()],
		receivables:      accounts[fixture.Receivables.ID.String()],
		outputVAT:        accounts[fixture.OutputVAT.ID.String()],
		payables:         accounts[fixture.Payables.ID.String()],
		inputVAT:         accounts[fixture.InputVAT.ID.String()],
		pph23Payable:     accounts[fixture.PPh23Payable.ID.String()],
		openingEquity:    accounts[fixture.OpeningEquity.ID.String()],
		purchaseDiscount: accounts[fixture.PurchaseDiscount.ID.String()],
		purchaseDeposit:  accounts[fixture.PurchaseDeposit.ID.String()],
		salesDeposit:     accounts[fixture.SalesDeposit.ID.String()],
		retained:         accounts[fixture.RetainedEarnings.ID.String()],
		revenue:          accounts[fixture.Revenue.ID.String()],
		salaries:         accounts[fixture.Salaries.ID.String()],
		rent:             accounts[fixture.Rent.ID.String()],
		bpo:              byID(t, listCostCenters(t, s.srv.URL, s.admin, "").Items, func(c costCenter) string { return c.ID }, fixture.CostCenter.ID.String()),
		ppn:              byID(t, listTaxCodes(t, s.srv.URL, s.admin, "").Items, func(c taxCode) string { return c.ID }, fixture.PPN.ID.String()),
		sinar:            byID(t, listCustomers(t, s.srv.URL, s.admin, "").Items, func(c customer) string { return c.ID }, fixture.Customer.ID.String()),
		jasa:             byID(t, listItems(t, s.srv.URL, s.admin, "").Items, func(i item) string { return i.ID }, fixture.Item.ID.String()),
	}
	w.year = yearOf(t, s.srv.URL, s.admin, fixture.Year.Name)
	return w
}

// accountsByID are the accounts of nodes and of every node under them, by id.
func accountsByID(nodes []accountNode) map[string]account {
	byID := map[string]account{}
	for _, n := range nodes {
		byID[n.Account.ID] = n.Account
		for id, a := range accountsByID(n.Children) {
			byID[id] = a
		}
	}
	return byID
}

// byID is the record of records whose id is id.
func byID[T any](t *testing.T, records []T, idOf func(T) string, id string) T {
	t.Helper()
	for _, r := range records {
		if idOf(r) == id {
			return r
		}
	}
	t.Fatalf("no record %s in %+v", id, records)
	var none T
	return none
}

// createFeeRevenue adds 4102 Pendapatan Fee Manajemen, a second revenue Akun Detail beside the
// world's 4101.
func (w world) createFeeRevenue(t *testing.T) account {
	t.Helper()
	return createAccount(t, w.srv.URL, w.admin, map[string]any{
		"code": "4102", "name": "Pendapatan Fee Manajemen", "account_type": "REVENUE", "is_postable": true, "report_line": "REVENUE",
	})
}

// createAssetsHeader adds 1000 Aset, an Akun Header the world's asset Akun Detail are not under.
func (w world) createAssetsHeader(t *testing.T) account {
	t.Helper()
	return createAccount(t, w.srv.URL, w.admin, map[string]any{"code": "1000", "name": "Aset", "account_type": "ASSET", "is_postable": false})
}
