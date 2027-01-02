// One pass through the whole chain — Postgres, SQLC, Service, OpenAPI, React — on the real
// production image. Behaviour details are covered by the Go and Vitest suites.
import { readFile } from 'node:fs/promises';

import { type Locator, type Page, expect, test } from '@playwright/test';

import { messages } from '../src/lib/messages/index.ts';
import { monthNames } from '../src/lib/months.ts';

const adminEmail = process.env.E2E_ADMIN_EMAIL ?? 'admin@e2e.test';
const adminPassword = process.env.E2E_ADMIN_PASSWORD ?? 'e2e-password-yang-panjang';

// The tests share one freshly provisioned Instance and build on each other: Slice 2 closes
// the Fiscal Year that the Slice 1 test opens, so Slice 3 works in the year after. Once one
// fails, the rest are skipped.
test.describe.configure({ mode: 'serial' });

const now = new Date();
const year = now.getFullYear();
const today = [
  String(year),
  String(now.getMonth() + 1).padStart(2, '0'),
  String(now.getDate()).padStart(2, '0'),
].join('-');

/** The first and last day of a calendar year, as the API writes dates. */
function yearRange(y: number) {
  return { first: `${String(y)}-01-01`, last: `${String(y)}-12-31` };
}

async function login(page: Page) {
  await page.goto('/login');
  await page.getByLabel(messages.auth.emailLabel).fill(adminEmail);
  await page.getByLabel(messages.auth.passwordLabel, { exact: true }).fill(adminPassword);
  await page.getByRole('button', { name: messages.auth.submit }).click();
  await expect(page.getByRole('button', { name: adminEmail })).toBeVisible();
}

/** Follows the menu: opens the module's panel, then the page in it. */
async function visit(page: Page, module: string, label: string) {
  const menu = page.getByRole('navigation', { name: messages.nav.menu });
  await menu.getByRole('button', { name: module, exact: true }).click();
  await menu
    .getByRole('group', { name: module })
    .getByRole('link', { name: label, exact: true })
    .click();
}

/** Where the Cetak link of the open document leads. */
async function printAddress(page: Page): Promise<string> {
  const url = await page
    .getByRole('link', { name: messages.reports.print, exact: true })
    .getAttribute('href');
  if (url === null) {
    throw new Error('the Cetak link has no address');
  }
  return url;
}

/** The Document Status the open document shows. */
function statusOf(page: Page, status: keyof typeof messages.documentStatus) {
  return page.locator('[data-status]', { hasText: messages.documentStatus[status] });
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

// An isian tanggal: typed day, month, year, as a User does, and accepted with Enter.
async function typeDate(scope: Page | Locator, label: string, date: string) {
  const [year, month, day] = date.split('-');
  const input = scope.getByLabel(label, { exact: true });
  await input.fill(`${day}/${month}/${year}`);
  await input.press('Enter');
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
  reportLine?: string;
}

/** Adds an Account; the Chart of Accounts must be open. */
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

/** Posting asks first; only its confirmation posts. */
async function confirmPosting(page: Page, cycle: ReturnType<typeof messages.sourceDocument>) {
  await page.getByRole('button', { name: cycle.post, exact: true }).click();
  await page.getByRole('button', { name: cycle.confirmPost }).click();
}

interface JournalLine {
  /** The Account as the journal form lists it: "9101 — Kas Smoke". */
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
  const textCycle = messages.sourceDocument('Jurnal Umum');
  await visit(page, messages.nav.finance, messages.nav.manualJournals);
  await page.getByRole('link', { name: text.create }).click();
  await typeDate(page, text.dateLabel, today);
  await page.getByLabel(text.descriptionLabel).fill(description);
  for (const [no, line] of [debit, credit].entries()) {
    await search(page, messages.documentForm.inLine(text.accountLabel, no + 1), line.account);
    await page
      .getByRole('textbox', { name: messages.documentForm.inLine(text.amountLabel, no + 1) })
      .fill(line.amount);
  }
  await page.getByRole('button', { name: messages.documentForm.saveAndSubmit }).click();
  await expect(statusOf(page, 'SUBMITTED')).toBeVisible();
  await confirmPosting(page, textCycle);
  await expect(statusOf(page, 'POSTED')).toBeVisible();
  await expect(page.getByRole('heading', { name: textCycle.journalEntryTitle })).toBeVisible();
  // The end of the queue is said once the queue is read again, and takes the focus: a menu opened
  // before that closes under the click.
  await expect(page.getByRole('status').filter({ hasText: 'Antrean selesai' })).toBeFocused();
}

function rowOf(page: Page, label: string) {
  return page.getByRole('row').filter({ has: page.getByText(label, { exact: true }) });
}

/** Opens the Fiscal Year that starts in January of the given year. */
async function createFiscalYear(page: Page, startYear: number) {
  const text = messages.fiscalPeriods;
  await visit(page, messages.nav.finance, messages.nav.fiscalYears);
  await page.getByRole('button', { name: text.create }).click();
  const dialog = page.getByRole('dialog', { name: text.createTitle });
  await dialog.getByLabel(text.startYearLabel).fill(String(startYear));
  await dialog.getByRole('button', { name: text.submit }).click();
  await expect(dialog).toBeHidden();
}

/** Maps an Account Mapping to an Account; the Account Mappings page must be open. */
async function mapAccount(
  page: Page,
  code: keyof typeof messages.accountMappings.codes,
  account: string,
) {
  const text = messages.accountMappings;
  const label = text.codes[code].label;
  await choose(page, label, account);
  await page.getByRole('form', { name: label }).getByRole('button', { name: text.submit }).click();
  await expect(page.getByText(text.saved)).toBeVisible();
}

/**
 * A Trial Balance row: the Account, then Debit and Kredit of the opening balance, the
 * movement, and the closing balance.
 */
async function expectTrialBalanceRow(page: Page, account: string, amounts: string[]) {
  await expect(rowOf(page, account).getByRole('cell')).toHaveText([account, ...amounts]);
}

test('login, ubah alamat Company Settings, muat ulang, logout', async ({ page }) => {
  const newAddress = `Jl. Smoke Test No. ${String(Date.now())}`;

  await page.goto('/');
  await expect(page).toHaveURL(/\/login/);
  await page.getByLabel(messages.auth.emailLabel).fill(adminEmail);
  await page.getByLabel(messages.auth.passwordLabel, { exact: true }).fill(adminPassword);
  await page.getByRole('button', { name: messages.auth.submit }).click();

  await visit(page, messages.nav.settings, messages.nav.companySettings);
  await expect(page).toHaveURL(/\/settings\/company$/);
  const address = page.getByLabel(messages.companySettings.addressLabel);
  await address.fill(newAddress);
  await page.getByRole('button', { name: messages.companySettings.submit }).click();
  await expect(page.getByText(messages.companySettings.saved)).toBeVisible();

  await page.reload();
  await expect(page.getByLabel(messages.companySettings.addressLabel)).toHaveValue(newAddress);

  await page.getByRole('button', { name: adminEmail }).click();
  await page.getByText(messages.auth.logout, { exact: true }).click();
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

  await visit(page, messages.nav.finance, messages.nav.chartOfAccounts);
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
      parent: '9000 — Aset Smoke',
      reportLine: 'Kas dan setara kas',
    });
  }

  await createFiscalYear(page, year);

  await postJournal(
    page,
    'Setor kas ke bank',
    { account: messages.documentForm.refLabel('9102', 'Bank Smoke'), amount: '1500000,50' },
    { account: messages.documentForm.refLabel('9101', 'Kas Smoke'), amount: '1500000,50' },
  );
  await expect(
    page.getByRole('heading', { name: /Jurnal Umum JV\/\d{4}\/\d{2}\/\d{4}/ }),
  ).toBeVisible();

  await visit(page, messages.nav.reports, messages.nav.trialBalance);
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
  const reports = messages.reports;
  const periods = messages.fiscalPeriods;
  await login(page);

  await visit(page, messages.nav.finance, messages.nav.chartOfAccounts);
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

  await visit(page, messages.nav.finance, messages.nav.accountMappings);
  await mapAccount(page, 'RETAINED_EARNINGS', '9301 — Laba Ditahan Smoke');

  await postJournal(
    page,
    'Pendapatan jasa smoke',
    { account: messages.documentForm.refLabel('9111', 'Kas Kecil Smoke'), amount: '5000000,50' },
    { account: messages.documentForm.refLabel('9401', 'Pendapatan Smoke'), amount: '5000000,50' },
  );
  await postJournal(
    page,
    'Beban umum smoke',
    { account: messages.documentForm.refLabel('9601', 'Beban Smoke'), amount: '1200000,25' },
    { account: messages.documentForm.refLabel('9111', 'Kas Kecil Smoke'), amount: '1200000,25' },
  );

  // CI provisions the default Fiscal Year: January to December.
  const thisYear = yearRange(year);
  const nextYear = yearRange(year + 1);

  await page.goto(`/finance/profit-and-loss?date_from=${thisYear.first}&date_to=${thisYear.last}`);
  // A line with its Akun Detail shown is totalled under them.
  await expect(rowOf(page, reports.totalOf('Pendapatan'))).toContainText('5.000.000,50');
  await expect(rowOf(page, reports.totalOf('Beban umum dan administrasi'))).toContainText(
    '1.200.000,25',
  );
  await expect(rowOf(page, 'Laba (Rugi) Bersih')).toContainText('3.800.000,25');

  // The Neraca at the end of the year, the same before and after the year is closed: its
  // own Jurnal Penutup is left out, so the profit stays Laba Tahun Berjalan and no Saldo
  // laba appears.
  const expectYearEndBalanceSheet = async () => {
    await page.goto(`/finance/balance-sheet?as_of=${thisYear.last}`);
    await expect(rowOf(page, reports.totalOf('Kas dan setara kas'))).toContainText('3.800.000,25');
    await expect(rowOf(page, 'Laba Tahun Berjalan')).toContainText('3.800.000,25');
    await expect(rowOf(page, 'Total Aset')).toContainText('3.800.000,25');
    await expect(rowOf(page, 'Total Liabilitas dan Ekuitas')).toContainText('3.800.000,25');
    await expect(page.getByText('Saldo laba', { exact: true })).toHaveCount(0);
  };
  await expectYearEndBalanceSheet();

  await visit(page, messages.nav.finance, messages.nav.fiscalYears);
  for (const month of monthNames) {
    const period = `${month} ${String(year)}`;
    await rowOf(page, period).getByRole('button', { name: periods.close }).click();
    await page
      .getByRole('dialog', { name: periods.closeConfirm(period) })
      .getByRole('button', { name: periods.confirmClose })
      .click();
    await expect(page.getByText(periods.closedDone(period))).toBeVisible();
  }
  await expect(page.getByText(periods.closingEntries([`JP/${String(year)}/01`]))).toBeVisible();

  await expectYearEndBalanceSheet();

  // Next year opens with Revenue and Expense closed into Laba Ditahan: a Trial Balance
  // lists only Accounts with a balance or a movement.
  const january = { from: nextYear.first, to: `${String(year + 1)}-01-31` };
  await page.goto(`/finance/trial-balance?date_from=${january.from}&date_to=${january.to}`);
  const retainedEarnings = reports.refLabel('9301', 'Laba Ditahan Smoke');
  await expectTrialBalanceRow(page, retainedEarnings, [
    '',
    '3.800.000,25',
    '',
    '',
    '',
    '3.800.000,25',
  ]);
  const pettyCash = reports.refLabel('9111', 'Kas Kecil Smoke');
  await expectTrialBalanceRow(page, pettyCash, ['3.800.000,25', '', '', '', '3.800.000,25', '']);
  await expect(page.getByText(reports.refLabel('9401', 'Pendapatan Smoke'))).toHaveCount(0);
  await expect(page.getByText(reports.refLabel('9601', 'Beban Smoke'))).toHaveCount(0);
  await expect(page.getByText(reports.balanced, { exact: true })).toBeVisible();

  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: reports.exportExcel }).click(),
  ]);
  expect(download.suggestedFilename()).toBe(`Neraca-Saldo_${january.from}_${january.to}.xlsx`);
  // An xlsx is a zip archive.
  const book = await readFile(await download.path());
  expect(book.subarray(0, 2).toString()).toBe('PK');
});

// The whole of Slice 3 in the Fiscal Year after the one Slice 2 closed: a Tax Code, Piutang
// Usaha and PPN Keluaran mapped, a Customer and an Item, then the worked example of spec #54
// (12.000.000 of services with PPN 12% DPP 11/12) taken from draft to posted, printed, and
// voided until its three Accounts net to zero.
test('Kode Pajak, Pelanggan, Barang/Jasa, Faktur Penjualan diposting, dicetak, lalu di-void', async ({
  page,
}) => {
  const invoices = messages.salesInvoices;
  const invoicesCycle = messages.sourceDocument('Faktur Penjualan');
  const reports = messages.reports;
  await login(page);

  const nextYear = year + 1;
  const january = { from: yearRange(nextYear).first, to: `${String(nextYear)}-01-31` };
  const invoiceDate = `${String(nextYear)}-01-15`;
  await createFiscalYear(page, nextYear);

  // Each Account with the side and amount the invoice posts to it.
  const receivable = { code: '9201', name: 'Piutang Usaha Smoke', side: 'debit' };
  const revenue = { code: '9411', name: 'Pendapatan Jasa Smoke', side: 'credit' };
  const ppnOut = { code: '9211', name: 'PPN Keluaran Smoke', side: 'credit' };
  const posted = [
    { ...receivable, amount: '13.320.000,00' },
    { ...revenue, amount: '12.000.000,00' },
    { ...ppnOut, amount: '1.320.000,00' },
  ] as const;

  await visit(page, messages.nav.finance, messages.nav.chartOfAccounts);
  for (const [account, type, reportLine] of [
    [receivable, 'ASSET', 'Piutang usaha'],
    [revenue, 'REVENUE', 'Pendapatan'],
    [ppnOut, 'LIABILITY', 'Utang pajak'],
  ] as const) {
    await addAccount(page, {
      code: account.code,
      name: account.name,
      type,
      kind: 'detail',
      reportLine,
    });
  }

  await visit(page, messages.nav.finance, messages.nav.accountMappings);
  await mapAccount(page, 'AR_TRADE', `${receivable.code} — ${receivable.name}`);
  await mapAccount(page, 'PPN_OUT', `${ppnOut.code} — ${ppnOut.name}`);

  const taxCodes = messages.taxCodes;
  await visit(page, messages.nav.finance, messages.nav.taxCodes);
  await page.getByRole('button', { name: taxCodes.add }).click();
  const taxDialog = page.getByRole('dialog', { name: taxCodes.addTitle });
  for (const [label, value] of [
    [taxCodes.codeLabel, 'PPN12'],
    [taxCodes.nameLabel, 'PPN 12% DPP 11/12'],
    [taxCodes.dppNumeratorLabel, '11'],
    [taxCodes.dppDenominatorLabel, '12'],
    [taxCodes.ppnRateLabel, '12'],
    [taxCodes.pph23RateLabel, '0'],
  ] as const) {
    await taxDialog.getByLabel(label, { exact: true }).fill(value);
  }
  await taxDialog.getByRole('button', { name: taxCodes.submit }).click();
  await expect(taxDialog).toBeHidden();

  // The Customer takes its Payment Term from the master: a Net 30 with 2% off within 10 days.
  const terms = messages.paymentTerms;
  const term = { name: '2/10 Net 30 Smoke', net: '30', percent: '2', days: '10' };
  await visit(page, messages.nav.finance, messages.nav.paymentTerms);
  await page.getByRole('button', { name: terms.add }).click();
  const termDialog = page.getByRole('dialog', { name: terms.addTitle });
  for (const [label, value] of [
    [terms.codeLabel, term.name],
    [terms.netDaysLabel, term.net],
    [terms.discountPercentLabel, term.percent],
    [terms.discountDaysLabel, term.days],
  ] as const) {
    await termDialog.getByLabel(label, { exact: true }).fill(value);
  }
  await termDialog.getByRole('button', { name: terms.submit }).click();
  await expect(termDialog).toBeHidden();

  const customers = messages.customers;
  const customer = { code: 'SINAR', name: 'PT Sinar Jaya Smoke' };
  await visit(page, messages.nav.sales, messages.nav.customers);
  // A Pelanggan has a page of its own, which leads back to the list once saved.
  await page.getByRole('link', { name: customers.add }).click();
  const customerForm = page.getByRole('form', { name: customers.addTitle });
  for (const [label, value] of [
    [customers.codeLabel, customer.code],
    [customers.nameLabel, customer.name],
    [customers.npwpLabel, '0012345678901000'],
    [customers.billingAddressLabel, 'Jl. Gatot Subroto 1, Jakarta'],
  ] as const) {
    await customerForm.getByLabel(label, { exact: true }).fill(value);
  }
  await choose(page, customers.paymentTermLabel, term.name);
  await customerForm.getByRole('button', { name: customers.submit }).click();
  await expect(page.getByText(customers.saved)).toBeVisible();

  // The Items form lists Accounts and Tax Codes as "code - name".
  const items = messages.items;
  const item = { code: 'JASA', name: 'Jasa Outsourcing Smoke' };
  await visit(page, messages.nav.sales, messages.nav.items);
  await page.getByRole('button', { name: items.add }).click();
  const itemDialog = page.getByRole('dialog', { name: items.addTitle });
  await itemDialog.getByLabel(items.codeLabel, { exact: true }).fill(item.code);
  await itemDialog.getByLabel(items.nameLabel, { exact: true }).fill(item.name);
  await itemDialog.getByLabel(items.unitLabel, { exact: true }).fill('Orang');
  await choose(page, items.revenueAccountLabel, `${revenue.code} — ${revenue.name}`);
  await choose(page, items.defaultTaxCodeLabel, 'PPN12 — PPN 12% DPP 11/12');
  await itemDialog.getByRole('button', { name: items.submit }).click();
  await expect(itemDialog).toBeHidden();

  await visit(page, messages.nav.sales, messages.nav.salesInvoices);
  await page.getByRole('link', { name: invoices.create }).click();
  await typeDate(page, invoices.invoiceDateLabel, invoiceDate);
  await search(
    page,
    invoices.customerLabel,
    messages.documentForm.refLabel(customer.code, customer.name),
  );
  await search(
    page,
    messages.documentForm.inLine(invoices.itemLabel, 1),
    messages.documentForm.refLabel(item.code, item.name),
  );
  await page
    .getByRole('textbox', { name: messages.documentForm.inLine(invoices.quantityLabel, 1) })
    .fill('1');
  await page
    .getByRole('textbox', { name: messages.documentForm.inLine(invoices.unitPriceLabel, 1) })
    .fill('12000000');
  await expect(page.getByLabel(invoices.totalLabel, { exact: true })).toHaveText('13.320.000,00');
  await page.getByRole('button', { name: messages.documentForm.save }).click();
  // Exact: the form's "Simpan & ajukan" holds the same word, and is still there, loading,
  // until the Draf opens.
  await page.getByRole('button', { name: invoicesCycle.submit, exact: true }).click();
  await expect(statusOf(page, 'SUBMITTED')).toBeVisible();
  await confirmPosting(page, invoicesCycle);
  await expect(statusOf(page, 'POSTED')).toBeVisible();
  const invoiceNumber = `INV/${String(nextYear)}/01/0001`;
  await expect(
    page.getByRole('heading', { name: invoicesCycle.detailTitle(invoiceNumber) }),
  ).toBeVisible();

  // Each Account of the Entri Jurnal opens its own Buku Besar on the invoice date, where the
  // invoice moves it on the expected side. Columns: Tanggal, Nomor, Keterangan, Debit, Kredit,
  // Saldo; no line names a Pusat Biaya, so it has no column (#775).
  const invoiceUrl = page.url();
  for (const account of posted) {
    const ref = messages.documentForm.refLabel(account.code, account.name);
    await page
      .getByRole('region', { name: invoicesCycle.journalEntryTitle })
      .getByRole('link', { name: ref })
      .click();
    await expect(
      page
        .locator('.ant-select-content')
        .and(page.getByTitle(reports.refLabel(account.code, account.name), { exact: true })),
    ).toBeVisible();
    const cells = rowOf(page, invoiceNumber).getByRole('cell');
    await expect(cells.nth(3)).toHaveText(account.side === 'debit' ? account.amount : '');
    await expect(cells.nth(4)).toHaveText(account.side === 'credit' ? account.amount : '');
    await page.goto(invoiceUrl);
  }

  const printUrl = await printAddress(page);
  await page.goto(printUrl);
  await expect(page.getByRole('heading', { name: messages.salesInvoicePrint.title })).toBeVisible();
  await expect(
    page.getByText(
      messages.salesInvoicePrint.inWords('Tiga belas juta tiga ratus dua puluh ribu rupiah'),
    ),
  ).toBeVisible();

  await page.goto(invoiceUrl);
  await page.getByRole('button', { name: invoicesCycle.moreActions }).click();
  await page.getByRole('menuitem', { name: invoicesCycle.void }).click();
  const voidDialog = page.getByRole('dialog', { name: invoicesCycle.voidTitle(invoiceNumber) });
  await typeDate(voidDialog, messages.voidForm.dateLabel, invoiceDate);
  await voidDialog
    .getByLabel(messages.voidForm.reasonLabel, { exact: true })
    .fill('Smoke: salah harga');
  await voidDialog.getByRole('button', { name: invoicesCycle.confirmVoid }).click();
  await expect(statusOf(page, 'VOIDED')).toBeVisible();
  await expect(page.getByRole('region', { name: invoicesCycle.reversalTitle })).toBeVisible();

  // The invoice and its reversal cancel out: each Account moves both ways and closes at nil.
  await page.goto(`/finance/trial-balance?date_from=${january.from}&date_to=${january.to}`);
  for (const account of posted) {
    await expectTrialBalanceRow(page, reports.refLabel(account.code, account.name), [
      '',
      '',
      account.amount,
      account.amount,
      '',
      '',
    ]);
  }
  await expect(page.getByText(reports.balanced, { exact: true })).toBeVisible();
});

// Kas Masuk on the Accounts of the Slice 1 and 2 tests, in the Fiscal Year Slice 3 opened: its
// print must hold the four signature boxes side by side on a portrait page, which jsdom cannot
// lay out.
test('Kas Masuk diposting, lalu dicetak dengan empat penanda tangan sebaris', async ({ page }) => {
  const receipts = messages.cashReceipts;
  const cycle = messages.sourceDocument('Kas Masuk');
  const print = messages.cashReceiptPrint;
  await login(page);

  const accounts = messages.cashAccounts;
  await visit(page, messages.nav.cashAndBank, messages.nav.cashAccounts);
  await page.getByRole('button', { name: accounts.add }).click();
  const dialog = page.getByRole('dialog', { name: accounts.addTitle });
  await dialog.getByLabel(accounts.codeLabel, { exact: true }).fill('KSM');
  await dialog.getByLabel(accounts.nameLabel, { exact: true }).fill('Kas Cetak Smoke');
  await choose(page, accounts.accountLabel, '9102 — Bank Smoke');
  await dialog.getByRole('button', { name: accounts.submit }).click();
  await expect(dialog).toBeHidden();

  await visit(page, messages.nav.cashAndBank, messages.nav.cashReceipts);
  await page.getByRole('link', { name: receipts.create }).click();
  await typeDate(page, receipts.dateLabel, `${String(year + 1)}-01-20`);
  await search(
    page,
    receipts.cashAccountLabel,
    messages.documentForm.refLabel('KSM', 'Kas Cetak Smoke'),
  );
  await search(
    page,
    messages.documentForm.inLine(receipts.accountLabel, 1),
    messages.documentForm.refLabel('9401', 'Pendapatan Smoke'),
  );
  await page
    .getByRole('textbox', { name: messages.documentForm.inLine(receipts.amountLabel, 1) })
    .fill('250000');
  await page.getByRole('button', { name: messages.documentForm.saveAndSubmit }).click();
  await confirmPosting(page, cycle);
  await expect(statusOf(page, 'POSTED')).toBeVisible();

  const printUrl = await printAddress(page);
  // A4 portrait less the 12 mm side margins of PrintedPage's @page rule: 186 mm, in CSS pixels.
  const pageWidth = 703;
  await page.setViewportSize({ width: pageWidth, height: 1000 });
  await page.emulateMedia({ media: 'print' });
  await page.goto(printUrl);
  await expect(page.getByRole('heading', { name: print.title })).toBeVisible();

  const signers = page.getByText(/ oleh$/);
  await expect(signers).toHaveText([
    'Dibuat oleh',
    'Disetujui oleh',
    'Disetor oleh',
    'Diterima oleh',
  ]);
  // The line of a label spans its whole signature box. "Dibuat oleh" is the shortest, so a
  // label too wide for its box would wrap and stand taller than it.
  const boxes = await Promise.all(
    (await signers.all()).map(async (label) => {
      const box = await label.boundingBox();
      if (box === null) {
        throw new Error('a signature label is not drawn');
      }
      return box;
    }),
  );
  for (const box of boxes) {
    expect(box.y).toBe(boxes[0]?.y);
    expect(box.x + box.width).toBeLessThanOrEqual(pageWidth);
    expect(box.height).toBe(boxes[0]?.height);
  }
});

// A new staff member starts working without anyone touching the database (#394): the
// Administrator adds them, and they replace the Temporary Password before anything else.
test('tambah User ber-Role Staf Penjualan, yang mengganti Password sementara lalu melihat menunya', async ({
  page,
}) => {
  const email = `staf.${String(Date.now())}@e2e.test`;
  const password = 'kalimat sandi staf penjualan';
  await login(page);
  await visit(page, messages.nav.settings, messages.nav.users);
  await page.getByRole('button', { name: messages.users.add }).click();
  const adding = page.getByRole('dialog', { name: messages.users.addTitle });
  await adding.getByLabel(messages.users.nameLabel).fill('Staf Baru');
  await adding.getByLabel(messages.users.emailLabel).fill(email);
  await adding.getByRole('checkbox', { name: 'Staf Penjualan' }).check();
  await adding.getByRole('button', { name: messages.users.submit }).click();
  const secret = page.getByRole('dialog', { name: messages.temporaryPassword.title });
  const temporary = await secret
    .getByLabel(messages.temporaryPassword.passwordLabel, { exact: true })
    .innerText();
  await secret.getByRole('button', { name: messages.temporaryPassword.done }).click();
  await expect(page.getByRole('cell', { name: email })).toBeVisible();

  // From the start of the name, and up to the Role the account button is named with: the
  // administrator's row of the list is named in its Ubah button too.
  await page.getByRole('button', { name: new RegExp(`^${adminEmail},`) }).click();
  await page.getByText(messages.auth.logout, { exact: true }).click();
  await page.getByLabel(messages.auth.emailLabel).fill(email);
  await page.getByLabel(messages.auth.passwordLabel, { exact: true }).fill(temporary.trim());
  await page.getByRole('button', { name: messages.auth.submit }).click();

  await expect(page.getByText(messages.password.temporaryHelp)).toBeVisible();
  await page.getByLabel(messages.password.current, { exact: true }).fill(temporary.trim());
  await page.getByLabel(messages.password.new, { exact: true }).fill(password);
  await page.getByLabel(messages.password.repeat, { exact: true }).fill(password);
  await page.getByRole('button', { name: messages.password.submit }).click();

  const menu = page.getByRole('navigation', { name: messages.nav.menu });
  await expect(menu.getByRole('button', { name: messages.nav.sales, exact: true })).toBeVisible();
  await expect(
    menu.getByRole('button', { name: messages.nav.cashAndBank, exact: true }),
  ).toHaveCount(0);
  // Their Role reads Termin pembayaran, which sits in Keuangan, and nothing else there.
  await menu.getByRole('button', { name: messages.nav.finance, exact: true }).click();
  await expect(
    menu.getByRole('group', { name: messages.nav.finance }).getByRole('link'),
  ).toHaveText([messages.nav.paymentTerms]);
  await menu.getByRole('button', { name: messages.nav.settings, exact: true }).click();
  const settings = menu.getByRole('group', { name: messages.nav.settings });
  await expect(settings.getByRole('link', { name: messages.nav.health })).toBeVisible();
  await expect(settings.getByRole('link', { name: messages.nav.users })).toHaveCount(0);
  // Bukti merah #743, dicabut sesudah CI.
  expect('sengaja gagal').toBe('lulus');
});
