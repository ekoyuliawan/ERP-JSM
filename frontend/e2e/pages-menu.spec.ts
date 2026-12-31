// The frame of every page against the values that crowd it most: names, a company's initials and
// logo, and the narrowest window (docs/agents/ui-ticket.md, Worst-case data).
import { type Page, expect, test } from '@playwright/test';

import { messages } from '../src/lib/messages/index.ts';
import { openAt } from './browser.ts';
import { me } from './fixtures.ts';
import * as ownPages from './fixtures/ownPages.ts';

const nav = messages.nav;

function openWith(
  page: Page,
  { name = me.name, company = {} }: { name?: string; company?: Partial<typeof me.company> },
) {
  return openAt(page, '/sales/invoices', page.getByRole('heading', { level: 1 }), {
    '/api/v1/me': { ...me, name, company: { ...me.company, ...company } },
  });
}

test.describe('bilah atas dan menu dengan data terburuk', () => {
  test('bilah atas tetap di dalam jendela 320px', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await openWith(page, { name: 'Aleksandra Wiśniewska-Kowalczyk' });
    await expect(page.getByText(/^Terbuka mulai/)).toBeVisible();

    for (const control of await page.getByRole('banner').first().locator('a, button').all()) {
      await expect(control).toBeInViewport({ ratio: 1 });
    }
  });

  const tile = (page: Page) => page.getByRole('link', { name: nav.toHome(messages.appName) });

  test('inisial perusahaan yang lebar terbaca utuh', async ({ page }) => {
    await openWith(page, { company: { legal_name: 'PT Wijaya Wira Wisata' } });

    const cut = await tile(page).evaluate((link) => link.scrollWidth - link.clientWidth);
    expect(cut).toBe(0);
  });

  for (const [shape, width, height] of [
    ['tinggi', 200, 1000],
    ['lebar', 1000, 200],
  ] as const) {
    test(`logo ${shape} tampil utuh di dalam kotaknya`, async ({ page }) => {
      await openWith(page, { company: { logo_version: '1' } });
      // After the answers of the page, whose place it takes.
      await page.route('**/api/v1/company-settings/logo*', (route) =>
        route.fulfill({
          contentType: 'image/svg+xml',
          body: `<svg xmlns="http://www.w3.org/2000/svg" width="${String(width)}" height="${String(height)}"><rect width="100%" height="100%"/></svg>`,
        }),
      );
      await page.reload();
      const logo = tile(page).locator('img');
      await expect(logo).toBeVisible();

      const [inner, outer] = [await logo.boundingBox(), await tile(page).boundingBox()];
      expect(inner?.height ?? 0).toBeGreaterThan(0);
      expect(inner?.height ?? 0).toBeLessThanOrEqual(outer?.height ?? 0);
      expect(inner?.width ?? 0).toBeLessThanOrEqual(outer?.width ?? 0);
    });
  }

  // A wide mark in a square is a few pixels high: the tile takes its shape, up to the rail's width.
  for (const [width, least] of [
    [1366, 72],
    [390, 56],
  ] as const) {
    test(`logo yang lebar tampil besar tanpa melebarkan bilah pada ${String(width)}px`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 650 });
      await openWith(page, { company: { logo_version: '1' } });
      await page.route('**/api/v1/company-settings/logo*', (route) =>
        route.fulfill({
          contentType: 'image/svg+xml',
          body: '<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="100"><rect width="100%" height="100%"/></svg>',
        }),
      );
      await page.reload();
      const logo = tile(page).locator('img');
      await expect(logo).toBeVisible();

      await expect.poll(async () => (await logo.boundingBox())?.width).toBeGreaterThan(least);
      expect((await tile(page).boundingBox())?.width).toBeLessThanOrEqual(88);
    });
  }

  test('menu di balik tombol terbuka di halaman yang sedang dibuka', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 640 });
    await openAt(
      page,
      '/settings/company',
      page.getByRole('heading', { level: 1 }),
      ownPages.instead,
    );
    await page.getByRole('button', { name: nav.menuButton }).click();

    const drawer = page.getByRole('dialog');
    await expect(drawer.getByRole('link', { name: nav.companySettings })).toBeInViewport();
  });
});
