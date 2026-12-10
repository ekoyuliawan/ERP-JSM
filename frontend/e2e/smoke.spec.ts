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
