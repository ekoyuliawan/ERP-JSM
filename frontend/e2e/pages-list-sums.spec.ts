import { expect, test } from '@playwright/test';

import { messages } from '../src/lib/messages.ts';
import { openAt, worstOf } from './browser.ts';
import { responses } from './fixtures/responses.ts';
import { visits } from './visits.ts';

// The other page checks draw no scroll bar (headless Chromium hides them). Windows draws one beside
// the rows, which the sums under them have to leave room for.
test.use({
  launchOptions: async ({ launchOptions }, provide) => {
    await provide({ ...launchOptions, ignoreDefaultArgs: ['--hide-scrollbars'] });
  },
});

test('total di kaki tetap di bawah kolomnya saat baris punya bilah gulir', async ({ page }) => {
  const list = messages.documentList;
  const { instead } = visits.find(({ route }) => route === '/sales/invoices') ?? {};
  const listed = '/api/v1/sales-invoices';
  await page.setViewportSize({ width: 1440, height: 600 });
  await openAt(page, '/sales/invoices', page.locator('tbody a').first(), {
    ...instead,
    [listed]: worstOf(instead?.[listed] ?? responses[listed]),
  });
  const rows = page.locator('#baris');
  await expect
    .poll(() => rows.evaluate((box: HTMLElement) => box.offsetWidth - box.clientWidth))
    .toBeGreaterThan(0);

  for (const name of [messages.salesInvoices.totalLabel, messages.settlement.outstandingColumn]) {
    const column = await page
      .getByRole('columnheader', { name, exact: true })
      .first()
      .boundingBox();
    const sum = await page
      .getByText(`${list.totals} ${name} `, { exact: false })
      .first()
      .locator('..')
      .boundingBox();
    expect(
      Math.abs((column?.x ?? 0) + (column?.width ?? 0) - (sum?.x ?? 0) - (sum?.width ?? 0)),
    ).toBeLessThanOrEqual(2);
  }
});
