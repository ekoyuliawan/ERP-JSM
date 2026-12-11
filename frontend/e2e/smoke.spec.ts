// One pass through the whole chain — Postgres, SQLC, Service, OpenAPI, React — on the real
// production image. Behaviour details are covered by the Go and Vitest suites.
import { expect, test } from '@playwright/test';

import { messages } from '../src/lib/messages.ts';

const adminEmail = process.env.E2E_ADMIN_EMAIL ?? 'admin@e2e.test';
const adminPassword = process.env.E2E_ADMIN_PASSWORD ?? 'e2e-password-yang-panjang';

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
  const accounts = messages.accounts;
  const journals = messages.manualJournals;
  const now = new Date();
  const today = [
    String(now.getFullYear()),
    String(now.getMonth() + 1).padStart(2, '0'),
    String(now.getDate()).padStart(2, '0'),
  ].join('-');

  await page.goto('/login');
  await page.getByLabel(messages.auth.emailLabel).fill(adminEmail);
  await page.getByLabel(messages.auth.passwordLabel, { exact: true }).fill(adminPassword);
  await page.getByRole('button', { name: messages.auth.submit }).click();

  // An AntD Select: open it, then pick the option. Closed dropdowns stay in the page, hidden.
  const choose = async (label: string, option: string) => {
    await page.getByRole('combobox', { name: label }).click();
    await page
      .locator('.ant-select-item-option')
      .getByText(option, { exact: true })
      .filter({ visible: true })
      .click();
  };
  // A searchable Select: type to narrow it to the one option, then take it with Enter. Its
  // dropdown may still be moving while the form grows, so it is not clicked.
  const search = async (label: string, option: string) => {
    const box = page.getByRole('combobox', { name: label });
    await box.click();
    await box.fill(option);
    await page.keyboard.press('Enter');
    // The chosen value, not the option still listed below it.
    const chosen = page
      .locator('.ant-select-content')
      .and(page.getByTitle(option, { exact: true }));
    await expect(chosen).toBeVisible();
  };

  await page.getByRole('link', { name: messages.nav.chartOfAccounts }).click();
  const addAccount = async (
    code: string,
    name: string,
    kind: 'header' | 'detail',
    parent?: string,
  ) => {
    await page.getByRole('button', { name: accounts.add }).click();
    const dialog = page.getByRole('dialog', { name: accounts.addTitle });
    await dialog.getByLabel(accounts.codeLabel).fill(code);
    await dialog.getByLabel(accounts.nameLabel).fill(name);
    await dialog.getByRole('radio', { name: accounts.type.ASSET }).check();
    await dialog.getByRole('radio', { name: accounts.kind[kind] }).check();
    if (parent !== undefined) {
      await choose(accounts.parentLabel, parent);
    }
    if (kind === 'detail') {
      await search(accounts.reportLineLabel, 'Kas dan setara kas');
    }
    await dialog.getByRole('button', { name: accounts.submit }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByText(name, { exact: true })).toBeVisible();
  };
  await addAccount('9000', 'Aset Smoke', 'header');
  await addAccount('9101', 'Kas Smoke', 'detail', '9000 · Aset Smoke');
  await addAccount('9102', 'Bank Smoke', 'detail', '9000 · Aset Smoke');

  await page.getByRole('link', { name: messages.nav.fiscalYears }).click();
  await page.getByRole('button', { name: messages.fiscalPeriods.create }).click();
  const yearDialog = page.getByRole('dialog', { name: messages.fiscalPeriods.createTitle });
  await yearDialog
    .getByLabel(messages.fiscalPeriods.startYearLabel)
    .fill(String(now.getFullYear()));
  await yearDialog.getByRole('button', { name: messages.fiscalPeriods.submit }).click();
  await expect(yearDialog).toBeHidden();

  await page.getByRole('link', { name: messages.nav.manualJournals }).click();
  await page.getByRole('link', { name: journals.create }).click();
  await page.getByLabel(journals.dateLabel, { exact: true }).fill(today);
  await page.getByLabel(journals.descriptionLabel).fill('Setor kas ke bank');
  await search(journals.inLine(journals.accountLabel, 1), journals.refLabel('9102', 'Bank Smoke'));
  await page
    .getByRole('textbox', { name: journals.inLine(journals.amountLabel, 1) })
    .fill('1500000,50');
  await search(journals.inLine(journals.accountLabel, 2), journals.refLabel('9101', 'Kas Smoke'));
  await page
    .getByRole('textbox', { name: journals.inLine(journals.amountLabel, 2) })
    .fill('1500000,50');
  await page.getByRole('button', { name: journals.saveAndSubmit }).click();

  await expect(page.locator('.ant-tag', { hasText: journals.status.SUBMITTED })).toBeVisible();
  await page.getByRole('button', { name: journals.post }).click();
  await expect(
    page.getByRole('heading', { name: /Jurnal Umum JV\/\d{4}\/\d{2}\/\d{4}/ }),
  ).toBeVisible();
  await expect(page.locator('.ant-tag', { hasText: journals.status.POSTED })).toBeVisible();
  await expect(page.getByRole('heading', { name: journals.journalEntryTitle })).toBeVisible();

  await page.getByRole('link', { name: messages.nav.trialBalance }).click();
  await expect(page.getByText(messages.reports.refLabel('9101', 'Kas Smoke'))).toBeVisible();
  await expect(page.getByText(messages.reports.refLabel('9102', 'Bank Smoke'))).toBeVisible();
  await expect(page.getByText(messages.reports.balanced, { exact: true })).toBeVisible();
});
