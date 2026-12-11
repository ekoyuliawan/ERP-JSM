-- +goose Up
-- Report Line (GLOSSARY: Pos Laporan): the line of the financial statements an Akun Detail
-- is presented on. The catalog belongs to the application (finance.reportLines); this
-- CHECK repeats each code with the only account_type it accepts. Existing Accounts are
-- deliberately left unmapped: a guessed line would make the statements look right while
-- being wrong, so the reports show them as "Belum dipetakan" instead.
ALTER TABLE fin_accounts
    ADD COLUMN report_line TEXT,
    ADD CONSTRAINT fin_accounts_report_line_leaf_only CHECK (report_line IS NULL OR is_postable),
    ADD CONSTRAINT fin_accounts_report_line_check CHECK (report_line IS NULL OR (account_type, report_line) IN (
        ('ASSET', 'CASH_AND_CASH_EQUIVALENTS'),
        ('ASSET', 'TRADE_RECEIVABLES'),
        ('ASSET', 'OTHER_RECEIVABLES'),
        ('ASSET', 'INVENTORIES'),
        ('ASSET', 'PREPAID_EXPENSES'),
        ('ASSET', 'PREPAID_TAXES'),
        ('ASSET', 'OTHER_CURRENT_ASSETS'),
        ('ASSET', 'PROPERTY_AND_EQUIPMENT'),
        ('ASSET', 'INTANGIBLE_ASSETS'),
        ('ASSET', 'INVESTMENT_PROPERTY'),
        ('ASSET', 'LONG_TERM_INVESTMENTS'),
        ('ASSET', 'DEFERRED_TAX_ASSETS'),
        ('ASSET', 'OTHER_NON_CURRENT_ASSETS'),
        ('LIABILITY', 'TRADE_PAYABLES'),
        ('LIABILITY', 'OTHER_PAYABLES'),
        ('LIABILITY', 'TAXES_PAYABLE'),
        ('LIABILITY', 'ACCRUED_EXPENSES'),
        ('LIABILITY', 'UNEARNED_REVENUE'),
        ('LIABILITY', 'SHORT_TERM_LOANS'),
        ('LIABILITY', 'OTHER_CURRENT_LIABILITIES'),
        ('LIABILITY', 'LONG_TERM_LOANS'),
        ('LIABILITY', 'EMPLOYEE_BENEFIT_LIABILITIES'),
        ('LIABILITY', 'DEFERRED_TAX_LIABILITIES'),
        ('LIABILITY', 'OTHER_NON_CURRENT_LIABILITIES'),
        ('EQUITY', 'SHARE_CAPITAL'),
        ('EQUITY', 'ADDITIONAL_PAID_IN_CAPITAL'),
        ('EQUITY', 'RETAINED_EARNINGS'),
        ('EQUITY', 'OTHER_EQUITY'),
        ('REVENUE', 'REVENUE'),
        ('EXPENSE', 'COST_OF_REVENUE'),
        ('EXPENSE', 'SELLING_EXPENSES'),
        ('EXPENSE', 'GENERAL_AND_ADMINISTRATIVE_EXPENSES'),
        ('REVENUE', 'OTHER_INCOME'),
        ('EXPENSE', 'OTHER_EXPENSES'),
        ('EXPENSE', 'FINANCE_COSTS'),
        ('EXPENSE', 'INCOME_TAX_EXPENSE')
    ));

-- +goose Down
ALTER TABLE fin_accounts DROP COLUMN report_line;
