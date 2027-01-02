/// <reference lib="dom" />
// The reports and Beranda.
// What these checks are for, and what answers them: browser.ts.
import AxeBuilder from '@axe-core/playwright';
import { type Locator, type Page, expect, test } from '@playwright/test';

import { messages } from '../src/lib/messages/index.ts';
import { workScrollerSelector } from '../src/lib/pageScroller.ts';
import { deferred } from '../src/test/deferred.ts';
import {
  answer,
  brokenFigures,
  busy,
  clippedText,
  openAt,
  pageOverflow,
  printInArial,
  still,
  wcag,
  widths,
} from './browser.ts';
import { type Schemas, customer, huge, me, unbroken } from './fixtures.ts';
import { aging, certificates, reconciliation, unreceived } from './fixtures/records.ts';
import {
  cashAccounts,
  holding,
  homeAging,
  homeOverdue,
  homePayables,
  owed,
  payableDue,
  responses,
} from './fixtures/responses.ts';
import * as reportData from './fixtures/reports.ts';
import {
  balancedReconciliationAnswers,
  namedReconciliationAnswers,
  reconciliationAnswers,
} from './fixtures/reconciliation.ts';
import { sheetsOf } from './pdf.ts';
import { fiscalYears } from './fixtures/ownPages.ts';
import { measureRoom } from './spacing/measure.ts';
import { visits } from './visits.ts';

// The eight reports: title, Excel and Cetak in the frame, then their filters and table on a sheet.
// Figures of 13 digits and names with no space to turn at are what an Akun or a Pelanggan can hold.
test.describe('laporan', () => {
  const {
    answers,
    balanceSheet,
    cashFlow,
    generalLedger,
    payablesAging,
    profitAndLoss,
    receivablesAging,
    reports,
    trialBalance,
    vatReport,
  } = reportData;

  const text = messages.reports;

  const reportNamed = (name: (typeof reports)[number]['name']) => {
    const found = reports.find((each) => each.name === name);
    if (found === undefined) {
      throw new Error(`tidak ada laporan ${name}`);
    }
    return found;
  };
  const openReport = async (
    page: Page,
    report: (typeof reports)[number],
    width: number,
    instead: Record<string, unknown> = {},
  ) => {
    await page.setViewportSize({ width, height: 800 });
    // The cell, not the text: "Total" is a column heading of Umur Piutang too, there before its rows.
    const last = page.getByRole('cell').filter({ hasText: report.last }).last();
    await openAt(page, report.path, last, {
      ...answers,
      ...instead,
    });
  };
  const column = (page: Page, name: string) =>
    page.getByRole('columnheader', { name, exact: true }).first();
  /** The box that scrolls the table sideways, which the keyboard reaches by its name. */
  const scroller = (page: Page, title: string) => page.getByRole('group', { name: title });
  const scrollToEnd = (page: Page) =>
    page.locator(workScrollerSelector).evaluate((box) => {
      box.scrollTo(0, box.scrollHeight);
    });
  const onScreen = async (part: Locator) => {
    await expect(part).toBeInViewport({ ratio: 1 });
    expect(await part.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  };
  const titleAndActions = (page: Page, report: (typeof reports)[number]) => [
    page.getByRole('heading', { level: 1, name: report.title }),
    page.getByRole('button', { name: text.exportExcel }),
    page.getByRole('link', { name: text.print }),
  ];

  for (const width of widths) {
    for (const report of reports) {
      test(`${report.name} lolos axe WCAG A/AA pada ${String(width)}px`, async ({ page }) => {
        await openReport(page, report, width);

        expect((await new AxeBuilder({ page }).withTags(wcag).analyze()).violations).toEqual([]);
      });

      test(`${report.name} tidak menggulir halaman ke samping pada ${String(width)}px`, async ({
        page,
      }) => {
        await openReport(page, report, width);

        for (const part of titleAndActions(page, report)) {
          await onScreen(part);
        }
        expect(await pageOverflow(page)).toBeLessThanOrEqual(0);
      });

      // Laporan PPN is several tables, each keeping its own heads: checked below.
      if (report.name === 'Laporan PPN') {
        continue;
      }
      test(`${report.name} menjaga kepala kolom di tempatnya saat digulir pada ${String(width)}px`, async ({
        page,
      }) => {
        await openReport(page, report, width);
        const head = column(page, report.column);
        const before = (await head.boundingBox())?.y ?? 0;
        await scrollToEnd(page);

        await expect(head).toBeInViewport({ ratio: 1 });
        // Only the table scrolls, under its heads.
        expect((await head.boundingBox())?.y).toBeCloseTo(before, 0);
        expect(await page.getByRole('main').evaluate((main) => main.scrollTop)).toBe(0);
      });
    }
  }

  for (const width of widths) {
    test(`Laporan PPN menjaga kepala kolom tiap bagian di atas pada ${String(width)}px`, async ({
      page,
    }) => {
      const report = reportNamed('Laporan PPN');
      await openReport(page, report, width);
      const box = await page.locator(workScrollerSelector).boundingBox();
      const section = page.getByRole('region', { name: messages.vatReport.output, exact: true });
      await section
        .getByRole('row')
        .nth(10)
        .evaluate((row) => {
          row.scrollIntoView();
        });

      const head = section.getByRole('columnheader', { name: report.column, exact: true }).first();
      await expect(head).toBeInViewport({ ratio: 1 });
      // At the top of the box the sections scroll in.
      expect((await head.boundingBox())?.y).toBeCloseTo(box?.y ?? 0, 0);
    });
  }

  // The final total of a report is on screen without scrolling to it (spec #518).
  for (const report of reports) {
    test(`${report.name} memperlihatkan total akhirnya pada 1280 × 600`, async ({ page }) => {
      await openReport(page, report, 1280);
      await page.setViewportSize({ width: 1280, height: 600 });

      const total =
        report.name === 'Laporan PPN'
          ? page.getByRole('region', { name: messages.vatReport.summary })
          : page.locator(`${workScrollerSelector} tfoot tr`).last().getByRole('cell').last();
      await expect(total).toBeInViewport({ ratio: 1 });
      await scrollToEnd(page);
      await expect(total).toBeInViewport({ ratio: 1 });
    });
  }

  for (const name of ['Laba Rugi', 'Neraca', 'Arus Kas'] as const) {
    test(`${name} dengan 13 digit dan pembanding tidak melipat atau memotong angka pada 1024px`, async ({
      page,
    }) => {
      await openReport(page, reportNamed(name), 1024);

      const cut = await page.locator(`${workScrollerSelector} td`).evaluateAll((cells) =>
        cells
          .filter((cell) => /\d,\d\d\)?$/.test(cell.textContent))
          .filter(
            (cell) =>
              cell.scrollWidth > cell.clientWidth || cell.getBoundingClientRect().height > 40,
          )
          .map((cell) => cell.textContent),
      );
      expect(cut).toEqual([]);
      expect(await pageOverflow(page)).toBeLessThanOrEqual(0);
      // Nor is a column left past the edge: the change from the comparative is the last one.
      expect(
        await page
          .locator(workScrollerSelector)
          .evaluate((box) => box.scrollWidth - box.clientWidth),
      ).toBeLessThanOrEqual(0);
    });
  }

  // The Jumlah of an aging stays in sight, and once cut the ages beside it to other figures: "1.284"
  // for 1.284.990.000,00 (#540).
  for (const name of ['Umur Piutang', 'Umur Utang'] as const) {
    for (const width of [1280, 1366]) {
      test(`${name} memperlihatkan semua kolom umur utuh pada ${String(width)}px`, async ({
        page,
      }) => {
        // Amounts of 10 digits, as a Pelanggan of JSM owes.
        const visit = visits.find(({ path }) => path === reportNamed(name).path);
        await page.setViewportSize({ width, height: 800 });
        await openAt(page, visit?.path ?? '', page.locator('tfoot td').last(), visit?.instead);

        const box = page.locator(workScrollerSelector);
        expect(await box.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
      });
    }

    // Ordinary amounts fit the narrowest laptop, and 13 digits in every column the usual one (#667).
    for (const [width, state] of [
      [1024, 'instead'],
      [1366, 'worst'],
    ] as const) {
      test(`${name} tidak bergulir ke samping pada ${String(width)}px (${state})`, async ({
        page,
      }) => {
        const visit = visits.find(({ path }) => path === reportNamed(name).path);
        await page.setViewportSize({ width, height: 700 });
        await openAt(page, visit?.path ?? '', page.locator('tfoot td').last(), visit?.[state]);

        const box = page.locator(workScrollerSelector);
        expect(await box.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
      });
    }

    test(`${name} memudarkan angka yang masuk ke balik Jumlah pada 1024px`, async ({ page }) => {
      await openReport(page, reportNamed(name), 1024);
      const fade = () =>
        page
          .locator(`${workScrollerSelector} tfoot td`)
          .last()
          .evaluate((cell) => getComputedStyle(cell, '::after').opacity);
      await expect.poll(fade).toBe('1');

      await page.locator(workScrollerSelector).evaluate((box) => {
        box.scrollLeft = box.scrollWidth;
      });

      await expect.poll(fade).toBe('0');
    });
  }

  // A Vendor's number of 21 letters beside 13 digits left "> 90 hari" under the Jumlah (#804).
  for (const name of ['Umur Piutang', 'Umur Utang'] as const) {
    for (const width of [1280, 1366, 1440, 1680]) {
      // Umur Piutang has no Vendor's number: its own figures of 13 digits are what it is tried with.
      test(`${name} memuat semua kolom umur dengan isian terpanjang pada ${String(width)}px`, async ({
        page,
      }) => {
        const visit = visits.find(({ path }) => path === reportNamed(name).path);
        await page.setViewportSize({ width, height: 900 });
        await openAt(page, visit?.path ?? '', page.locator('tfoot td').last(), {
          ...visit?.worst,
          '/api/v1/reports/payables-aging': {
            ...reportData.answers['/api/v1/reports/payables-aging'],
            vendors: reportData.payablesAging.vendors.map((vendor) => ({
              ...vendor,
              bills: vendor.bills.map((bill) => ({
                ...bill,
                vendor_bill_number: 'INV/MTU/2026/12/00123',
              })),
            })),
          },
        });

        const box = page.locator(workScrollerSelector);
        expect(await box.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
        expect(await pageOverflow(page)).toBeLessThanOrEqual(0);
      });
    }
  }

  // From 1600px ten columns of 13 digits fit, and the document's own date is back (#804).
  for (const [width, shown] of [
    [1599, false],
    [1600, true],
  ] as const) {
    test(`Umur Utang ${shown ? 'memuat' : 'melepas'} Tanggal tagihan pada ${String(width)}px`, async ({
      page,
    }) => {
      await openReport(page, reportNamed('Umur Utang'), width);

      await expect(
        page.getByRole('columnheader', { name: messages.payablesAging.billDateLabel }),
      ).toHaveCount(shown ? 1 : 0);
      const box = page.locator(workScrollerSelector);
      expect(await box.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
    });
  }

  // Columns that do not fit are reached by scrolling inside the card, also with the keyboard. The
  // Buku Besar fits at 1024px, its long names turning to the next line.
  for (const [name, width] of [
    ['Neraca Saldo', 1024],
    ['Buku Besar', 800],
    ['Umur Piutang', 1024],
    ['Umur Utang', 1024],
  ] as const) {
    test(`${name} digulir ke samping di dalam kartunya dengan papan ketik`, async ({ page }) => {
      const report = reportNamed(name);
      await openReport(page, report, width);
      const box = scroller(page, report.title);
      await expect(box).toHaveAttribute('tabindex', '0');
      expect(await box.evaluate((el) => el.scrollLeft)).toBe(0);

      await box.focus();
      await page.keyboard.press('ArrowRight');
      await page.keyboard.press('ArrowRight');

      await expect.poll(() => box.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0);
      expect(await pageOverflow(page)).toBeLessThanOrEqual(0);
    });
  }

  for (const report of reports) {
    test(`${report.name} dicetak Ctrl P utuh sampai total akhirnya`, async ({ page }) => {
      await openReport(page, report, 1280);
      await page.emulateMedia({ media: 'print' });

      // A box that scrolls is one piece on paper: what passes its first sheet is lost.
      await expect(page.locator(workScrollerSelector)).toHaveCSS('overflow', 'visible');
      // A foot that repeats would say the Total on every sheet (#775); that none of the rows is lost
      // for it is read on the paper itself, below.
      const feet = await page
        .locator('tfoot')
        .evaluateAll((all) => all.map((foot) => getComputedStyle(foot).display));
      expect(feet.filter((display) => display !== 'table-row-group')).toEqual([]);
    });
  }

  test('Neraca Saldo tercetak beserta tanda seimbangnya', async ({ page }) => {
    await openReport(page, reportNamed('Neraca Saldo'), 1280);
    await page.emulateMedia({ media: 'print' });

    // The isian it stands among stay behind, so paper says it under the title.
    await expect(
      page.getByText(text.balanced, { exact: true }).filter({ visible: true }),
    ).toHaveCount(1);
  });

  test('Buku Besar tercetak menyebut baris mana yang dimuat halamannya', async ({ page }) => {
    await openReport(page, reportNamed('Buku Besar'), 1280);
    await page.emulateMedia({ media: 'print' });

    await expect(page.getByText(text.linesShown(1, 50, 120))).toBeVisible();
  });

  // Paper does not scroll: ten columns of 13 digits once ran off the edge of the sheet (#645).
  for (const path of ['/print/sales/receivables-aging', '/print/purchasing/payables-aging']) {
    test(`${path} muat selebar kertasnya dengan 13 digit di setiap kolom`, async ({ page }) => {
      const visit = visits.find((each) => each.path.startsWith(path));
      // A4 on its side between its margins.
      await page.setViewportSize({ width: 1032, height: 700 });
      await openAt(page, visit?.path ?? '', page.locator('tfoot td').last(), {
        ...visit?.instead,
        ...visit?.worst,
      });
      await printInArial(page);
      await page.emulateMedia({ media: 'print' });

      const edge = await page
        .locator('table')
        .evaluate((table) => table.getBoundingClientRect().right);
      expect(edge).toBeLessThanOrEqual(1032);
      // The name over a party's rows goes to the next sheet with them.
      await expect(page.locator('tbody tr:has(> td[colspan])').first()).toHaveCSS(
        'break-after',
        'avoid',
      );
      expect(await brokenFigures(page)).toEqual([]);
    });
  }

  const ledgerPath = `/finance/general-ledger?account_id=${generalLedger.account.id}`;
  const times = (words: string, part: string) => words.split(part).length - 1;
  const numbers = (count: number) =>
    Array.from({ length: count }, (_, index) => `JV/2026/04/${String(1000 + index)}`);
  const sheetsNow = async (page: Page) => {
    await printInArial(page);
    return sheetsOf(await page.pdf({ preferCSSPageSize: true }));
  };

  test('cetakan resmi Buku Besar memuat semua 120 baris di antara kedua saldonya', async ({
    page,
  }) => {
    await openReport(page, reportNamed('Buku Besar'), 1280);
    const onScreen = await page.locator('main tfoot strong').innerText();
    const last = page.getByRole('cell', { name: 'JV/2026/04/1119', exact: true });
    await openAt(page, `/print${ledgerPath}`, last, reportData.paperAnswers);

    const sheets = await sheetsNow(page);

    const paper = sheets.join('\n');
    expect(sheets.length).toBeGreaterThan(1);
    expect(numbers(120).filter((number) => times(paper, number) !== 1)).toEqual([]);
    expect(times(paper, text.openingBalance)).toBe(1);
    expect(times(paper, text.closingBalance)).toBe(1);
    expect(sheets[0]).toContain(text.openingBalance);
    expect(sheets.at(-1)).toContain(text.closingBalance);
    expect(sheets.at(-1)?.split(text.closingBalance)[1]).toContain(onScreen.replace('\u00a0', ' '));
    // Every sheet heads its columns, says whose ledger it is, and which of them it is.
    for (const [index, sheet] of sheets.entries()) {
      expect(sheet).toContain(generalLedger.account.name);
      expect(sheet).toContain(text.descriptionLabel);
      expect(sheet).toContain(`Halaman ${String(index + 1)} dari ${String(sheets.length)}`);
    }
  });

  // The list on screen is paged, so Ctrl P gives one page of it: the closing balance belongs after
  // the last line of the range alone, once, however many sheets that page takes.
  for (const [number, closings] of [
    [1, 0],
    [2, 1],
  ] as const) {
    test(`Ctrl P halaman ${String(number)} dari 2 Buku Besar menulis Saldo akhir ${String(closings)} kali`, async ({
      page,
    }) => {
      const paged = { ...generalLedger, total: 100 };
      await openReport(page, reportNamed('Buku Besar'), 1280, {
        '/api/v1/reports/general-ledger': paged,
      });
      await openAt(
        page,
        `${ledgerPath}&page=${String(number)}`,
        page.getByRole('cell').filter({ hasText: 'JV/2026/04/1049' }),
        { ...answers, '/api/v1/reports/general-ledger': paged },
      );

      const sheets = await sheetsNow(page);

      const paper = sheets.join('\n');
      expect(sheets.length).toBeGreaterThan(1);
      expect(numbers(50).filter((each) => times(paper, each) !== 1)).toEqual([]);
      expect(times(paper, text.closingBalance)).toBe(closings);
      expect(times(sheets.at(-1) ?? '', text.closingBalance)).toBe(closings);
    });
  }

  // A laptop's window is lower than a sheet of paper. Its rows once grew to the size of a high
  // window after Chrome had counted the sheets, and the last ones were left off the paper (#645).
  for (const route of [
    '/finance/general-ledger',
    '/sales/receivables-aging',
    '/cash-bank/reconciliations/$bankReconciliationId',
  ]) {
    test(`Ctrl P ${route} dari jendela 1366x650 memuat semua nomor di layar`, async ({ page }) => {
      const visit = visits.find((each) => each.route === route);
      await page.setViewportSize({ width: 1366, height: 650 });
      const number = /[A-Z]{2,3}\/\d{4}\/\d{2}\/\d{4}/g;
      const rows = page.getByRole('main').locator('tbody tr').filter({ hasText: number });
      await openAt(page, visit?.path ?? '', rows.first(), visit?.instead);
      await expect(page.locator(busy)).toHaveCount(0);
      const shown = (await rows.allInnerTexts()).flatMap((words) => words.match(number) ?? []);
      expect(shown.length).toBeGreaterThan(30);

      await printInArial(page);
      const sheets = await sheetsOf(await page.pdf({ format: 'A4', preferCSSPageSize: true }));

      const paper = sheets.join('').replaceAll(/\s/g, '');
      expect(shown.filter((each) => !paper.includes(each))).toEqual([]);
    });
  }

  test('Neraca Saldo tercetak beserta keterangan cara membaca angkanya', async ({ page }) => {
    await openReport(page, reportNamed('Neraca Saldo'), 1280);
    await page.emulateMedia({ media: 'print' });

    await expect(page.getByText(text.cumulativeNote)).toBeVisible();
  });

  test('Buku Besar memperlihatkan semua kolom pada 1024px', async ({ page }) => {
    await openReport(page, reportNamed('Buku Besar'), 1024);

    for (const head of await page.getByRole('columnheader').all()) {
      await expect(head).toBeInViewport({ ratio: 1 });
    }
  });

  // A statement has few columns: even the worst names leave every figure in view.
  for (const report of reports.filter(
    (each) => each.name === 'Laba Rugi' || each.name === 'Neraca',
  )) {
    test(`${report.name} dengan Akun terburuk tetap memperlihatkan semua kolom pada 1024px`, async ({
      page,
    }) => {
      // Without a comparative, whose columns scroll sideways at this width.
      await openReport(page, report, 1024, {
        '/api/v1/reports/profit-and-loss': { ...profitAndLoss, comparative: null },
        '/api/v1/reports/balance-sheet': { ...balanceSheet, comparative_as_of: null },
      });
      // Its name has no space to turn at: it ends in an ellipsis and is whole on focus.
      const name = page.getByRole('link', { name: new RegExp(unbroken) });
      await expect(name).toBeVisible();

      for (const figure of await page.getByRole('columnheader').all()) {
        await expect(figure).toBeInViewport({ ratio: 1 });
      }
      expect(await pageOverflow(page)).toBeLessThanOrEqual(0);
      await name.focus();
      await page.keyboard.press('Shift+Tab');
      await page.keyboard.press('Tab');
      await expect(page.getByRole('tooltip')).toContainText(unbroken);
    });
  }

  test('baris Pos yang bisa dibuka setinggi baris lain, 36px', async ({ page }) => {
    await openReport(page, reportNamed('Laba Rugi'), 1200);
    const row = page.getByRole('row').filter({
      has: page.getByRole('button', { name: /administrasi 0$/ }),
    });

    expect(Math.abs(((await row.boundingBox())?.height ?? 0) - 36)).toBeLessThanOrEqual(1);
  });

  test('susunan Neraca terbaca: judul kelompok tebal dan lebih besar, barisnya menjorok', async ({
    page,
  }) => {
    const row = (kind: Schemas['BalanceSheetRow']['kind'], code: string, label: string) => ({
      kind,
      code,
      label,
      amount: kind === 'HEADING' ? null : '1000',
      comparative_amount: null,
      accounts: [],
    });
    await openReport(page, reportNamed('Neraca'), 1200, {
      '/api/v1/reports/balance-sheet': {
        ...balanceSheet,
        comparative_as_of: null,
        rows: [
          row('HEADING', 'CURRENT_ASSETS', 'Aset Lancar'),
          row('REPORT_LINE', 'CASH', 'Kas dan setara kas'),
          row('SUBTOTAL', 'TOTAL_CURRENT_ASSETS', 'Jumlah Aset Lancar'),
          row('TOTAL', 'TOTAL_ASSETS', 'Total Aset'),
        ],
      },
    });
    const left = async (label: string) =>
      (await page.getByText(label, { exact: true }).boundingBox())?.x ?? 0;

    expect(await left('Kas dan setara kas')).toBeGreaterThan(await left('Jumlah Aset Lancar'));
    await expect(page.getByText('Aset Lancar', { exact: true })).toHaveCSS('font-size', '16px');
  });

  test('Laba (Rugi) Bersih bergaris ganda, sebagai total akhir Laba Rugi', async ({ page }) => {
    const row = (kind: 'REPORT_LINE' | 'SUBTOTAL', code: string, label: string) => ({
      kind,
      code,
      label,
      amount: '1000',
      comparative_amount: null,
      accounts: [],
    });
    await openReport(page, reportNamed('Laba Rugi'), 1200, {
      '/api/v1/reports/profit-and-loss': {
        ...profitAndLoss,
        comparative: null,
        rows: [
          row('SUBTOTAL', 'PROFIT_BEFORE_TAX', 'Laba (Rugi) Sebelum Pajak'),
          row('REPORT_LINE', 'TAX', 'Beban pajak penghasilan'),
          row('SUBTOTAL', 'NET_PROFIT', 'Laba (Rugi) Usaha'),
        ],
      },
    });
    const figure = (label: string) =>
      page.getByRole('row').filter({ hasText: label }).getByRole('cell').last();

    await expect(figure('Laba (Rugi) Usaha')).toHaveCSS('border-bottom-style', 'double');
    await expect(figure('Sebelum Pajak')).toHaveCSS('border-bottom-style', 'solid');
  });

  test('Nomor di Buku Besar setebal tautan Kode di daftar', async ({ page }) => {
    await openReport(page, reportNamed('Buku Besar'), 1200);

    await expect(page.getByRole('link', { name: 'JV/2026/04/1000' })).toHaveCSS(
      'font-weight',
      '600',
    );
  });

  // An aging report of amounts up to 12 digits has only the due date from 1240px: the document's
  // own date needs 1366px.
  for (const [name, date, width] of [
    ['Umur Piutang', '9 Apr 2026', 1240],
    ['Umur Utang', '9 Apr 2026', 1240],
    ['Buku Besar', '10 Apr 2026', 1024],
  ] as const) {
    test(`${name} tidak melipat tanggal pada ${String(width)}px`, async ({ page }) => {
      await openReport(page, reportNamed(name), width, reportData.ordinary);

      const lines = await page
        .getByRole('cell', { name: date, exact: true })
        .first()
        .evaluate((cell) => {
          const range = document.createRange();
          range.selectNodeContents(cell);
          return new Set([...range.getClientRects()].map((rect) => Math.round(rect.top))).size;
        });
      expect(lines).toBe(1);
    });
  }

  test('judul, filter, Excel, dan Cetak berada di tempat yang sama di semua laporan', async ({
    page,
  }) => {
    const places: { title: number[]; filter: number[]; right: number }[] = [];
    for (const report of reports) {
      await openReport(page, report, 1200);
      const title = page.getByRole('heading', { level: 1, name: report.title });
      const action = page.getByRole('link', { name: text.print });
      const at = await title.boundingBox();
      const first = await page.locator('form label').first().boundingBox();
      const last = await action.boundingBox();
      places.push({
        title: [at?.x ?? 0, at?.y ?? 0],
        filter: [first?.x ?? 0, first?.y ?? 0],
        right: (last?.x ?? 0) + (last?.width ?? 0),
      });
    }

    expect(places).toEqual(Array.from({ length: reports.length }, () => places[0]));
  });

  for (const report of reports) {
    test(`${report.name} tanpa data tidak meluap ke samping pada 1024px`, async ({ page }) => {
      const nothing = {
        '/api/v1/reports/profit-and-loss': { ...profitAndLoss, rows: [] },
        '/api/v1/reports/balance-sheet': { ...balanceSheet, rows: [] },
        '/api/v1/reports/cash-flow': { ...cashFlow, rows: [] },
        '/api/v1/reports/trial-balance': { ...trialBalance, rows: [] },
        '/api/v1/reports/general-ledger': { ...generalLedger, items: [], total: 0 },
        '/api/v1/reports/receivables-aging': { ...receivablesAging, customers: [] },
        '/api/v1/reports/payables-aging': { ...payablesAging, vendors: [] },
        '/api/v1/reports/vat': {
          ...vatReport,
          output: { ...vatReport.output, rows: [] },
          credit_notes: { ...vatReport.credit_notes, rows: [] },
          input: { ...vatReport.input, rows: [] },
          input_without_tax_invoice: { ...vatReport.input_without_tax_invoice, rows: [] },
          input_not_creditable: { ...vatReport.input_not_creditable, rows: [] },
          output_collected: { ...vatReport.output_collected, rows: [] },
          voided_later: [],
        },
      };
      await page.setViewportSize({ width: 1440, height: 800 });
      await openAt(page, report.path, column(page, report.column), { ...answers, ...nothing });
      // The words that say there is nothing are as wide as the box is now, not as it first was.
      await page.setViewportSize({ width: 1200, height: 800 });
      await expect
        .poll(() =>
          page.locator(workScrollerSelector).evaluate((box) => box.scrollWidth - box.clientWidth),
        )
        .toBeLessThanOrEqual(1);

      await page.setViewportSize({ width: 1024, height: 800 });
      expect(await pageOverflow(page)).toBeLessThanOrEqual(0);
    });
  }

  // While the rows are in outline the columns have no widths yet (#750).
  test('Neraca Saldo memuat dengan pita kepala tanpa nama kolom, setinggi kepalanya nanti', async ({
    page,
  }) => {
    const answered = deferred();
    await page.setViewportSize({ width: 1366, height: 650 });
    await still(page);
    await answer(page, answers);
    await page.route('**/api/v1/reports/trial-balance*', async (route) => {
      await answered.promise;
      await route.fallback();
    });
    await page.goto('/finance/trial-balance');

    const table = page.locator('main table');
    const head = table.locator('thead');
    const name = head.getByText(text.openingGroup);
    await expect(page.locator(busy)).not.toHaveCount(0);
    await expect(name).toBeHidden();
    // The band of heads is drawn all the same.
    const band = await table.evaluate((each) => getComputedStyle(each).backgroundColor);
    const height = (await head.boundingBox())?.height;
    // The rows in outline are a list's: a thin bar to a line of text, ruled apart (#757).
    const bars = table.locator('tbody [aria-busy] > div');
    await expect(bars).toHaveCount(12);
    const [first, second] = await bars.evaluateAll((rows) =>
      rows.slice(0, 2).map((row) => {
        const { top, height } = row.getBoundingClientRect();
        const bar = row.querySelector('.ant-skeleton-input')?.getBoundingClientRect();
        return {
          top,
          rule: getComputedStyle(row).borderBottomWidth,
          bar: bar?.height,
          // How much more room there is under the bar than over it, its rule counted out.
          lean: bar && top + height - 1 - bar.bottom - (bar.top - top),
        };
      }),
    );
    expect(first).toMatchObject({ rule: '1px', bar: 8 });
    expect(Math.abs(first.lean ?? Infinity)).toBeLessThanOrEqual(1);
    // As high as the rows are in a window this low.
    expect(second.top - first.top).toBe(30);

    answered.resolve();

    await expect(name).toBeVisible();
    await expect(head.locator('th').first()).toHaveCSS('background-color', band);
    expect((await head.boundingBox())?.height).toBe(height);
  });

  test('tampil seperti gambar acuan', async ({ page }) => {
    await page.setViewportSize({ width: 1200, height: 800 });
    await openAt(page, '/finance/trial-balance', page.getByText(text.balanced, { exact: true }), {
      ...answers,
      '/api/v1/reports/trial-balance': reportData.shownTrialBalance,
    });
    await expect(page).toHaveScreenshot('laporan.png', { animations: 'disabled' });
  });
});

// Room (point 8 of "What every 4B screen keeps") that pages-spacing.spec.ts does not measure: it
// looks at one window, with ordinary figures, and at no edge.
test.describe('jarak laporan dan alat Keuangan', () => {
  const { answers, generalLedger, reports, trialBalance } = reportData;

  const pathOf = (name: (typeof reports)[number]['name']) => {
    const found = reports.find((each) => each.name === name);
    if (found === undefined) {
      throw new Error(`tidak ada laporan ${name}`);
    }
    return found.path;
  };
  const openSized = async (
    page: Page,
    path: string,
    width: number,
    instead: Record<string, unknown>,
    height = 800,
  ) => {
    await page.setViewportSize({ width, height });
    await openAt(page, path, page.locator('main table, main form').first(), instead);
    await page.waitForLoadState('networkidle');
    await expect(page.locator(busy)).toHaveCount(0);
  };
  const visited = (route: string) => {
    const found = visits.find((each) => each.route === route && each.state === undefined);
    if (found === undefined) {
      throw new Error(`tidak ada kunjungan ${route}`);
    }
    return found;
  };
  const columnsTooClose = async (page: Page) =>
    (await page.evaluate(measureRoom)).filter(({ kind }) => kind === 'kolom');
  const scrolledToEnd = (page: Page) =>
    page.locator(workScrollerSelector).evaluate((box) => {
      box.scrollTo(box.scrollWidth, 0);
    });

  for (const width of [1366, 1280, 1200]) {
    for (const name of ['Laba Rugi', 'Neraca', 'Arus Kas', 'Neraca Saldo'] as const) {
      test(`kolom ${name} berjarak 16px pada ${String(width)}px`, async ({ page }) => {
        await openSized(page, pathOf(name), width, answers);

        expect(await columnsTooClose(page)).toEqual([]);
      });
    }

    for (const name of ['Umur Piutang', 'Umur Utang'] as const) {
      test(`${name} dengan nominal 13 digit: tidak patah, dan "> 90 hari" 16px dari garis Jumlah pada ${String(width)}px`, async ({
        page,
      }) => {
        await openSized(page, pathOf(name), width, answers);

        expect(await brokenFigures(page)).toEqual([]);
        // Read at its end: before that the pinned Jumlah stands over the columns yet to come.
        await scrolledToEnd(page);
        expect(await columnsTooClose(page)).toEqual([]);
        // From the words of each cell before the pinned column to the line at its start.
        const rooms = await page
          .locator('main td:has(+ td[class*="pinnedEnd"])')
          .evaluateAll((cells) =>
            cells.flatMap((cell) => {
              const words = document.createRange();
              words.selectNodeContents(cell);
              const drawn = words.getBoundingClientRect();
              const line = cell.nextElementSibling?.getBoundingClientRect().left ?? 0;
              return drawn.width === 0 ? [] : [line - drawn.right];
            }),
          );
        expect(rooms.length).toBeGreaterThan(0);
        expect(Math.min(...rooms)).toBeGreaterThanOrEqual(15.5);
      });
    }
  }

  const bottom = async (part: Locator) => {
    const box = await part.boundingBox();
    return box === null ? 0 : box.y + box.height;
  };
  const few = {
    '/api/v1/reports/general-ledger': {
      ...generalLedger,
      total: 3,
      items: generalLedger.items.slice(2, 5),
    },
  };

  test('Saldo akhir Buku Besar yang pendek berdiri di ujung, barisnya tidak diregangkan', async ({
    page,
  }) => {
    await openSized(page, pathOf('Buku Besar'), 1366, { ...answers, ...few }, 650);

    const closing = page.locator('main tfoot tr');
    const end = await bottom(page.locator(workScrollerSelector));
    expect(Math.abs((await bottom(closing)) - end)).toBeLessThanOrEqual(1);
    for (const number of ['JV/2026/04/1002', 'JV/2026/04/1004']) {
      const row = await page.getByRole('row').filter({ hasText: number }).boundingBox();
      expect(row?.height).toBe(30);
    }
    // The page numbers under it are a foot as that of a list.
    await expect(page.locator('main .ant-pagination')).toHaveCSS(
      'background-color',
      await closing
        .locator('td')
        .first()
        .evaluate((cell) => getComputedStyle(cell).backgroundColor),
    );
  });

  for (const width of [1366, 1200]) {
    test(`nama Pusat Biaya yang biasa terbaca utuh di Buku Besar pada ${String(width)}px`, async ({
      page,
    }) => {
      await openSized(page, pathOf('Buku Besar'), width, { ...answers, ...few });

      expect((await clippedText(page)).filter((words) => words.startsWith('OPS-JKT'))).toEqual([]);
    });
  }

  test('Neraca Saldo yang pendek tidak meregangkan barisnya', async ({ page }) => {
    await openSized(
      page,
      pathOf('Neraca Saldo'),
      1366,
      {
        ...answers,
        '/api/v1/reports/trial-balance': { ...trialBalance, rows: trialBalance.rows.slice(0, 2) },
      },
      650,
    );

    for (const row of await page.locator('main tbody tr.ant-table-row').all()) {
      expect((await row.boundingBox())?.height).toBe(30);
    }
    const last = await bottom(page.locator('main tbody tr.ant-table-row').last());
    const total = await page.locator('main tfoot tr').first().boundingBox();
    expect(Math.abs((total?.y ?? 0) - last)).toBeLessThanOrEqual(1);
  });

  test('isian Rekonsiliasi Bank berlabel 13, setinggi 32, dan bilahnya seperti kaki daftar', async ({
    page,
  }) => {
    const visit = visited('/cash-bank/reconciliations/$bankReconciliationId');
    await openSized(page, visit.path, 1366, visit.instead ?? {});

    const balance = page.getByRole('textbox', {
      name: messages.bankReconciliations.statementBalanceLabel,
    });
    expect((await balance.boundingBox())?.height).toBe(32);
    await expect(page.locator('label[for="reconciliation-statement-balance"]')).toHaveCSS(
      'font-size',
      '13px',
    );
    // Its label stands level with the heading of the figures beside it.
    const top = async (part: Locator) => (await part.boundingBox())?.y ?? 0;
    expect(
      Math.abs(
        (await top(page.locator('label[for="reconciliation-statement-balance"]'))) -
          (await top(
            page.getByRole('heading', { name: messages.bankReconciliations.summaryTitle }),
          )),
      ),
    ).toBeLessThanOrEqual(1);
    const bar = page.getByRole('group', { name: messages.documentForm.barLabel });
    await expect(bar).toHaveCSS('background-color', 'rgb(241, 239, 245)');
  });

  // The longest the foot says (#824): it wraps rather than push Simpan out of the window.
  test('kaki Rekonsiliasi yang tersimpan berselisih 0 menyebut siapa yang melanjutkan, utuh di 1024px', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1024, height: 650 });
    await openAt(
      page,
      `/cash-bank/reconciliations/${reconciliation.id}`,
      page.locator('main table').first(),
      balancedReconciliationAnswers,
    );

    const bar = page.getByRole('group', { name: messages.documentForm.barLabel });
    const words = bar.getByText(messages.bankReconciliations.savedAwaitingCompletion);
    await expect(words).toBeInViewport({ ratio: 1 });
    await expect(
      bar.getByRole('button', { name: messages.bankReconciliations.save }),
    ).toBeInViewport({ ratio: 1 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      1024,
    );
  });

  test('kepala kolom Pemetaan Akun sejajar dengan isinya', async ({ page }) => {
    const visit = visited('/finance/account-mappings');
    await openSized(page, visit.path, 1366, visit.instead ?? {});

    const lefts = (selector: string) =>
      page
        .locator(selector)
        .first()
        .evaluate((row) => [...row.children].map((cell) => cell.getBoundingClientRect().left));
    const heads = await lefts('main [class*="_head_"][aria-hidden]');
    const cells = await lefts('main form[class*="_row_"]');
    // Mapping, Akun, and what it is for, each under its head.
    for (const column of [0, 1, 2]) {
      expect(cells[column]).toBeCloseTo(heads[column] ?? -1, 0);
    }
  });

  for (const name of ['Umur Piutang', 'Laba Rugi'] as const) {
    test(`baris ${name} setinggi baris laporan lain dengan huruf yang lebih kecil`, async ({
      page,
    }) => {
      await openSized(page, pathOf(name), 1200, answers, 650);

      // Every row, a heading that opens included.
      const heights = await page
        .locator('main tbody tr.ant-table-row')
        .evaluateAll((rows) => rows.slice(0, 8).map((row) => row.getBoundingClientRect().height));
      expect(new Set(heights)).toEqual(new Set([30]));
    });
  }

  test('tombol buka Bagan Akun mulai di tepi Kode induknya', async ({ page }) => {
    const visit = visited('/finance/accounts');
    await openSized(page, visit.path, 1366, visit.instead ?? {});

    const starts = await page.locator('main tbody tr.ant-table-row').evaluateAll((rows) =>
      rows.map((row) => {
        const cell = row.querySelector('td');
        const button = cell?.querySelector('button')?.getBoundingClientRect().left;
        const code = cell?.querySelector('span[class*="code"]')?.getBoundingClientRect().left;
        return {
          level: Number(/level-(\d+)/.exec(row.getAttribute('class') ?? '')?.[1]),
          button,
          code: code ?? 0,
        };
      }),
    );
    const parent = starts.find(({ level }) => level === 0);
    const child = starts.find(({ level }) => level === 1);
    const leaf = starts.find(({ level }) => level === 2);
    expect(Math.abs((child?.button ?? 0) - (parent?.code ?? -99))).toBeLessThanOrEqual(0.5);
    // The same step at every level.
    expect(
      Math.abs((leaf?.code ?? 0) - 2 * (child?.code ?? 0) + (parent?.code ?? 0)),
    ).toBeLessThanOrEqual(0.5);
  });

  test('Tutup dan Buka Tahun Fiskal sekolom di setiap tahun, 16px dari Riwayat', async ({
    page,
  }) => {
    const [year] = fiscalYears.items;
    const older = {
      ...year,
      id: '0190f1d2-0000-7000-8000-000000f82025',
      name: 'TF 2025',
      periods: year.periods.map((period) => ({
        ...period,
        id: period.id.replace('-000000f9', '-000000e9'),
        closed_at: undefined,
        closed_by: undefined,
        reopened_at: undefined,
        reopened_by: undefined,
      })),
    };
    const visit = visited('/finance/fiscal-years');
    await openSized(page, visit.path, 1366, {
      ...visit.instead,
      '/api/v1/fiscal-years': { ...fiscalYears, items: [year, older], total: 2 },
    });

    const heads = page.getByRole('columnheader', { name: messages.fiscalPeriods.actionsLabel });
    await expect(heads).toHaveCount(2);
    const lefts = await heads.evaluateAll((cells) =>
      cells.map((cell) => cell.getBoundingClientRect().left),
    );
    expect(lefts[0]).toBeCloseTo(lefts[1] ?? 0, 0);
    // What is seen of Riwayat, cut or not, ends 16px before the buttons of its row.
    const rooms = await page.locator('main tbody tr.ant-table-row').evaluateAll((rows) =>
      rows.flatMap((row) => {
        const cells = [...row.querySelectorAll('td')];
        const history = cells.at(-2);
        const actions = cells.at(-1);
        const button = actions?.querySelector('button');
        const seen = history?.querySelector('[class*="cut"]')?.getBoundingClientRect();
        return button == null || seen === undefined
          ? []
          : [button.getBoundingClientRect().left - seen.right];
      }),
    );
    expect(rooms.length).toBeGreaterThan(0);
    expect(Math.min(...rooms)).toBeGreaterThanOrEqual(15.5);
  });
});

test.describe('Beranda', () => {
  const text = messages.home;
  const cash = (page: Page) => page.getByRole('region', { name: text.cash });
  /** Beranda with every part loaded: the last line of each is on screen. */
  async function openHome(page: Page, instead: Record<string, unknown> = {}) {
    await openAt(page, '/', page.getByRole('heading', { level: 1 }), {
      '/api/v1/sales-invoices': homeOverdue,
      ...instead,
    });
    await expect(page.locator(busy)).toHaveCount(0);
  }
  /**
   * Loads Beranda again with only these documents waiting, by API path. A count asks for one row,
   * so a new kind of document counts none here without being named.
   */
  async function reloadWaiting(
    page: Page,
    totals: Record<string, number>,
    approvals: Record<string, number> = {},
  ) {
    await page.route(
      (url) => url.pathname.startsWith('/api/v1/') && url.searchParams.get('page_size') === '1',
      (route) => {
        const { pathname, searchParams } = new URL(route.request().url());
        const waiting = searchParams.get('queue') === 'AWAITING_APPROVAL' ? approvals : totals;
        return route.fulfill({ json: { items: [], total: waiting[pathname] ?? 0 } });
      },
    );
    await page.reload();
    await expect(page.locator(busy)).toHaveCount(0);
  }
  async function problems(page: Page) {
    // Only words of the User's own, the names that start a row, may end in an ellipsis (CutText).
    const names = await page.locator('main tbody tr > td:first-child').allTextContents();
    return {
      overflow: await pageOverflow(page),
      clipped: (await clippedText(page)).filter((each) => !names.includes(each)),
      violations: (await new AxeBuilder({ page }).withTags(wcag).analyze()).violations,
    };
  }
  const none = { overflow: 0, clipped: [], violations: [] };

  for (const width of widths) {
    test(`lolos axe WCAG A/AA dan utuh pada ${String(width)}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await openHome(page);
      await expect(cash(page).getByRole('listitem')).toHaveCount(4);
      expect(await problems(page)).toEqual(none);
    });

    test(`data terburuk tetap utuh pada ${String(width)}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await openHome(page, {
        '/api/v1/cash-accounts': cashAccounts(
          Array.from({ length: 60 }, (_, index) =>
            // The second account is overdrawn.
            holding(String(index + 1), unbroken, index === 1 ? `-${huge}` : huge, index % 2 === 0),
          ),
        ),
        // Sixty of each kind past due, so the line under the list says its longest.
        '/api/v1/reports/receivables-aging': {
          ...owed([huge, huge, huge, huge, huge, huge], huge, `-${huge}`),
          customers: homeAging.customers.map((each) => ({
            ...each,
            invoices: Array.from({ length: 60 }, (_, index) =>
              each.invoices.map((invoice) => ({
                ...invoice,
                id: `${invoice.id}${String(index)}`,
                outstanding: huge,
              })),
            ).flat(),
          })),
        },
        '/api/v1/reports/payables-aging': {
          ...homePayables,
          vendors: Array.from({ length: 60 }, (_, index) =>
            payableDue(index, unbroken, '2026-04-17', huge),
          ),
          totals: {
            current: huge,
            days_1_30: huge,
            days_31_60: huge,
            days_61_90: huge,
            over_90: huge,
            total: huge,
          },
        },
        '/api/v1/sales-invoices': {
          ...homeOverdue,
          items: homeOverdue.items.map((each) => ({
            ...(each as object),
            number: unbroken,
            customer: { ...customer, name: unbroken },
            outstanding: huge,
            days_overdue: 9999,
          })),
          total: 1_000_000,
        },
      });
      await reloadWaiting(
        page,
        Object.fromEntries(
          Object.keys(responses).map((path) => [path, 1_000_000] satisfies [string, number]),
        ),
      );
      // Three accounts, and the last cell for the other fifty-seven.
      await expect(cash(page).getByRole('listitem')).toHaveCount(4);
      expect(await problems(page)).toEqual(none);
    });
  }

  for (const [width, height] of [
    [1440, 900],
    [1366, 768],
  ] as const) {
    test(`kas, faktur terlambat, dan pekerjaan terlihat tanpa menggulir pada ${String(width)} × ${String(height)}`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height });
      await openHome(page);
      await expect(cash(page)).toBeInViewport({ ratio: 1 });
      await expect(page.getByRole('table', { name: text.overdueInvoices })).toBeInViewport({
        ratio: 1,
      });
      await expect(page.getByRole('heading', { name: text.todo })).toBeInViewport({ ratio: 1 });
      await expect(
        page.getByRole('list', { name: text.returned }).or(page.getByText(text.returned)).first(),
      ).toBeInViewport({ ratio: 1 });
    });
  }

  test('tanpa rekening, pekerjaan, dan piutang menyebutnya', async ({ page }) => {
    await openHome(page, {
      '/api/v1/cash-accounts': cashAccounts([]),
      '/api/v1/reports/receivables-aging': owed(['0', '0', '0', '0', '0', '0'], '0', '0'),
      '/api/v1/reports/payables-aging': {
        ...homePayables,
        totals: {
          current: '0',
          days_1_30: '0',
          days_31_60: '0',
          days_61_90: '0',
          over_90: '0',
          total: '0',
        },
      },
      '/api/v1/reports/unreceived-withholding-certificates': {
        ...unreceived,
        rows: [],
        totals: { ...aging, count: 0 },
      },
    });
    await reloadWaiting(page, {});

    await expect(page.getByText(text.noCashAccounts)).toBeVisible();
    await expect(page.getByText(text.nothingToDo)).toBeVisible();
    await expect(page.getByText(text.noReceivables)).toBeVisible();
    await expect(page.getByText(text.noPayables)).toBeVisible();
    expect(await problems(page)).toEqual(none);
  });

  test('bagian yang gagal di bingkai dan di lembar tetap terbaca', async ({ page }) => {
    await openHome(page);
    // The route registered last answers, so these two fail from the reload on.
    for (const path of ['cash-accounts', 'reports/receivables-aging', 'reports/payables-aging']) {
      await page.route(
        (url) => url.pathname === `/api/v1/${path}`,
        (route) => route.fulfill({ status: 500 }),
      );
    }
    await page.reload();
    // Posisi kas, each side of the ageing table, and the bills due soon.
    await expect(page.getByRole('button', { name: messages.retry })).toHaveCount(4);
    expect(await problems(page)).toEqual(none);
  });

  // Fourteen kinds under four headings: all of them in view, none under the edge (#667).
  test('setiap pilihan Buat dokumen terlihat pada 1366 × 650', async ({ page }) => {
    await page.setViewportSize({ width: 1366, height: 650 });
    const visit = visits.find(({ path }) => path === '/');
    await openHome(page, visit?.instead);
    await page.getByRole('button', { name: text.createDocument }).click();

    const choices = page.getByRole('menuitem');
    await expect(choices).toHaveCount(14);
    for (const choice of await choices.all()) {
      await expect(choice).toBeInViewport({ ratio: 1 });
    }
  });

  // The report it counts sits below a page of the list, which must not hide it.
  test('tautan Bukti Potong membuka laporan yang dihitungnya', async ({ page }) => {
    await openHome(page, {
      '/api/v1/withholding-certificates': {
        ...certificates,
        items: Array.from({ length: 50 }, (_, index) => ({
          ...certificates.items[0],
          id: `0190f1d2-0000-7000-8000-${String(index).padStart(12, '0')}`,
        })),
        total: 50,
      },
    });
    await page.getByRole('link', { name: text.unreceivedCertificates }).click();
    await expect(page.getByRole('row')).not.toHaveCount(0);
    await expect(page.locator(busy)).toHaveCount(0);
    await expect(
      page.getByRole('heading', { name: messages.withholdingCertificates.reportTitle }),
    ).toBeInViewport();
  });

  test('tampil seperti gambar acuan', async ({ page }) => {
    await page.setViewportSize({ width: 1200, height: 800 });
    await openHome(page, {
      '/api/v1/me': {
        ...me,
        permissions: [...me.permissions, 'sales_invoice.approve', 'ap_bill.approve'],
      },
    });
    // A few kinds, so that a new Source Document does not redraw the image.
    await reloadWaiting(
      page,
      {
        '/api/v1/sales-invoices': 4,
        '/api/v1/ap-bills': 2,
        '/api/v1/cash-receipts': 1,
        '/api/v1/manual-journals': 3,
      },
      { '/api/v1/sales-invoices': 3, '/api/v1/ap-bills': 1 },
    );
    await expect(
      page.getByRole('list', { name: text.awaitingApproval }).getByRole('listitem'),
    ).toHaveCount(2);
    await expect(cash(page).getByRole('listitem')).toHaveCount(4);
    await expect(
      page.getByRole('list', { name: text.awaitingPost }).getByRole('listitem'),
    ).toHaveCount(4);
    await expect(page).toHaveScreenshot('beranda.png', { animations: 'disabled', fullPage: true });
  });
});

// A Vendor's number beside the company's own was cut at 120px in a column four times as wide (#711).
test.describe('Umur Utang dengan kolom yang lega', () => {
  const report = {
    ...reportData.payablesAging,
    vendors: reportData.payablesAging.vendors.map((each) => ({
      ...each,
      bills: each.bills.map((bill) => ({
        ...bill,
        number: 'UMV/2027/01/0001',
        vendor_bill_number: 'INV-SRJ/2027/000123',
      })),
    })),
  };
  // Figures of an ordinary day, which leave the first column its room.
  const numbered = JSON.parse(
    JSON.stringify(report).replaceAll(/"\d{8,}(\.\d+)?"/g, '"18500000"'),
  ) as Record<string, unknown>;

  for (const width of [1280, 1366]) {
    test(`nomor tagihan dan nomor dari Vendor utuh pada ${String(width)}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 650 });
      await openAt(page, '/purchasing/payables-aging', page.getByText(/UMV\/2027/).first(), {
        '/api/v1/reports/payables-aging': numbered,
      });

      expect((await clippedText(page)).filter((words) => words.includes('UMV/'))).toEqual([]);
      expect(await pageOverflow(page)).toBeLessThanOrEqual(0);
    });
  }
});

// Ctrl P of the reports of one party's rows, looked at on the paper itself (#712).
test.describe('isi kertas Rekonsiliasi Bank dan Umur Piutang', () => {
  const paperOf = async (page: Page) => {
    await printInArial(page);
    return sheetsOf(await page.pdf({ preferCSSPageSize: true }));
  };

  // A Kas/Bank document's words hold its number, which the column beside them has already (#712).
  test('cetakan Rekonsiliasi Bank menulis tiap nomor sekali dan utuh', async ({ page }) => {
    const numbers = Array.from({ length: 6 }, (_, index) => {
      return `BKK/MANDIRIGIRO1/2027/01/000${String(index + 1)}`;
    });
    const answer = {
      ...reconciliation,
      lines: numbers.map((number, index) => ({
        id: `0190f1d2-0000-7000-8000-000000c9000${String(index)}`,
        entry_date: '2027-01-01',
        source_type: 'CASH_DISBURSEMENT',
        source_number: number,
        description: `Kas Keluar ${number} kepada PT PLN Persero Area Jakarta`,
        side: 'CREDIT',
        amount: '9999999999999.99',
        is_ticked: false,
      })),
    };
    await openAt(
      page,
      `/print/cash-bank/reconciliations/${reconciliation.id}`,
      page.getByRole('button', { name: messages.reports.print }),
      {
        ...reconciliationAnswers,
        [`/api/v1/bank-reconciliations/${reconciliation.id}`]: answer,
      },
    );

    const paper = (await paperOf(page)).join('\n');

    for (const number of numbers) {
      expect(paper.split(number)).toHaveLength(2);
    }
    // The number is gone from the words, which the sheet may still turn to a second line.
    expect(paper.replaceAll('\n', ' ')).toContain('Kas Keluar kepada PT PLN');
  });

  // A sheet once began with a Pelanggan's total alone, its rows left on the sheet before.
  for (const path of ['/print/sales/receivables-aging', '/sales/receivables-aging']) {
    test(`total Pelanggan di ${path} tidak terpisah dari baris terakhirnya`, async ({ page }) => {
      const [first] = reportData.receivablesAging.customers;
      const [invoice] = first.invoices;
      const customers = Array.from({ length: 60 }, (_, index) => ({
        ...first,
        customer: {
          id: `0190f1d2-0000-7000-8000-00000c${String(200000 + index)}`,
          code: `PLG-${String(100 + index)}`,
          name: `Pelanggan ${String(index)}`,
        },
        // One, two, or three rows, so that the sheets end at every place of a party.
        invoices: Array.from({ length: 1 + ((index * 7) % 3) }, (_, at) => ({
          ...invoice,
          id: `0190f1d2-0000-7000-8000-00000d${String(200000 + index * 10 + at)}`,
          number: `FP-${String(100 + index)}-${String(at)}`,
        })),
        credit: '0',
      }));
      await openAt(
        page,
        path,
        path.startsWith('/print')
          ? page.getByRole('button', { name: messages.reports.print })
          : page.getByRole('cell', { name: /FP-100-0/ }),
        {
          ...reportData.paperAnswers,
          '/api/v1/reports/receivables-aging': { ...reportData.receivablesAging, customers },
        },
      );

      const sheets = await paperOf(page);

      expect(sheets.length).toBeGreaterThan(3);
      const parted = sheets.flatMap((sheet, index) =>
        [...sheet.matchAll(/Total (PLG-\d+)/g)]
          .map(([, code = '']) => code.slice(4))
          .filter((code) => !sheet.includes(`FP-${code}-`))
          .map((code) => `lembar ${String(index + 1)}: PLG-${code}`),
      );
      expect(parted).toEqual([]);
      // Nor is a Pelanggan's name left at a sheet's foot, its rows on the next.
      const orphaned = sheets.flatMap((sheet, index) => {
        const last = [...sheet.matchAll(/PLG-(\d+) —|FP-(\d+)-|Total PLG-(\d+)/g)].at(-1);
        return last?.[1] === undefined ? [] : [`lembar ${String(index + 1)}: PLG-${last[1]}`];
      });
      expect(orphaned).toEqual([]);
    });
  }
});

// What an accountant looks for is read at once on a laptop (#775).
test.describe('halaman kerja akuntan', () => {
  const { answers, journalsOfDocuments, namedLedger, partyName, receivablesAging, trialBalance } =
    reportData;
  const text = messages.reports;

  const laptop = { width: 1366, height: 650 };
  const visit = async (page: Page, path: string, instead: Record<string, unknown>) => {
    await page.setViewportSize(laptop);
    await openAt(page, path, page.locator('main table').first(), instead);
    await page.waitForLoadState('networkidle');
    await expect(page.locator(busy)).toHaveCount(0);
  };
  /** The rows of the table that do not show the party's whole name in their words. */
  const namesCut = (page: Page) =>
    page.locator('main tbody tr').evaluateAll(
      (rows, name) =>
        rows.flatMap((row) => {
          const words = [...row.querySelectorAll('td')].find((cell) =>
            cell.textContent.includes(name),
          );
          if (words === undefined) {
            return [];
          }
          const cut = [...words.querySelectorAll<HTMLElement>('*')].some(
            (each) =>
              getComputedStyle(each).overflowX !== 'visible' && each.scrollWidth > each.clientWidth,
          );
          return cut ? [words.textContent] : [];
        }),
      partyName,
    );

  const partyPages = [
    [
      'Buku Besar',
      `/finance/general-ledger?account_id=${namedLedger.account.id}`,
      { ...answers, '/api/v1/reports/general-ledger': namedLedger },
    ],
    [
      'Rekonsiliasi Bank',
      `/cash-bank/reconciliations/${reconciliation.id}`,
      namedReconciliationAnswers,
    ],
  ] as const;
  for (const [name, path, instead] of partyPages) {
    test(`${name} memperlihatkan nama pihak 31 huruf utuh, tanpa mengulang nomornya`, async ({
      page,
    }) => {
      await visit(page, path, instead);
      const rows = page.locator('main tbody tr').filter({ hasText: partyName });
      await expect(rows).toHaveCount(journalsOfDocuments.length);

      expect(await namesCut(page)).toEqual([]);
      // The number stands in its own column only.
      for (const { number } of journalsOfDocuments) {
        const row = rows.filter({ hasText: number });
        expect((await row.innerText()).split(number)).toHaveLength(2);
      }
    });
  }

  // In a narrow window the name comes first, without the words a journal opens with (#791).
  for (const [name, path, instead] of partyPages) {
    test(`${name} di 1024px menaruh nama pihak di depan Keterangan`, async ({ page }) => {
      await page.setViewportSize({ width: 1024, height: 650 });
      await openAt(page, path, page.locator('main table').first(), instead);
      await page.waitForLoadState('networkidle');
      await expect(page.locator(busy)).toHaveCount(0);

      const rows = page.locator('main tbody tr').filter({ hasText: partyName });
      await expect(rows).toHaveCount(journalsOfDocuments.length);
      for (const [index, { description, number }] of journalsOfDocuments.entries()) {
        const words = rows.nth(index).locator('[aria-hidden="true"]', { hasText: partyName });
        await expect(words).toHaveText(partyName);
        // Most of the name is in view.
        expect(await words.evaluate((each) => each.clientWidth)).toBeGreaterThanOrEqual(150);
        await words.hover();
        await expect(page.getByRole('tooltip')).toHaveText(description.replace(`${number} `, ''));
        await page.mouse.move(0, 0);
        await expect(page.getByRole('tooltip')).toBeHidden();
      }
    });
  }

  // The words of the label would take the whole Keterangan and leave no room for the reason (#810).
  test('baris pembalik di Buku Besar 1024px menyisakan Keterangan bagi alasannya', async ({
    page,
  }) => {
    const [first] = namedLedger.items;
    const reason = 'Salah memasukkan nominal tagihan';
    await page.setViewportSize({ width: 1024, height: 650 });
    await openAt(
      page,
      `/finance/general-ledger?account_id=${namedLedger.account.id}`,
      page.locator('main table').first(),
      {
        ...answers,
        '/api/v1/reports/general-ledger': {
          ...namedLedger,
          total: 1,
          items: [
            {
              ...first,
              entry_kind: 'REVERSAL',
              description: reason,
              cost_center: { id: namedLedger.account.id, code: 'OPS-JKT', name: 'Operasional' },
            },
          ],
        },
      },
    );
    await page.waitForLoadState('networkidle');

    const text = page.locator('main tbody span').getByText(reason, { exact: true }).first();
    // A dozen letters of it are in view, before the ellipsis.
    const inView = await text.evaluate((own) => {
      const box = own.closest('td');
      return (box?.getBoundingClientRect().right ?? 0) - own.getBoundingClientRect().left;
    });
    expect(inView).toBeGreaterThanOrEqual(75);
    // The word gave way to its icon; pointing at the row's words says it.
    await page.locator('main tbody [aria-hidden="true"]', { hasText: reason }).hover();
    await expect(page.getByRole('tooltip')).toHaveText(`${messages.reports.reversal} · ${reason}`);
    // Ctrl P keeps the word.
    await page.evaluate(() => window.dispatchEvent(new Event('beforeprint')));
    await page.emulateMedia({ media: 'print' });
    await expect(
      page.locator('main tbody').getByText(messages.reports.reversal, { exact: true }),
    ).toBeVisible();
  });

  test('tautan bulan tidak bergeser saat dipilih', async ({ page }) => {
    await visit(page, '/finance/trial-balance', answers);
    const presets = page.getByRole('group', { name: text.periodLabel }).getByRole('button');
    const places = () =>
      presets.evaluateAll((all) =>
        all.map((each) => {
          const { left, width } = each.getBoundingClientRect();
          return [Math.round(left), Math.round(width)];
        }),
      );
    const before = await places();

    for (const name of [messages.documentForm.lastMonth, messages.documentForm.thisMonth]) {
      const preset = page.getByRole('button', { name });
      await preset.click();
      await expect(preset).toHaveAttribute('aria-pressed', 'true');
      expect(await places()).toEqual(before);
    }
  });

  test('tombol Tutup terlihat saat Tahun Fiskal dibuka, dengan tiga tahun', async ({ page }) => {
    const [year] = fiscalYears.items;
    const open = (number: number): Schemas['FiscalYear'] => ({
      id: `0190f1d2-0000-7000-8000-00000000${String(number)}`,
      name: `TF ${String(number)}`,
      start_date: `${String(number)}-01-01`,
      end_date: `${String(number)}-12-31`,
      closing_entry_numbers: [],
      periods: year.periods.map((period, index) => ({
        id: `0190f1d2-0000-7000-8000-0000${String(number)}00${String(index + 10)}`,
        status: 'OPEN',
        start_date: period.start_date.replace('2026', String(number)),
        end_date: period.end_date.replace('2026', String(number)),
        version: period.version,
      })),
    });
    // TF 2026 is closed through October, so its November is the one to close; newest comes first.
    const current = open(2026);
    current.periods = current.periods.map((period, index) =>
      index < 10 ? { ...period, status: 'CLOSED' as const } : period,
    );
    const closable = current.periods[10]?.id;
    await visit(page, '/finance/fiscal-years', {
      '/api/v1/me': { ...me, permissions: ['fiscal_period.read', 'fiscal_period.update'] },
      '/api/v1/fiscal-years': {
        ...fiscalYears,
        items: [open(2028), open(2027), current],
        total: 3,
        closable_period_id: closable,
        reopenable_period_id: current.periods[9]?.id,
      },
    });

    await expect(page.getByRole('button', { name: messages.fiscalPeriods.close })).toBeInViewport({
      ratio: 1,
    });
  });

  // A Faktur Pajak credited late says so under its number, which widens its column.
  const vatWithoutLateCredit: unknown = JSON.parse(
    JSON.stringify(reportData.ordinary['/api/v1/reports/vat']).replaceAll(
      '"late_credit":true',
      '"late_credit":false',
    ),
  );

  const emptyReports = [
    {
      name: 'Neraca Saldo',
      path: '/finance/trial-balance',
      api: '/api/v1/reports/trial-balance',
      empty: {
        ...trialBalance,
        rows: [],
        totals: Object.fromEntries(Object.keys(trialBalance.totals).map((key) => [key, '0'])),
      },
      heads: [text.debit, text.credit],
    },
    {
      name: 'Laporan PPN',
      path: '/finance/vat-report',
      api: '/api/v1/reports/vat',
      empty: {
        ...reportData.vatReport,
        output: { ...reportData.vatReport.output, rows: [] },
        credit_notes: { ...reportData.vatReport.credit_notes, rows: [] },
        input: { ...reportData.vatReport.input, rows: [] },
        input_without_tax_invoice: { ...reportData.vatReport.input_without_tax_invoice, rows: [] },
        input_not_creditable: { ...reportData.vatReport.input_not_creditable, rows: [] },
        output_collected: { ...reportData.vatReport.output_collected, rows: [] },
        output_not_received: { ...reportData.vatReport.output_not_received, rows: [] },
        voided_later: [],
      },
      filled: vatWithoutLateCredit,
      heads: [
        messages.vatReport.taxInvoiceColumn,
        messages.vatReport.documentColumn,
        messages.vatReport.customerColumn,
        messages.vatReport.dppColumn,
        messages.vatReport.ppnColumn,
      ],
    },
    {
      name: 'Umur Piutang',
      path: '/sales/receivables-aging',
      api: '/api/v1/reports/receivables-aging',
      empty: { ...receivablesAging, customers: [] },
      // Not Jumlah, which a Kredit Pelanggan in parentheses widens.
      heads: ['1–30 hari', '> 90 hari'],
    },
  ] as const;

  for (const report of emptyReports) {
    test(`${report.name} tanpa isi memakai lebar kolom yang sama dengan yang berisi`, async ({
      page,
    }) => {
      const widthsOfHeads = () =>
        page
          .locator('main table')
          .first()
          .locator('thead th')
          .evaluateAll(
            (heads, named) =>
              heads
                .filter((head) => named.includes(head.textContent))
                .map((head) => Math.round(head.getBoundingClientRect().width)),
            report.heads as readonly string[] as string[],
          );
      await visit(page, report.path, {
        ...reportData.ordinary,
        ...('filled' in report && { [report.api]: report.filled }),
      });
      const filled = await widthsOfHeads();
      await visit(page, report.path, { ...reportData.ordinary, [report.api]: report.empty });

      expect(await widthsOfHeads()).toEqual(filled);
    });
  }

  test('Belum diterima per Pelanggan tanpa isi memakai lebar kolom umur yang sama', async ({
    page,
  }) => {
    const aged = Object.fromEntries(
      Object.keys(unreceived.totals).map((key) => [key, key === 'count' ? 1 : '999999999']),
    );
    const [row] = unreceived.rows;
    const api = '/api/v1/reports/unreceived-withholding-certificates';
    const widthsOfHeads = async (report: unknown) => {
      await page.setViewportSize(laptop);
      await openAt(
        page,
        '/sales/withholding-certificates#belum-diterima',
        page
          .getByRole('region', { name: messages.withholdingCertificates.reportTitle })
          .locator('table')
          .first(),
        { ...reportData.ordinary, '/api/v1/withholding-certificates': certificates, [api]: report },
      );
      await expect(page.locator(busy)).toHaveCount(0);
      const { reportBuckets } = messages.withholdingCertificates;
      return Promise.all(
        Object.values(reportBuckets).map(async (name) => {
          const head = page.getByRole('columnheader', { name, exact: true });
          return Math.round((await head.boundingBox())?.width ?? 0);
        }),
      );
    };
    const filled = await widthsOfHeads({
      ...unreceived,
      rows: [{ ...row, aging: aged }],
      totals: aged,
    });

    expect(await widthsOfHeads({ ...unreceived, rows: [] })).toEqual(filled);
  });

  test('Neraca Saldo tanpa isi menaruh Total di kaki jendela', async ({ page }) => {
    await visit(page, '/finance/trial-balance', {
      ...answers,
      '/api/v1/reports/trial-balance': emptyReports[0].empty,
    });
    const box = await page.locator(workScrollerSelector).boundingBox();
    const foot = await page.locator('main tfoot').boundingBox();

    expect((foot?.y ?? 0) + (foot?.height ?? 0)).toBeCloseTo((box?.y ?? 0) + (box?.height ?? 0), 0);
  });

  // A number a Vendor gave, typed by hand, reads as two once broken (#814).
  for (const path of ['/purchasing/payables-aging', '/print/purchasing/payables-aging']) {
    test(`nomor tagihan Vendor tercetak utuh dari ${path}`, async ({ page }) => {
      const number = 'INV/MTU/2026/12/00123';
      const found = visits.find((each) => each.route === path);
      await page.setViewportSize({ width: 1366, height: 650 });
      await openAt(page, found?.path ?? '', page.locator('tfoot td').last(), {
        ...found?.instead,
        '/api/v1/reports/payables-aging': {
          ...reportData.payablesAging,
          vendors: reportData.payablesAging.vendors.map((vendor) => ({
            ...vendor,
            bills: vendor.bills.map((bill) => ({ ...bill, vendor_bill_number: number })),
          })),
        },
      });
      await printInArial(page);

      const sheets = await sheetsOf(await page.pdf({ format: 'A4', preferCSSPageSize: true }));

      expect(sheets.join('\n')).toContain(number);
    });
  }

  for (const route of ['/sales/receivables-aging', '/purchasing/payables-aging']) {
    for (const [figures, answersOf] of [
      ['biasa', 'instead'],
      ['13 digit', 'worst'],
    ] as const) {
      test(`Ctrl P ${route} dari jendela 1100px memuat semua kolom, angka ${figures}`, async ({
        page,
      }) => {
        const found = visits.find((each) => each.route === route);
        await page.setViewportSize({ width: 1920, height: 900 });
        await openAt(page, found?.path ?? '', page.locator('tfoot td').last(), {
          ...found?.instead,
          ...found?.[answersOf],
        });
        const titles = () => page.locator('main thead th').allInnerTexts();
        const all = (await titles()).filter((title) => title.trim() !== '');
        // The numbers, dates and amounts, each of which paper holds in one piece.
        const figuresShown = (await page.locator('main tbody td, main tfoot td').allInnerTexts())
          .flatMap((cell) => cell.split(/\s+/))
          .filter((word) => /\d[./,]\d/.test(word));
        await page.setViewportSize({ width: 1100, height: 650 });
        await expect.poll(async () => (await titles()).length).toBeLessThan(all.length);
        await printInArial(page);

        const pdf = await page.pdf({ format: 'A4', preferCSSPageSize: true });

        const paper = (await sheetsOf(pdf)).join('\n');
        const unspaced = paper.replaceAll(/\s/g, '');
        expect(all.filter((title) => !unspaced.includes(title.replaceAll(/\s/g, '')))).toEqual([]);
        expect(figuresShown.filter((word) => !paper.includes(word))).toEqual([]);
      });
    }
  }

  // The Total closes the report: a sheet that breaks inside a Pelanggan does not carry it.
  test('Ctrl P Umur Piutang dua lembar menulis Total akhir sekali, di lembar terakhir', async ({
    page,
  }) => {
    const total = '7.777.777.777';
    await visit(page, '/sales/receivables-aging', {
      ...reportData.ordinary,
      '/api/v1/reports/receivables-aging': {
        ...receivablesAging,
        customers: receivablesAging.customers,
        totals: { ...receivablesAging.totals, balance: '7777777777' },
      },
    });
    await printInArial(page);
    const sheets = await sheetsOf(await page.pdf({ format: 'A4', preferCSSPageSize: true }));

    expect(sheets.length).toBeGreaterThan(1);
    expect(sheets.map((sheet) => sheet.split(total).length - 1)).toEqual(
      sheets.map((_, index) => (index === sheets.length - 1 ? 1 : 0)),
    );
    // A row group foot is what Chrome once dropped the last rows beside: each is on paper, once.
    const paper = sheets.join('\n');
    for (const { invoices } of receivablesAging.customers) {
      for (const { number } of invoices) {
        expect(paper.split(number), number).toHaveLength(2);
      }
    }
  });
});
