package finance

// ReportLineCode names one Report Line (Pos Laporan) of the fixed catalog below.
type ReportLineCode string

// ReportLineGroup is the part of the financial statements a Report Line sits in.
type ReportLineGroup string

const (
	ReportLineGroupCurrentAsset        ReportLineGroup = "CURRENT_ASSET"
	ReportLineGroupNonCurrentAsset     ReportLineGroup = "NON_CURRENT_ASSET"
	ReportLineGroupCurrentLiability    ReportLineGroup = "CURRENT_LIABILITY"
	ReportLineGroupNonCurrentLiability ReportLineGroup = "NON_CURRENT_LIABILITY"
	ReportLineGroupEquity              ReportLineGroup = "EQUITY"
	ReportLineGroupProfitAndLoss       ReportLineGroup = "PROFIT_AND_LOSS"
)

// ReportLine is one line of the financial statements that Akun Detail are mapped to. The
// catalog is the application's (SAK EP), not the client's: clients map, they do not design.
type ReportLine struct {
	Code  ReportLineCode
	Label string
	Group ReportLineGroup
	// AccountType is the only type of Account that may be mapped to this line.
	AccountType AccountType
}

// reportLines is the catalog in display order. The CHECK on fin_accounts.report_line
// repeats each code with its AccountType; the HTTP tests map an Account to every entry,
// so the two cannot drift apart unnoticed.
var reportLines = []ReportLine{
	{"CASH_AND_CASH_EQUIVALENTS", "Kas dan setara kas", ReportLineGroupCurrentAsset, AccountTypeAsset},
	{"TRADE_RECEIVABLES", "Piutang usaha", ReportLineGroupCurrentAsset, AccountTypeAsset},
	{"OTHER_RECEIVABLES", "Piutang lain-lain", ReportLineGroupCurrentAsset, AccountTypeAsset},
	{"INVENTORIES", "Persediaan", ReportLineGroupCurrentAsset, AccountTypeAsset},
	{"PREPAID_EXPENSES", "Biaya dibayar dimuka", ReportLineGroupCurrentAsset, AccountTypeAsset},
	{"PREPAID_TAXES", "Pajak dibayar dimuka", ReportLineGroupCurrentAsset, AccountTypeAsset},
	{"OTHER_CURRENT_ASSETS", "Aset lancar lainnya", ReportLineGroupCurrentAsset, AccountTypeAsset},
	{"PROPERTY_AND_EQUIPMENT", "Aset tetap", ReportLineGroupNonCurrentAsset, AccountTypeAsset},
	{"INTANGIBLE_ASSETS", "Aset takberwujud", ReportLineGroupNonCurrentAsset, AccountTypeAsset},
	{"INVESTMENT_PROPERTY", "Properti investasi", ReportLineGroupNonCurrentAsset, AccountTypeAsset},
	{"LONG_TERM_INVESTMENTS", "Investasi jangka panjang", ReportLineGroupNonCurrentAsset, AccountTypeAsset},
	{"DEFERRED_TAX_ASSETS", "Aset pajak tangguhan", ReportLineGroupNonCurrentAsset, AccountTypeAsset},
	{"OTHER_NON_CURRENT_ASSETS", "Aset tidak lancar lainnya", ReportLineGroupNonCurrentAsset, AccountTypeAsset},
	{"TRADE_PAYABLES", "Utang usaha", ReportLineGroupCurrentLiability, AccountTypeLiability},
	{"OTHER_PAYABLES", "Utang lain-lain", ReportLineGroupCurrentLiability, AccountTypeLiability},
	{"TAXES_PAYABLE", "Utang pajak", ReportLineGroupCurrentLiability, AccountTypeLiability},
	{"ACCRUED_EXPENSES", "Beban akrual", ReportLineGroupCurrentLiability, AccountTypeLiability},
	{"UNEARNED_REVENUE", "Pendapatan diterima dimuka", ReportLineGroupCurrentLiability, AccountTypeLiability},
	{"SHORT_TERM_LOANS", "Pinjaman jangka pendek", ReportLineGroupCurrentLiability, AccountTypeLiability},
	{"OTHER_CURRENT_LIABILITIES", "Liabilitas jangka pendek lainnya", ReportLineGroupCurrentLiability, AccountTypeLiability},
	{"LONG_TERM_LOANS", "Pinjaman jangka panjang", ReportLineGroupNonCurrentLiability, AccountTypeLiability},
	{"EMPLOYEE_BENEFIT_LIABILITIES", "Liabilitas imbalan kerja", ReportLineGroupNonCurrentLiability, AccountTypeLiability},
	{"DEFERRED_TAX_LIABILITIES", "Liabilitas pajak tangguhan", ReportLineGroupNonCurrentLiability, AccountTypeLiability},
	{"OTHER_NON_CURRENT_LIABILITIES", "Liabilitas jangka panjang lainnya", ReportLineGroupNonCurrentLiability, AccountTypeLiability},
	{"SHARE_CAPITAL", "Modal saham", ReportLineGroupEquity, AccountTypeEquity},
	{"ADDITIONAL_PAID_IN_CAPITAL", "Tambahan modal disetor", ReportLineGroupEquity, AccountTypeEquity},
	{"RETAINED_EARNINGS", "Saldo laba", ReportLineGroupEquity, AccountTypeEquity},
	{"OTHER_EQUITY", "Ekuitas lainnya", ReportLineGroupEquity, AccountTypeEquity},
	{"REVENUE", "Pendapatan", ReportLineGroupProfitAndLoss, AccountTypeRevenue},
	{"COST_OF_REVENUE", "Beban pokok pendapatan", ReportLineGroupProfitAndLoss, AccountTypeExpense},
	{"SELLING_EXPENSES", "Beban penjualan", ReportLineGroupProfitAndLoss, AccountTypeExpense},
	{"GENERAL_AND_ADMINISTRATIVE_EXPENSES", "Beban umum dan administrasi", ReportLineGroupProfitAndLoss, AccountTypeExpense},
	{"OTHER_INCOME", "Pendapatan lain-lain", ReportLineGroupProfitAndLoss, AccountTypeRevenue},
	{"OTHER_EXPENSES", "Beban lain-lain", ReportLineGroupProfitAndLoss, AccountTypeExpense},
	{"FINANCE_COSTS", "Beban keuangan", ReportLineGroupProfitAndLoss, AccountTypeExpense},
	{"INCOME_TAX_EXPENSE", "Beban pajak penghasilan", ReportLineGroupProfitAndLoss, AccountTypeExpense},
}

func (s *service) ReportLines() []ReportLine {
	return append([]ReportLine(nil), reportLines...)
}

// reportLineOf finds a code in the catalog.
func reportLineOf(code ReportLineCode) (ReportLine, bool) {
	for _, line := range reportLines {
		if line.Code == code {
			return line, true
		}
	}
	return ReportLine{}, false
}
