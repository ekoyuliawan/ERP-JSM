/// <reference lib="dom" />
// The lists: of a Source Document, and of Rekonsiliasi Bank and Bukti Potong.
// What these checks are for, and what answers them: browser.ts.
import AxeBuilder from '@axe-core/playwright';
import { type Locator, type Page, expect, test } from '@playwright/test';

import { messages } from '../src/lib/messages/index.ts';
import { workScrollerSelector } from '../src/lib/pageScroller.ts';
import {
  busy,
  clippedText,
  fewOf,
  open,
  onScreen,
  openAt,
  pageOverflow,
  wcag,
  widths,
  worstOf,
} from './browser.ts';
import {
  customer,
  draft,
  huge,
  idr,
  longName,
  me,
  posted,
  summaries,
  unbroken,
} from './fixtures.ts';
import { handovers as handoverFixtures } from './fixtures/handovers.ts';
import { asUsed, type Lengths } from './fixtures/asUsed.ts';
import * as invoiceForms from './fixtures/invoiceForms.ts';
import { manualJournals } from './fixtures/documents.ts';
import { certificates, reconciliation } from './fixtures/records.ts';
import { reconciliationAnswers } from './fixtures/reconciliation.ts';
import { accounts } from './fixtures/masters.ts';
import { list as userList } from './fixtures/users.ts';
import { responses, summed } from './fixtures/responses.ts';
import { runsOf, sheetsOf } from './pdf.ts';
import { visits } from './visits.ts';

/** The status `name` in `place`: an icon and its name. */
const statusIn = (place: Locator, name: string) =>
  place.locator('span:has(> svg)').filter({ has: place.page().getByText(name, { exact: true }) });

// Rekonsiliasi Bank and Bukti Potong (#286), on the shared page components.
test.describe('Rekonsiliasi Bank dan Bukti Potong', () => {
  const text = messages.bankReconciliations;
  const certificateText = messages.withholdingCertificates;
  const vendorText = messages.vendorWithholdings;
  const instead = reconciliationAnswers;
  const openPage = async (page: Page, path: string, width: number) => {
    await page.setViewportSize({ width, height: 800 });
    await openAt(page, path, page.getByRole('heading', { level: 1 }), instead);
  };
  // Each with the heading of its last column, which has to be reachable.
  const pages = [
    ['daftar Rekonsiliasi Bank', '/cash-bank/reconciliations', text.completedByLabel],
    [
      'detail Rekonsiliasi Bank',
      `/cash-bank/reconciliations/${reconciliation.id}`,
      text.paymentColumn,
    ],
    ['Bukti Potong', '/sales/withholding-certificates', certificateText.receivedDateLabel],
    [
      'Bukti Potong belum diterima',
      '/sales/withholding-certificates#belum-diterima',
      certificateText.reportTotal,
    ],
    ['Bukti Potong Vendor', '/purchasing/withholding-certificates', vendorText.dateLabel],
  ] as const;

  // 1440px is the width the long heads were last folded under, and a number holds its Rekening
  // Kas/Bank's code, which runs to 12 letters (#707).
  test('nama Pelanggan di Bukti Potong utuh di 1440px di samping nomor Penerimaan panjang', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await openAt(page, '/sales/withholding-certificates', page.getByRole('row').nth(1), {
      ...instead,
      '/api/v1/withholding-certificates': {
        ...certificates,
        items: certificates.items.map((item) => ({
          ...item,
          customer_payment: { ...item.customer_payment, number: 'PP/MANDIRIGIRO1/2026/03/0001' },
        })),
      },
    });
    await page.evaluate(() => document.fonts.ready);

    // The name that is drawn; the whole beside it, with the code, is only read out and printed.
    const name = page.getByRole('row').nth(1).getByText(customer.name, { exact: true });
    expect(await name.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
    const room = await page
      .getByRole('columnheader', { name: certificateText.receivedDateLabel, exact: true })
      .evaluate((head) => {
        const text = document.createRange();
        text.selectNodeContents(head);
        return window.innerWidth - text.getBoundingClientRect().right;
      });
    expect(room).toBeGreaterThanOrEqual(8);
  });

  test('Bukti Potong terpilih tetap terbaca saat ditunjuk', async ({ page }) => {
    await openPage(page, '/sales/withholding-certificates', 1200);
    const row = page.getByRole('row').nth(1);
    await row.getByRole('checkbox').check();
    await row.hover();
    // The background of a row changes over a moment, and axe reads what is there now.
    await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished)));

    const results = await new AxeBuilder({ page }).withRules(['color-contrast']).analyze();
    expect(results.violations).toEqual([]);
  });

  for (const width of widths) {
    for (const [kind, path, lastColumn] of pages) {
      test(`${kind} lolos axe dan semua kolomnya terjangkau tanpa menggulir halaman pada ${String(width)}px`, async ({
        page,
      }) => {
        await openPage(page, path, width);
        await expect(page.getByRole('row').nth(1)).toBeVisible();

        expect((await new AxeBuilder({ page }).withTags(wcag).analyze()).violations).toEqual([]);
        // A table wider than its sheet scrolls in itself, never the page.
        const column = page.getByRole('columnheader', { name: lastColumn, exact: true }).first();
        await column.scrollIntoViewIfNeeded();
        // Not 1: the last pixel of a scrolled box is a fraction of one.
        await expect(column).toBeInViewport({ ratio: 0.99 });
        expect(await page.getByRole('main').evaluate((main) => main.scrollLeft)).toBe(0);
        expect(await pageOverflow(page)).toBeLessThanOrEqual(0);
      });
    }

    test(`judul Bukti Potong dan tombolnya utuh saat baris dipilih pada ${String(width)}px`, async ({
      page,
    }) => {
      await openPage(page, '/sales/withholding-certificates', width);
      await page.locator('thead').getByRole('checkbox').check();
      await expect(
        page.getByText(messages.documentList.chosen(2, certificateText.noun)),
      ).toBeVisible();
      await onScreen(page.getByRole('heading', { level: 1, name: certificateText.title }));
      await onScreen(page.getByText(certificateText.mixedState));

      // Each row alone offers what can be done to it: the first is not yet received, the second is.
      const rows = page.locator('tbody tr[data-row-key]');
      await rows.nth(1).getByRole('checkbox').uncheck();
      await onScreen(page.getByRole('button', { name: certificateText.receive, exact: true }));
      await rows.nth(0).getByRole('checkbox').uncheck();
      await rows.nth(1).getByRole('checkbox').check();
      await onScreen(
        page.getByRole('button', { name: certificateText.cancelReceipt, exact: true }),
      );
      expect(await pageOverflow(page)).toBeLessThanOrEqual(0);
    });

    test(`cetak Ctrl P rekonsiliasi memuat Selisih dan kedua saldo, tanpa tombolnya, pada ${String(width)}px`, async ({
      page,
    }) => {
      await openPage(page, `/cash-bank/reconciliations/${reconciliation.id}`, width);
      await page.emulateMedia({ media: 'print' });

      for (const name of [
        text.differenceLabel,
        text.statementBalanceLabel,
        text.bookBalanceLabel,
      ]) {
        await expect(page.getByRole('group', { name, exact: true })).toBeVisible();
      }
      await expect(page.getByRole('button', { name: text.complete, exact: true })).toBeHidden();
    });

    test(`tab dan cari rekonsiliasi sebaris, dan cetak Ctrl P menyebut saringannya pada ${String(width)}px`, async ({
      page,
    }) => {
      await openPage(page, `/cash-bank/reconciliations/${reconciliation.id}`, width);
      const tabs = page.getByRole('radiogroup', { name: text.viewsLabel });
      const search = page.getByRole('searchbox', { name: text.searchLabel });
      const row = await tabs.boundingBox();
      const box = await search.boundingBox();
      // Beside the tabs, not under them, which would take a line from the rows.
      expect(box?.y ?? 0).toBeLessThan((row?.y ?? 0) + (row?.height ?? 0));
      expect(await pageOverflow(page)).toBeLessThanOrEqual(0);

      await search.fill('JV/2026/03/0007');
      await expect(page.getByRole('row')).toHaveCount(2);
      await page.emulateMedia({ media: 'print' });
      await expect(
        page.getByText(messages.documentList.filterValue(text.searchLabel, 'JV/2026/03/0007')),
      ).toBeVisible();
      await expect(search).toBeHidden();
      await expect(tabs).toBeHidden();
    });

    test(`kotak kepala dan Shift klik rekonsiliasi mencocokkan banyak baris pada ${String(width)}px`, async ({
      page,
    }) => {
      await openPage(page, `/cash-bank/reconciliations/${reconciliation.id}`, width);
      const rows = page.locator('#baris tbody').getByRole('checkbox');
      const ticked = page.locator('#baris tbody').getByRole('checkbox', { checked: true });
      const all = await rows.count();
      const head = page.getByRole('checkbox', { name: text.tickShown(all) });

      await head.check();
      await expect(ticked).toHaveCount(all);
      await head.uncheck();
      await expect(ticked).toHaveCount(0);

      // Sixty lines scroll their box, which still is no stop of Tab before the rows.
      await page.getByRole('searchbox', { name: text.searchLabel }).focus();
      await page.keyboard.press('Tab');
      await expect(head).toBeFocused();
      await page.keyboard.press('Tab');
      await expect(rows.first()).toBeFocused();
      await page.keyboard.press('ArrowDown');
      await expect(rows.nth(1)).toBeFocused();

      await rows.nth(1).click();
      await rows.nth(4).click({ modifiers: ['Shift'] });
      await expect(ticked).toHaveCount(4);
      // A ticked row is told apart by its ground, also under the pointer.
      const cell = page.locator('#baris tbody tr').nth(2).locator('td').nth(2);
      const plain = page.locator('#baris tbody tr').nth(6).locator('td').nth(2);
      const groundOf = (at: Locator) => at.evaluate((td) => getComputedStyle(td).backgroundColor);
      await expect.poll(async () => (await groundOf(cell)) !== (await groundOf(plain))).toBe(true);
      const ground = await groundOf(cell);
      await cell.hover();
      await expect(cell).toHaveCSS('background-color', ground);
      // A Shift click on a box drags no words with it.
      expect(await page.evaluate(() => window.getSelection()?.toString() ?? '')).toBe('');

      await page.emulateMedia({ media: 'print' });
      await expect(head).toBeHidden();
      await expect(
        page.getByRole('columnheader', { name: text.tickedColumn, exact: false }),
      ).toBeVisible();
      await expect(
        page.getByText(messages.shortcuts.reconciliationRows.rangeHint, { exact: true }),
      ).toBeHidden();
    });

    test(`judul rekonsiliasi yang panjang tidak tertimpa isiannya pada ${String(width)}px`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 800 });
      const path = `/cash-bank/reconciliations/${reconciliation.id}`;
      const heading = page.getByRole('heading', { level: 1 });
      await openAt(page, path, heading, worstOf(reconciliationAnswers));

      // The head keeps its height however many lines the account's name takes.
      const print = page.getByRole('link', { name: messages.reports.print });
      await print.click({ trial: true });
      const balance = await page.getByLabel(text.statementBalanceLabel).first().boundingBox();
      const button = await print.boundingBox();
      expect(balance?.y ?? 0).toBeGreaterThanOrEqual((button?.y ?? 0) + (button?.height ?? 0));
    });

    test(`Selisih dan kedua saldo tetap terlihat saat baris terbawah dicentang pada ${String(width)}px`, async ({
      page,
    }) => {
      await openPage(page, `/cash-bank/reconciliations/${reconciliation.id}`, width);
      const last = page.getByRole('checkbox').last();
      await last.check();

      // Only the table scrolls to the last line: the page's head and bar have not moved.
      await expect(last).toBeInViewport();
      expect(await page.locator('#baris').evaluate((box) => box.scrollTop)).toBeGreaterThan(500);
      expect(await page.getByRole('main').evaluate((main) => main.scrollTop)).toBe(0);
      for (const name of [
        text.differenceLabel,
        text.statementBalanceLabel,
        text.bookBalanceLabel,
      ]) {
        await onScreen(page.getByRole('group', { name, exact: true }));
      }
      await onScreen(page.getByRole('heading', { name: text.summaryTitle }));
      const column = page.getByRole('columnheader', { name: text.numberColumn });
      await expect(column).toBeInViewport({ ratio: 1 });
      const head = await page.getByRole('heading', { level: 1 }).boundingBox();
      const below = await column.boundingBox();
      expect(below?.y ?? 0).toBeGreaterThanOrEqual((head?.y ?? 0) + (head?.height ?? 0));
    });
  }
});

/**
 * `answers` with every Draf of its lists marked as sent back (#532): "Dikembalikan" is the widest
 * word the status column says for one.
 */
const sentBack = (answers: Record<string, unknown>) =>
  Object.fromEntries(
    Object.entries(answers).map(([path, body]) => {
      const { items } = (body ?? {}) as { items?: { status?: string }[] };
      return [
        path,
        items === undefined
          ? body
          : {
              ...(body as object),
              items: items.map((row) =>
                row.status === 'DRAFT' ? { ...row, returned: true } : row,
              ),
            },
      ];
    }),
  );

// The list of a Source Document (4B, ADR 0024): as tall as the window from 1024px, where only its
// rows scroll. Faktur Penjualan stands for all of them, which one module draws.
test.describe('daftar dokumen', () => {
  const text = messages.documentList;
  const create = (page: Page) => page.getByRole('link', { name: messages.salesInvoices.create });
  const title = (page: Page) =>
    page.getByRole('heading', { level: 1, name: messages.salesInvoices.title });
  // A month and a filter are on, so a removable chip and Hapus semua are on screen.
  const filtered =
    '/sales/invoices?invoice_date_from=2026-04-01&invoice_date_to=2026-04-30&status=POSTED';
  const openList = async (
    page: Page,
    width: number,
    path = '/sales/invoices',
    height = 800,
    instead: Record<string, unknown> = {},
  ) => {
    await page.setViewportSize({ width, height });
    await openAt(page, path, page.getByText(longName).first(), instead);
  };
  // A posted document's number holds its Rekening Kas/Bank's code, which runs to 12 letters.
  const longNumber = 'PP/MANDIRIGIRO1/2026/12/0001';
  const numberedByAccount = [
    '/cash-bank/receipts',
    '/cash-bank/disbursements',
    '/cash-bank/transfers',
    '/sales/customer-payments',
    '/sales/customer-refunds',
    '/purchasing/payments',
  ];
  /** Every other row of a list of drafts as if posted under such a number. */
  const numberedLong = (answers: Record<string, unknown>) =>
    Object.fromEntries(
      Object.entries(answers).map(([path, body]) => {
        if (typeof body !== 'object' || body === null || !('items' in body)) {
          return [path, body];
        }
        const { items } = body;
        return [
          path,
          Array.isArray(items)
            ? {
                ...body,
                items: items.map((item: unknown, index) =>
                  typeof item === 'object' &&
                  item !== null &&
                  'draft_code' in item &&
                  !('number' in item) &&
                  index % 2 === 1
                    ? { ...item, number: longNumber }
                    : item,
                ),
              }
            : body,
        ];
      }),
    );
  /**
   * The list of `path` with its rows at their worst: names of 100 letters, amounts of 13 digits,
   * numbers of 28 characters.
   */
  const openWorst = async (page: Page, path: string, width: number, height: number) => {
    await page.setViewportSize({ width, height });
    const { worst = {} } = visits.find(({ route }) => route === path) ?? {};
    const rows = sentBack(worst);
    await openAt(
      page,
      path,
      page.locator('tbody a').first(),
      numberedByAccount.includes(path) ? numberedLong(rows) : rows,
    );
    await expect(page.locator(busy)).toHaveCount(0);
  };
  const box = async (part: Locator) => {
    const found = await part.boundingBox();
    if (found === null) {
      throw new Error('not on screen');
    }
    return found;
  };
  const head = (page: Page) => page.getByRole('columnheader').first();
  const pages = (page: Page) => page.locator('.ant-pagination');
  /** Tabs into the rows from the last column that sorts: the whole table is the next stop. */
  const intoTable = async (page: Page) => {
    await page.getByRole('columnheader', { name: messages.settlement.outstandingColumn }).focus();
    await page.keyboard.press('Tab');
  };
  /** The rows seen whole, between the column heads and the foot. */
  const seenRows = async (page: Page) => {
    const top = await box(head(page));
    const foot = await box(pages(page).locator('..'));
    const rows = await page
      .locator('tbody tr[data-row-key]')
      .evaluateAll((all) =>
        all.map((row) => row.getBoundingClientRect()).map((r) => [r.y, r.bottom]),
      );
    return rows.filter(([y = 0, end = 0]) => y >= top.y + top.height - 1 && end <= foot.y + 1)
      .length;
  };

  for (const width of widths) {
    test(`lolos axe WCAG A/AA pada ${String(width)}px, juga dengan panelnya terbuka`, async ({
      page,
    }) => {
      const violations = async () =>
        (await new AxeBuilder({ page }).withTags(wcag).analyze()).violations;
      await openList(page, width, filtered);
      await expect(page.getByRole('button', { name: text.clear })).toBeVisible();
      expect(await violations()).toEqual([]);

      for (const [button, panel] of [
        [text.filter, text.filterTitle],
        [text.view, text.view],
      ] as const) {
        await page.getByRole('button', { name: button, exact: true }).click();
        await expect(page.getByRole('dialog', { name: panel })).toBeVisible();
        await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished)));
        expect(await violations()).toEqual([]);
        await page.keyboard.press('Escape');
        await expect(page.getByRole('dialog', { name: panel })).toBeHidden();
      }
    });
  }

  // Pilih banyak (#536): the bar over the rows stands where the queues did.
  const selectionBar = (page: Page) => page.getByRole('region', { name: text.selectionActions });
  const selectPage = (page: Page) => page.getByRole('checkbox', { name: text.selectPage });

  for (const width of [1024, 1200, 1440]) {
    test(`bilah pilihan utuh, terbaca, dan tidak menggeser tabel pada ${String(width)}px`, async ({
      page,
    }) => {
      await openWorst(page, '/sales/invoices', width, 800);
      const before = await box(head(page));

      await selectPage(page).check();

      expect(await box(head(page))).toEqual(before);
      const bar = selectionBar(page);
      const actions = await bar.getByRole('button').or(bar.getByRole('link')).all();
      expect(actions.length).toBeGreaterThanOrEqual(2);
      for (const action of actions) {
        await onScreen(action);
      }
      expect(await pageOverflow(page)).toBeLessThanOrEqual(0);
      await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished)));
      expect((await new AxeBuilder({ page }).withTags(wcag).analyze()).violations).toEqual([]);
    });
  }

  test('Spasi memilih baris berfokus tanpa menggulir, dan panah tetap jalan sesudah klik', async ({
    page,
  }) => {
    await openWorst(page, '/sales/invoices', 1280, 600);
    const rows = page.locator('tbody tr[data-row-key]');
    await intoTable(page);
    await page.keyboard.press(' ');
    await expect(rows.first().getByRole('checkbox')).toBeChecked();
    expect(await page.locator(workScrollerSelector).evaluate((box) => box.scrollTop)).toBe(0);

    await rows.nth(2).getByRole('checkbox').click();
    await page.keyboard.press('ArrowDown');
    await expect(rows.nth(3).getByRole('link')).toBeFocused();
  });

  test('sebab gagal yang panjang tidak mendorong baris keluar layar', async ({ page }) => {
    await openWorst(page, '/sales/invoices', 1280, 600);
    await page.route('**/api/v1/sales-invoices/*', (route) =>
      route.fulfill({ json: { version: 1 } }),
    );
    await page.route('**/api/v1/sales-invoices/*/submit', (route) =>
      route.fulfill({
        status: 422,
        contentType: 'application/problem+json',
        body: JSON.stringify({
          status: 422,
          code: 'VALIDATION_FAILED',
          errors: [{ field: 'lines.0.cost_center_id', message: unbroken }],
        }),
      }),
    );
    await selectPage(page).check();
    await selectionBar(page)
      .getByRole('button', { name: /^Ajukan / })
      .click();

    const links = page.getByRole('link', { name: /^Lihat DRAFT/ });
    await expect(links.first()).toBeVisible();
    expect(await pageOverflow(page)).toBeLessThanOrEqual(0);
    await onScreen(pages(page));
    await onScreen(page.locator('tbody a').first());
  });

  for (const width of [1024, 1200, 1280, 1440]) {
    test(`halaman tidak bergulir ke samping, dan tombolnya utuh, pada ${String(width)}px`, async ({
      page,
    }) => {
      await openWorst(page, '/sales/invoices', width, 800);

      for (const part of [
        title(page),
        create(page),
        page.getByRole('button', { name: /^Tanggal faktur: / }),
        page.getByRole('button', { name: text.filter, exact: true }),
        page.getByRole('button', { name: text.view }),
      ]) {
        await onScreen(part);
      }
      expect(await pageOverflow(page)).toBeLessThanOrEqual(0);
      expect(
        await page.getByRole('main').evaluate((main) => main.scrollWidth - main.clientWidth),
      ).toBe(0);
    });
  }

  // Only a Faktur that needs an Approval has six queues (#678).
  test('enam antrean tetap satu baris dengan saringannya pada 1366 x 650', async ({ page }) => {
    await page.setViewportSize({ width: 1366, height: 650 });
    const { path, instead } = visits.find(({ state }) => state === 'antrean persetujuan') ?? {};
    await openAt(page, path ?? '', page.locator('tbody a').first(), instead);

    const queues = await box(page.getByRole('radiogroup'));
    const filter = await box(page.getByRole('button', { name: text.filter, exact: true }));

    expect(filter.y + filter.height).toBeLessThanOrEqual(queues.y + queues.height);
  });

  for (const [width, height, least] of [
    [1280, 600, 12],
    [1440, 900, 18],
  ] as const) {
    test(`paling sedikit ${String(least)} baris terlihat pada ${String(width)} x ${String(height)}`, async ({
      page,
    }) => {
      await openWorst(page, '/sales/invoices', width, height);
      expect(await seenRows(page)).toBeGreaterThanOrEqual(least);
    });
  }

  // However few the rows: a foot under three rows floated in the middle of the window (#635).
  for (const [width, height] of [
    [1280, 600],
    [1366, 650],
    [1920, 950],
  ] as const) {
    test(`kaki daftar tiga baris di ujung bawah jendela pada ${String(width)} x ${String(height)}`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height });
      const few = Object.fromEntries(
        Object.entries(responses).map(([path, body]) => [
          path,
          path === '/api/v1/me' ? body : fewOf(body),
        ]),
      );
      await openAt(page, '/sales/invoices', page.locator('tbody tr[data-row-key]').first(), few);

      const foot = await box(pages(page).locator('..'));
      expect(foot.y + foot.height).toBeCloseTo(height, 0);
      // The hints of its keys stand on the line of the pages, not above it.
      const middle = async (part: Locator) => {
        const { y, height: tall } = await box(part);
        return y + tall / 2;
      };
      const hint = page.locator('main kbd').filter({ hasText: 'Enter' });
      expect(Math.abs((await middle(hint)) - (await middle(pages(page))))).toBeLessThanOrEqual(1.5);
    });
  }

  // A range that is on makes its button wider, the more so where it crosses a year (#639).
  for (const [dates, path] of [
    ['tanpa rentang', '/sales/invoices'],
    ['dengan sebulan', '/sales/invoices?invoice_date_from=2026-04-01&invoice_date_to=2026-04-30'],
    ['lintas tahun', '/sales/invoices?invoice_date_from=2025-12-31&invoice_date_to=2026-09-30'],
  ] as const) {
    test(`antrean dan saringan Faktur Penjualan satu baris pada 1200px ${dates}`, async ({
      page,
    }) => {
      await openList(page, 1200, path);
      const [first, filters] = [
        await box(page.getByRole('radiogroup')),
        await box(page.getByRole('button', { name: text.view, exact: true })),
      ];
      expect(filters.y).toBeLessThan(first.y + first.height);
    });
  }

  // The wider rail took this column from the list at 1366px (#635).
  for (const path of ['/purchasing/bills', '/purchasing/deposits']) {
    test(`kolom No. tagihan Vendor tetap ada di ${path} pada 1366px`, async ({ page }) => {
      await openWorst(page, path, 1366, 800);
      await expect(page.getByRole('columnheader', { name: /No\. tagihan Vendor/ })).toBeVisible();
    });
  }

  // A list with no name column gave the checkboxes a share of the room left over.
  test('Kode Saldo Awal Utang sekolom dengan kata Total, seperti daftar lain', async ({ page }) => {
    await openWorst(page, '/purchasing/opening-payables', 1366, 650);
    const code = await box(
      page.getByRole('cell').filter({ hasText: 'DRAFT-0101' }).first().locator('a'),
    );
    const total = await box(pages(page).locator('..').getByText('Total', { exact: true }).first());
    expect(total.x).toBeCloseTo(code.x, 0);
  });

  test('tanda kalender di panel Saring berdiri di ujung isiannya, seperti tanda isian lain', async ({
    page,
  }) => {
    await openList(page, 1366);
    await page.getByRole('button', { name: text.filter, exact: true }).click();
    const panel = page.locator('.ant-popover');
    const end = async (part: Locator) => {
      const { x, width } = await box(part);
      return x + width;
    };
    // The panel zooms in, and nothing in it is where it will be until it has.
    await expect(panel).not.toHaveClass(/ant-zoom/);
    await expect(panel.locator('.ant-picker-suffix')).toBeVisible();
    expect(await end(panel.locator('.ant-picker-suffix'))).toBeCloseTo(
      await end(panel.locator('.ant-select-suffix').first()),
      0,
    );
  });

  test('hanya baris yang bergulir: kepala kolom dan kaki tetap', async ({ page }) => {
    await openWorst(page, '/sales/invoices', 1280, 600);
    const before = [await box(head(page)), await box(pages(page))];

    await page.locator('tbody').hover({ position: { x: 400, y: 100 } });
    await page.mouse.wheel(0, 20_000);
    await expect(page.locator('tbody tr[data-row-key]').last()).toBeInViewport({ ratio: 0.99 });

    expect([await box(head(page)), await box(pages(page))]).toEqual(before);
    await onScreen(pages(page));
    expect(await page.getByRole('main').evaluate((main) => main.scrollTop)).toBe(0);
  });

  test('baris berfokus tidak tertutup kepala atau kaki, dan tabel satu perhentian Tab', async ({
    page,
  }) => {
    await openWorst(page, '/sales/invoices', 1280, 600);
    const links = page.locator('tbody a');
    /** That the row in focus is seen whole, between the column heads and the foot. */
    const clear = async (link: Locator) => {
      await expect(link).toBeFocused();
      const top = await box(head(page));
      const foot = await box(pages(page).locator('..'));
      const row = await box(link.locator('xpath=ancestor::tr'));
      expect(row.y).toBeGreaterThanOrEqual(top.y + top.height - 1);
      expect(row.y + row.height).toBeLessThanOrEqual(foot.y + 1);
    };
    await intoTable(page);
    await clear(links.first());
    await page.keyboard.press('End');
    await clear(links.last());
    for (let row = 0; row < 25; row += 1) {
      await page.keyboard.press('ArrowUp');
    }
    await clear(links.nth((await links.count()) - 26));
    // A held arrow key passes a row every 30ms, faster than its cut names could be shown whole.
    for (let row = 0; row < 60; row += 1) {
      await page.keyboard.press(row < 30 ? 'ArrowUp' : 'ArrowDown');
    }
    await page.keyboard.press('Home');
    await clear(links.first());

    await page.keyboard.press('Tab');
    await expect(pages(page).locator(':focus')).toHaveCount(1);
  });

  // Restoring the scroll, and a new page starting at its top, both happen as the list arrives.
  for (const way of ['tombol Kembali peramban', 'tautan jejak']) {
    test(`kembali lewat ${way} menaruh fokus di baris yang dibuka, terlihat di tabel`, async ({
      page,
    }) => {
      const listed = '/api/v1/sales-invoices';
      const [row] = summaries;
      const items = Array.from({ length: 50 }, (_, index) => ({
        ...row,
        // The one opened, far down the list, is the Draf whose page is answered.
        ...(index === 40
          ? { id: draft.id, draft_code: draft.draft_code }
          : { id: invoiceForms.invoiceId(index), draft_code: `DRAFT-${String(5000 + index)}` }),
        status: 'DRAFT',
        number: undefined,
      }));
      await page.setViewportSize({ width: 1366, height: 650 });
      const path = '/sales/invoices?status=DRAFT&page=2';
      const link = page.getByRole('link', { name: draft.draft_code, exact: true });
      await openAt(page, path, link, { [listed]: { ...summed(items), total: 120 } });
      await link.scrollIntoViewIfNeeded();
      // The clock is held, and the router notes a scroll through a timer.
      await page.clock.runFor(1_000);
      await link.click();
      const title = messages
        .sourceDocument(messages.nav.salesInvoices)
        .detailTitle(draft.draft_code);
      await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible();

      if (way === 'tautan jejak') {
        await page
          .getByRole('navigation', { name: messages.nav.breadcrumb })
          .getByRole('link', { name: messages.nav.salesInvoices })
          .click();
      } else {
        await page.goBack();
      }
      await expect(page).toHaveURL(/page=2/);

      await expect(link).toBeFocused();
      await expect(link).toBeInViewport({ ratio: 1 });
      // Neither restoring the scroll nor the top of a new page moves it away afterwards.
      await page.clock.runFor(1_000);
      await expect(link).toBeInViewport({ ratio: 1 });
      await expect(link).toBeFocused();
    });
  }

  // A window of 1440 × 900 at a zoom of 200%.
  test('tombol halaman terjangkau mouse dan Tab pada zoom 200%', async ({ page }) => {
    const { worst } = visits.find(({ route }) => route === '/sales/invoices') ?? {};
    await page.setViewportSize({ width: 720, height: 450 });
    const listed = '/api/v1/sales-invoices';
    await openAt(page, '/sales/invoices', page.locator('tbody a').first(), {
      ...worst,
      [listed]: Object.assign({}, worst?.[listed], { total: 120 }),
    });
    const next = pages(page)
      .getByRole('button', { name: /right|next|berikut/i })
      .last();
    await onScreen(next);
    await next.click();
    await expect(page).toHaveURL(/page=2/);

    await intoTable(page);
    await page.keyboard.press('End');
    const last = page.locator('tbody a').last();
    await expect(last).toBeFocused();
    const foot = await box(pages(page).locator('..'));
    const focused = await box(last);
    expect(focused.y + focused.height).toBeLessThanOrEqual(foot.y);

    await page.keyboard.press('Tab');
    await onScreen(pages(page).locator(':focus'));
    expect(await pageOverflow(page)).toBeLessThanOrEqual(0);
  });

  // At twice the size of text a foot that stayed at the end of the window covered every row (#667).
  test('kaki daftar mengikuti barisnya di jendela 1366 x 650 pada zoom 200%', async ({ page }) => {
    await page.setViewportSize({ width: 683, height: 325 });
    const { worst } = visits.find(({ route }) => route === '/sales/invoices') ?? {};
    await openAt(page, '/sales/invoices', page.locator('tbody a').first(), worst);

    const last = await box(page.locator('tbody tr[data-row-key]').last());
    const foot = await box(pages(page).locator('..'));

    expect(foot.y).toBeGreaterThanOrEqual(last.y + last.height - 1);
  });

  test('nama 100 huruf tetap satu baris, dan utuh saat ditunjuk atau difokus', async ({ page }) => {
    await openWorst(page, '/sales/invoices', 1280, 600);
    const row = page.locator('tbody tr[data-row-key]').nth(1);
    expect((await box(row)).height).toBeLessThanOrEqual(31);
    const whole = page.getByRole('tooltip').filter({ hasText: unbroken }).last();

    // After the checkbox and the Kode: the party.
    await row.getByRole('cell').nth(2).hover();
    await expect(whole).toBeVisible();
    await onScreen(whole);
    await page.mouse.move(0, 0);
    await expect(whole).toBeHidden();

    await intoTable(page);
    await page.keyboard.press('ArrowDown');
    await expect(row.getByRole('link')).toBeFocused();
    await expect(whole).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(whole).toBeHidden();
  });

  // A Faktur's number is what the User knows it by: a Nota Kredit's row never cuts it (#741).
  test('nomor Faktur Penjualan di daftar Nota Kredit terbaca utuh pada 1280 dan 1024', async ({
    page,
  }) => {
    await openWorst(page, '/sales/credit-notes', 1280, 600);

    for (const width of [1280, 1024]) {
      await page.setViewportSize({ width, height: 650 });
      const cut = await page
        .locator('main tbody tr[data-row-key] td :is(a, span)')
        .evaluateAll((all) =>
          all
            .filter((each) => each.textContent.startsWith('INV/'))
            .filter((each) => each.scrollWidth > each.clientWidth)
            .map((each) => each.textContent),
        );
      expect(cut, `${String(width)}px`).toEqual([]);
    }
  });

  const lists = [
    ['/finance/manual-journals', 'DRAFT-0101'],
    ['/sales/invoices', 'DRAFT-0002'],
    ['/sales/deposits', 'DRAFT-0101'],
    ['/sales/opening-receivables', 'DRAFT-0101'],
    ['/sales/customer-payments', 'DRAFT-0101'],
    ['/sales/credit-notes', 'DRAFT-0101'],
    ['/sales/customer-refunds', 'DRAFT-0101'],
    ['/sales/invoice-handovers', 'TTF/2026/03/0001'],
    ['/purchasing/bills', 'DRAFT-0101'],
    ['/purchasing/deposits', 'DRAFT-0101'],
    ['/purchasing/payments', 'DRAFT-0101'],
    ['/purchasing/opening-payables', 'DRAFT-0101'],
    ['/cash-bank/receipts', 'DRAFT-0101'],
    ['/cash-bank/disbursements', 'DRAFT-0101'],
    ['/cash-bank/transfers', 'DRAFT-0101'],
  ] as const;

  for (const [path] of lists) {
    test(`baris 36px dan tidak ada nominal, kode, tanggal, atau kepala kolom yang terpotong di ${path}`, async ({
      page,
    }) => {
      await openWorst(page, path, 1440, 900);
      const row = page.locator('tbody tr[data-row-key]').first();
      expect(Math.abs((await box(row)).height - 36)).toBeLessThanOrEqual(1);

      for (const width of [1440, 1280, 1200, 1024]) {
        await page.setViewportSize({ width, height: 900 });
        // Only words of the User's own may end in an ellipsis (CutText).
        const cut = await page
          .locator('main table :is(th, td)')
          .evaluateAll((cells) =>
            cells
              .filter((cell) => cell.scrollWidth > cell.clientWidth)
              .map((cell) => cell.textContent),
          );
        expect(cut, `${String(width)}px`).toEqual([]);
        // The code of a row is what it is known by: its column is as wide as it needs, also in a
        // window too narrow for the list, where the table scrolls sideways instead (#765).
        const cutCodes = await page
          .locator('main table tbody a > span')
          .evaluateAll((codes) =>
            codes.filter((code) => code.scrollWidth > code.clientWidth).map((c) => c.textContent),
          );
        expect(cutCodes, `${String(width)}px`).toEqual([]);
        // A heading that sorts ends its words inside its cell, by a part of a pixel too, which the
        // cell's own width does not show.
        const headings = await page
          .locator('main table thead .ant-table-column-title')
          .evaluateAll((titles) =>
            titles
              .filter((title) => {
                const words = document.createRange();
                words.selectNodeContents(title);
                return (
                  words.getBoundingClientRect().width > title.getBoundingClientRect().width + 0.1
                );
              })
              .map((title) => title.textContent),
          );
        expect(headings, `${String(width)}px`).toEqual([]);
        // An amount half past the edge reads as another amount: from 1200px a column goes instead.
        // Below that the table may scroll in its sheet (ADR 0018), the page never.
        if (width >= 1200) {
          const aside = await page
            .locator(workScrollerSelector)
            .evaluate((rows) => rows.scrollWidth - rows.clientWidth);
          expect(aside, `${String(width)}px`).toBeLessThanOrEqual(0);
        }
        expect(await pageOverflow(page)).toBeLessThanOrEqual(0);
      }
    });
  }

  test('jarak baris Rapat bertahan sesudah dimuat ulang', async ({ page }) => {
    await openList(page, 1440, undefined, 900);
    const height = async () => (await box(page.locator('tbody tr[data-row-key]').first())).height;
    await page.getByRole('button', { name: text.view }).click();
    // Not check(), which asks at once: a panel that is opening shows the choice a moment late (#836).
    const compact = page.getByRole('radio', { name: text.rowHeights.compact });
    await compact.click();
    await expect(compact).toBeChecked();
    await expect.poll(height).toBeLessThanOrEqual(31);

    await page.reload();
    await expect(page.getByText(longName).first()).toBeVisible();
    await expect.poll(height).toBeLessThanOrEqual(31);
  });

  test('Kode tetap di tempatnya saat kolom lain digulir ke samping', async ({ page }) => {
    await openWorst(page, '/sales/invoices', 900, 700);
    const link = page.locator('tbody a').first();
    const before = await box(link);
    const last = page.getByRole('columnheader').last();
    await last.scrollIntoViewIfNeeded();

    await expect(last).toBeInViewport({ ratio: 0.99 });
    expect((await box(link)).x).toBe(before.x);
  });

  test('panel ditutup Esc dan mengembalikan fokus, dan pilihan di dalamnya muncul di atasnya', async ({
    page,
  }) => {
    await openList(page, 1200);
    const button = page.getByRole('button', { name: text.filter, exact: true });
    const panel = page.getByRole('dialog', { name: text.filterTitle });
    await button.focus();
    await page.keyboard.press('Enter');
    await expect(panel.getByRole('combobox').first()).toBeFocused();
    await onScreen(panel);

    await panel.getByRole('combobox', { name: messages.statusFilter.label }).click();
    const popup = page.locator('.ant-select-dropdown');
    for (const choice of [
      ...Object.values(messages.settlement.status),
      ...Object.values(messages.documentStatus),
    ]) {
      await expect(popup.getByTitle(choice, { exact: true })).toBeInViewport({ ratio: 1 });
    }
    // The choices close first, then the panel.
    await page.keyboard.press('Escape');
    await expect(popup).toBeHidden();
    await expect(panel).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(panel).toBeHidden();
    await expect(button).toBeFocused();

    // Going on past its button closes it too, so it does not stay over the rows.
    await page.keyboard.press('Enter');
    await expect(panel.getByRole('combobox').first()).toBeFocused();
    await page.keyboard.press('Shift+Tab');
    await expect(button).toBeFocused();
    await expect(panel).toBeVisible();
    await page.keyboard.press('Shift+Tab');
    await expect(panel).toBeHidden();
  });

  // In a real browser the popup closes itself before the click reaches the row.
  test('klik yang menutup panel, pilihan, atau kalender tidak membuka dokumen', async ({
    page,
  }) => {
    await openList(page, 1200);
    // Clear of the panel, which opens over the right of the rows.
    const cell = page
      .getByRole('cell', { name: 'DRAFT-0002' })
      .locator('..')
      .getByRole('cell')
      .nth(2);
    const filters = page.getByRole('button', { name: text.filter, exact: true });

    await filters.click();
    await page.getByRole('combobox', { name: messages.statusFilter.label }).click();
    await expect(page.locator('.ant-select-dropdown')).toBeVisible();
    await cell.click();
    await expect(page.locator('.ant-select-dropdown')).toBeHidden();
    await expect(page).toHaveURL(/\/sales\/invoices$/);

    await page.getByRole('button', { name: /^Tanggal faktur: / }).click();
    await page.getByLabel(messages.salesInvoices.invoiceDateFromLabel).click();
    await expect(page.locator('.ant-picker-dropdown')).toBeVisible();
    await cell.click();
    await expect(page.locator('.ant-picker-dropdown')).toBeHidden();
    await expect(page).toHaveURL(/\/sales\/invoices$/);
    await expect(page.getByRole('dialog')).toHaveCount(0);

    await cell.click();
    await expect(page).toHaveURL(/\/sales\/invoices\/.+/);
  });

  test('Ctrl P mencetak judul, filter aktif, dan semua baris tanpa rel, bilah, dan tombol', async ({
    page,
  }) => {
    await openWorst(page, '/sales/invoices', 1280, 600);
    await page.getByRole('radiogroup').getByText(text.submittedQueue).click();
    await expect(page).toHaveURL(/queue=SUBMITTED/);
    // The whole of a cut name stands over the rows while one is in focus.
    await intoTable(page);
    const whole = page.getByRole('tooltip').first();
    await expect(whole).toBeVisible();
    await page.emulateMedia({ media: 'print' });
    await expect(whole).toBeHidden();
    // A box that scrolls is one piece on paper: what passes its first sheet is lost.
    await expect(page.locator(workScrollerSelector)).toHaveCSS('overflow', 'visible');

    await expect(title(page)).toBeVisible();
    await expect(
      page.getByText(`${text.submittedQueue} · Tanggal faktur: ${text.allDates}`),
    ).toBeVisible();
    await expect(page.locator('tbody tr[data-row-key]').last()).toBeVisible();
    for (const hidden of [
      page.getByRole('navigation', { name: messages.nav.menu }),
      page.getByRole('button', { name: messages.search.button }),
      create(page),
      page.getByRole('radiogroup'),
      page.getByRole('button', { name: text.filter, exact: true }),
      pages(page),
    ]) {
      await expect(hidden).toBeHidden();
    }
    // Nothing is cut off by a box that scrolls on the screen.
    const clipped = await page
      .locator('tbody tr[data-row-key]')
      .last()
      .evaluate((row) => {
        let around = row.parentElement;
        while (around !== null) {
          if (
            getComputedStyle(around).overflowY !== 'visible' &&
            around !== document.documentElement
          ) {
            return around.className;
          }
          around = around.parentElement;
        }
        return '';
      });
    expect(clipped).toBe('');
  });

  test('tabel selebar halaman, dan kolom tepinya sejajar judul dan tombol Buat', async ({
    page,
  }) => {
    await openList(page, 1440);
    const [rail, margin] = [96, 16];
    await expect(page.locator('main > *')).toHaveCSS('background-color', 'rgb(255, 255, 255)');
    const { x, width } = await box(page.getByRole('table'));
    expect([x, x + width]).toEqual([rail, 1440]);
    expect((await box(title(page))).x).toBe(rail + margin);
    await expect(head(page)).toHaveCSS('padding-left', `${String(margin)}px`);
    await expect(page.getByRole('columnheader').last()).toHaveCSS(
      'padding-right',
      `${String(margin)}px`,
    );
  });

  /** The edge of the box that holds both ends of a range, found from its `from`. */
  const rangeEdge = (from: Locator, toLabel: string) =>
    from.evaluate((input, label) => {
      let held = input.parentElement;
      while (held !== null && held.querySelector(`[aria-label="${label}"]`) === null) {
        held = held.parentElement;
      }
      return held === null
        ? ''
        : `${getComputedStyle(held).borderWidth} ${getComputedStyle(held).borderColor}`;
    }, toLabel);

  // The message is longer than one end of a range is wide: it takes the width of the range.
  test('rentang tanggal satu isian bertepi satu, dan ketikan yang tidak terbaca dijelaskan', async ({
    page,
  }) => {
    await openList(page, 1440);
    const own = messages.salesInvoices;
    await page.getByRole('button', { name: /^Tanggal faktur: / }).click();
    const from = page.getByLabel(own.invoiceDateFromLabel);
    expect(await rangeEdge(from, own.invoiceDateToLabel)).toBe('1px rgb(133, 123, 149)');
    await onScreen(page.getByRole('dialog'));
    // WCAG 2.2, 2.5.8: a target is at least 24px high.
    const preset = page.getByRole('button', { name: messages.documentForm.thisMonth });
    // It grows into its place as the panel opens.
    await expect.poll(async () => (await box(preset)).height).toBeGreaterThanOrEqual(24);
    await preset.click();
    await expect(page).toHaveURL(/invoice_date_from=/);
    await page.getByRole('button', { name: text.allDates, exact: true }).click();
    await expect(page).not.toHaveURL(/invoice_date_from=/);

    await from.fill('abc');
    await from.press('Enter');
    const message = page.getByText(messages.date.unreadable);
    const rows = await message.evaluate(
      (el) => el.getBoundingClientRect().height / parseFloat(getComputedStyle(el).lineHeight),
    );
    expect(rows).toBeLessThan(2.5);
    expect(await rangeEdge(from, own.invoiceDateToLabel)).toBe('1px rgb(179, 38, 30)');
    await expect(from).toHaveAttribute('aria-invalid', 'true');
    await expect(from).toHaveAccessibleDescription(messages.date.unreadable);
  });

  test('status berupa ikon berwarna dan teks, dan dokumen Dibatalkan redup', async ({ page }) => {
    await openList(page, 1440);
    const muted = 'rgb(91, 82, 105)';
    const row = (name: string) =>
      page.getByRole('row').filter({ has: page.getByRole('link', { name }) });
    const posted = row('INV/2026/03/0003');
    const voided = row('INV/2026/03/0004');

    // A posted invoice shows its Pelunasan where Diposting stood (ADR 0019).
    const status = statusIn(posted, messages.settlement.status.PARTIAL);
    await expect(status).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
    await expect(status).toHaveCSS('border-top-width', '0px');
    await expect(status.locator('svg')).toBeVisible();
    const submitted = statusIn(row('DRAFT-0002'), messages.documentStatus.SUBMITTED);
    await expect(submitted).toHaveCSS('color', 'rgb(29, 24, 40)');
    await expect(submitted.locator('svg')).toHaveCSS('color', 'rgb(91, 52, 201)');

    await expect(posted.getByRole('link')).toHaveCSS('font-weight', '600');
    await expect(posted.getByText(',00', { exact: true }).first()).toHaveCSS('color', muted);
    await expect(voided.getByRole('cell').nth(1)).toHaveCSS('color', muted);
    await expect(voided.getByRole('deletion')).toHaveCSS('text-decoration-line', 'line-through');
    await expect(posted.getByRole('deletion')).toHaveCount(0);
  });

  // A list of documents that nobody owes still says Diposting, its icon in its own color.
  test('ikon status Diposting di daftar berwarna hijau', async ({ page }) => {
    const [journal] = manualJournals;
    const link = page.getByRole('link', { name: 'JU/2026/03/0001' });
    await openAt(page, '/finance/manual-journals', link, {
      '/api/v1/manual-journals': {
        items: [{ ...journal, status: 'POSTED', number: 'JU/2026/03/0001' }],
        total: 1,
      },
    });

    const status = statusIn(
      page.getByRole('row').filter({ has: link }),
      messages.documentStatus.POSTED,
    );
    await expect(status.locator('svg')).toHaveCSS('color', 'rgb(19, 113, 61)');
  });

  // The head of a detail draws each standing as a chip (4B, #521): neutral, only the icon in color.
  test('status di detail berbingkai netral', async ({ page }) => {
    await openAt(page, `/sales/invoices/${posted.id}`, page.getByRole('heading', { level: 1 }));
    // The status is the one "Diposting" that carries an icon.
    const status = statusIn(page.getByRole('main'), messages.documentStatus.POSTED);

    await expect(status).toHaveCSS('background-color', 'rgb(255, 255, 255)');
    await expect(status).toHaveCSS('border-style', 'solid');
  });

  test('tampil seperti gambar acuan', async ({ page }) => {
    // With its Menunggu persetujuan queue, the most a list offers.
    const list = summed(summaries);
    const queues = { ...list.summary.queues, awaiting_approval: 3 };
    await openList(page, 1200, filtered, 800, {
      '/api/v1/sales-invoices': { ...list, summary: { ...list.summary, queues } },
    });
    await expect(page).toHaveScreenshot('daftar.png', { animations: 'disabled' });
  });
});

// Cari, urut, antrean, dan total (#528), di daftar Faktur Penjualan.
test.describe('Cari, urut, dan total di daftar Faktur Penjualan', () => {
  const list = messages.documentList;
  const text = messages.salesInvoices;
  const { worst, instead } = visits.find(({ route }) => route === '/sales/invoices') ?? {};
  const search = (page: Page) =>
    page.getByRole('searchbox', { name: list.searchLabel(text.title) });
  const head = (page: Page, name: string) =>
    page.getByRole('columnheader', { name, exact: true }).first();

  async function openInvoices(page: Page, width: number, answers = instead) {
    await page.setViewportSize({ width, height: 800 });
    await openAt(page, '/sales/invoices', page.locator('tbody a').first(), answers);
  }

  test('"/" memindahkan fokus ke isian cari, dan Enter di kepala kolom mengurutkan', async ({
    page,
  }) => {
    await openInvoices(page, 1440);
    await page.keyboard.press('/');
    await expect(search(page)).toBeFocused();
    await expect(search(page)).toHaveValue('');

    await head(page, text.totalLabel).focus();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/sort=-total/);
    await expect(head(page, text.totalLabel)).toHaveAttribute('aria-sort', 'descending');
    await expect(head(page, text.totalLabel)).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(head(page, text.totalLabel)).toHaveAttribute('aria-sort', 'ascending');
  });

  test('daftar pendek tidak punya bilah gulir, juga tidak setinggi satu piksel', async ({
    page,
  }) => {
    await openInvoices(page, 1440);
    expect(
      await page.locator('#baris').evaluate((box) => box.scrollHeight - box.clientHeight),
    ).toBe(0);
  });

  // Board Daftar-1280: the Faktur Pajak stays, so the sort marks may not widen the date columns.
  test('kolom Faktur Pajak tetap ada pada 1280px', async ({ page }) => {
    await openInvoices(page, 1280);
    await expect(head(page, text.taxInvoiceColumn)).toBeVisible();
  });

  for (const width of [1024, 1200, 1440]) {
    test(`kepala kolom utuh dan total tepat di bawah kolomnya pada ${String(width)}px dengan angka 13 digit`, async ({
      page,
    }) => {
      await openInvoices(page, width, worst);

      for (const name of [text.dateColumn, text.dueDateLabel, text.totalLabel]) {
        const title = head(page, name).locator('.ant-table-column-title');
        if ((await title.count()) > 0) {
          expect(
            await title.evaluate((element) => element.scrollWidth - element.clientWidth),
            `kepala ${name} terpotong`,
          ).toBeLessThanOrEqual(0);
        }
      }
      // The sums end where their columns do, and keep their 13 digits.
      for (const [name, label] of [
        [text.totalLabel, text.totalLabel],
        [messages.settlement.outstandingColumn, messages.settlement.outstandingColumn],
      ] as const) {
        const column = head(page, name);
        const sum = page.getByText(`${list.totals} ${label} `, { exact: false }).first();
        await column.scrollIntoViewIfNeeded();
        const [above, below] = [await column.boundingBox(), await sum.boundingBox()];
        expect(below).not.toBeNull();
        // Below 1100px the table scrolls sideways under a foot that does not.
        if (width >= 1200) {
          expect(
            Math.abs((above?.x ?? 0) + (above?.width ?? 0) - (below?.x ?? 0) - (below?.width ?? 0)),
          ).toBeLessThanOrEqual(2);
        }
        expect(
          await sum.evaluate((element) => element.scrollWidth - element.clientWidth),
        ).toBeLessThanOrEqual(0);
        await expect(sum).toBeInViewport({ ratio: 0.99 });
      }
      expect(await pageOverflow(page)).toBeLessThanOrEqual(0);
    });
  }

  test('kata 100 huruf yang tidak cocok disebut utuh tanpa melebarkan halaman, dan bisa dihapus', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1024, height: 700 });
    const listed = '/api/v1/sales-invoices';
    const none = Object.assign({}, instead?.[listed] ?? responses[listed], {
      items: [],
      total: 0,
    });
    await openAt(
      page,
      `/sales/invoices?search=${unbroken}`,
      page.getByRole('button', { name: list.clearSearch }),
      { ...instead, [listed]: none },
    );

    expect((await new AxeBuilder({ page }).withTags(wcag).analyze()).violations).toEqual([]);
    expect(await pageOverflow(page)).toBeLessThanOrEqual(0);
    expect(
      await page.getByRole('main').evaluate((main) => main.scrollWidth - main.clientWidth),
    ).toBeLessThanOrEqual(0);
    await page.getByRole('button', { name: list.clearSearch }).click();
    await expect(search(page)).toBeFocused();
  });
});

// The lists with posted documents at their worst (#529, #530): a Sisa of 13 digits, days past due,
// and counts of millions, which a list of drafts does not show.
test.describe('Antrean dan total di daftar Pembelian, Penjualan, dan Kas dengan dokumen diposting terburuk', () => {
  const list = messages.documentList;
  const lists = [
    ['/purchasing/bills', '/api/v1/ap-bills', messages.apBills.totalLabel, true],
    ['/purchasing/deposits', '/api/v1/vendor-deposits', messages.vendorDeposits.totalLabel, true],
    [
      '/purchasing/payments',
      '/api/v1/vendor-payments',
      messages.vendorPayments.totalCashLabel,
      false,
    ],
    [
      '/purchasing/opening-payables',
      '/api/v1/opening-payables',
      messages.openingPayables.totalLabel,
      false,
    ],
    [
      '/sales/customer-payments',
      '/api/v1/customer-payments',
      messages.customerPayments.cashReceivedLabel,
      false,
    ],
    [
      '/sales/customer-refunds',
      '/api/v1/customer-refunds',
      messages.customerRefunds.amountLabel,
      false,
    ],
    ['/sales/credit-notes', '/api/v1/credit-notes', messages.creditNotes.totalLabel, false],
    [
      '/sales/opening-receivables',
      '/api/v1/opening-receivables',
      messages.openingReceivables.totalLabel,
      false,
    ],
    ['/cash-bank/receipts', '/api/v1/cash-receipts', messages.cashReceipts.netTotalLabel, false],
    [
      '/cash-bank/disbursements',
      '/api/v1/cash-disbursements',
      messages.cashDisbursements.netTotalLabel,
      false,
    ],
    ['/cash-bank/transfers', '/api/v1/cash-transfers', messages.cashTransfers.amountLabel, false],
    [
      '/sales/invoice-handovers',
      '/api/v1/invoice-handovers',
      messages.invoiceHandovers.totalLabel,
      false,
    ],
  ] as const;

  const worstPosted = (path: string, api: string, owed: boolean) => {
    const { worst } = visits.find(({ route }) => route === path) ?? {};
    const rows = worstOf(responses[api]) as { items: object[] };
    if (api === '/api/v1/invoice-handovers') {
      // Its own states and sums: what is not cancelled, and what waits to be received.
      return {
        ...worst,
        [api]: {
          items: rows.items,
          total: 9999999,
          summary: {
            queues: { all: 9999999, awaiting: 9999999 },
            counted: { count: 9999999, total: huge },
          },
        },
      };
    }
    return {
      ...worst,
      [api]: {
        items: rows.items.map((item) => ({
          ...item,
          status: 'POSTED',
          number: 'TV/2026/03/9999',
          ...(owed && {
            outstanding: huge,
            settlement_status: 'PARTIAL',
            awaiting_tax_invoice: true,
            days_overdue: 9999,
          }),
        })),
        total: 9999999,
        summary: {
          queues: {
            all: 9999999,
            open: 9999999,
            overdue: 9999999,
            submitted: 9999999,
            no_tax_invoice: 9999999,
          },
          posted: { count: 9999999, total: huge, outstanding: huge },
        },
      },
    };
  };

  // Saldo Awal Piutang is owed without a column of what is left, so its overdue queue has its own.
  for (const width of [1024, 1200]) {
    test(`umur terburuk di antrean Lewat jatuh tempo Saldo Awal Piutang pada ${String(width)}px`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 800 });
      const path = '/sales/opening-receivables';
      await openAt(
        page,
        `${path}?queue=OVERDUE`,
        page.locator('tbody a').first(),
        worstPosted(path, '/api/v1/opening-receivables', true),
      );

      const age = page.getByRole('cell', { name: messages.documentList.days(9999) }).first();
      await age.scrollIntoViewIfNeeded();
      expect(
        await age.evaluate((element) => element.scrollWidth - element.clientWidth),
      ).toBeLessThanOrEqual(0);
      expect(await pageOverflow(page)).toBeLessThanOrEqual(0);
    });
  }

  for (const [path, api, totalLabel, owed] of lists) {
    for (const width of [390, 1024, 1200, 1440]) {
      test(`kaki dan kepala utuh di ${path} pada ${String(width)}px`, async ({ page }) => {
        await page.setViewportSize({ width, height: 800 });
        const address = owed ? `${path}?queue=OVERDUE` : path;
        await openAt(page, address, page.locator('tbody a').first(), worstPosted(path, api, owed));

        expect(await pageOverflow(page)).toBeLessThanOrEqual(0);
        const names = [totalLabel, ...(owed ? [messages.settlement.outstandingColumn] : [])];
        for (const name of names) {
          const sum = page.getByText(`${list.totals} ${name} `, { exact: false }).first();
          await sum.scrollIntoViewIfNeeded();
          expect(
            await sum.evaluate((element) => element.scrollWidth - element.clientWidth),
          ).toBeLessThanOrEqual(0);
          await expect(sum).toBeInViewport({ ratio: 0.99 });
          // From 1200px each sum stands under its column.
          if (width >= 1200) {
            const column = await page
              .getByRole('columnheader', { name, exact: true })
              .first()
              .boundingBox();
            const below = await sum.boundingBox();
            expect(
              Math.abs(
                (column?.x ?? 0) + (column?.width ?? 0) - (below?.x ?? 0) - (below?.width ?? 0),
              ),
            ).toBeLessThanOrEqual(2);
          }
        }
      });
    }
  }
});

// Ordinary names and numbers: a list that ends one in an ellipsis looks broken on every row. The
// names here are as long as a bank's and a date as wide as a date gets.
test.describe('daftar master dengan data biasa', () => {
  const wideDate = '2026-08-20T15:58:00Z';
  const page1 = accounts('1284990000.5');
  const [first] = page1.items;
  const bank = {
    ...first,
    name: 'BANK INA PERDANA (1234)',
    bank_name: 'BANK INA PERDANA',
    account_number: '1234',
    account_holder: 'PT Jaya Sentosa Makmur',
    account: { ...first.account, code: '1101.09.001', name: 'BANK NISP (5678)' },
  };
  for (const [route, column, widths, answers] of [
    [
      '/settings/users',
      messages.users.updatedLabel,
      [1280, 1366],
      {
        '/api/v1/users': {
          ...userList,
          items: userList.items.map((each) => ({
            ...each,
            updated_at: wideDate,
            updated_by: { ...each.updated_by, name: 'admin@jsm.co.id' },
          })),
        },
      },
    ],
    [
      '/cash-bank/accounts',
      messages.cashAccounts.bankColumn,
      [1366, 1440],
      { '/api/v1/cash-accounts': { ...page1, items: [bank] } },
    ],
  ] as const) {
    for (const width of widths) {
      test(`${route} tidak memotong teks pada ${String(width)}px`, async ({ page }) => {
        const { path = '', instead } = visits.find((visit) => visit.route === route) ?? {};
        await page.setViewportSize({ width, height: 650 });
        await openAt(page, path, page.locator('tbody tr[data-row-key]').first(), {
          ...instead,
          ...answers,
        });

        await expect(page.getByRole('columnheader', { name: column })).toBeVisible();
        expect(await clippedText(page)).toEqual([]);
      });
    }
  }
});

// What a judge saw on an ordinary day, with names of three to five words and one row of each
// status (#711).
test.describe('daftar dengan nama tiga sampai lima kata', () => {
  const text = messages.documentList;
  const names = [
    'CV Seragam Jaya Abadi',
    'CV Bumi Lestari Sejahtera',
    'PT Karya Boga Nusantara',
    'PT Mitra Usaha Sejahtera',
    'PT Mega Mandiri Makmur',
  ];
  const states = [
    { status: 'DRAFT', provisional: true },
    { status: 'DRAFT', returned: true },
    { status: 'SUBMITTED' },
    { status: 'POSTED' },
    { status: 'VOIDED' },
  ];
  /** The list of `api`, one row of each status, its parties under `names`. */
  const rowsOf = (api: string) => {
    const body = responses[api] as { items: Record<string, unknown>[] };
    const items = states.map((state, index) => {
      const row: Record<string, unknown> = {
        ...body.items[index % body.items.length],
        id: `0190f1d2-0000-7000-8000-00000000e0${String(index + 1).padStart(2, '0')}`,
        returned: false,
        provisional: false,
        ...state,
      };
      for (const party of ['customer', 'vendor'] as const) {
        if (party in row) {
          row[party] = { ...(row[party] as object), name: names[index] };
        }
      }
      delete row.settlement_status;
      delete row.outstanding;
      delete row.approval_state;
      if (state.status === 'POSTED' || state.status === 'VOIDED') {
        row.number ??= `INV/2026/04/000${String(index + 1)}`;
      } else {
        delete row.number;
      }
      return state.status === 'POSTED'
        ? { ...row, settlement_status: 'PARTIAL', outstanding: '3320000' }
        : row;
    });
    return { ...summed(items), total: items.length };
  };
  const approver = {
    ...me,
    permissions: [...me.permissions, 'sales_invoice.approve', 'manual_journal.approve'],
  };
  const waiting = () => {
    const list = rowsOf('/api/v1/sales-invoices');
    return {
      ...list,
      summary: {
        ...list.summary,
        queues: { ...list.summary.queues, awaiting_approval: 11, submitted: 12 },
      },
    };
  };

  for (const width of [1280, 1366]) {
    test(`tidak ada yang bergeser saat daftar pimpinan selesai dimuat pada ${String(width)}px`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 650 });
      await open(page, '/sales/invoices', {
        '/api/v1/me': approver,
        '/api/v1/sales-invoices': waiting(),
      });
      let release: (() => void) | undefined;
      const held = new Promise<void>((resolve) => {
        release = resolve;
      });
      // The later route wins: the list waits until released, then is answered as the rest.
      await page.route(
        (url) => url.pathname === '/api/v1/sales-invoices',
        async (route) => {
          await held;
          await route.fallback();
        },
      );
      await page.reload();
      const dates = page.getByRole('button', { name: new RegExp(text.allDates) });
      // The tabs stay out of sight until their counts are in (#750): their room is what is kept.
      const tabs = page.getByRole('radiogroup', { name: text.queues, includeHidden: true });
      const parts = async () => {
        const room = await tabs.boundingBox();
        const head = await page.getByRole('columnheader').first().boundingBox();
        return {
          tabs: [room?.y, room?.height],
          head: head?.y,
          dates: await dates.boundingBox(),
        };
      };
      await expect(page.getByRole('columnheader').first()).toBeVisible();
      await page.evaluate(() => document.fonts.ready);
      await expect(tabs).toBeHidden();
      const before = await parts();

      release?.();
      await expect(page.getByText(names[0] ?? '')).toBeVisible();

      await expect(tabs).toBeVisible();
      expect(await parts()).toEqual(before);
    });
  }

  const [handed] = handoverFixtures.items;
  const handovers = {
    ...handoverFixtures,
    items: ['AWAITING', 'RECEIVED', 'CANCELLED'].map((status, index) => ({
      ...handed,
      id: `0190f1d2-0000-7000-8000-00000000e1${String(index + 1).padStart(2, '0')}`,
      number: `TTF/2027/01/000${String(index + 1)}`,
      customer: { ...customer, name: names[index] },
      status,
      ...(status !== 'RECEIVED' && { received_date: undefined, recipient_name: undefined }),
    })),
    total: 3,
  };
  const viewer = visits.find(({ route }) => route === '/sales/invoice-handovers')?.instead ?? {};

  for (const width of [1366, 1920]) {
    for (const [path, answers] of [
      ['/sales/invoice-handovers', { ...viewer, '/api/v1/invoice-handovers': handovers }],
      ['/finance/manual-journals', {}],
    ] as const) {
      test(`nomor dan status ${path} utuh pada ${String(width)}px`, async ({ page }) => {
        await page.setViewportSize({ width, height: 650 });
        const journals = path === '/finance/manual-journals';
        await openAt(page, path, page.locator('tbody tr[data-row-key]').first(), {
          ...answers,
          ...(journals && { '/api/v1/manual-journals': rowsOf('/api/v1/manual-journals') }),
        });

        // A description may be cut; what says which row it is and where it stands may not.
        const cut = (await clippedText(page)).filter((words) =>
          /^(TTF|JU|DRAFT)\b|^Menunggu|^Belum|^Dikembalikan/.test(words),
        );
        expect(cut).toEqual([]);
        const state = journals
          ? messages.documentForm.incompleteLabel
          : messages.invoiceHandovers.status.AWAITING;
        await expect(page.locator('tbody').getByText(state)).toBeVisible();
      });
    }
  }

  for (const [path, api] of [
    // Uang Muka has the same columns as Faktur Penjualan, under a longer date heading.
    ['/sales/deposits', '/api/v1/customer-deposits'],
    ['/sales/invoices', '/api/v1/sales-invoices'],
    ['/purchasing/bills', '/api/v1/ap-bills'],
    ['/sales/customer-payments', '/api/v1/customer-payments'],
  ] as const) {
    test(`nama sampai 25 huruf utuh di ${path} pada 1366px`, async ({ page }) => {
      await page.setViewportSize({ width: 1366, height: 650 });
      await openAt(page, path, page.locator('tbody tr[data-row-key]').first(), {
        [api]: rowsOf(api),
      });
      await expect(page.getByText(names[0] ?? '')).toBeVisible();

      const cut = (await clippedText(page)).filter((words) => names.includes(words));
      expect(cut).toEqual([]);
    });
  }

  test('panah bawah pada daftar yang baru dibuka memilih baris pertama', async ({ page }) => {
    await page.setViewportSize({ width: 1366, height: 650 });
    await openAt(page, '/sales/invoices', page.locator('tbody tr[data-row-key]').first(), {
      '/api/v1/sales-invoices': rowsOf('/api/v1/sales-invoices'),
    });
    const first = page.locator('tbody tr[data-row-key] a').first();

    await page.keyboard.press('ArrowDown');
    await expect(first).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(page.locator('tbody tr[data-row-key] a').nth(1)).toBeFocused();
    // On a queue the key goes to the rows too, and the queue stays the one chosen (#778).
    const tab = page.getByRole('radio', { name: new RegExp(text.allQueue) });
    await tab.focus();
    await page.keyboard.press('ArrowDown');
    await expect(page.locator('tbody tr[data-row-key] a[tabindex="0"]')).toBeFocused();
    await expect(tab).toBeChecked();
  });

  test('panah bawah di panel menu dan di Bantuan tetap milik panel itu', async ({ page }) => {
    await page.setViewportSize({ width: 1366, height: 650 });
    await openAt(page, '/sales/invoices', page.locator('tbody tr[data-row-key]').first(), {
      '/api/v1/sales-invoices': rowsOf('/api/v1/sales-invoices'),
    });
    const first = page.locator('tbody tr[data-row-key] a').first();

    const module = page.getByRole('button', { name: messages.nav.purchasing, exact: true });
    await module.click();
    await module.press('ArrowDown');
    await expect(first).not.toBeFocused();
    await expect(module).toHaveAttribute('aria-expanded', 'true');
    await page.keyboard.press('Escape');

    await page.getByRole('button', { name: messages.help.title }).click();
    const help = page.getByRole('complementary', { name: messages.help.title });
    await help.focus();
    await page.keyboard.press('ArrowDown');
    await expect(first).not.toBeFocused();
  });

  test('daftar yang dibuka dari menu juga memilih baris pertama dengan panah bawah', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1366, height: 650 });
    await openAt(page, '/sales/invoices', page.locator('tbody tr[data-row-key]').first(), {
      '/api/v1/sales-invoices': rowsOf('/api/v1/sales-invoices'),
      '/api/v1/ap-bills': rowsOf('/api/v1/ap-bills'),
    });

    await page.getByRole('button', { name: messages.nav.purchasing, exact: true }).click();
    await page.getByRole('link', { name: messages.nav.apBills, exact: true }).click();
    await expect(page.getByRole('heading', { name: messages.apBills.title })).toBeVisible();
    await expect(page.locator('tbody tr[data-row-key]').first()).toBeVisible();
    await page.clock.runFor(1_000);

    await page.keyboard.press('ArrowDown');
    await expect(page.locator('tbody tr[data-row-key] a').first()).toBeFocused();
  });
});

/** Between the margins of an A4 sheet, as Ctrl P sets them. */
const sheetMargin = { top: '10mm', bottom: '10mm', left: '10mm', right: '10mm' };

// A number broken over two lines on paper is read as two of them (#712).
test('nomor dokumen dan kode Draf tercetak satu baris dari daftar', async ({ page }) => {
  const long = { ...customer, name: 'PT Contoh Jaringan Mandiri Sejahtera Abadi Nusantara' };
  const numbers = ['INV/2027/01/0018', 'DRAFT-0031', 'INV/MANDIRIGIRO1/2027/01/0019'];
  const items = numbers.map((number, index) => ({
    id: `0190f1d2-0000-7000-8000-000000f0000${String(index)}`,
    ...(number.startsWith('DRAFT') ? { draft_code: number } : { number }),
    status: number.startsWith('DRAFT') ? 'DRAFT' : 'POSTED',
    customer: long,
    billed_customer: long,
    invoice_date: '2027-01-01',
    due_date: '2027-01-31',
    currency: idr,
    total: '9999999999999.99',
    outstanding: '9999999999999.99',
    settlement_status: number.startsWith('DRAFT') ? undefined : 'UNPAID',
    awaiting_tax_invoice: false,
  }));
  await openAt(page, '/sales/invoices', page.getByRole('row').nth(1), {
    '/api/v1/sales-invoices': summed(items),
  });

  const paper = (await sheetsOf(await page.pdf({ format: 'A4', margin: sheetMargin }))).join('\n');

  for (const number of numbers) {
    expect(paper).toContain(number);
  }
});

// The number of another document in a column of its own is as whole as the row's own (#712).
test('nomor faktur di daftar Nota Kredit tercetak satu baris', async ({ page }) => {
  const number = 'INV/MANDIRIGIRO1/2027/01/0010';
  const long = { ...customer, name: 'PT Contoh Jaringan Mandiri Sejahtera Abadi Nusantara' };
  await openAt(page, '/sales/credit-notes', page.getByRole('row').nth(1), {
    '/api/v1/credit-notes': summed([
      {
        id: '0190f1d2-0000-7000-8000-000000f10001',
        number: 'NK/2027/01/0001',
        status: 'POSTED',
        customer: long,
        document_date: '2027-01-01',
        sales_invoice: { id: '0190f1d2-0000-7000-8000-000000f10002', number },
        currency: idr,
        total: '9999999999999.99',
      },
    ]),
  });

  const paper = (await sheetsOf(await page.pdf({ format: 'A4', margin: sheetMargin }))).join('\n');

  expect(paper).toContain(number);
});

// At 1024px a long title and its buttons take two lines: the buttons keep the edge they stand at
// beside the title (#741).
test('tombol kepala daftar yang turun baris tetap di tepi kanan pada 1024', async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 650 });
  const admin = {
    ...me,
    permissions: [...me.permissions, 'vendor_payment.create' as const],
  };
  await open(page, '/purchasing/payments', { '/api/v1/me': admin });
  const create = page.getByRole('link', { name: messages.vendorPayments.create });
  const title = page.getByRole('heading', { name: messages.vendorPayments.title });
  await expect(create).toBeVisible();
  await expect(page.locator(busy)).toHaveCount(0);
  await page.evaluate(() => document.fonts.ready);

  const [button, heading] = [await create.boundingBox(), await title.boundingBox()];
  expect(button?.y).toBeGreaterThan((heading?.y ?? 0) + (heading?.height ?? 0) - 1);
  const edge = await page.getByRole('main').evaluate((main) => main.getBoundingClientRect().right);
  expect(edge - ((button?.x ?? 0) + (button?.width ?? 0))).toBeLessThanOrEqual(32);
});

// A narrow window with names and codes as long as the company's own: a party of 25 letters, a
// number with a Rekening Kas/Bank of 12 (#765).
test.describe('daftar di jendela sempit dengan data sepanjang data perusahaan', () => {
  // What stays whole below 1366px: 25 letters of a Pelanggan and 21 of a Vendor. From 1366px up
  // the lists hold longer ones (#778).
  const parties = ['PT Sinar Jaya Makmur Raya', 'PT Mitra Teknik Utama'];
  const shorter = {
    customer: parties[0] ?? '',
    vendor: parties[1] ?? '',
    billNumber: 'INV/MT/2026/0012',
    bank: 'Bank Mandiri Giro',
    paymentTerm: 'Net 30',
  };
  /** With the names of `shorter`; `undefined` for those as long as the company's own. */
  const openList = async (
    page: Page,
    route: string,
    width: number,
    lengths: Lengths | undefined = shorter,
  ) => {
    const { path = route, instead } =
      visits.find((visit) => visit.route === route && visit.state === undefined) ?? {};
    const answers = Object.fromEntries(
      Object.entries({ ...responses, ...instead }).map(([api, body]) => [
        api,
        asUsed(api, body, lengths),
      ]),
    );
    await page.setViewportSize({ width, height: 650 });
    await openAt(page, path, page.locator('tbody tr[data-row-key]').first(), answers);
    await expect(page.locator(busy)).toHaveCount(0);
  };
  /** The words of the rows, among `words`, that are not read whole. */
  const cutAmong = (page: Page, words: (text: string) => boolean) =>
    page
      .locator('main tbody tr[data-row-key] td *')
      .evaluateAll((all) =>
        all
          .filter((each) => {
            if (!each.checkVisibility() || getComputedStyle(each).overflowX === 'visible') {
              return false;
            }
            // By a part of a pixel too, which already draws the ellipsis.
            const text = document.createRange();
            text.selectNodeContents(each);
            return text.getBoundingClientRect().width > each.getBoundingClientRect().width + 0.1;
          })
          .map((each) => each.textContent),
      )
      .then((cut) => [...new Set(cut.filter(words))]);

  // WCAG 1.4.12: a reader may widen the spacing of letters and words. The table then scrolls
  // sideways, but which row it is and where it stands are still read whole (#780).
  for (const route of [
    '/sales/invoices',
    '/sales/invoice-handovers',
    '/finance/manual-journals',
    '/sales/withholding-certificates',
    '/purchasing/withholding-certificates',
  ]) {
    test(`Kode dan status ${route} utuh saat jarak huruf dilebarkan`, async ({ page }) => {
      await openList(page, route, 1366);
      await page.addStyleTag({
        content:
          '* { line-height: 1.5 !important; letter-spacing: 0.12em !important; word-spacing: 0.16em !important }',
      });
      const states: readonly string[] = [
        ...Object.values(messages.documentStatus),
        ...Object.values(messages.settlement.status),
        ...Object.values(messages.invoiceHandovers.status),
        ...Object.values(messages.withholdingCertificates.statuses),
        messages.vendorWithholdings.pending,
        messages.documentForm.incompleteLabel,
      ];
      await expect
        .poll(() =>
          cutAmong(page, (text) => states.includes(text) || /^(DRAFT-|[A-Z]+\/)/.test(text)),
        )
        .toEqual([]);
      expect(await pageOverflow(page)).toBeLessThanOrEqual(0);
    });
  }

  // Faktur Penjualan is not among them at 1280px: its Faktur Pajak stays there (board Daftar-1280).
  for (const [route, narrow] of [
    ['/sales/invoices', [1200, 1024]],
    ['/sales/deposits', [1280, 1200, 1024]],
    ['/sales/customer-payments', [1280, 1200, 1024]],
    ['/sales/credit-notes', [1280, 1200, 1024]],
    ['/sales/customer-refunds', [1280, 1200, 1024]],
    ['/sales/invoice-handovers', [1280, 1200, 1024]],
    ['/purchasing/bills', [1280, 1200, 1024]],
    ['/purchasing/deposits', [1280, 1200, 1024]],
    ['/purchasing/payments', [1280, 1200, 1024]],
    ['/cash-bank/receipts', [1280, 1200, 1024]],
    ['/cash-bank/disbursements', [1280, 1200, 1024]],
    ['/cash-bank/transfers', [1280, 1200, 1024]],
  ] as const) {
    test(`nama pihak dan Kode utuh di ${route}`, async ({ page }) => {
      await openList(page, route, narrow[0]);
      for (const width of narrow) {
        await page.setViewportSize({ width, height: 650 });
        await expect.poll(() => cutAmong(page, (text) => parties.includes(text))).toEqual([]);
        // A number or a Draf's code.
        await expect
          .poll(() => cutAmong(page, (text) => /^(DRAFT-|[A-Z]+\/)/.test(text)))
          .toEqual([]);
        expect(await pageOverflow(page)).toBeLessThanOrEqual(0);
      }
    });
  }

  // The longest a column may hold left it out where the words of the page leave it room (#805).
  for (const [route, width, column, lengths] of [
    ['/sales/deposits', 1366, messages.customerDeposits.taxInvoiceColumn, undefined],
    ['/sales/customer-payments', 1280, messages.customerPayments.cashAccountLabel, shorter],
    ['/purchasing/bills', 1280, messages.apBills.billNumberLabel, shorter],
  ] as const) {
    test(`kolom yang muat tetap tampil di ${route} pada ${String(width)}px`, async ({ page }) => {
      await openList(page, route, width, lengths);

      await expect(page.getByRole('columnheader', { name: column })).toBeVisible();
      await expect.poll(() => cutAmong(page, () => true)).toEqual([]);
      await expect
        .poll(() =>
          page
            .locator(workScrollerSelector)
            .evaluate((scroller) => scroller.scrollWidth - scroller.clientWidth),
        )
        .toBeLessThanOrEqual(0);
    });
  }

  // What the width of the window leaves out is on paper all the same (#814).
  for (const route of [
    '/sales/invoices',
    '/sales/deposits',
    '/sales/customer-payments',
    '/sales/customer-refunds',
    '/purchasing/bills',
    '/purchasing/deposits',
    '/purchasing/payments',
    '/sales/customers',
    '/purchasing/vendors',
    '/cash-bank/accounts',
    '/settings/users',
  ]) {
    test(`Ctrl P dari jendela sempit mencetak semua kolom dan baris ${route}`, async ({ page }) => {
      await openList(page, route, 1920);
      // Not the checkbox over the rows, nor the buttons of one, which paper has no use for.
      const titles = async () =>
        (await page.locator('main thead th:not(.row-actions)').allInnerTexts()).filter(
          (title) => title.trim() !== '',
        );
      const all = await titles();
      // Every word of the rows, such as a Kode, an email and an amount, which paper holds in one
      // piece: one broken to give the names room is read as two.
      const words = (
        await page.locator('main tbody tr[data-row-key] td:not(.row-actions)').allInnerTexts()
      )
        .flatMap((cell) => cell.split(/\s+/))
        .filter((word) => word !== '');
      await page.setViewportSize({ width: 1024, height: 650 });
      await expect.poll(async () => (await titles()).length).toBeLessThan(all.length);
      const pdf = await page.pdf({ format: 'A4', margin: sheetMargin });
      const paper = (await sheetsOf(pdf)).join('\n');
      // A heading may stand on two lines.
      const unspaced = paper.replace(/\s/g, '');
      expect(all.filter((title) => !unspaced.includes(title.replace(/\s/g, '')))).toEqual([]);
      expect(words.filter((word) => !paper.includes(word))).toEqual([]);
      // Nothing passes the edge of the sheet: A4 lying down, with 10mm of margin.
      const runs = await runsOf(pdf);
      expect(Math.max(...runs.map(({ right }) => right))).toBeLessThanOrEqual(841.89 - 28.35);
      // Back on screen, the window has its say again.
      await expect.poll(async () => (await titles()).length).toBeLessThan(all.length);
    });
  }

  // What the User hid stays hidden: paper brings back only what the window left out (#814).
  test('Ctrl P tidak mencetak kolom yang disembunyikan pengguna', async ({ page }) => {
    const column = messages.apBills.billNumberLabel;
    await openList(page, '/purchasing/bills', 1280);
    await page.getByRole('button', { name: messages.documentList.view }).click();
    // Not uncheck(), which asks at once: a panel that is opening shows the choice a moment late (#836).
    const shown = page.getByRole('checkbox', { name: column });
    await shown.click();
    await expect(shown).not.toBeChecked();
    await page.keyboard.press('Escape');

    const pdf = await page.pdf({ format: 'A4', margin: sheetMargin });

    const paper = (await sheetsOf(pdf)).join('').replaceAll(/\s/g, '');
    expect(paper).not.toContain(column.replaceAll(/\s/g, ''));
    // The one the window left out is there.
    expect(paper).toContain(messages.apBills.taxInvoiceColumn.replaceAll(/\s/g, ''));
  });

  // Columns that come back make rows grow, which once cost a report its last ones (#645).
  test('Ctrl P daftar panjang dari jendela sempit memuat baris terakhirnya', async ({ page }) => {
    const list = asUsed('/api/v1/ap-bills', responses['/api/v1/ap-bills']) as {
      items: Record<string, unknown>[];
    };
    const [bill] = list.items;
    const numbers = Array.from({ length: 100 }, (_, at) => `TV/2027/01/${String(1000 + at)}`);
    await page.setViewportSize({ width: 1024, height: 650 });
    await openAt(page, '/purchasing/bills', page.locator('tbody tr[data-row-key]').first(), {
      '/api/v1/ap-bills': {
        ...list,
        total: numbers.length,
        items: numbers.map((number, at) => ({
          ...bill,
          id: `0190f1d2-0000-7000-8000-000000f2${String(1000 + at)}`,
          status: 'POSTED',
          number,
          draft_code: undefined,
        })),
      },
    });

    const pdf = await page.pdf({ format: 'A4', margin: sheetMargin });

    const sheets = await sheetsOf(pdf);
    expect(sheets.length).toBeGreaterThan(1);
    const paper = sheets.join('\n');
    expect(numbers.filter((number) => !paper.includes(number))).toEqual([]);
  });

  // The names take what is left of a sheet, but not so much that a text beside them stands one
  // word to a line (#814).
  for (const [route, words] of [
    ['/sales/customer-payments', 'Bank Mandiri'],
    ['/sales/customers', 'Net 45 sejak'],
  ] as const) {
    test(`teks di samping nama tidak satu kata per baris di kertas ${route}`, async ({ page }) => {
      await openList(page, route, 1366, {
        ...shorter,
        bank: 'Bank Mandiri Giro Penggajian Kantor',
        paymentTerm: 'Net 45 sejak tanda terima faktur',
      });

      const pdf = await page.pdf({ format: 'A4', margin: sheetMargin });

      expect((await sheetsOf(pdf)).join('\n')).toContain(words);
    });
  }

  // A wide Kode sends the sums to a second line of the foot (#765).
  for (const route of ['/sales/customer-payments', '/sales/deposits']) {
    test(`jumlah di kaki ${route} tidak menempel tepi jendela pada 1024px`, async ({ page }) => {
      await openList(page, route, 1024);
      const foot = page.locator('.ant-pagination').locator('..');
      const bottoms = await foot
        .locator(':scope > div:last-child span')
        .evaluateAll((all) =>
          all
            .filter((each) => each.checkVisibility())
            .map((each) => window.innerHeight - each.getBoundingClientRect().bottom),
        );

      expect(Math.min(...bottoms)).toBeGreaterThanOrEqual(4);
    });
  }

  // The hints take what the sums leave of the foot (#778).
  for (const route of ['/purchasing/bills', '/sales/invoices', '/sales/customer-payments']) {
    test(`petunjuk tombol di kaki ${route} utuh atau tidak tampil pada 1024px`, async ({
      page,
    }) => {
      await openList(page, route, 1024);
      // A hint is seen when any part of it shows inside the box that holds the hints, and then
      // every part of it has to be inside.
      const cut = await page
        .locator('.ant-pagination')
        .locator('..')
        .evaluate((foot) => {
          const held = foot.querySelector('kbd')?.closest('span:not(.ant-typography)');
          const box = held?.parentElement?.parentElement?.getBoundingClientRect();
          if (held?.parentElement === null || held === undefined || held === null) return ['?'];
          if (box === undefined) return ['?'];
          return [...held.parentElement.children].flatMap((hint) => {
            const parts = [...hint.children].map((part) => part.getBoundingClientRect());
            const shows = (part: DOMRect) =>
              part.right > box.left + 0.5 &&
              part.left < box.right - 0.5 &&
              part.bottom > box.top + 0.5 &&
              part.top < box.bottom - 0.5;
            const inside = (part: DOMRect) =>
              shows(part) && part.left >= box.left - 0.5 && part.right <= box.right + 0.5;
            return parts.some(shows) && !parts.every(inside) ? [hint.textContent] : [];
          });
        });

      expect(cut).toEqual([]);
    });
  }

  for (const [route, column, due] of [
    ['/sales/invoices', messages.salesInvoices.dateColumn, messages.salesInvoices.dueDateLabel],
    [
      '/sales/deposits',
      messages.customerDeposits.invoiceDateLabel,
      messages.customerDeposits.dueDateLabel,
    ],
    ['/purchasing/bills', messages.apBills.postingDateLabel, messages.apBills.dueDateLabel],
    [
      '/purchasing/deposits',
      messages.vendorDeposits.postingDateLabel,
      messages.vendorDeposits.dueDateLabel,
    ],
  ] as const) {
    test(`kolom tanggal yang dipakai mengurutkan tetap ada di ${route}`, async ({ page }) => {
      await openList(page, route, 1200);
      for (const width of [1200, 1024]) {
        await page.setViewportSize({ width, height: 650 });
        await expect(
          page.getByRole('columnheader', { name: new RegExp(`^${column}`) }),
        ).toHaveAttribute('aria-sort', 'descending');
      }
      // At 1024px the table scrolls anyway, so the other date stays as well.
      await expect(page.getByRole('columnheader', { name: new RegExp(`^${due}`) })).toBeVisible();
    });
  }
});

// On paper the names take what the other columns leave of the sheet (#778).
test('Ctrl P daftar: nama paling banyak dua baris, dan tabel selebar kertas', async ({ page }) => {
  const name = 'PT Sinar Jaya Makmur Raya Abadi Sentosa';
  const list = responses['/api/v1/sales-invoices'] as { items: Record<string, unknown>[] };
  await page.setViewportSize({ width: 1366, height: 650 });
  await openAt(page, '/sales/invoices', page.locator('tbody tr[data-row-key]').first(), {
    '/api/v1/sales-invoices': {
      ...list,
      items: list.items.map((item) => ({ ...item, customer: { ...customer, name } })),
    },
  });
  await page.evaluate(() => document.fonts.ready);

  const pdf = await page.pdf({ format: 'A4', margin: sheetMargin });
  const runs = await runsOf(pdf);

  // The lines of one name: those of the column it starts, between one row's Kode and the next.
  const starts = runs.filter(({ text }) => text.startsWith('PT Sinar'));
  expect(starts.length).toBe(list.items.length);
  const column = starts[0]?.left ?? 0;
  const lines = runs.filter(({ left }) => Math.abs(left - column) < 1);
  expect(lines.filter(({ text }) => !text.startsWith('Pelanggan')).length).toBeLessThanOrEqual(
    2 * starts.length,
  );
  // A4 lying down, 10mm of margin, and the page's own room of 16px at each side of the table.
  const edge = 841.89 - 28.35;
  const gap = edge - Math.max(...runs.map(({ right }) => right));
  expect(gap).toBeGreaterThanOrEqual(0);
  expect(gap).toBeLessThanOrEqual(24);
});

// Names, numbers, and terms as long as the company's own are whole on the usual screens: the
// columns are as wide as what the page holds, not as the most it could (#778).
test.describe('daftar di layar biasa dengan data sepanjang data perusahaan', () => {
  const openList = async (page: Page, route: string, width: number) => {
    const { path = route, instead } =
      visits.find((visit) => visit.route === route && visit.state === undefined) ?? {};
    const answers = Object.fromEntries(
      Object.entries({ ...responses, ...instead }).map(([api, body]) => [api, asUsed(api, body)]),
    );
    await page.setViewportSize({ width, height: width === 1366 ? 650 : 900 });
    await openAt(page, path, page.locator('tbody tr[data-row-key]').first(), answers);
    await expect(page.locator(busy)).toHaveCount(0);
    await page.evaluate(() => document.fonts.ready);
  };
  /** The words among the rows that are cut, but for a description, which may be. */
  const cut = async (page: Page) =>
    (await clippedText(page)).filter(
      (words) => words.length <= 35 && /^(PT |INV\/|Bank |Net |DRAFT-|[A-Z]+\/)/.test(words),
    );

  for (const route of [
    '/purchasing/bills',
    '/purchasing/deposits',
    '/sales/invoices',
    '/sales/deposits',
    '/sales/customer-payments',
    '/sales/customers',
    '/purchasing/vendors',
    '/cash-bank/accounts',
  ]) {
    for (const width of [1366, 1440]) {
      test(`nama, nomor, dan termin ${route} utuh pada ${String(width)}px`, async ({ page }) => {
        await openList(page, route, width);
        await expect.poll(() => cut(page)).toEqual([]);
        expect(await pageOverflow(page)).toBeLessThanOrEqual(0);
      });
    }
  }

  // A column that moved as the rows arrived would take the pointer somewhere else.
  test('kepala kolom tidak bergeser saat barisnya datang', async ({ page }) => {
    await page.setViewportSize({ width: 1366, height: 650 });
    await open(page, '/purchasing/bills');
    let release: (() => void) | undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route(
      (url) => url.pathname === '/api/v1/ap-bills',
      async (route) => {
        await held;
        await route.fallback();
      },
    );
    await page.reload();
    const heads = page.locator('thead th');
    /** The heads whose words are in sight, with where each stands. */
    const places = () =>
      heads.evaluateAll((all) =>
        all
          .filter((head) => {
            const { color, display } = getComputedStyle(head);
            return display !== 'none' && color !== 'rgba(0, 0, 0, 0)';
          })
          .map((head) => {
            const { x, width } = head.getBoundingClientRect();
            return [head.textContent, Math.round(x), Math.round(width)];
          }),
      );
    // The checkbox and the Kode alone: where the others stand is not known before the rows.
    await expect.poll(async () => (await places()).length).toBe(2);
    await page.evaluate(() => document.fonts.ready);
    const before = await places();

    release?.();
    await expect(page.locator('tbody tr[data-row-key]').first()).toBeVisible();
    await expect.poll(async () => (await places()).length).toBeGreaterThan(2);
    const shown = await places();
    await page.evaluate(() => new Promise((done) => setTimeout(done, 300)));

    expect(await places()).toEqual(shown);
    expect(shown.slice(0, 1)).toEqual(before.slice(0, 1));
    expect(shown[1]?.[1]).toBe(before[1]?.[1]);
  });

  test('Sisa 13 digit berdiri segaris dengan tanda "–"', async ({ page }) => {
    const list = responses['/api/v1/sales-invoices'] as { items: Record<string, unknown>[] };
    const [first, ...rest] = list.items;
    await page.setViewportSize({ width: 1366, height: 650 });
    await openAt(page, '/sales/invoices', page.locator('tbody tr[data-row-key]').first(), {
      '/api/v1/sales-invoices': {
        ...list,
        items: [
          { ...first, status: 'POSTED', number: 'INV/2026/04/0001', outstanding: huge },
          ...rest.map((item) => ({ ...item, status: 'DRAFT', outstanding: undefined })),
        ],
      },
    });
    await page.evaluate(() => document.fonts.ready);

    const edges = await page.locator('tbody tr[data-row-key] td:last-child').evaluateAll((all) =>
      all.map((cell) => {
        const text = document.createRange();
        text.selectNodeContents(cell);
        return Math.round(text.getBoundingClientRect().right);
      }),
    );

    expect(new Set(edges).size).toBe(1);
  });
});

// Six queues, which only a Faktur that needs an Approval has, fill their line below 1366px: the
// dates, Saring and Kolom took a line of their own under them (#780).
test.describe('alat daftar enam antrean di jendela sempit', () => {
  /** How far down the window the middle of each of them is. */
  const middle = async (control: Locator) => {
    const box = await control.boundingBox();
    return box === null ? 0 : box.y + box.height / 2;
  };
  const opened = async (page: Page, width: number) => {
    await page.setViewportSize({ width, height: 600 });
    const { path, instead } = visits.find(({ state }) => state === 'antrean persetujuan') ?? {};
    await openAt(page, path ?? '', page.locator('tbody tr[data-row-key]').first(), instead);
    return page.getByRole('main');
  };
  for (const width of [1200, 1280, 1365]) {
    test(`tanggal, Saring, dan Kolom sebaris dengan kotak cari pada ${String(width)}px`, async ({
      page,
    }) => {
      const main = await opened(page, width);
      const search = await middle(main.getByRole('searchbox'));
      for (const name of [messages.documentList.filter, messages.documentList.view]) {
        const control = main.getByRole('button', { name, exact: true });
        expect(Math.abs((await middle(control)) - search)).toBeLessThan(2);
      }
      // The page's buttons stay on that line too, and the queues take one.
      const export_ = main.getByRole('button', { name: messages.documentList.exportList });
      expect(Math.abs((await middle(export_)) - search)).toBeLessThan(2);
      expect((await main.locator('thead').boundingBox())?.y).toBeLessThanOrEqual(142);
      expect(await pageOverflow(page)).toBeLessThanOrEqual(0);
    });
  }
  test('di 1024px saringannya ikut baris kedua antrean, bukan baris ketiga', async ({ page }) => {
    const main = await opened(page, 1024);
    const last = await middle(main.getByRole('radio').last().locator('..'));
    const filter = main.getByRole('button', { name: messages.documentList.filter, exact: true });
    expect(Math.abs((await middle(filter)) - last)).toBeLessThan(6);
    expect(await pageOverflow(page)).toBeLessThanOrEqual(0);
  });
});

// The six queues of a Faktur that needs an Approval (#678, #778).
test.describe('antrean daftar', () => {
  const text = messages.documentList;
  const openQueues = async (page: Page, width: number) => {
    await page.setViewportSize({ width, height: 650 });
    const { path = '', instead } =
      visits.find(({ state }) => state === 'antrean persetujuan') ?? {};
    await openAt(page, path, page.locator('tbody a').first(), instead);
    await page.evaluate(() => document.fonts.ready);
    return page.getByRole('radiogroup', { name: text.queues });
  };
  /** Where the words of each queue start and end. */
  const words = (queues: Locator) =>
    queues.locator('label').evaluateAll((all) =>
      all.map((label) => {
        const range = document.createRange();
        range.selectNodeContents(label.querySelector(':scope > span:last-child') ?? label);
        const { left, right } = range.getBoundingClientRect();
        return { left, right, box: label.getBoundingClientRect() };
      }),
    );

  for (const width of [1280, 1366, 1440]) {
    test(`jarak antarantrean 12px atau lebih pada ${String(width)}px`, async ({ page }) => {
      const queues = await words(await openQueues(page, width));

      expect(queues).toHaveLength(6);
      for (const [at, queue] of queues.slice(1).entries()) {
        expect(queue.left - (queues[at]?.right ?? 0)).toBeGreaterThanOrEqual(11.5);
      }
    });
  }

  test('cincin fokus antrean berjarak 4px dari hurufnya', async ({ page }) => {
    const group = await openQueues(page, 1366);
    await page.getByRole('radio').first().focus();
    await page.keyboard.press('ArrowRight');

    const room = await group.locator('label:has(:focus-visible)').evaluate((label) => {
      const range = document.createRange();
      range.selectNodeContents(label.querySelector(':scope > span:last-child') ?? label);
      const { outlineWidth, outlineOffset } = getComputedStyle(label);
      // The inner edge of the ring: where its outer edge is, its own width further in.
      const reach = parseFloat(outlineWidth) + parseFloat(outlineOffset);
      const inner = label.getBoundingClientRect().left - reach + parseFloat(outlineWidth);
      return range.getBoundingClientRect().left - inner;
    });

    expect(room).toBeGreaterThanOrEqual(4);
  });

  test('panah bawah di antrean memilih baris pertama, panah samping mengganti antrean', async ({
    page,
  }) => {
    const group = await openQueues(page, 1366);
    await group.getByText(text.openQueue).click();
    await expect(page).toHaveURL(/queue=OPEN/);

    await page.keyboard.press('ArrowDown');
    await expect(page.locator('tbody tr[data-row-key] a').first()).toBeFocused();
    await expect(page).toHaveURL(/queue=OPEN/);

    await group.getByRole('radio', { checked: true }).focus();
    await page.keyboard.press('ArrowRight');
    await expect(page).toHaveURL(/queue=OVERDUE/);
  });

  test('rentang tanggal yang melewati tahun dipendekkan di tombolnya', async ({ page }) => {
    await page.setViewportSize({ width: 1366, height: 650 });
    const { path = '', instead } =
      visits.find(({ state }) => state === 'antrean persetujuan') ?? {};
    const url = new URL(path, 'http://x');
    url.searchParams.set('invoice_date_from', '2026-12-01');
    url.searchParams.set('invoice_date_to', '2027-01-31');
    // Counts of an ordinary day: with four digits in two of them nothing is left for the dates.
    const list = instead?.['/api/v1/sales-invoices'] as ReturnType<typeof summed>;
    const queuesOfADay = { ...list.summary.queues, awaiting_approval: 11, submitted: 12 };
    await openAt(page, url.pathname + url.search, page.locator('tbody a').first(), {
      ...instead,
      '/api/v1/sales-invoices': { ...list, summary: { ...list.summary, queues: queuesOfADay } },
    });

    const button = page.getByRole('button', { name: /1 Des 26 – 31 Jan 27/ });
    const queues = await page.getByRole('radiogroup', { name: text.queues }).boundingBox();
    const dates = await button.boundingBox();

    expect((dates?.y ?? 0) + (dates?.height ?? 0)).toBeLessThanOrEqual(
      (queues?.y ?? 0) + (queues?.height ?? 0),
    );
  });
});
