/// <reference lib="dom" />
// The lists: of a Source Document, and of Rekonsiliasi Bank and Bukti Potong.
// What these checks are for, and what answers them: browser.ts.
import AxeBuilder from '@axe-core/playwright';
import { type Locator, type Page, expect, test } from '@playwright/test';

import { messages } from '../src/lib/messages.ts';
import {
  clippedText,
  onScreen,
  openAt,
  pageOverflow,
  widths,
  wcag,
  scrolledDown,
} from './browser.ts';
import { longName, posted } from './fixtures.ts';
import { manualJournals } from './fixtures/documents.ts';
import { reconciliation } from './fixtures/records.ts';
import { reconciliationAnswers } from './fixtures/reconciliation.ts';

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
    ['daftar Rekonsiliasi Bank', '/cash-bank/reconciliations', text.actionsLabel],
    [
      'detail Rekonsiliasi Bank',
      `/cash-bank/reconciliations/${reconciliation.id}`,
      text.paymentColumn,
    ],
    ['Bukti Potong', '/sales/withholding-certificates', certificateText.receivedDateLabel],
    ['Bukti Potong Vendor', '/purchasing/withholding-certificates', vendorText.dateLabel],
  ] as const;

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
        if (kind === 'Bukti Potong') {
          const total = page.getByRole('columnheader', { name: certificateText.reportTotal });
          await total.scrollIntoViewIfNeeded();
          await expect(total).toBeInViewport({ ratio: 0.99 });
        }
        expect(await page.getByRole('main').evaluate((main) => main.scrollLeft)).toBe(0);
        expect(await pageOverflow(page)).toBeLessThanOrEqual(0);
      });
    }

    test(`judul Bukti Potong dan tombolnya utuh saat baris dipilih pada ${String(width)}px`, async ({
      page,
    }) => {
      await openPage(page, '/sales/withholding-certificates', width);
      await page.locator('thead').getByRole('checkbox').check();
      await expect(page.getByText(certificateText.selectedCount(2))).toBeVisible();

      await onScreen(page.getByRole('heading', { level: 1, name: certificateText.title }));
      for (const name of [
        certificateText.cancelReceipt,
        certificateText.receiveCorrection,
        certificateText.receive,
      ]) {
        await onScreen(page.getByRole('button', { name, exact: true }));
      }
      expect(await pageOverflow(page)).toBeLessThanOrEqual(0);
    });

    test(`Selisih dan kedua saldo tetap terlihat saat baris terbawah dicentang pada ${String(width)}px`, async ({
      page,
    }) => {
      await openPage(page, `/cash-bank/reconciliations/${reconciliation.id}`, width);
      const last = page.getByRole('checkbox').last();
      await last.check();

      // The page is scrolled to the last line, and the head has not left it.
      await expect(last).toBeInViewport();
      expect(await scrolledDown(page)).toBeGreaterThan(500);
      for (const name of [
        text.differenceLabel,
        text.statementBalanceLabel,
        text.bookBalanceLabel,
      ]) {
        await onScreen(page.getByRole('group', { name }));
      }
      // Below 1200px the side column stands under the sheet.
      if (width >= 1200) {
        await expect(page.getByRole('heading', { name: text.summaryTitle })).toBeInViewport({
          ratio: 1,
        });
      }
      const column = page.getByRole('columnheader', { name: text.numberColumn });
      await expect(column).toBeInViewport({ ratio: 1 });
      const head = await page
        .getByRole('heading', { level: 1 })
        .locator('xpath=ancestor::header')
        .boundingBox();
      const below = await column.boundingBox();
      expect(below?.y ?? 0).toBeGreaterThanOrEqual((head?.y ?? 0) + (head?.height ?? 0) - 1);
    });
  }
});

// The list of a Source Document: its title and Buat on the canvas, then its filters and table on
// a sheet. Faktur Penjualan stands for all nine, which one module draws.
test.describe('daftar dokumen', () => {
  const create = (page: Page) => page.getByRole('link', { name: messages.salesInvoices.create });
  const title = (page: Page) =>
    page.getByRole('heading', { level: 1, name: messages.salesInvoices.title });
  // This month is filtered on, so the pressed Bulan ini and Hapus semua filter are on screen.
  const filtered = '/sales/invoices?invoice_date_from=2026-04-01&invoice_date_to=2026-04-30';
  const openList = async (page: Page, width: number, path = '/sales/invoices') => {
    await page.setViewportSize({ width, height: 800 });
    await openAt(page, path, page.getByText(longName).first());
  };
  for (const width of widths) {
    test(`lolos axe WCAG A/AA pada ${String(width)}px`, async ({ page }) => {
      await openList(page, width, filtered);
      await expect(
        page.getByRole('button', { name: messages.documentForm.clearFilters }),
      ).toBeVisible();

      expect((await new AxeBuilder({ page }).withTags(wcag).analyze()).violations).toEqual([]);
    });

    test(`judul dan tombol Buat terbaca utuh pada ${String(width)}px, tanpa gulir ke samping`, async ({
      page,
    }) => {
      await openList(page, width, filtered);

      for (const part of [title(page), create(page)]) {
        await expect(part).toBeInViewport({ ratio: 1 });
        expect(await part.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
      }
      expect(await pageOverflow(page)).toBeLessThanOrEqual(0);
    });
  }

  test('tabel yang lebar bergulir di dalam kartunya dengan papan ketik', async ({ page }) => {
    await openList(page, 800);
    const link = page.getByRole('link', { name: 'DRAFT-0001' });
    // How far the box that scrolls around the link has moved, and how far it could.
    const scrolled = () =>
      link.evaluate((el) => {
        let box = el.parentElement;
        while (box !== null && box.scrollWidth <= box.clientWidth) {
          box = box.parentElement;
        }
        return box === null || box === document.documentElement ? -1 : box.scrollLeft;
      });
    expect(await scrolled()).toBe(0);

    await link.focus();
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');

    await expect.poll(scrolled).toBeGreaterThan(0);
    expect(await pageOverflow(page)).toBeLessThanOrEqual(0);
  });

  // In a real browser the popup closes itself before the click reaches the row.
  test('klik yang menutup pilihan atau kalender tidak membuka dokumen', async ({ page }) => {
    await openList(page, 1200);
    // The last cell of a row, clear of the calendar that opens over its middle.
    const cell = page
      .getByRole('cell', { name: 'DRAFT-0002' })
      .locator('..')
      .getByRole('cell')
      .last();

    await page.getByRole('combobox', { name: messages.statusFilter.label }).click();
    await expect(page.locator('.ant-select-dropdown')).toBeVisible();
    await cell.click();
    await expect(page.locator('.ant-select-dropdown')).toBeHidden();
    await expect(page).toHaveURL(/\/sales\/invoices$/);

    await page.getByLabel(messages.salesInvoices.invoiceDateFromLabel).click();
    await expect(page.locator('.ant-picker-dropdown')).toBeVisible();
    await cell.click();
    await expect(page.locator('.ant-picker-dropdown')).toBeHidden();
    await expect(page).toHaveURL(/\/sales\/invoices$/);

    await cell.click();
    await expect(page).toHaveURL(/\/sales\/invoices\/.+/);
  });

  test('nama yang panjang turun ke baris kedua', async ({ page }) => {
    await openList(page, 1200);
    const lines = (text: Locator) =>
      text.evaluate(
        (el) => el.getBoundingClientRect().height / parseFloat(getComputedStyle(el).lineHeight),
      );

    expect(await lines(page.getByText(longName))).toBeGreaterThanOrEqual(1.9);
    expect(
      await lines(page.getByText('SINAR — PT Sinar Jaya', { exact: true }).first()),
    ).toBeLessThan(1.5);
  });

  /** The controls of every filter of Faktur Penjualan, the list with the most of them. */
  const filterControls = (page: Page) => {
    const filters = page.locator('form');
    const text = messages.salesInvoices;
    return [
      filters.getByRole('combobox', { name: text.customerLabel }),
      filters.getByRole('checkbox', { name: text.taxInvoiceMissingLabel }),
      filters.getByRole('combobox', { name: messages.statusFilter.label }),
      filters.getByLabel(text.invoiceDateFromLabel),
      filters.getByLabel(text.invoiceDateToLabel),
      filters.getByLabel(text.dueDateFromLabel),
      filters.getByLabel(text.dueDateToLabel),
      filters.getByRole('button', { name: messages.documentForm.clearFilters }),
    ];
  };
  const box = async (part: Locator) => {
    const found = await part.boundingBox();
    if (found === null) {
      throw new Error('not on screen');
    }
    return found;
  };
  /** How many rows the filters stand in: controls of one row share their middle. */
  async function filterRows(page: Page) {
    const middles: number[] = [];
    for (const control of filterControls(page)) {
      const { y, height } = await box(control);
      middles.push(y + height / 2);
    }
    middles.sort((a, b) => a - b);
    return middles.filter((middle, i) => i === 0 || middle - (middles[i - 1] ?? 0) > 20).length;
  }

  for (const [width, most] of [
    [1440, 1],
    [1200, 2],
  ] as const) {
    test(`filter berada dalam paling banyak ${String(most)} baris pada ${String(width)}px`, async ({
      page,
    }) => {
      await openList(page, width, filtered);

      expect(await filterRows(page)).toBeLessThanOrEqual(most);
      expect(await clippedText(page)).toEqual([]);
    });
  }

  // Every range at its longest date and the count of what filters the list: still one row.
  test('filter terisi penuh tetap satu baris dan tanggalnya utuh pada 1440px', async ({ page }) => {
    await openList(
      page,
      1440,
      '/sales/invoices?invoice_date_from=2026-09-30&invoice_date_to=2026-09-30&due_date_from=2026-09-30&due_date_to=2026-09-30&status=VOIDED&tax_invoice_recorded=missing',
    );

    expect(await filterRows(page)).toBe(1);
    const text = messages.salesInvoices;
    for (const label of [
      text.invoiceDateFromLabel,
      text.invoiceDateToLabel,
      text.dueDateFromLabel,
      text.dueDateToLabel,
    ]) {
      const input = page.getByLabel(label);
      await expect(input).toHaveValue('30 Sep 2026');
      expect(await input.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
    }
  });

  // Filtered to the longest choice of the status filter, which also offers the Pelunasan.
  for (const [width, most] of [
    [1440, 1],
    [1200, 2],
  ] as const) {
    test(`filter Status memuat semua pilihannya utuh pada ${String(width)}px`, async ({ page }) => {
      await openList(page, width, `${filtered}&settlement_status=PARTIAL`);
      expect(await filterRows(page)).toBeLessThanOrEqual(most);
      expect(await clippedText(page)).toEqual([]);

      // Unfiltered, the last filter stands in the same row as the first.
      await openList(page, width);
      const status = page.getByRole('combobox', { name: messages.statusFilter.label });
      const checkbox = page.getByRole('checkbox', {
        name: messages.salesInvoices.taxInvoiceMissingLabel,
      });
      const middle = async (part: Locator) => {
        const { y, height } = await box(part);
        return y + height / 2;
      };
      expect(Math.abs((await middle(checkbox)) - (await middle(status)))).toBeLessThanOrEqual(20);
      await status.click();
      const popup = page.locator('.ant-select-dropdown');
      for (const choice of [
        ...Object.values(messages.settlement.status),
        ...Object.values(messages.documentStatus),
      ]) {
        await expect(popup.getByTitle(choice, { exact: true })).toBeVisible();
      }
      expect(await clippedText(page)).toEqual([]);
    });
  }

  test('label filter berada di atas isiannya', async ({ page }) => {
    await openList(page, 1440);
    const text = messages.salesInvoices;
    for (const [label, control] of [
      [text.customerLabel, page.getByRole('combobox', { name: text.customerLabel })],
      [
        messages.statusFilter.label,
        page.getByRole('combobox', { name: messages.statusFilter.label }),
      ],
      [text.invoiceDateLabel, page.getByLabel(text.invoiceDateFromLabel)],
      [text.dueDateLabel, page.getByLabel(text.dueDateFromLabel)],
    ] as const) {
      const above = await box(page.locator('form').getByText(label, { exact: true }));
      expect(above.y + above.height).toBeLessThanOrEqual((await box(control)).y);
    }
  });

  // The rail stands at the left of the page.
  const rail = 80;
  const margin = 16;
  for (const width of [1440, 1199]) {
    test(`filter dan tabel di atas kertas selebar halaman, berpinggir ${String(margin)}px pada ${String(width)}px`, async ({
      page,
    }) => {
      await openList(page, width);
      const paper = page.locator('main > *');
      const head = page.getByRole('columnheader').first();

      await expect(paper).toHaveCSS('background-color', 'rgb(255, 255, 255)');
      // The strong rule over the column heads runs from one side of the page to the other.
      await expect(head).toHaveCSS('border-top', '1px solid rgb(133, 123, 149)');
      const { x, width: across } = await box(page.getByRole('table'));
      expect([x, x + across]).toEqual([rail, width]);
      const title = await box(page.getByRole('heading', { level: 1 }));
      const firstFilter = await box(
        page.locator('form').getByText(messages.salesInvoices.customerLabel, { exact: true }),
      );
      expect([title.x, firstFilter.x]).toEqual([rail + margin, rail + margin]);
      // The first column's words start where the title does.
      await expect(head).toHaveText(
        messages.sourceDocument(messages.salesInvoices.title).codeLabel,
      );
      await expect(head).toHaveCSS('padding-left', `${String(margin)}px`);
      // And the last column's end where Buat does.
      await expect(page.getByRole('columnheader').last()).toHaveCSS(
        'padding-right',
        `${String(margin)}px`,
      );
      const next = await box(page.getByRole('list').last().getByRole('listitem').last());
      expect(next.x + next.width).toBeLessThanOrEqual(width - margin + 1);
    });
  }

  test('jumlah filter aktif dan Hapus semua filter sebaris, sejajar dengan isian', async ({
    page,
  }) => {
    await openList(page, 1440, filtered);
    const middle = async (part: Locator) => {
      const { y, height } = await box(part);
      return y + height / 2;
    };
    const form = page.locator('form');

    const clear = form.getByRole('button', { name: messages.documentForm.clearFilters });
    const count = form.getByText(messages.documentForm.activeFilters(1));
    expect(Math.abs((await middle(count)) - (await middle(clear)))).toBeLessThan(5);
    const from = form.getByLabel(messages.salesInvoices.dueDateFromLabel);
    expect(Math.abs((await middle(from)) - (await middle(clear)))).toBeLessThan(5);
  });

  test('kotak centang berada sesudah rentang tanggal, dan pilihan bulan cukup besar diklik', async ({
    page,
  }) => {
    await openList(page, 1440);
    const form = page.locator('form');

    const due = await box(form.getByLabel(messages.salesInvoices.dueDateToLabel));
    const missing = await box(
      form.getByRole('checkbox', { name: messages.salesInvoices.taxInvoiceMissingLabel }),
    );
    expect(missing.x).toBeGreaterThan(due.x + due.width);
    // WCAG 2.2, 2.5.8: a target is at least 24px high.
    for (const name of [messages.documentForm.thisMonth, messages.documentForm.lastMonth]) {
      const preset = await box(form.getByRole('button', { name }).first());
      expect(preset.height).toBeGreaterThanOrEqual(24);
    }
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

  test('rentang tanggal satu isian dengan satu garis tepi', async ({ page }) => {
    await openList(page, 1440);
    const text = messages.salesInvoices;
    const from = page.getByLabel(text.invoiceDateFromLabel);
    const to = page.getByLabel(text.invoiceDateToLabel);

    expect(await rangeEdge(from, text.invoiceDateToLabel)).toBe('1px rgb(133, 123, 149)');
    for (const input of [from, to]) {
      const own = await input.evaluate((el) => {
        const picker = el.closest('.ant-picker');
        if (picker === null) {
          return '';
        }
        const { borderBottomWidth, borderBottomColor } = getComputedStyle(picker);
        return borderBottomWidth === '0px' || borderBottomColor === 'rgba(0, 0, 0, 0)'
          ? 'none'
          : `${borderBottomWidth} ${borderBottomColor}`;
      });
      expect(own).toBe('none');
    }
  });

  // The message is longer than one end of a range is wide: it takes the width of the range.
  test('tanggal yang tidak terbaca dijelaskan selebar rentangnya', async ({ page }) => {
    await openList(page, 1440);
    const text = messages.salesInvoices;
    const from = page.getByLabel(text.invoiceDateFromLabel);
    const due = page.locator('form').getByText(text.dueDateLabel, { exact: true });
    const before = await box(due);
    await from.fill('abc');
    await from.press('Enter');

    const message = page.getByText(messages.date.unreadable);
    const rows = await message.evaluate(
      (el) => el.getBoundingClientRect().height / parseFloat(getComputedStyle(el).lineHeight),
    );
    expect(rows).toBeLessThan(2.5);
    // It does not push aside what stands after the range.
    expect((await box(due)).x).toBe(before.x);
    expect(await rangeEdge(from, text.invoiceDateToLabel)).toBe('1px rgb(179, 38, 30)');
    await expect(from).toHaveAttribute('aria-invalid', 'true');
    await expect(from).toHaveAccessibleDescription(messages.date.unreadable);
  });

  const lists = [
    ['/finance/manual-journals', 'DRAFT-0101'],
    ['/sales/invoices', 'DRAFT-0002'],
    ['/sales/opening-receivables', 'DRAFT-0101'],
    ['/sales/customer-payments', 'DRAFT-0101'],
    ['/sales/credit-notes', 'DRAFT-0101'],
    ['/sales/customer-refunds', 'DRAFT-0101'],
    ['/cash-bank/receipts', 'DRAFT-0101'],
    ['/cash-bank/disbursements', 'DRAFT-0101'],
    ['/cash-bank/transfers', 'DRAFT-0101'],
  ] as const;

  for (const [path, code] of lists) {
    test(`baris satu baris teks setinggi 36px di ${path}`, async ({ page }) => {
      await page.setViewportSize({ width: 1440, height: 900 });
      await openAt(page, path, page.getByRole('link', { name: code }));

      const row = page.getByRole('row').filter({ has: page.getByRole('link', { name: code }) });
      expect(Math.abs((await box(row)).height - 36)).toBeLessThanOrEqual(1);
    });
  }

  test('status berupa ikon berwarna dan teks, dan dokumen Dibatalkan redup', async ({ page }) => {
    await openList(page, 1440);
    const muted = 'rgb(91, 82, 105)';
    const row = (name: string) =>
      page.getByRole('row').filter({ has: page.getByRole('link', { name }) });
    const posted = row('INV/2026/03/0003');
    const voided = row('INV/2026/03/0004');

    // A posted invoice shows its Pelunasan where Diposting stood (ADR 0019).
    const status = posted.getByText(messages.settlement.status.PARTIAL, { exact: true });
    await expect(status).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
    await expect(status).toHaveCSS('border-top-width', '0px');
    await expect(status.locator('svg')).toBeVisible();
    const submitted = row('DRAFT-0002').getByText(messages.documentStatus.SUBMITTED, {
      exact: true,
    });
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

    const status = page
      .getByRole('row')
      .filter({ has: link })
      .getByText(messages.documentStatus.POSTED, { exact: true });
    await expect(status.locator('svg')).toHaveCSS('color', 'rgb(19, 113, 61)');
  });

  test('status di detail juga tanpa latar', async ({ page }) => {
    await openAt(page, `/sales/invoices/${posted.id}`, page.getByRole('heading', { level: 1 }));
    // The status is the one "Diposting" that carries an icon.
    const status = page
      .getByRole('main')
      .getByText(messages.documentStatus.POSTED, { exact: true })
      .filter({ has: page.locator('svg') });

    await expect(status).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  });

  test('tampil seperti gambar acuan', async ({ page }) => {
    await openList(page, 1200, filtered);
    await expect(page).toHaveScreenshot('daftar.png', { animations: 'disabled' });
  });
});
