// One pass through the whole chain — Postgres, SQLC, Service, OpenAPI, React — on the real
// production image. Behaviour details are covered by the Go and Vitest suites.
import { readFile } from 'node:fs/promises';

import { type Page, expect, test } from '@playwright/test';

import { messages } from '../src/lib/messages.ts';

const adminEmail = process.env.E2E_ADMIN_EMAIL ?? 'admin@e2e.test';
const adminPassword = process.env.E2E_ADMIN_PASSWORD ?? 'e2e-password-yang-panjang';

// The tests share one freshly provisioned Instance and build on each other: Slice 2 closes
// the Fiscal Year that the Slice 1 test opens. Once one fails, the rest are skipped.
test.describe.configure({ mode: 'serial' });

const now = new Date();
const year = now.getFullYear();
const today = [
  String(year),
  String(now.getMonth() + 1).padStart(2, '0'),
  String(now.getDate()).padStart(2, '0'),
].join('-');

async function login(page: Page) {
  await page.goto('/login');
  await page.getByLabel(messages.auth.emailLabel).fill(adminEmail);
  await page.getByLabel(messages.auth.passwordLabel, { exact: true }).fill(adminPassword);
  await page.getByRole('button', { name: messages.auth.submit }).click();
  await expect(page.getByRole('button', { name: adminEmail })).toBeVisible();
}

// An AntD Select: open it, then pick the option. Closed dropdowns stay in the page, hidden.
async function choose(page: Page, label: string, option: string) {
  await page.getByRole('combobox', { name: label }).click();
  await page
    .locator('.ant-select-item-option')
    .getByText(option, { exact: true })
    .filter({ visible: true })
    .click();
}

// A searchable Select: type to narrow it to the one option, then take it with Enter. Its
// dropdown may still be moving while the form grows, so it is not clicked.
async function search(page: Page, label: string, option: string) {
  const box = page.getByRole('combobox', { name: label });
  await box.click();
  await box.fill(option);
  await page.keyboard.press('Enter');
  // The chosen value, not the option still listed below it.
  const chosen = page.locator('.ant-select-content').and(page.getByTitle(option, { exact: true }));
  await expect(chosen).toBeVisible();
}

interface NewAccount {
  code: string;
  name: string;
  type: keyof typeof messages.accounts.type;
  kind: 'header' | 'detail';
  parent?: string;
  /** The Report Line of an Akun Detail. */
  reportLine?: string;
}

/** Adds an Account from the Chart of Accounts, which the page must show. */
async function addAccount(page: Page, account: NewAccount) {
  const text = messages.accounts;
  await page.getByRole('button', { name: text.add }).click();
  const dialog = page.getByRole('dialog', { name: text.addTitle });
  await dialog.getByLabel(text.codeLabel).fill(account.code);
  await dialog.getByLabel(text.nameLabel).fill(account.name);
  await dialog.getByRole('radio', { name: text.type[account.type] }).check();
  await dialog.getByRole('radio', { name: text.kind[account.kind] }).check();
  if (account.parent !== undefined) {
    await choose(page, text.parentLabel, account.parent);
  }
  if (account.reportLine !== undefined) {
    await search(page, text.reportLineLabel, account.reportLine);
  }
  await dialog.getByRole('button', { name: text.submit }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText(account.name, { exact: true })).toBeVisible();
}

interface JournalLine {
  /** The Account as the journal form lists it: "9101 · Kas Smoke". */
  account: string;
  /** As typed in Indonesian: "1500000,50". */
  amount: string;
}

/** Posts a Manual Journal of one Debit and one Kredit line, dated today. */
async function postJournal(
  page: Page,
  description: string,
  debit: JournalLine,
  credit: JournalLine,
) {
  const text = messages.manualJournals;
  await page.getByRole('link', { name: messages.nav.manualJournals }).click();
  await page.getByRole('link', { name: text.create }).click();
  await page.getByLabel(text.dateLabel, { exact: true }).fill(today);
  await page.getByLabel(text.descriptionLabel).fill(description);
  for (const [no, line] of [debit, credit].entries()) {
    await search(page, text.inLine(text.accountLabel, no + 1), line.account);
    await page
      .getByRole('textbox', { name: text.inLine(text.amountLabel, no + 1) })
      .fill(line.amount);
  }
  await page.getByRole('button', { name: text.saveAndSubmit }).click();
  await expect(page.locator('.ant-tag', { hasText: text.status.SUBMITTED })).toBeVisible();
  await page.getByRole('button', { name: text.post }).click();
  await expect(page.locator('.ant-tag', { hasText: text.status.POSTED })).toBeVisible();
  await expect(page.getByRole('heading', { name: text.journalEntryTitle })).toBeVisible();
}

/** The table row that holds label, to read its figures. */
function rowOf(page: Page, label: string) {
  return page.getByRole('row').filter({ has: page.getByText(label, { exact: true }) });
}

test('login, ubah alamat Company Settings, muat ulang, logout', async ({ page }) => {
  const newAddress = `Jl. Smoke Test No. ${String(Date.now())}`;

  await page.goto('/');
  await expect(page).toHaveURL(/\/login/);
  await page.getByLabel(messages.auth.emailLabel).fill(adminEmail);
  await page.getByLabel(messages.auth.passwordLabel, { exact: true }).fill(adminPassword);
  await page.getByRole('button', { name: messages.auth.submit }).click();

  await page.getByRole('link', { name: messages.nav.companySettings }).click();
  await expect(page).toHaveURL(/\/settings\/company$/);
  const address = page.getByLabel(messages.companySettings.addressLabel);
  await address.fill(newAddress);
  await page.getByRole('button', { name: messages.companySettings.submit }).click();
  await expect(page.getByText(messages.companySettings.saved)).toBeVisible();

  await page.reload();
  await expect(page.getByLabel(messages.companySettings.addressLabel)).toHaveValue(newAddress);

  await page.getByRole('button', { name: adminEmail }).click();
  await page.getByText(messages.auth.logout).click();
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByLabel(messages.auth.emailLabel)).toBeVisible();
});

// The whole of Slice 1 on a freshly provisioned Instance (as CI makes one): a small Chart
// of Accounts, the Fiscal Year of today, a Manual Journal taken from draft to posted, and a
// Trial Balance that balances.
test('Bagan Akun, Tahun Fiskal, Jurnal Umum diajukan lalu diposting, Neraca Saldo seimbang', async ({
  page,
}) => {
  await login(page);

  await page.getByRole('link', { name: messages.nav.chartOfAccounts }).click();
  await addAccount(page, { code: '9000', name: 'Aset Smoke', type: 'ASSET', kind: 'header' });
  for (const [code, name] of [
    ['9101', 'Kas Smoke'],
    ['9102', 'Bank Smoke'],
  ] as const) {
    await addAccount(page, {
      code,
      name,
      type: 'ASSET',
      kind: 'detail',
      parent: '9000 · Aset Smoke',
      reportLine: 'Kas dan setara kas',
    });
  }

  await page.getByRole('link', { name: messages.nav.fiscalYears }).click();
  await page.getByRole('button', { name: messages.fiscalPeriods.create }).click();
  const yearDialog = page.getByRole('dialog', { name: messages.fiscalPeriods.createTitle });
  await yearDialog.getByLabel(messages.fiscalPeriods.startYearLabel).fill(String(year));
  await yearDialog.getByRole('button', { name: messages.fiscalPeriods.submit }).click();
  await expect(yearDialog).toBeHidden();

  const journals = messages.manualJournals;
  await postJournal(
    page,
    'Setor kas ke bank',
    { account: journals.refLabel('9102', 'Bank Smoke'), amount: '1500000,50' },
    { account: journals.refLabel('9101', 'Kas Smoke'), amount: '1500000,50' },
  );
  await expect(
    page.getByRole('heading', { name: /Jurnal Umum JV\/\d{4}\/\d{2}\/\d{4}/ }),
  ).toBeVisible();

  await page.getByRole('link', { name: messages.nav.trialBalance }).click();
  await expect(page.getByText(messages.reports.refLabel('9101', 'Kas Smoke'))).toBeVisible();
  await expect(page.getByText(messages.reports.refLabel('9102', 'Bank Smoke'))).toBeVisible();
  await expect(page.getByText(messages.reports.balanced, { exact: true })).toBeVisible();
});

// The whole of Slice 2 on the Fiscal Year of today: Accounts on Report Lines, Laba Ditahan
// mapped, a profit posted and reported, the year closed into Laba Ditahan, and a report
// exported. Figures are worked out by hand; the Kas and Bank of the test above cancel out.
test('Pos Laporan, Laba Ditahan, Laba Rugi dan Neraca, tutup tahun, Jurnal Penutup, ekspor Excel', async ({
  page,
}) => {
  const journals = messages.manualJournals;
  const reports = messages.reports;
  const periods = messages.fiscalPeriods;
  await login(page);

  await page.getByRole('link', { name: messages.nav.chartOfAccounts }).click();
  const details: NewAccount[] = [
    {
      code: '9111',
      name: 'Kas Kecil Smoke',
      type: 'ASSET',
      kind: 'detail',
      reportLine: 'Kas dan setara kas',
    },
    {
      code: '9301',
      name: 'Laba Ditahan Smoke',
      type: 'EQUITY',
      kind: 'detail',
      reportLine: 'Saldo laba',
    },
    {
      code: '9401',
      name: 'Pendapatan Smoke',
      type: 'REVENUE',
      kind: 'detail',
      reportLine: 'Pendapatan',
    },
    {
      code: '9601',
      name: 'Beban Smoke',
      type: 'EXPENSE',
      kind: 'detail',
      reportLine: 'Beban umum dan administrasi',
    },
  ];
  for (const account of details) {
    await addAccount(page, account);
  }

  await page.getByRole('link', { name: messages.nav.accountMappings }).click();
  const retained = messages.accountMappings.codes.RETAINED_EARNINGS.label;
  const mapping = page.getByRole('form', { name: retained });
  await choose(page, retained, '9301 · Laba Ditahan Smoke');
  await mapping.getByRole('button', { name: messages.accountMappings.submit }).click();
  await expect(page.getByText(messages.accountMappings.saved)).toBeVisible();

  await postJournal(
    page,
    'Pendapatan jasa smoke',
    { account: journals.refLabel('9111', 'Kas Kecil Smoke'), amount: '5000000,50' },
    { account: journals.refLabel('9401', 'Pendapatan Smoke'), amount: '5000000,50' },
  );
  await postJournal(
    page,
    'Beban umum smoke',
    { account: journals.refLabel('9601', 'Beban Smoke'), amount: '1200000,25' },
    { account: journals.refLabel('9111', 'Kas Kecil Smoke'), amount: '1200000,25' },
  );

  await page.goto(
    `/finance/profit-and-loss?date_from=${String(year)}-01-01&date_to=${String(year)}-12-31`,
  );
  await expect(rowOf(page, 'Pendapatan')).toContainText('5.000.000,50');
  await expect(rowOf(page, 'Beban umum dan administrasi')).toContainText('1.200.000,25');
  await expect(rowOf(page, 'Laba (Rugi) Bersih')).toContainText('3.800.000,25');

  // The Neraca at the end of the year, before and after it is closed.
  const yearEnd = `/finance/balance-sheet?as_of=${String(year)}-12-31`;
  const checkYearEnd = async () => {
    await page.goto(yearEnd);
    await expect(rowOf(page, 'Kas dan setara kas')).toContainText('3.800.000,25');
    await expect(rowOf(page, 'Laba Tahun Berjalan')).toContainText('3.800.000,25');
    await expect(rowOf(page, 'Total Aset')).toContainText('3.800.000,25');
    await expect(rowOf(page, 'Total Liabilitas dan Ekuitas')).toContainText('3.800.000,25');
  };
  await checkYearEnd();

  await page.getByRole('link', { name: messages.nav.fiscalYears }).click();
  const months = [
    'Januari',
    'Februari',
    'Maret',
    'April',
    'Mei',
    'Juni',
    'Juli',
    'Agustus',
    'September',
    'Oktober',
    'November',
    'Desember',
  ];
  for (const month of months) {
    const period = `${month} ${String(year)}`;
    await rowOf(page, period).getByRole('button', { name: periods.close }).click();
    // Each confirmation stays in the page, hidden, once used.
    await page
      .locator('.ant-popconfirm')
      .filter({ hasText: periods.closeConfirm(period) })
      .getByRole('button', { name: periods.confirmClose })
      .click();
    await expect(page.getByText(periods.closedDone(period))).toBeVisible();
  }
  await expect(page.getByText(periods.closingEntries([`JP/${String(year)}/01`]))).toBeVisible();

  await checkYearEnd();

  // Next year opens with Revenue and Expense closed into Laba Ditahan: a Trial Balance
  // lists only Accounts with a balance or a movement.
  await page.goto(
    `/finance/trial-balance?date_from=${String(year + 1)}-01-01&date_to=${String(year + 1)}-01-31`,
  );
  await expect(rowOf(page, reports.refLabel('9301', 'Laba Ditahan Smoke'))).toContainText(
    '3.800.000,25',
  );
  await expect(rowOf(page, reports.refLabel('9111', 'Kas Kecil Smoke'))).toContainText(
    '3.800.000,25',
  );
  await expect(page.getByText(reports.refLabel('9401', 'Pendapatan Smoke'))).toHaveCount(0);
  await expect(page.getByText(reports.refLabel('9601', 'Beban Smoke'))).toHaveCount(0);
  await expect(page.getByText(reports.balanced, { exact: true })).toBeVisible();

  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: reports.exportExcel }).click(),
  ]);
  expect(download.suggestedFilename()).toBe(
    `Neraca-Saldo_${String(year + 1)}-01-01_${String(year + 1)}-01-31.xlsx`,
  );
  // An xlsx is a zip archive.
  const book = await readFile(await download.path());
  expect(book.subarray(0, 2).toString()).toBe('PK');
});
