// Package apptest is the backend's shared test fixture: an Instance assembled by app.New on its
// own test database, provisioned, with its administrator logged in, and, for tests that need
// one, the standard accounting world every document builds on. Tests of app, of each module,
// and of httpserver build on it instead of setting up their own.
package apptest

import (
	"context"
	"slices"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/shopspring/decimal"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/app"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/core"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/sales"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/platform/testdb"
)

// The provisioned company and its administrator.
const (
	LegalName     = "PT Jaya Sentosa Makmur"
	CompanyNPWP   = "0123456789012345"
	AdminEmail    = "admin@jsm.co.id"
	AdminName     = "Administrator JSM"
	AdminPassword = "kata-sandi-admin-yang-panjang"
)

// The standard Customer, Sinar Jaya.
const (
	CustomerNPWP  = "0012345678901000"
	CustomerNITKU = CustomerNPWP + "000000"
)

// Instance is a provisioned IDR Instance on its own test database, its modules assembled by
// app.New as the server runs them, and its administrator logged in.
type Instance struct {
	app.Modules
	Pool *pgxpool.Pool
	// Admin is the administrator's session: Admin.User.ID acts, Admin.Token signs requests in.
	Admin core.LoginResult
}

// Option changes how an Instance is assembled.
type Option func(*options)

type options struct {
	now       func() time.Time
	unmapped  []finance.AccountMappingCode
	firstYear int
}

// WithClock assembles the modules with now as their clock instead of time.Now.
func WithClock(now func() time.Time) Option {
	return func(o *options) { o.now = now }
}

// Unmapped leaves codes unmapped in a World, its Account still made, for tests of what an
// Account Mapping no one has made yet does.
func Unmapped(codes ...finance.AccountMappingCode) Option {
	return func(o *options) { o.unmapped = append(o.unmapped, codes...) }
}

// FromYear opens a World's Fiscal Years from first, each following on the one before, up to
// 2026, for tests whose books start before it. Fiscal Years only follow on, so an earlier one
// cannot be added once 2026 is there.
func FromYear(first int) Option {
	return func(o *options) { o.firstYear = first }
}

// Provisioned is an Instance with nothing in it but the company and its logged-in administrator,
// for tests whose subject starts from an empty chart or calendar.
func Provisioned(t *testing.T, opts ...Option) Instance {
	t.Helper()
	o := optionsOf(opts)
	ctx := context.Background()
	pool := testdb.New(t)
	modules, err := app.New(pool, o.now)
	if err != nil {
		t.Fatalf("assemble modules: %v", err)
	}
	if err := modules.Core.Provision(ctx, core.ProvisionInput{
		LegalName: LegalName, NPWP: CompanyNPWP, BaseCurrencyCode: "IDR",
		AdminEmail: AdminEmail, AdminName: AdminName, AdminPassword: AdminPassword,
	}); err != nil {
		t.Fatalf("provision: %v", err)
	}
	session, err := modules.Core.Login(ctx, AdminEmail, AdminPassword)
	if err != nil {
		t.Fatalf("login: %v", err)
	}
	return Instance{Modules: modules, Pool: pool, Admin: session}
}

func optionsOf(opts []Option) options {
	o := options{now: time.Now, firstYear: 2026}
	for _, opt := range opts {
		opt(&o)
	}
	return o
}

// By is the administrator, the User the fixture acts as.
func (in Instance) By() uuid.UUID {
	return in.Admin.User.ID
}

// Account creates a, failing the test unless it is created.
func (in Instance) Account(t *testing.T, a finance.NewAccount) finance.Account {
	t.Helper()
	created, err := in.Finance.CreateAccount(context.Background(), in.By(), a)
	if err != nil {
		t.Fatalf("create account %s: %v", a.Code, err)
	}
	return created
}

// Leaf creates the active Akun Detail code under no parent, reporting on line.
func (in Instance) Leaf(t *testing.T, code, name string, accountType finance.AccountType, line finance.ReportLineCode) finance.Account {
	t.Helper()
	return in.Account(t, finance.NewAccount{Code: code, Name: name, Type: accountType, IsPostable: true, ReportLine: &line})
}

// FiscalYear creates the Fiscal Year starting in startYear, failing the test unless it is created.
func (in Instance) FiscalYear(t *testing.T, startYear int) finance.FiscalYear {
	t.Helper()
	year, err := in.Finance.CreateFiscalYear(context.Background(), in.By(), startYear)
	if err != nil {
		t.Fatalf("create fiscal year %d: %v", startYear, err)
	}
	return year
}

// Map maps code to a, failing the test unless it is mapped.
func (in Instance) Map(t *testing.T, code finance.AccountMappingCode, a finance.Account) {
	t.Helper()
	if _, err := in.Finance.MapAccount(context.Background(), in.By(), code, a.ID, 0); err != nil {
		t.Fatalf("map %s to %s: %v", code, a.Code, err)
	}
}

// World is an Instance with the standard accounting world: Fiscal Year 2026, a flat chart of
// accounts with its Account Mappings, a Cost Center, and a Customer, Item and Tax Code ready to
// invoice.
type World struct {
	Instance
	// Cash is 1101 Kas.
	Cash finance.Account
	// Receivables is 1201 Piutang Usaha, mapped to AR_TRADE unless Unmapped.
	Receivables finance.Account
	// OutputVAT is 2101 PPN Keluaran, mapped to PPN_OUT unless Unmapped.
	OutputVAT finance.Account
	// OpeningEquity is 3901 Ekuitas Saldo Awal Go-Live, mapped to OPENING_BALANCE_EQUITY unless Unmapped.
	OpeningEquity finance.Account
	// PPh23Prepaid is 1301 PPh 23 Dibayar Dimuka, mapped to PPH23_PREPAID unless Unmapped.
	PPh23Prepaid finance.Account
	// SalesDiscount is 4201 Diskon Penjualan, mapped to SALES_DISCOUNT unless Unmapped.
	SalesDiscount finance.Account
	// Payables is 2001 Utang Usaha, mapped to AP_TRADE unless Unmapped.
	Payables finance.Account
	// InputVAT is 1401 PPN Masukan, mapped to PPN_IN unless Unmapped.
	InputVAT finance.Account
	// PPh23Payable is 2110 Utang PPh 23, mapped to PPH23_PAYABLE unless Unmapped.
	PPh23Payable finance.Account
	// PurchaseDiscount is 4301 Potongan Pembelian, mapped to PURCHASE_DISCOUNT unless Unmapped.
	PurchaseDiscount finance.Account
	// PurchaseDeposit is 1402 Uang Muka Pembelian, mapped to PURCHASE_DEPOSIT unless Unmapped.
	PurchaseDeposit finance.Account
	// SalesDeposit is 2201 Uang Muka Penjualan, mapped to SALES_DEPOSIT unless Unmapped.
	SalesDeposit finance.Account
	// RetainedEarnings is 3201 Laba Ditahan, mapped to RETAINED_EARNINGS unless Unmapped.
	RetainedEarnings finance.Account
	// Revenue is 4101 Pendapatan Jasa.
	Revenue finance.Account
	// Salaries is 6101 Beban Gaji.
	Salaries finance.Account
	// Rent is 6201 Beban Sewa, which requires a Cost Center.
	Rent finance.Account
	// CostCenter is BPO, Business Process Outsourcing.
	CostCenter core.CostCenter
	// Year is Fiscal Year 2026.
	Year finance.FiscalYear
	// PPN is Kode Pajak PPN12: DPP Nilai Lain 11/12, PPN 12%, PPh 23 2%.
	PPN finance.TaxCode
	// Net30 is the Payment Term "Net 30": due 30 days after the invoice date, no discount.
	Net30 finance.PaymentTerm
	// Customer is SINAR, PT Sinar Jaya, on Net30.
	Customer sales.Customer
	// Item is JASA, sold per Orang to Revenue with PPN by default.
	Item sales.Item
}

// New is a World on a new Instance, each of its Account Mappings made unless Unmapped says not.
func New(t *testing.T, opts ...Option) World {
	t.Helper()
	ctx := context.Background()
	in := Provisioned(t, opts...)
	w := World{
		Instance:         in,
		Cash:             in.Leaf(t, "1101", "Kas", finance.AccountTypeAsset, "CASH_AND_CASH_EQUIVALENTS"),
		Receivables:      in.Leaf(t, "1201", "Piutang Usaha", finance.AccountTypeAsset, "TRADE_RECEIVABLES"),
		OutputVAT:        in.Leaf(t, "2101", "PPN Keluaran", finance.AccountTypeLiability, "TAXES_PAYABLE"),
		OpeningEquity:    in.Leaf(t, "3901", "Ekuitas Saldo Awal Go-Live", finance.AccountTypeEquity, "OTHER_EQUITY"),
		PPh23Prepaid:     in.Leaf(t, "1301", "PPh 23 Dibayar Dimuka", finance.AccountTypeAsset, "OTHER_CURRENT_ASSETS"),
		SalesDiscount:    in.Leaf(t, "4201", "Diskon Penjualan", finance.AccountTypeRevenue, "REVENUE"),
		Payables:         in.Leaf(t, "2001", "Utang Usaha", finance.AccountTypeLiability, "TRADE_PAYABLES"),
		InputVAT:         in.Leaf(t, "1401", "PPN Masukan", finance.AccountTypeAsset, "OTHER_CURRENT_ASSETS"),
		PPh23Payable:     in.Leaf(t, "2110", "Utang PPh 23", finance.AccountTypeLiability, "TAXES_PAYABLE"),
		PurchaseDiscount: in.Leaf(t, "4301", "Potongan Pembelian", finance.AccountTypeRevenue, "REVENUE"),
		PurchaseDeposit:  in.Leaf(t, "1402", "Uang Muka Pembelian", finance.AccountTypeAsset, "OTHER_CURRENT_ASSETS"),
		SalesDeposit:     in.Leaf(t, "2201", "Uang Muka Penjualan", finance.AccountTypeLiability, "OTHER_CURRENT_LIABILITIES"),
		RetainedEarnings: in.Leaf(t, "3201", "Laba Ditahan", finance.AccountTypeEquity, "RETAINED_EARNINGS"),
		Revenue:          in.Leaf(t, "4101", "Pendapatan Jasa", finance.AccountTypeRevenue, "REVENUE"),
		Salaries:         in.Leaf(t, "6101", "Beban Gaji", finance.AccountTypeExpense, "GENERAL_AND_ADMINISTRATIVE_EXPENSES"),
	}
	o := optionsOf(opts)
	for year := o.firstYear; year <= 2026; year++ {
		w.Year = in.FiscalYear(t, year)
	}
	rentLine := finance.ReportLineCode("GENERAL_AND_ADMINISTRATIVE_EXPENSES")
	w.Rent = in.Account(t, finance.NewAccount{
		Code: "6201", Name: "Beban Sewa", Type: finance.AccountTypeExpense, IsPostable: true, IsCostCenterRequired: true, ReportLine: &rentLine,
	})
	for code, a := range map[finance.AccountMappingCode]finance.Account{
		finance.AccountMappingARTrade: w.Receivables, finance.AccountMappingPPNOut: w.OutputVAT,
		finance.AccountMappingRetainedEarnings: w.RetainedEarnings, finance.AccountMappingOpeningBalanceEquity: w.OpeningEquity,
		finance.AccountMappingPPh23Prepaid: w.PPh23Prepaid, finance.AccountMappingSalesDiscount: w.SalesDiscount,
		finance.AccountMappingAPTrade: w.Payables, finance.AccountMappingPPNIn: w.InputVAT,
		finance.AccountMappingPPh23Payable: w.PPh23Payable, finance.AccountMappingPurchaseDiscount: w.PurchaseDiscount,
		finance.AccountMappingPurchaseDeposit: w.PurchaseDeposit, finance.AccountMappingSalesDeposit: w.SalesDeposit,
	} {
		if !slices.Contains(o.unmapped, code) {
			in.Map(t, code, a)
		}
	}
	var err error
	if w.CostCenter, err = in.Core.CreateCostCenter(ctx, in.By(), core.NewCostCenter{Code: "BPO", Name: "Business Process Outsourcing"}); err != nil {
		t.Fatalf("create cost center BPO: %v", err)
	}
	if w.PPN, err = in.Finance.CreateTaxCode(ctx, in.By(), finance.NewTaxCode{
		Code: "PPN12", Name: "PPN 12% DPP 11/12", DPPNumerator: 11, DPPDenominator: 12,
		PPNRate: decimal.New(12, -2), PPh23Rate: decimal.New(2, -2),
	}); err != nil {
		t.Fatalf("create tax code PPN12: %v", err)
	}
	if w.Net30, err = in.Finance.CreatePaymentTerm(ctx, in.By(), finance.NewPaymentTerm{
		PaymentTermFields: finance.PaymentTermFields{Name: "Net 30", NetDays: 30},
	}); err != nil {
		t.Fatalf("create payment term Net 30: %v", err)
	}
	if w.Customer, err = in.Sales.CreateCustomer(ctx, in.By(), sales.NewCustomer{Code: "SINAR", CustomerFields: sales.CustomerFields{
		Name: "PT Sinar Jaya", NPWP: CustomerNPWP, NITKU: CustomerNITKU, BillingAddress: "Jl. Gatot Subroto 1, Jakarta", PaymentTermID: w.Net30.ID,
	}}); err != nil {
		t.Fatalf("create customer SINAR: %v", err)
	}
	if w.Item, err = in.Sales.CreateItem(ctx, in.By(), sales.NewItem{
		Code: "JASA", Name: "Jasa Outsourcing Tenaga Kerja", Unit: "Orang",
		ItemSalesSettingsInput: sales.ItemSalesSettingsInput{RevenueAccountID: w.Revenue.ID, DefaultTaxCodeID: &w.PPN.ID},
	}); err != nil {
		t.Fatalf("create item JASA: %v", err)
	}
	return w
}

// Period is the Fiscal Period of w.Year starting in month of 2026.
func (w World) Period(t *testing.T, month time.Month) finance.FiscalPeriod {
	t.Helper()
	page, err := w.Finance.FiscalYears(context.Background(), core.Page{Number: 1, Size: 10})
	if err != nil {
		t.Fatalf("list fiscal years: %v", err)
	}
	start := time.Date(2026, month, 1, 0, 0, 0, 0, time.UTC)
	for _, year := range page.Items {
		for _, p := range year.Periods {
			if p.StartDate.Equal(start) {
				return p
			}
		}
	}
	t.Fatalf("no fiscal period for %s 2026", month)
	return finance.FiscalPeriod{}
}

// CloseThrough closes every Fiscal Period of 2026 up to and including month.
func (w World) CloseThrough(t *testing.T, month time.Month) {
	t.Helper()
	for m := time.January; m <= month; m++ {
		p := w.Period(t, m)
		if _, err := w.Finance.CloseFiscalPeriod(context.Background(), w.By(), p.ID, int(p.Version)); err != nil {
			t.Fatalf("close %s 2026: %v", m, err)
		}
	}
}
