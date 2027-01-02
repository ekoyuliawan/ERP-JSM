// The four pages with an arrangement of their own (#285).
import { type Schemas, account, me, unbroken, user } from '../fixtures.ts';
import { messages } from '../../src/lib/messages/index.ts';

export const audit = { version: 1, updated_at: '2026-04-01T02:00:00Z', updated_by: user };
export const akun = (
  code: string,
  name: string,
  fields: Partial<Schemas['Account']> = {},
): Schemas['Account'] => ({
  ...audit,
  ...account(code, name),
  account_type: 'EXPENSE',
  is_postable: true,
  is_active: true,
  is_cost_center_required: true,
  is_project_required: false,
  ...fields,
});
// Three levels, the deepest with the longest name and Pos Laporan a row gets.
export const chart: Schemas['AccountTree'] = {
  items: [
    {
      account: akun('6000', 'Beban Usaha', { is_postable: false }),
      children: [
        {
          account: akun('6100', 'Beban Umum dan Administrasi', { is_postable: false }),
          children: [
            {
              account: akun('6101', unbroken, {
                report_line: 'GENERAL_AND_ADMINISTRATIVE_EXPENSES',
              }),
              children: [],
            },
            { account: akun('6102', 'Beban Sewa Gudang dan Kantor Cabang'), children: [] },
            { account: akun('6103', 'Beban Lama', { is_active: false }), children: [] },
          ],
        },
      ],
    },
  ],
};
/** A chart as large as a company's own (#586): 402 Accounts in three levels, made up. */
export const largeChart: Schemas['AccountTree'] = {
  items: Array.from({ length: 6 }, (_, top) => {
    const header = (code: string, name: string) => akun(code, name, { is_postable: false });
    return {
      account: header(`${String(top + 1)}000`, `Kelompok Contoh ${String(top + 1)}`),
      children: Array.from({ length: 6 }, (_, middle) => {
        const at = `${String(top + 1)}${String(middle + 1)}`;
        return {
          account: header(`${at}00`, `Subkelompok Contoh ${at}`),
          children: Array.from({ length: 10 }, (_, leaf) => {
            const code = `${at}${String(leaf + 1).padStart(2, '0')}`;
            return {
              account: akun(code, code === '1101' ? unbroken : `Akun Contoh ${code}`),
              children: [],
            };
          }),
        };
      }),
    };
  }),
};
export const reportLines: Schemas['ReportLineCatalog'] = {
  items: [
    {
      code: 'GENERAL_AND_ADMINISTRATIVE_EXPENSES',
      label: 'Beban umum dan administrasi',
      group: 'PROFIT_AND_LOSS',
      account_type: 'EXPENSE',
    },
  ],
};

export const period = (month: number): Schemas['FiscalPeriod'] => {
  const two = String(month).padStart(2, '0');
  const last = String(new Date(Date.UTC(2026, month, 0)).getUTCDate());
  const email = 'administrator.keuangan.pusat@jayasentosamakmur.co.id';
  const by = { id: user.id, email, name: email };
  return {
    id: `0190f1d2-0000-7000-8000-000000f9${two}00`,
    start_date: `2026-${two}-01`,
    end_date: `2026-${two}-${last}`,
    status: month <= 2 ? 'CLOSED' : 'OPEN',
    version: 1,
    ...(month <= 2
      ? {
          closed_at: '2026-04-01T02:00:00Z',
          closed_by: by,
          reopened_at: '2026-03-01T02:00:00Z',
          reopened_by: by,
        }
      : {}),
  };
};
export const fiscalYears: Schemas['FiscalYearPage'] = {
  items: [
    {
      id: '0190f1d2-0000-7000-8000-000000f82026',
      name: 'TF 2026',
      start_date: '2026-01-01',
      end_date: '2026-12-31',
      periods: Array.from({ length: 12 }, (_, index) => period(index + 1)),
      closing_entry_numbers: ['JP/2026/01', 'JP/2026/02'],
    },
  ],
  total: 1,
  closable_period_id: period(3).id,
  reopenable_period_id: period(2).id,
  next_start_year: 2027,
};

export const candidate = account('1201', unbroken);
export const mappings: Schemas['AccountMappingList'] = {
  items: [
    {
      code: 'AR_TRADE',
      account: candidate,
      candidates: [candidate],
      version: 2,
      locked: true,
    },
    {
      code: 'RETAINED_EARNINGS',
      account: null,
      candidates: [account('3201', 'Laba Ditahan')],
      version: 0,
      locked: false,
    },
    { code: 'PPN_OUT', account: candidate, candidates: [candidate], version: 1, locked: false },
  ],
};

export const company: Schemas['CompanySettings'] = {
  ...me.company,
  legal_name: unbroken,
  nitku: '0123456789012345000001',
  payment_instructions: 'Transfer ke BCA 123-456-7890 a.n. PT Jaya Sentosa Makmur',
  base_currency_code: 'IDR',
  fiscal_year_start_month: 1,
  fiscal_year_start_month_locked: true,
  ...audit,
};

export const instead = {
  '/api/v1/me': {
    ...me,
    permissions: [
      ...me.permissions,
      'account.create',
      'account.update',
      'account_mapping.read',
      'account_mapping.update',
      'company_settings.update',
      'fiscal_period.read',
      'fiscal_period.create',
      'fiscal_period.update',
    ],
  },
  '/api/v1/accounts': chart,
  '/api/v1/report-lines': reportLines,
  '/api/v1/fiscal-years': fiscalYears,
  // What the Tutup dialog of the period that may close next warns of.
  [`/api/v1/fiscal-periods/${period(3).id}/close-warnings`]: {
    warnings: [
      { kind: 'SUBMITTED_DOCUMENTS', document_type: 'SALES_INVOICE', count: 2 },
      { kind: 'DRAFT_DOCUMENTS', document_type: 'MANUAL_JOURNAL', count: 1 },
      { kind: 'DRAFT_DOCUMENTS', document_type: 'AP_BILL', count: 4 },
      { kind: 'MISSING_TAX_INVOICES', document_type: 'SALES_INVOICE', count: 12 },
      { kind: 'UNREVERSED_JOURNALS', count: 3 },
    ],
  } satisfies Schemas['FiscalPeriodCloseWarnings'],
  '/api/v1/account-mappings': mappings,
  '/api/v1/company-settings': company,
};
export const pages = [
  {
    name: 'Bagan Akun',
    path: '/finance/accounts',
    title: messages.accounts.title,
    shown: '6103',
  },
  {
    name: 'Tahun Fiskal',
    path: '/finance/fiscal-years',
    title: messages.fiscalPeriods.title,
    shown: 'JP/2026/01',
  },
  {
    name: 'Pemetaan Akun',
    path: '/finance/account-mappings',
    title: messages.accountMappings.title,
    shown: messages.accountMappings.codes.PPN_OUT.label,
  },
  {
    name: 'Pengaturan Perusahaan',
    path: '/settings/company',
    title: messages.companySettings.title,
    shown: messages.companySettings.submit,
  },
] as const;
