// Temporary, not for main: what NVDA reads while walking down the lines of a Penerimaan Pelanggan
// whose warning rows are empty (#424).
import { writeFile } from 'node:fs/promises';

import { nvdaTest as test } from '@guidepup/playwright';
import { expect } from '@playwright/test';

import { messages } from '../../src/lib/messages.ts';
import { today } from '../fixtures.ts';
import { instead, open, worstPayment } from '../fixtures/invoiceForms.ts';

test.use({ nvdaStartOptions: { capture: true } });

const lines = worstPayment.allocations.slice(0, 3).map((each) => ({
  ...each,
  cash: '1000000',
  discount: '0',
  pph23_withheld: '0',
  settled: '1000000',
  credit_used: '0',
}));

test('Menjelajah baris Penerimaan Pelanggan', async ({ page, nvda }, testInfo) => {
  await page.setContent('<title>Mulai</title><button>Mulai</button>');
  await nvda.navigateToWebContent();
  await page.clock.setFixedTime(today);
  const answers: Record<string, unknown> = {
    ...instead,
    '/api/v1/customer-payments/open-invoices': { items: open.slice(0, 3) },
    [`/api/v1/customer-payments/${worstPayment.id}`]: {
      ...worstPayment,
      cash_received: '3000000',
      allocations: lines,
    },
  };
  await page.route(
    (url) => url.pathname.startsWith('/api/'),
    async (route) => {
      const path = new URL(route.request().url()).pathname;
      const body = answers[path];
      await (body === undefined
        ? route.fulfill({ status: 500, body: `no fixture for ${path}` })
        : route.fulfill({ json: body }));
    },
  );
  await page.goto(`/sales/customer-payments/${worstPayment.id}/edit`);
  const table = page.getByRole('table', { name: messages.documentForm.linesTitle });
  await expect(table.locator('tbody tr[data-line]')).toHaveCount(3);

  const said: string[] = [];
  const press = async (key: string) => {
    await nvda.press(key);
    said.push(`| ${key} | ${(await nvda.lastSpokenPhrase()).replaceAll('|', '\\|')} |`);
  };
  try {
    for (let presses = 0; presses < 60; presses += 1) {
      await press('Tab');
      if (await table.evaluate((each) => each.contains(document.activeElement))) {
        break;
      }
    }
    await nvda.perform(nvda.keyboardCommands.toggleBetweenBrowseAndFocusMode);
    said.push(`| NVDA+Spasi | ${await nvda.lastSpokenPhrase()} |`);
    for (let step = 0; step < 8; step += 1) {
      await press('Control+Alt+ArrowDown');
    }
  } finally {
    await writeFile(
      testInfo.outputPath('transkrip.md'),
      ['| Tombol | Yang diucapkan NVDA |', '| --- | --- |', ...said, ''].join('\n'),
    );
  }
});
