/// <reference lib="dom" />
// What only a real browser can see (spec #262, Testing Decisions): contrast, layout at the two
// desktop widths, motion, fonts, and the look of each kind of page. The API is answered here with
// fixed data, so a run never depends on what the Instance holds or on today's date.
import { readFileSync } from 'node:fs';

import AxeBuilder from '@axe-core/playwright';
import { type Locator, type Page, expect, test } from '@playwright/test';

import { messages } from '../src/lib/messages.ts';
import {
  answer,
  answerHealth,
  brokenFigures,
  clippedText,
  cutTexts,
  faintPlaceholders,
  moving,
  onScreen,
  open,
  openAt,
  pageOverflow,
  printInArial,
  rowSlack,
  busy,
} from './browser.ts';
import {
  type Schemas,
  draft,
  draftLines,
  formOptions,
  huge,
  idr,
  longName,
  me,
  posted,
  submitted,
  unbroken,
  user,
} from './fixtures.ts';
import { journal, note, others, waiting } from './fixtures/documents.ts';
import {
  long,
  longDraft,
  unposted,
  worst,
  worstDraft,
  worstUnposted,
} from './fixtures/invoices.ts';
import {
  aging,
  bankAccount,
  certificates,
  reconciliation,
  unreceived,
} from './fixtures/records.ts';
import { cashAccounts, holding, owed } from './fixtures/responses.ts';
import { visits } from './visits.ts';
import * as cashForms from './fixtures/cashForms.ts';
import * as invoiceForms from './fixtures/invoiceForms.ts';
import * as ownPages from './fixtures/ownPages.ts';
import * as masterData from './fixtures/masters.ts';
import * as reportData from './fixtures/reports.ts';
import * as roleData from './fixtures/roles.ts';
import * as userData from './fixtures/users.ts';
import { reconciliationAnswers } from './fixtures/reconciliation.ts';

const widths = [1200, 1024];
const wcag = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

test.describe('halaman login', () => {
  const submit = (page: Page) => page.getByRole('button', { name: messages.auth.submit });
  const openLogin = (page: Page) => openAt(page, '/login', submit(page));

  for (const width of widths) {
    test(`lolos axe WCAG A/AA pada ${String(width)}px, juga saat menampilkan kesalahan isian`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 800 });
      await openLogin(page);
      expect((await new AxeBuilder({ page }).withTags(wcag).analyze()).violations).toEqual([]);

      await submit(page).click();
      await expect(page.getByText(messages.auth.passwordRequired)).toBeVisible();
      // The message still fades in for a frame or two, which reads as a fainter colour.
      await expect(async () => {
        expect((await new AxeBuilder({ page }).withTags(wcag).analyze()).violations).toEqual([]);
      }).toPass({ timeout: 5000 });
    });

    test(`tidak meluap ke samping dan teksnya utuh pada ${String(width)}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      await openLogin(page);

      expect(await pageOverflow(page)).toBeLessThanOrEqual(0);
      expect(await clippedText(page)).toEqual([]);
    });
  }

  test('huruf dilayani aplikasi sendiri, tanpa permintaan ke server lain', async ({
    page,
    baseURL,
  }) => {
    const requests: string[] = [];
    page.on('request', (request) => requests.push(request.url()));
    await openLogin(page);

    const origin = new URL(baseURL ?? '').origin;
    expect(requests.filter((url) => !url.startsWith(origin) && !url.startsWith('data:'))).toEqual(
      [],
    );
    const loaded = await page.evaluate(() =>
      [...document.fonts].filter((face) => face.status === 'loaded').map((face) => face.family),
    );
    expect(new Set(loaded)).toEqual(new Set(['Source Sans 3 Variable', 'Source Serif 4 Variable']));
  });

  test('memutar ikon tombol yang sedang memproses', async ({ page }) => {
    // The other checks run with reduced motion, which stops every animation.
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await open(page, '/login');
    await page.route('**/api/v1/auth/login', () => undefined);
    await page.getByLabel(messages.auth.emailLabel).fill(user.email);
    await page.getByLabel(messages.auth.passwordLabel, { exact: true }).fill('kata-sandi-uji');
    await submit(page).click();
    const spinner = page.locator('form').getByRole('img', { name: messages.busy });
    await expect(spinner).toBeVisible();

    await expect
      .poll(() => spinner.evaluate((icon) => getComputedStyle(icon).animationName))
      .not.toBe('none');
  });

  test('tidak beranimasi saat perangkat meminta kurangi gerak', async ({ page }) => {
    await open(page, '/login');
    // A login that never answers keeps the button's spinner on screen.
    await page.route('**/api/v1/auth/login', () => undefined);
    await page.getByLabel(messages.auth.emailLabel).fill(user.email);
    await page.getByLabel(messages.auth.passwordLabel, { exact: true }).fill('kata-sandi-uji');
    await submit(page).click();
    await expect(page.locator('form').getByRole('img', { name: messages.busy })).toBeVisible();

    expect(await moving(page)).toEqual([]);
  });

  test('tampil seperti gambar acuan', async ({ page }) => {
    await page.setViewportSize({ width: 1200, height: 800 });
    await openLogin(page);
    await expect(page).toHaveScreenshot('login.png', { animations: 'disabled' });
  });
});

// A dialog is what moves most: it must stand still and still open and close.
test('dialog tetap terbuka dan tertutup saat perangkat meminta kurangi gerak', async ({ page }) => {
  await open(page, '/sales/customers');
  await page.getByRole('button', { name: messages.customers.add }).click();
  const dialog = page.getByRole('dialog', { name: messages.customers.addTitle });
  await expect(dialog).toBeVisible();
  expect(await moving(page)).toEqual([]);

  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
});

// A popup is placed by measuring it, which a transition on every element gets wrong: it then stays
// far outside the window.
test('pilihan dan kalender muncul di dalam jendela saat perangkat meminta kurangi gerak', async ({
  page,
}) => {
  await open(page, '/sales/invoices');

  await page.getByRole('combobox', { name: messages.statusFilter.label }).click();
  await expect(page.locator('.ant-select-dropdown')).toBeInViewport();
  await page.keyboard.press('Escape');

  await page.getByLabel(messages.salesInvoices.invoiceDateFromLabel).click();
  await expect(page.locator('.ant-picker-dropdown')).toBeInViewport();
});

// Leaving the input accepts what was typed and turns the calendar to it, so a click on the
// calendar must not leave it.
test('hari yang diklik di kalender menang atas ketikan yang belum diterima', async ({ page }) => {
  await open(page, '/sales/invoices');
  const from = page.getByLabel(messages.salesInvoices.invoiceDateFromLabel);

  await from.click();
  await from.pressSequentially('5/8/2026');
  await page.getByTitle('2026-04-20').click();

  await expect(from).toHaveValue('20 Apr 2026');
});

// The text and background pairs of #239, each on a page that shows them. Only contrast is held
// here: the rest of axe and the layout checks join with the ticket that finishes each kind of page.
test.describe('kontras teks', () => {
  const pages = [
    ['daftar', '/sales/invoices', messages.documentStatus.VOIDED],
    ['detail', `/sales/invoices/${posted.id}`, messages.settlement.status.PARTIAL],
    ['form', '/sales/invoices/new', messages.documentForm.save],
    ['master', '/sales/customers', messages.customers.inactive],
    [
      'Bukti Potong',
      '/sales/withholding-certificates',
      messages.withholdingCertificates.statuses.PENDING,
    ],
  ] as const;

  for (const [kind, path, shown] of pages) {
    test(`${kind} lolos kontras axe`, async ({ page }) => {
      await openAt(page, path, page.getByText(shown, { exact: true }).first());

      const results = await new AxeBuilder({ page }).withRules(['color-contrast']).analyze();
      expect(results.violations).toEqual([]);
      expect(await faintPlaceholders(page)).toEqual([]);
    });
  }
});

// Rekonsiliasi Bank and Bukti Potong (#286), on the shared page components.
test.describe('Rekonsiliasi Bank dan Bukti Potong', () => {
  const text = messages.bankReconciliations;
  const certificateText = messages.withholdingCertificates;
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
        expect(await page.evaluate(() => window.scrollX)).toBe(0);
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
      expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(500);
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

// The table of a Role is longer than the window, so its column headings stay in sight (#393).
test('kepala kolom tabel izin tetap terlihat saat baris terbawah dicentang', async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 800 });
  await openAt(page, '/settings/roles/new', page.getByRole('heading', { level: 1 }), {
    '/api/v1/me': roleData.manager,
  });
  const last = page.getByRole('checkbox').last();
  await last.check();

  await expect(last).toBeInViewport();
  expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(500);
  const column = page.getByRole('columnheader', { name: messages.roles.actions.void, exact: true });
  await expect(column).toBeInViewport({ ratio: 1 });
});

// What the User page only shows after an action (#394, #395): the dialogs that add and change a
// User, their questions, the Temporary Password, and the change that password forces, with the
// longest name and email.
test.describe('tambah User dan Password sementara', () => {
  const answers = {
    '/api/v1/me': userData.manager,
    '/api/v1/users': userData.list,
    '/api/v1/roles': roleData.worstList,
  };

  const holds = async (page: Page) => {
    await expect(page.locator(busy)).toHaveCount(0);
    // A dialog and its messages still fade in for a frame or two, which reads as fainter.
    await expect(async () => {
      expect((await new AxeBuilder({ page }).withTags(wcag).analyze()).violations).toEqual([]);
    }).toPass({ timeout: 5000 });
    expect(await pageOverflow(page)).toBeLessThanOrEqual(0);
    expect(await clippedText(page)).toEqual([]);
  };

  for (const width of widths) {
    test(`dialog tambah dan Password sementara utuh pada ${String(width)}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      await openAt(page, '/settings/users', page.getByRole('heading', { level: 1 }), answers);
      await page.route('**/api/v1/users', (route) =>
        route.request().method() === 'POST'
          ? route.fulfill({ status: 201, json: userData.added })
          : route.fallback(),
      );
      await page.getByRole('button', { name: messages.users.add }).click();
      const adding = page.getByRole('dialog', { name: messages.users.addTitle });
      await expect(adding.getByLabel(messages.users.nameLabel)).toBeFocused();
      await adding.getByRole('button', { name: messages.users.submit }).click();
      await expect(adding.getByText(messages.users.rolesRequired)).toBeVisible();
      await holds(page);

      await adding.getByLabel(messages.users.nameLabel).fill(userData.added.name);
      await adding.getByLabel(messages.users.emailLabel).fill(userData.added.email);
      await adding.getByRole('checkbox').first().check();
      await adding.getByRole('button', { name: messages.users.submit }).click();
      const secret = page.getByRole('dialog', { name: messages.temporaryPassword.title });
      await expect(
        secret.getByRole('button', { name: messages.temporaryPassword.copy }),
      ).toBeFocused();
      await holds(page);

      await page.keyboard.press('Escape');
      await expect(secret).toBeVisible();
      await secret.getByRole('button', { name: messages.temporaryPassword.done }).click();
      await expect(secret).toBeHidden();
      await expect(page.getByRole('button', { name: messages.users.add })).toBeFocused();
    });

    // Only a browser says whether a question asked from inside a dialog gets the focus, which
    // the dialog holds on to.
    test(`dialog ubah, konfirmasi, dan reset password utuh pada ${String(width)}px`, async ({
      page,
    }) => {
      const [own, other] = userData.list.items;
      await page.setViewportSize({ width, height: 800 });
      await openAt(page, '/settings/users', page.getByRole('heading', { level: 1 }), {
        ...answers,
        '/api/v1/me': { ...userData.manager, id: own.id },
        // The Roles these Users hold, or the form drops them.
        '/api/v1/roles': roleData.list,
      });
      await page.route('**/api/v1/users/*', (route) => route.fulfill({ json: other }));
      await page.route('**/api/v1/users/*/reset-password', (route) =>
        route.fulfill({ json: userData.added }),
      );
      const edit = (name: string) =>
        page.getByRole('button', { name: messages.masterRecords.editRow(name) });
      const cancel = { name: messages.users.cancel, exact: true };

      await edit(own.name).click();
      const mine = page.getByRole('dialog', { name: messages.users.editTitle(own.name) });
      await expect(mine.getByLabel(messages.users.activeLabel)).toBeDisabled();
      await expect(mine.getByText(messages.users.adminRoleSelf)).toBeVisible();
      await holds(page);
      await mine.getByRole('button', cancel).click();
      await expect(mine).toBeHidden();

      await edit(other.name).click();
      const theirs = page.getByRole('dialog', { name: messages.users.editTitle(other.name) });
      await theirs.getByLabel(messages.users.activeLabel).uncheck();
      await theirs.getByRole('button', { name: messages.users.submit }).press('Enter');
      const asked = page.getByRole('tooltip').filter({ hasText: messages.users.deactivateHelp });
      await expect(asked.getByRole('button', cancel)).toBeFocused();
      await holds(page);
      await page.keyboard.press('Tab');
      await page.keyboard.press('Enter');
      await expect(theirs).toBeHidden();
      await expect(edit(other.name)).toBeFocused();

      const reset = page.getByRole('button', { name: messages.users.resetRow(other.name) });
      await reset.press('Enter');
      const question = page.getByRole('tooltip').filter({ hasText: messages.users.resetHelp });
      await expect(question.getByRole('button', cancel)).toBeFocused();
      await holds(page);
      await page.keyboard.press('Tab');
      await page.keyboard.press('Enter');
      const secret = page.getByRole('dialog', { name: messages.temporaryPassword.title });
      await expect(
        secret.getByRole('button', { name: messages.temporaryPassword.copy }),
      ).toBeFocused();
      await secret.getByRole('button', { name: messages.temporaryPassword.done }).click();
      await expect(secret).toBeHidden();
      await expect(reset).toBeFocused();
      await holds(page);
    });

    test(`halaman wajib ganti password utuh pada ${String(width)}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      await openAt(page, '/settings/users', page.getByRole('heading', { level: 1 }), {
        '/api/v1/me': { ...userData.manager, must_change_password: true },
      });
      await expect(page.getByLabel(messages.password.current, { exact: true })).toBeFocused();

      await holds(page);
    });
  }
});

// The list of a Source Document: its title and Buat in the frame, then its filters and table on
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

  for (const [width, margin] of [
    [1440, 40],
    [1199, 24],
  ] as const) {
    test(`filter dan tabel di atas kertas selebar halaman, berpinggir ${String(margin)}px pada ${String(width)}px`, async ({
      page,
    }) => {
      await openList(page, width);
      const content = page.getByRole('main');
      const head = page.getByRole('columnheader').first();

      await expect(content).toHaveCSS('background-color', 'rgb(255, 255, 255)');
      // The strong rule over the column heads runs from one side of the window to the other.
      await expect(head).toHaveCSS('border-top', '1px solid rgb(143, 137, 130)');
      const { x, width: across } = await box(page.getByRole('table'));
      expect([x, x + across]).toEqual([0, width]);
      const title = await box(page.getByRole('heading', { level: 1 }));
      const firstFilter = await box(
        page.locator('form').getByText(messages.salesInvoices.customerLabel, { exact: true }),
      );
      expect([title.x, firstFilter.x]).toEqual([margin, margin]);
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

  /** The bottom border of the box that holds both ends of a range, found from its `from`. */
  const rangeLine = (from: Locator, toLabel: string) =>
    from.evaluate((input, label) => {
      let held = input.parentElement;
      while (held !== null && held.querySelector(`[aria-label="${label}"]`) === null) {
        held = held.parentElement;
      }
      return held === null
        ? ''
        : `${getComputedStyle(held).borderBottomWidth} ${getComputedStyle(held).borderBottomColor}`;
    }, toLabel);

  test('rentang tanggal satu isian dengan satu garis bawah', async ({ page }) => {
    await openList(page, 1440);
    const text = messages.salesInvoices;
    const from = page.getByLabel(text.invoiceDateFromLabel);
    const to = page.getByLabel(text.invoiceDateToLabel);

    expect(await rangeLine(from, text.invoiceDateToLabel)).toBe('1px rgb(143, 137, 130)');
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
    expect(await rangeLine(from, text.invoiceDateToLabel)).toBe('1px rgb(163, 42, 33)');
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
    test(`baris satu baris teks setinggi 44px di ${path}`, async ({ page }) => {
      await page.setViewportSize({ width: 1440, height: 900 });
      await openAt(page, path, page.getByRole('link', { name: code }));

      const row = page.getByRole('row').filter({ has: page.getByRole('link', { name: code }) });
      expect(Math.abs((await box(row)).height - 44)).toBeLessThanOrEqual(1);
    });
  }

  test('status berupa ikon dan teks berwarna, dan dokumen Dibatalkan redup', async ({ page }) => {
    await openList(page, 1440);
    const muted = 'rgb(95, 89, 82)';
    const row = (name: string) =>
      page.getByRole('row').filter({ has: page.getByRole('link', { name }) });
    const posted = row('INV/2026/03/0003');
    const voided = row('INV/2026/03/0004');

    const status = posted.getByText(messages.documentStatus.POSTED, { exact: true });
    await expect(status).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
    await expect(status).toHaveCSS('border-top-width', '0px');
    await expect(status).toHaveCSS('color', 'rgb(46, 98, 54)');
    await expect(status.locator('svg')).toBeVisible();

    await expect(posted.getByRole('link')).toHaveCSS('font-weight', '600');
    await expect(posted.getByText(',00', { exact: true })).toHaveCSS('color', muted);
    await expect(voided.getByRole('cell').nth(1)).toHaveCSS('color', muted);
    await expect(voided.getByRole('deletion')).toHaveCSS('text-decoration-line', 'line-through');
    await expect(posted.getByRole('deletion')).toHaveCount(0);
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

// The detail of a Source Document: its head in the frame, its sheet, and the column beside it.
// Faktur Penjualan is the first document drawn this way.
test.describe('detail dokumen', () => {
  const cycle = messages.sourceDocument(messages.salesInvoices.title);
  const title = (page: Page) => page.getByRole('heading', { level: 1 });
  // Also a cashier, so the head carries Buat Penerimaan: the most it ever holds.
  const cashier = {
    '/api/v1/me': { ...me, permissions: [...me.permissions, 'customer_payment.create'] },
  };
  const openInvoice = async (page: Page, invoice: Schemas['SalesInvoice'], width: number) => {
    await page.setViewportSize({ width, height: 800 });
    await openAt(page, `/sales/invoices/${invoice.id}`, title(page), cashier);
  };
  /** The number and every button of the head: the menu's own entries stand above it. */
  const headParts = (page: Page) => [
    title(page),
    page.getByRole('button', { name: cycle.moreActions }),
    page.getByRole('button', { name: messages.salesInvoices.recordTaxInvoice }),
    page.getByRole('link', { name: messages.reports.print }),
    page.getByRole('link', { name: messages.customerPayments.createFromInvoice }),
  ];
  /** Opens Aksi lain by mouse, and waits for the menu to stop moving. */
  const openMenu = async (page: Page) => {
    await page.getByRole('button', { name: cycle.moreActions }).click();
    await expect(page.locator('.ant-dropdown')).not.toHaveClass(/-(appear|enter)/);
  };
  for (const width of widths) {
    test(`lolos axe WCAG A/AA pada ${String(width)}px`, async ({ page }) => {
      await openInvoice(page, posted, width);

      expect((await new AxeBuilder({ page }).withTags(wcag).analyze()).violations).toEqual([]);
    });

    // Posted without its Faktur Pajak, which has the most buttons.
    test(`nomor dan semua tombol terbaca utuh pada ${String(width)}px`, async ({ page }) => {
      await openInvoice(page, posted, width);

      for (const part of headParts(page)) {
        await onScreen(part);
      }
      expect(await pageOverflow(page)).toBeLessThanOrEqual(0);
      expect(await clippedText(page)).toEqual([]);
    });

    test(`kepala dan judul kolom tetap terlihat saat 60 baris digulir pada ${String(width)}px`, async ({
      page,
    }) => {
      await openInvoice(page, long, width);
      await page.getByRole('cell', { name: '50', exact: true }).scrollIntoViewIfNeeded();

      for (const part of headParts(page)) {
        await onScreen(part);
      }
      await expect(
        page.getByRole('group', { name: messages.settlement.outstandingLabel }),
      ).toBeInViewport({ ratio: 1 });
      const column = page.getByRole('columnheader', {
        name: messages.salesInvoices.amountLabel,
        exact: true,
      });
      await expect(column).toBeInViewport({ ratio: 1 });
      // Under the head, not behind it.
      const head = await title(page).locator('xpath=ancestor::header').boundingBox();
      const below = await column.boundingBox();
      expect(below?.y ?? 0).toBeGreaterThanOrEqual((head?.y ?? 0) + (head?.height ?? 0) - 1);
    });

    test(`data terburuk tidak meluap ke samping pada ${String(width)}px`, async ({ page }) => {
      await openInvoice(page, worst, width);

      expect(await pageOverflow(page)).toBeLessThanOrEqual(0);
      await onScreen(page.getByRole('link', { name: messages.reports.print }));
      // A name with no space turns to the next line instead of pushing the columns out of sight.
      await expect(
        page.getByRole('columnheader', { name: messages.salesInvoices.quantityLabel }),
      ).toBeInViewport({ ratio: 1 });
      expect(
        await page.getByRole('complementary').evaluate((el) => el.scrollWidth - el.clientWidth),
      ).toBeLessThanOrEqual(1);
    });

    const askToPost = async (page: Page) => {
      await page.getByRole('button', { name: cycle.post, exact: true }).click();
      const question = page.getByRole('tooltip');
      await expect(question).toBeVisible();
      await expect(page.locator('.ant-popover')).not.toHaveClass(/-(appear|enter)/);
      return question;
    };

    test(`"Perlu diperiksa" dan konfirmasi Posting lolos axe dan terbaca utuh pada ${String(width)}px`, async ({
      page,
    }) => {
      await openInvoice(page, unposted, width);
      await expect(page.getByRole('region', { name: messages.documentChecks.title })).toBeVisible();
      await onScreen(await askToPost(page));

      expect((await new AxeBuilder({ page }).withTags(wcag).analyze()).violations).toEqual([]);
      expect(await pageOverflow(page)).toBeLessThanOrEqual(0);
      expect(await clippedText(page)).toEqual([]);
    });

    test(`konfirmasi Posting untuk data terburuk tetap utuh pada ${String(width)}px`, async ({
      page,
    }) => {
      await openInvoice(page, worstUnposted, width);
      await onScreen(await askToPost(page));

      expect(await pageOverflow(page)).toBeLessThanOrEqual(0);
    });
  }

  test('nomor di "Perlu diperiksa" membawa ke barisnya, di bawah judul kolom, dan menandainya', async ({
    page,
  }) => {
    await openInvoice(page, unposted, 1200);
    const row = page
      .getByRole('row')
      .filter({ has: page.getByRole('cell', { name: '50', exact: true }) });
    const background = () =>
      row
        .getByRole('cell')
        .first()
        .evaluate((cell) => getComputedStyle(cell).backgroundColor);
    const plain = await background();

    await page.getByRole('button', { name: messages.documentChecks.line(50) }).click();

    await expect(row).toBeFocused();
    await expect(row).toBeInViewport({ ratio: 1 });
    // Under the column titles, which stay under the page's head.
    const column = await page
      .getByRole('columnheader', { name: messages.salesInvoices.amountLabel, exact: true })
      .boundingBox();
    expect((await row.boundingBox())?.y ?? 0).toBeGreaterThanOrEqual(
      (column?.y ?? 0) + (column?.height ?? 0) - 1,
    );
    await expect.poll(background).not.toBe(plain);
    expect((await new AxeBuilder({ page }).withTags(wcag).analyze()).violations).toEqual([]);
  });

  test('menu Aksi lain lolos axe WCAG A/AA, juga saat Void ditunjuk', async ({ page }) => {
    await openInvoice(page, posted, 1200);
    await openMenu(page);
    await expect(page.getByRole('menuitem', { name: cycle.void })).toBeVisible();

    const menu = () => new AxeBuilder({ page }).include('.ant-dropdown').withTags(wcag).analyze();
    expect((await menu()).violations).toEqual([]);

    // Its background fades in.
    const item = page.getByRole('menuitem', { name: cycle.void });
    await item.hover();
    await item.evaluate((node) =>
      Promise.all(node.getAnimations().map((animation) => animation.finished)),
    );
    expect((await menu()).violations).toEqual([]);
  });

  test('alasan Posting ditolak tampil walau halaman sedang digulir jauh', async ({ page }) => {
    await openInvoice(page, unposted, 1200);
    await page.route('**/post', (route) =>
      route.fulfill({
        status: 422,
        json: {
          type: 'about:blank',
          title: 'Unprocessable Entity',
          status: 422,
          code: 'FISCAL_PERIOD_CLOSED',
          errors: [{ field: 'invoice_date', message: 'Periode Fiskal sudah ditutup' }],
        },
      }),
    );
    await page.getByRole('cell', { name: '50', exact: true }).scrollIntoViewIfNeeded();

    await page.getByRole('button', { name: cycle.post, exact: true }).click();
    await page.getByRole('button', { name: cycle.confirmPost }).click();

    const reason = page.getByRole('alert').filter({ hasText: 'Periode Fiskal sudah ditutup' });
    await expect(reason).toBeInViewport({ ratio: 1 });
    // Under the head, not behind it.
    const head = await title(page).locator('xpath=ancestor::header').boundingBox();
    const below = await reason.boundingBox();
    expect(below?.y ?? 0).toBeGreaterThanOrEqual((head?.y ?? 0) + (head?.height ?? 0) - 1);
  });

  // The column of the names must not be what is squeezed between the columns of figures, and
  // making room for it must not push a figure out of sight.
  test('baris muat di lembar pada 1200px dengan kolom Barang/Jasa paling sempit 200px', async ({
    page,
  }) => {
    await openInvoice(page, posted, 1200);
    const head = page.getByRole('columnheader', { name: messages.salesInvoices.itemLabel });
    expect((await head.boundingBox())?.width ?? 0).toBeGreaterThanOrEqual(200);
    const hidden = await head.evaluate((cell) => {
      const scroller = cell.closest('table')?.parentElement;
      return scroller ? scroller.scrollWidth - scroller.clientWidth : undefined;
    });
    expect(hidden).toBe(0);
  });

  // jsdom opens no tab and draws no edge, so how these links behave is held here (#315).
  test.describe('aksi yang membuka halaman lain', () => {
    const at = (path: string) => (url: URL) => url.pathname + url.search === path;
    const invoicePage = at(`/sales/invoices/${posted.id}`);
    const creditNote = {
      name: messages.creditNotes.create,
      form: at(`/sales/credit-notes/new?sales_invoice_id=${posted.id}`),
    };
    const copy = {
      name: messages.salesInvoices.copy,
      form: at(`/sales/invoices/new?copy_of=${posted.id}`),
    };
    const entries = (page: Page) => page.evaluate(() => history.length);
    const item = (page: Page, name: string) => page.getByRole('menuitem', { name });
    const creator = { ...me, permissions: [...me.permissions, 'credit_note.create'] };
    const opened = async (page: Page) => {
      const instead = {
        '/api/v1/me': creator,
        [`/api/v1/sales-invoices/${posted.id}`]: posted,
      };
      // A new tab asks the API too, and a page route answers only its own tab.
      await answer(page.context(), instead);
      await page.setViewportSize({ width: 1200, height: 800 });
      await openAt(page, `/sales/invoices/${posted.id}`, title(page), instead);
    };
    /** `act` opens `form` in a tab of its own, and this one stays on the invoice. */
    async function opensTab(page: Page, form: (url: URL) => boolean, act: () => Promise<unknown>) {
      const [tab] = await Promise.all([page.context().waitForEvent('page'), act()]);
      await expect(tab).toHaveURL(form);
      expect(invoicePage(new URL(page.url()))).toBe(true);
      await tab.close();
    }
    /** `act` opens `form` here, one history entry further, and no menu is left open. */
    async function opensHere(page: Page, form: (url: URL) => boolean, act: () => Promise<unknown>) {
      const before = await entries(page);
      await act();
      await expect(page).toHaveURL(form);
      await expect(page.getByRole('menu')).toBeHidden();
      expect(await entries(page)).toBe(before + 1);
    }

    for (const { name, form } of [creditNote, copy]) {
      test(`${name}: klik di tepi butirnya membuka form di tab yang sama`, async ({ page }) => {
        await opened(page);
        await openMenu(page);

        await opensHere(page, form, () => item(page, name).click({ position: { x: 2, y: 2 } }));
      });

      test(`${name}: Ctrl+klik dan klik tengah membuka tab baru`, async ({ page }) => {
        await opened(page);

        await openMenu(page);
        await opensTab(page, form, () => item(page, name).click({ modifiers: ['ControlOrMeta'] }));
        await page.keyboard.press('Escape');
        await openMenu(page);
        await opensTab(page, form, () => item(page, name).click({ button: 'middle' }));
      });
    }

    /**
     * Enter opens `form` here, with the key itself cancelled: no browser then also clicks the link,
     * or the button the focus goes back to. Chromium hides a second trip to the same address, so
     * the history alone would not show one.
     */
    async function entersOnce(page: Page, form: (url: URL) => boolean) {
      await page.evaluate(() => {
        window.addEventListener('keydown', (event) => {
          document.body.dataset.cancelled = String(event.defaultPrevented);
        });
      });
      await opensHere(page, form, () => page.keyboard.press('Enter'));
      expect(await page.evaluate(() => document.body.dataset.cancelled)).toBe('true');
    }

    /** Opens the menu by keyboard, which leaves the focus on the first item itself. */
    const openByKeyboard = async (page: Page) => {
      await page.getByRole('button', { name: cycle.moreActions }).press('Enter');
      await expect(item(page, creditNote.name)).toBeFocused();
    };

    test('Enter pada butir yang berfokus saat menu dibuka membuka form sekali', async ({
      page,
    }) => {
      await opened(page);
      await openByKeyboard(page);

      await entersOnce(page, creditNote.form);
    });

    test('Enter pada tautan yang dicapai tombol panah membuka form sekali', async ({ page }) => {
      await opened(page);
      await openByKeyboard(page);
      await page.keyboard.press('ArrowDown');
      const link = item(page, copy.name).getByRole('link');
      await expect(link).toBeFocused();
      // The focus ring stays around the whole item, not around the words of its link.
      await expect(link).toHaveCSS('outline-style', 'none');
      const ring = await link.evaluate((el) => {
        const { outlineStyle, width } = getComputedStyle(el, '::after');
        return { outlineStyle, width: parseFloat(width) };
      });
      expect(ring.outlineStyle).toBe('solid');
      expect(ring.width).toBeCloseTo((await item(page, copy.name).boundingBox())?.width ?? 0, 0);

      await entersOnce(page, copy.form);
    });

    test('Ctrl+Enter pada tautan membuka tab baru', async ({ page }) => {
      await opened(page);
      await openByKeyboard(page);
      await page.keyboard.press('ArrowDown');
      await expect(item(page, copy.name).getByRole('link')).toBeFocused();

      await opensTab(page, copy.form, () => page.keyboard.press('ControlOrMeta+Enter'));
      await expect(page.getByRole('button', { name: cycle.moreActions })).toBeFocused();
    });

    test('Ctrl+Enter pada butir yang berfokus saat menu dibuka membuka tab baru', async ({
      page,
    }) => {
      await opened(page);
      await openByKeyboard(page);

      await opensTab(page, creditNote.form, () => page.keyboard.press('ControlOrMeta+Enter'));
    });

    test('jalan keluar di dialog Void yang tertahan juga tautan', async ({ page }) => {
      await opened(page);
      await openMenu(page);
      await item(page, cycle.void).click();
      const way = page.getByRole('dialog').getByRole('link', { name: creditNote.name });

      await opensTab(page, creditNote.form, () => way.click({ modifiers: ['ControlOrMeta'] }));
      await opensTab(page, creditNote.form, () => way.click({ button: 'middle' }));
      await opensHere(page, creditNote.form, () => way.click());
    });
  });

  test('fokus kembali ke Aksi lain setelah dialog Void ditutup', async ({ page }) => {
    await openInvoice(page, posted, 1200);
    const more = page.getByRole('button', { name: cycle.moreActions });

    await more.click();
    await page.getByRole('menuitem', { name: cycle.void }).click();
    const dialog = page.getByRole('dialog');
    // Escape reaches the dialog only once it has finished appearing and taken the focus.
    await expect(dialog).not.toHaveClass(/ant-zoom-appear/);
    await expect(dialog.locator(':focus')).toHaveCount(1);
    await page.keyboard.press('Escape');

    await expect(dialog).toBeHidden();
    await expect(more).toBeFocused();
  });

  test('fokus kembali ke Aksi lain setelah dialog Faktur Pajak ditutup', async ({ page }) => {
    const recorded: Schemas['SalesInvoice'] = {
      ...posted,
      tax_invoice: {
        number: '04002600000012345',
        date: '2026-03-12',
        recorded_at: '2026-03-12T03:00:00Z',
        recorded_by: user,
      },
    };
    await openInvoice(page, posted, 1200);
    await answer(page, { [`/api/v1/sales-invoices/${posted.id}`]: recorded });
    await page.reload();

    await openMenu(page);
    await page.getByRole('menuitem', { name: messages.salesInvoices.recordTaxInvoice }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).not.toHaveClass(/ant-zoom-appear/);
    await expect(dialog.locator(':focus')).toHaveCount(1);
    await page.keyboard.press('Escape');

    await expect(dialog).toBeHidden();
    await expect(page.getByRole('button', { name: cycle.moreActions })).toBeFocused();
  });

  test('tampil seperti gambar acuan', async ({ page }) => {
    await openInvoice(page, posted, 1200);
    await expect(page).toHaveScreenshot('detail.png', { animations: 'disabled', fullPage: true });
  });
});

// The other Sales documents, those of Kas & Bank, and Jurnal Umum, drawn the same way.
test.describe('detail dokumen lain', () => {
  const cycle = messages.sourceDocument('');
  const title = (page: Page) => page.getByRole('heading', { level: 1 });
  const openOther = async (page: Page, path: string, width: number) => {
    await page.setViewportSize({ width, height: 800 });
    await openAt(page, path, title(page));
  };

  for (const { path, print } of others) {
    const kind = path.split('/')[2] ?? path;
    for (const width of widths) {
      test(`${kind} lolos axe WCAG A/AA pada ${String(width)}px`, async ({ page }) => {
        await openOther(page, path, width);

        expect((await new AxeBuilder({ page }).withTags(wcag).analyze()).violations).toEqual([]);
      });

      test(`${kind}: nomor dan semua tombol terbaca utuh pada ${String(width)}px`, async ({
        page,
      }) => {
        await openOther(page, path, width);

        const parts = [
          title(page),
          page.getByRole('button', { name: cycle.moreActions }),
          ...(print ? [page.getByRole('link', { name: messages.reports.print })] : []),
        ];
        for (const part of parts) {
          await expect(part).toBeInViewport({ ratio: 1 });
          expect(await part.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(
            1,
          );
        }
        expect(await pageOverflow(page)).toBeLessThanOrEqual(0);
        expect(await clippedText(page)).toEqual([]);
        // A title wider than its column runs under the next one.
        const cut = await page
          .locator('th')
          .evaluateAll((cells) =>
            cells
              .filter((cell) => cell.scrollWidth > cell.clientWidth)
              .map((cell) => cell.textContent),
          );
        expect(cut).toEqual([]);
      });
    }
  }

  for (const { path } of waiting) {
    const kind = path.split('/')[2] ?? path;
    for (const width of widths) {
      test(`${kind} Diajukan: judul dan tombolnya terbaca utuh pada ${String(width)}px`, async ({
        page,
      }) => {
        await openOther(page, path, width);

        for (const part of [
          title(page),
          page.getByRole('button', { name: cycle.post, exact: true }),
          page.getByRole('button', { name: cycle.returnToDraft }),
        ]) {
          await expect(part).toBeInViewport({ ratio: 1 });
          expect(await part.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(
            1,
          );
        }
        expect(await pageOverflow(page)).toBeLessThanOrEqual(0);
        expect(await clippedText(page)).toEqual([]);
      });
    }
  }

  // #238: a table that scrolls sideways has no link in every row to carry the keyboard into it.
  test('tabel baris yang lebar bisa difokus dan digulir dengan papan ketik', async ({ page }) => {
    // A Faktur with the longest names and amounts, whose columns cannot fit.
    await openOther(page, `/sales/invoices/${worst.id}`, 1200);
    const lines = page.getByRole('group', { name: messages.documentForm.linesTitle });
    await expect(lines).toHaveCount(1);
    const scrolled = () => lines.evaluate((el) => el.scrollLeft);
    expect(await scrolled()).toBe(0);

    await lines.focus();
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');

    await expect.poll(scrolled).toBeGreaterThan(0);
    expect(await pageOverflow(page)).toBeLessThanOrEqual(0);
  });

  test('tabel baris yang muat tidak menambah perhentian Tab', async ({ page }) => {
    await openOther(page, `/sales/credit-notes/${note.id}`, 1440);

    await expect(page.getByRole('group', { name: messages.documentForm.linesTitle })).toHaveCount(
      0,
    );
  });
});

// The frame every page behind a Session shares: the menu across the top and the way back up. Seen
// here on a detail page, which shows all of it.
test.describe('kerangka halaman', () => {
  const nav = messages.nav;
  const modules = [nav.sales, nav.cashAndBank, nav.finance, nav.reports, nav.settings];
  const menu = (page: Page) => page.getByRole('navigation', { name: nav.menu });
  const openDetail = (page: Page) =>
    openAt(page, `/sales/invoices/${posted.id}`, page.getByRole('heading', { level: 1 }));

  /** The frame's own text and controls that fall outside the window. */
  function outside(part: Locator) {
    return part.locator('a, button, span').evaluateAll((elements) =>
      elements
        .filter((element) => {
          const box = element.getBoundingClientRect();
          return (
            box.left < 0 ||
            box.right > document.documentElement.clientWidth ||
            element.scrollWidth > element.clientWidth + 1
          );
        })
        // An inline box has no width of its own to run past.
        .filter((element) => getComputedStyle(element).display !== 'inline')
        .map((element) => element.textContent),
    );
  }

  for (const width of widths) {
    test(`semua entri menu terjangkau dan utuh pada ${String(width)}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      await openDetail(page);

      await expect(menu(page).getByRole('link', { name: nav.home })).toBeInViewport({ ratio: 1 });
      for (const module of modules) {
        await menu(page).getByRole('button', { name: module }).click();
        const panel = menu(page).getByRole('group', { name: module });
        await expect(panel).toBeInViewport({ ratio: 1 });
        expect(await outside(panel)).toEqual([]);
      }
      expect(await outside(page.getByRole('banner'))).toEqual([]);
      // The menu and what stands at its right share one row.
      const middle = async (part: Locator) => {
        const box = await part.boundingBox();
        return (box?.y ?? 0) + (box?.height ?? 0) / 2;
      };
      const home = await middle(menu(page).getByRole('link', { name: nav.home }));
      const account = await middle(page.getByRole('button', { name: user.email }));
      expect(Math.abs(account - home)).toBeLessThan(5);
    });

    test(`menu dan remah roti lolos axe WCAG A/AA pada ${String(width)}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      await openDetail(page);
      await menu(page).getByRole('button', { name: nav.sales }).click();
      await expect(menu(page).getByRole('group', { name: nav.sales })).toBeVisible();

      const results = await new AxeBuilder({ page })
        .include('header')
        .include(`nav[aria-label="${nav.breadcrumb}"]`)
        .withTags(wcag)
        .analyze();
      expect(results.violations).toEqual([]);
      expect(await moving(page)).toEqual([]);
    });
  }

  test('di bawah 1024px menu ada di balik satu tombol', async ({ page }) => {
    await page.setViewportSize({ width: 1023, height: 800 });
    await openDetail(page);

    await expect(menu(page).getByRole('button')).toHaveText([nav.menuButton]);
    await menu(page).getByRole('button').click();
    const drawer = page.getByRole('dialog');
    for (const module of modules) {
      await expect(drawer.getByRole('heading', { name: module })).toBeVisible();
    }
    // The drawer is drawn outside the frame: its entries carry the menu's own look all the same.
    const home = drawer
      .getByRole('navigation', { name: nav.menu })
      .getByRole('link', { name: nav.home });
    // A flex item of the column it is in: unstyled, it would be an inline link.
    await expect(home).toHaveCSS('display', 'flex');
    expect(
      (await new AxeBuilder({ page }).include('.ant-drawer').withTags(wcag).analyze()).violations,
    ).toEqual([]);
  });

  test('tautan lewati ke isi muncul saat difokus dan menuju isi', async ({ page }) => {
    // A list opens with nothing in focus; a document's page starts from its title.
    await openAt(page, '/sales/invoices', page.getByRole('table'));
    const skip = page.getByRole('link', { name: nav.skip });
    await expect(skip).not.toBeInViewport();

    await page.keyboard.press('Tab');
    await expect(skip).toBeFocused();
    await expect(skip).toBeInViewport({ ratio: 1 });
    await page.keyboard.press('Enter');

    await expect(page.getByRole('main')).toBeFocused();
  });

  test('menu lain redup, yang sedang dibuka dan inisial User berwarna kuningan', async ({
    page,
  }) => {
    await openDetail(page);
    const brass = 'rgb(220, 189, 132)';

    await expect(menu(page).getByRole('button', { name: nav.sales })).toHaveCSS('color', brass);
    await expect(menu(page).getByRole('link', { name: nav.home })).toHaveCSS(
      'color',
      'rgb(196, 187, 177)',
    );
    await expect(page.getByRole('button', { name: user.email }).locator('.ant-avatar')).toHaveCSS(
      'background-color',
      brass,
    );
  });

  test('tampil seperti gambar acuan', async ({ page }) => {
    await page.setViewportSize({ width: 1200, height: 800 });
    await openDetail(page);
    // Only the frame: the content under it is redrawn by the tickets of each kind of page.
    const content = await page.getByRole('main').boundingBox();
    await expect(page).toHaveScreenshot('kerangka.png', {
      animations: 'disabled',
      clip: { x: 0, y: 0, width: 1200, height: content?.y ?? 0 },
    });

    await menu(page).getByRole('button', { name: nav.sales }).click();
    await expect(menu(page).getByRole('group', { name: nav.sales })).toHaveScreenshot(
      'menu-penjualan.png',
      { animations: 'disabled' },
    );
  });
});

// The two dialogs a key opens. Where the focus goes back to is only read here: a closing
// animation never ends in the page tests.
test.describe('pencarian dan daftar pintasan', () => {
  const search = (page: Page) => page.getByRole('combobox', { name: messages.search.title });
  const list = (page: Page) => page.getByRole('dialog', { name: messages.shortcuts.title });
  const openList = (page: Page) =>
    openAt(page, '/sales/customers', page.getByRole('cell', { name: 'SINAR', exact: true }));

  for (const width of widths) {
    test(`lolos axe WCAG A/AA dan utuh pada ${String(width)}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      await openList(page);
      const violations = async () =>
        (await new AxeBuilder({ page }).include('[role="dialog"]').withTags(wcag).analyze())
          .violations;

      await page.keyboard.press('Control+k');
      await expect(search(page)).toBeFocused();
      expect(await violations()).toEqual([]);
      expect(await clippedText(page)).toEqual([]);
      await page.keyboard.press('Escape');

      await page.keyboard.press('?');
      await expect(list(page)).toBeVisible();
      expect(await violations()).toEqual([]);
      expect(await clippedText(page)).toEqual([]);
    });
  }

  test('pencarian terbuka di atas dialog, dan fokus kembali ke isian asalnya', async ({ page }) => {
    await openList(page);
    await page.getByRole('button', { name: messages.customers.add }).click();
    const name = page
      .getByRole('dialog', { name: messages.customers.addTitle })
      .getByLabel(messages.customers.nameLabel, { exact: true });
    await name.fill('PT Baru');

    await page.keyboard.press('Control+k');
    await expect(search(page)).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(name).toBeFocused();

    // Leaving the changed dialog asks first; staying gives the field its focus back.
    await page.keyboard.press('Control+k');
    await search(page).fill(messages.nav.salesInvoices);
    await page.keyboard.press('Enter');
    await page.getByRole('button', { name: messages.unsavedChanges.stay }).click();

    await expect(name).toBeFocused();
    await expect(name).toHaveValue('PT Baru');
    await expect(page).toHaveURL(/\/sales\/customers$/);
  });

  test('pencarian menutupi konfirmasi Posting yang sedang terbuka', async ({ page }) => {
    await openAt(page, `/sales/invoices/${submitted.id}`, page.getByRole('heading', { level: 1 }));
    await page
      .getByRole('button', {
        name: messages.sourceDocument(messages.salesInvoices.title).post,
        exact: true,
      })
      .click();
    const question = page.getByRole('tooltip');
    await expect(question).toBeVisible();
    const confirm = question.getByRole('button').last();
    const covered = () =>
      confirm.evaluate((button) => {
        const box = button.getBoundingClientRect();
        const top = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
        return !button.contains(top);
      });
    // The popup is placed a frame after it shows.
    await expect.poll(covered).toBe(false);

    await page.keyboard.press('Control+k');
    await expect(search(page)).toBeFocused();

    await expect.poll(covered).toBe(true);
  });

  test('daftar pintasan dibuka dari menu User dan fokus kembali ke tombolnya', async ({ page }) => {
    await openList(page);
    const account = page.getByRole('button', { name: user.email });

    await account.click();
    await page.getByRole('menuitem', { name: messages.shortcuts.title }).click();
    await expect(list(page)).toBeVisible();
    await page.keyboard.press('Escape');

    await expect(list(page)).toBeHidden();
    await expect(account).toBeFocused();
  });

  test('daftar pintasan dari tombol bantuan mengembalikan fokus ke tombolnya', async ({ page }) => {
    await openList(page);
    const help = page.getByRole('button', { name: messages.shortcuts.title });

    await help.click();
    await expect(list(page)).toBeVisible();
    await page.keyboard.press('Escape');

    await expect(list(page)).toBeHidden();
    await expect(help).toBeFocused();
  });

  test('halaman yang dipilih terbuka dengan fokus di isinya', async ({ page }) => {
    await openList(page);

    await page.keyboard.press('Control+k');
    await search(page).fill(messages.nav.salesInvoices);
    await page.keyboard.press('Enter');

    await expect(page).toHaveURL(/\/sales\/invoices$/);
    await expect(page.getByRole('main')).toBeFocused();
  });
});

// The form of a document with lines, on the grid and bar Faktur Penjualan is first to use.
test.describe('form dokumen', () => {
  const text = messages.salesInvoices;
  const shared = messages.documentForm;
  const bar = (page: Page) => page.getByRole('group', { name: shared.barLabel });
  const lines = (page: Page) => page.getByRole('table', { name: shared.linesTitle });
  const rows = (page: Page) => lines(page).locator('tbody tr');
  const columnName = (page: Page) =>
    lines(page).getByRole('columnheader', { name: text.quantityLabel });
  // Who writes the documents as well as reads them, so each form is offered with both buttons.
  const writer: Schemas['Me'] = {
    ...me,
    permissions: [
      ...me.permissions,
      'sales_invoice.submit',
      'manual_journal.create',
      'cash_disbursement.create',
      'cash_transfer.create',
      'opening_receivable.create',
    ],
  };
  const asWriter = { '/api/v1/me': writer };
  /** The column names wider than their column, which would run into the next one. */
  const spilledNames = (page: Page) =>
    lines(page)
      .locator('thead th')
      .evaluateAll((all) =>
        all.filter((each) => each.scrollWidth > each.clientWidth).map((each) => each.textContent),
      );
  /** Where the words of `part` end; its box may be wider than they are. */
  const rightOfWords = (part: Locator) =>
    part.evaluate((element) => {
      const range = document.createRange();
      range.selectNodeContents(element);
      return range.getBoundingClientRect().right;
    });
  const openForm = async (page: Page, width: number, id = draft.id) => {
    await page.setViewportSize({ width, height: 900 });
    await openAt(
      page,
      `/sales/invoices/${id}/edit`,
      page.getByText(shared.save, { exact: true }),
      asWriter,
    );
  };
  /** Whether nothing lies over the middle of `part`, such as the bar or the column names. */
  const uncovered = (part: Locator) =>
    part.evaluate((element) => {
      const box = element.getBoundingClientRect();
      const top = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
      return top !== null && (element === top || element.contains(top));
    });

  for (const width of widths) {
    test(`lolos axe WCAG A/AA pada ${String(width)}px`, async ({ page }) => {
      await openForm(page, width);

      expect((await new AxeBuilder({ page }).withTags(wcag).analyze()).violations).toEqual([]);
      await bar(page).getByRole('button', { name: shared.save }).focus();
      expect(await faintPlaceholders(page)).toEqual([]);
    });

    test(`setiap baris dokumen setinggi teksnya, tanpa yang terpotong, pada ${String(width)}px`, async ({
      page,
    }) => {
      await openForm(page, width);

      await expect(rows(page)).toHaveCount(draftLines.length);
      expect(Math.max(...(await rowSlack(rows(page))))).toBeLessThanOrEqual(10);
      expect(await cutTexts(rows(page))).toEqual([]);
      expect(await pageOverflow(page)).toBeLessThanOrEqual(0);
      expect(await spilledNames(page)).toEqual([]);
      // The sums under the grid stand under the Jumlah column.
      const jumlah = rows(page).first().locator('output').last();
      expect(await rightOfWords(page.getByLabel(text.subtotalLabel))).toBeCloseTo(
        await rightOfWords(jumlah),
        0,
      );
      // Below 1200px a long name is cut inside its isian, which says it whole on hover.
      const cut = (await clippedText(page)).filter(
        (part) => width >= 1200 || !draftLines.some(({ item }) => item.name === part),
      );
      expect(cut).toEqual([]);
      for (const [index, { item }] of draftLines.entries()) {
        await expect(rows(page).nth(index).getByTitle(item.name)).not.toHaveCount(0);
      }
    });
  }

  for (const width of [1440, ...widths]) {
    test(`Deskripsi panjang turun baris di selnya, sejajar baris pertama, pada ${String(width)}px`, async ({
      page,
    }) => {
      await openForm(page, width);
      const description = page.getByRole('textbox', {
        name: shared.inLine(text.descriptionLabel, 1),
      });
      const quantity = page.getByRole('textbox', { name: shared.inLine(text.quantityLabel, 1) });
      const height = async () => (await description.boundingBox())?.height ?? 0;

      // A short one is a single line, as tall as the isian beside it.
      await description.fill('Jasa');
      const single = await height();
      expect(single).toBe((await quantity.boundingBox())?.height);
      // It grows while it is typed in.
      await description.pressSequentially(' pengamanan gudang Desember 2026');
      await expect(description).toHaveValue('Jasa pengamanan gudang Desember 2026');
      expect(await cutTexts(rows(page))).toEqual([]);
      expect((await quantity.boundingBox())?.y).toBe((await description.boundingBox())?.y);
      // A new line typed or pasted stays out, and the caret where it was.
      await description.press('Shift+Enter');
      await description.press('ArrowLeft');
      await page.keyboard.insertText('\n');
      await page.keyboard.type('.');
      await expect(description).toHaveValue('Jasa pengamanan gudang Desember 202 .6');
      await description.fill('Jasa');
      await expect.poll(height).toBe(single);
    });
  }

  test('tempelan berbaris-baris masuk sebagai satu baris dan bisa diurungkan dengan Ctrl+Z', async ({
    context,
    page,
  }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await openForm(page, 1200);
    const description = page.getByRole('textbox', {
      name: shared.inLine(text.descriptionLabel, 1),
    });
    await description.fill('');
    await description.pressSequentially('ac');
    await description.press('ArrowLeft');
    // As a cell copied from a spreadsheet: a line break inside it and one after it.
    await page.evaluate(() => navigator.clipboard.writeText('b\r\nb\r\n'));

    await page.keyboard.press('Control+V');

    await expect(description).toHaveValue('ab b c');
    await page.keyboard.press('Control+Z');
    await expect(description).toHaveValue('ac');
  });

  test('Deskripsi diukur ulang saat jendela menyempit', async ({ page }) => {
    await openForm(page, 1440);
    await page.setViewportSize({ width: 1024, height: 900 });

    await expect.poll(() => cutTexts(rows(page))).toEqual([]);
    expect(Math.max(...(await rowSlack(rows(page))))).toBeLessThanOrEqual(10);
  });

  test('Total dan tombol simpan terlihat, dan kepala kolom tetap, pada 60 baris', async ({
    page,
  }) => {
    await openForm(page, 1200, longDraft.id);
    await expect(rows(page)).toHaveCount(60);
    const inBar = [
      bar(page).getByLabel(text.totalLabel),
      bar(page).getByRole('button', { name: shared.save }),
      bar(page).getByRole('button', { name: shared.saveAndSubmit }),
    ];

    for (const part of inBar) {
      await expect(part).toBeInViewport({ ratio: 1 });
    }
    await rows(page).nth(40).scrollIntoViewIfNeeded();
    await expect(columnName(page)).toBeInViewport({ ratio: 1 });
    expect(await uncovered(columnName(page))).toBe(true);
    for (const part of inBar) {
      await expect(part).toBeInViewport({ ratio: 1 });
      expect(await uncovered(part)).toBe(true);
    }
  });

  test('simpan yang gagal memfokuskan isian yang tidak tertutup bilah atau kepala kolom', async ({
    page,
  }) => {
    await openForm(page, 1200, longDraft.id);
    const quantity = page.getByRole('textbox', { name: shared.inLine(text.quantityLabel, 30) });
    await quantity.fill('');
    // In the window already, but under the bar: a browser left to itself would not scroll to it.
    await quantity.evaluate((field) => {
      window.scrollBy(0, field.getBoundingClientRect().top - (window.innerHeight - 50));
    });
    expect(await uncovered(quantity)).toBe(false);

    await bar(page).getByRole('button', { name: shared.save }).click();

    await expect(quantity).toBeFocused();
    await expect(bar(page).getByRole('alert')).toHaveText(shared.errorCount(1));
    await expect.poll(() => uncovered(quantity)).toBe(true);
  });

  test('bilah berada di kaki jendela juga pada form yang pendek', async ({ page }) => {
    await openForm(page, 1200);
    // Taller than the form.
    await page.setViewportSize({ width: 1200, height: 1400 });

    const box = await bar(page).boundingBox();
    expect((box?.y ?? 0) + (box?.height ?? 0)).toBeCloseTo(1400, 0);
  });

  for (const width of widths) {
    test(`data terburuk tidak melebarkan halaman atau menutupi tombol pada ${String(width)}px`, async ({
      page,
    }) => {
      await openForm(page, width, worstDraft.id);
      await expect(rows(page)).toHaveCount(60);

      expect(await pageOverflow(page)).toBeLessThanOrEqual(0);
      expect(await spilledNames(page)).toEqual([]);
      expect(Math.max(...(await rowSlack(rows(page))))).toBeLessThanOrEqual(10);
      // A Deskripsi of 100 characters without a space is read whole, and widens nothing.
      expect(await cutTexts(rows(page))).toEqual([]);
      expect(
        await lines(page).evaluate(
          (table) => table.scrollWidth - (table.parentElement?.clientWidth ?? 0),
        ),
      ).toBeLessThanOrEqual(0);
      for (const part of [
        bar(page).getByLabel(text.totalLabel),
        bar(page).getByRole('button', { name: shared.save }),
        bar(page).getByRole('button', { name: shared.saveAndSubmit }),
      ]) {
        await expect(part).toBeInViewport({ ratio: 1 });
      }
      // A price and a Jumlah of 13 digits are read whole.
      const cut = await rows(page)
        .locator('output, input[inputmode="decimal"]')
        .evaluateAll((all) => all.filter((each) => each.scrollWidth > each.clientWidth).length);
      expect(cut).toBe(0);
    });
  }

  for (const width of widths) {
    test(`Termin dan alamat tanpa spasi tidak melebarkan halaman pada ${String(width)}px`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 900 });
      const [offered] = formOptions.customers;
      await openAt(
        page,
        `/sales/invoices/${worstDraft.id}/edit`,
        page.getByText(shared.save, { exact: true }),
        {
          ...asWriter,
          '/api/v1/sales-invoices/form-options': {
            ...formOptions,
            customers: [
              {
                ...offered,
                billing_address: unbroken.repeat(3),
                payment_term: { ...offered.payment_term, name: unbroken },
              },
            ],
          },
        },
      );
      const panel = page.getByRole('region', { name: text.termTitle });
      await expect(panel).toContainText(unbroken);

      expect(await pageOverflow(page)).toBeLessThanOrEqual(0);
      expect(
        await panel.evaluate((element) => element.scrollWidth - element.clientWidth),
      ).toBeLessThanOrEqual(0);
    });

    test(`salinan dengan yang nonaktif bernama tanpa spasi tetap utuh pada ${String(width)}px`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 900 });
      await openAt(
        page,
        `/sales/invoices/new?copy_of=${worstDraft.id}`,
        page.getByText(shared.save, { exact: true }),
        {
          ...asWriter,
          '/api/v1/sales-invoices/form-options': {
            currency: idr,
            customers: [],
            items: [],
            tax_codes: [],
            cost_centers: [],
          },
        },
      );
      await expect(
        page.getByRole('region', { name: text.copiedFrom(worstDraft.draft_code) }),
      ).toBeVisible();

      expect(await pageOverflow(page)).toBeLessThanOrEqual(0);
      expect((await new AxeBuilder({ page }).withTags(wcag).analyze()).violations).toEqual([]);
    });
  }

  test('form tanpa satu pun pilihan tetap utuh', async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 900 });
    await openAt(page, '/sales/invoices/new', page.getByText(shared.save, { exact: true }), {
      ...asWriter,
      '/api/v1/sales-invoices/form-options': {
        currency: idr,
        customers: [],
        items: [],
        tax_codes: [],
        cost_centers: [],
      },
    });
    await rows(page).getByRole('button').click();

    await expect(rows(page)).toHaveCount(0);
    await expect(columnName(page)).toBeInViewport({ ratio: 1 });
    await expect(bar(page).getByLabel(text.totalLabel)).toHaveText('0,00');
    expect(await pageOverflow(page)).toBeLessThanOrEqual(0);
  });

  // A Form drew each output below its label (#230).
  const totals = [
    ['Faktur Penjualan', `/sales/invoices/${draft.id}/edit`],
    ['Jurnal Umum', '/finance/manual-journals/new'],
    ['Kas Keluar', '/cash-bank/disbursements/new'],
    ['Transfer Kas/Bank', '/cash-bank/transfers/new'],
    ['Saldo Awal Piutang', '/sales/opening-receivables/new'],
  ] as const;
  for (const [kind, path] of totals) {
    test(`label dan angka total ${kind} sebaris, angkanya rata kanan`, async ({ page }) => {
      await page.setViewportSize({ width: 1200, height: 900 });
      await openAt(page, path, page.getByText(shared.save, { exact: true }), asWriter);

      const measured = await page.locator('form output[aria-labelledby]').evaluateAll((outputs) =>
        outputs.map((output) => {
          // Where the words are drawn: a flex row stretches the boxes themselves to one height.
          const drawn = (element: Element | null) => {
            const range = document.createRange();
            if (element !== null) {
              range.selectNodeContents(element);
            }
            return range.getBoundingClientRect();
          };
          const amount = drawn(output);
          const named = drawn(
            document.getElementById(output.getAttribute('aria-labelledby') ?? ''),
          );
          return {
            apart: Math.abs(named.bottom - amount.bottom),
            after: named.right <= amount.left,
            // The bar's Total ends where its buttons begin; the others share one right edge.
            right:
              output.closest('[role="group"]') === null
                ? Math.round(output.getBoundingClientRect().right)
                : undefined,
          };
        }),
      );
      expect(measured.length).toBeGreaterThan(0);
      for (const { apart, after } of measured) {
        expect(apart).toBeLessThanOrEqual(8);
        expect(after).toBe(true);
      }
      expect(
        new Set(measured.flatMap(({ right }) => (right === undefined ? [] : [right]))).size,
      ).toBeLessThanOrEqual(1);
    });
  }

  test('faktur lima baris diisi dan diajukan hanya dengan papan ketik', async ({ page }) => {
    const created = `/api/v1/sales-invoices/${draft.id}`;
    const sent: string[] = [];
    page.on('request', (request) => {
      if (request.method() !== 'GET') {
        sent.push(`${request.method()} ${new URL(request.url()).pathname}`);
      }
    });
    await openAt(page, '/sales/invoices/new', page.getByText(shared.save, { exact: true }), {
      ...asWriter,
      '/api/v1/sales-invoices': draft,
      [`${created}/submit`]: { ...submitted, id: draft.id },
      [created]: { ...submitted, id: draft.id },
    });
    const [buyer] = formOptions.customers;
    const [sold] = formOptions.items;
    const focused = (name: string) => expect(page.locator(':focus')).toHaveAccessibleName(name);
    const press = (key: string) => page.keyboard.press(key);
    await page.getByRole('combobox', { name: text.customerLabel }).focus();

    await page.keyboard.type(buyer.name);
    await press('Enter');
    for (const label of [text.invoiceDateLabel, text.customerReferenceLabel, text.notesLabel]) {
      await focused(label);
      await press('Enter');
    }
    for (let line = 1; line <= 5; line += 1) {
      await focused(shared.inLine(text.itemLabel, line));
      await page.keyboard.type(sold.name);
      // Tab takes what was typed and moves on, with one press.
      await press('Tab');
      await focused(shared.inLine(text.descriptionLabel, line));
      await press('Enter');
      await page.keyboard.type(String(line));
      await press('Enter');
      await page.keyboard.type('1000000');
      await press('Enter');
      await focused(shared.inLine(text.taxCodeLabel, line));
      await press('Enter');
      await focused(shared.inLine(text.costCenterLabel, line));
      if (line < 5) {
        await press('Enter');
      }
    }
    expect(sent).toEqual([]);
    await expect(rows(page)).toHaveCount(5);
    await press('Control+Enter');

    await expect(page).toHaveURL(new RegExp(`/sales/invoices/${draft.id}$`));
    expect(sent).toEqual(['POST /api/v1/sales-invoices', `POST ${created}/submit`]);
  });

  test('Tab selalu pindah dengan satu tekan, juga dari tanggal', async ({ page }) => {
    await openForm(page, 1200);
    const date = page.getByLabel(text.invoiceDateLabel);
    await date.click();

    await page.keyboard.press('Tab');

    await expect(page.getByLabel(text.customerReferenceLabel)).toBeFocused();
  });

  test('tampil seperti gambar acuan', async ({ page }) => {
    await openForm(page, 1200);
    await expect(page).toHaveScreenshot('form.png', { animations: 'disabled' });
  });
});

// The other forms use the same cards, grid and bar (#278, #279). A Kas Keluar of 60 worst-case
// lines stands for Kas Masuk too, which one module declares the columns of.
test.describe('form Kas & Bank, Jurnal Umum, dan Saldo Awal Piutang', () => {
  const shared = messages.documentForm;
  const bar = (page: Page) => page.getByRole('group', { name: shared.barLabel });
  const { instead, creator, worstDisbursement, worstJournal, worstOpening } = cashForms;
  const openForm = async (page: Page, width: number, path: string) => {
    await page.setViewportSize({ width, height: 900 });
    await openAt(page, path, page.getByText(shared.save, { exact: true }), instead);
  };

  const gridForms = [
    ['Kas Keluar', `/cash-bank/disbursements/${worstDisbursement.id}/edit`],
    ['Jurnal Umum', `/finance/manual-journals/${worstJournal.id}/edit`],
    ['Saldo Awal Piutang', `/sales/opening-receivables/${worstOpening.id}/edit`],
  ] as const;
  const forms = [
    ...gridForms,
    ['Transfer Kas/Bank', '/cash-bank/transfers/new'],
    ['Pengembalian Dana', '/sales/customer-refunds/new'],
  ] as const;

  for (const width of widths) {
    for (const [kind, path] of forms) {
      test(`${kind} lolos axe, tidak bergulir ke samping, dan bilahnya terlihat pada ${String(width)}px`, async ({
        page,
      }) => {
        await openForm(page, width, path);

        expect((await new AxeBuilder({ page }).withTags(wcag).analyze()).violations).toEqual([]);
        expect(await pageOverflow(page)).toBeLessThanOrEqual(0);
        for (const name of [shared.save, shared.saveAndSubmit]) {
          await expect(bar(page).getByRole('button', { name })).toBeInViewport({ ratio: 1 });
        }
      });
    }
  }

  for (const width of widths) {
    test(`Jurnal Umum yang belum seimbang terlihat di bilah, dan isian yang difokus tidak tertutup pada ${String(width)}px`, async ({
      page,
    }) => {
      const text = messages.manualJournals;
      await openForm(page, width, `/finance/manual-journals/${worstJournal.id}/edit`);

      for (const part of [
        bar(page).getByLabel(text.differenceLabel),
        bar(page).getByText(text.heavier(text.side.CREDIT)),
      ]) {
        await expect(part).toBeInViewport({ ratio: 1 });
      }

      const amount = page.getByRole('textbox', { name: shared.inLine(text.amountLabel, 30) });
      // In the window already, but under the bar.
      await amount.evaluate((field) => {
        window.scrollBy(0, field.getBoundingClientRect().top - (window.innerHeight - 50));
      });
      await amount.focus();

      await expect
        .poll(() =>
          amount.evaluate((field) => {
            const box = field.getBoundingClientRect();
            const bottom = document.elementFromPoint(box.x + box.width / 2, box.bottom - 2);
            return bottom !== null && field.contains(bottom);
          }),
        )
        .toBe(true);
    });
  }

  for (const [kind, path] of gridForms) {
    test(`baris ${kind} setinggi teksnya pada 1200px, juga untuk data terburuk`, async ({
      page,
    }) => {
      await openForm(page, 1200, path);
      const grid = page.getByRole('table', { name: shared.linesTitle });
      const rows = grid.locator('tbody tr');
      await expect(rows).toHaveCount(60);

      expect(Math.max(...(await rowSlack(rows)))).toBeLessThanOrEqual(10);
      expect(await cutTexts(rows)).toEqual([]);
      // A column name wider than its column would run into the next one.
      const spilled = await grid
        .locator('thead th')
        .evaluateAll((all) => all.filter((each) => each.scrollWidth > each.clientWidth).length);
      expect(spilled).toBe(0);
      // An amount of 13 digits and a date are read whole.
      const cut = await rows
        .locator('input[inputmode="decimal"], .ant-picker input')
        .evaluateAll((all) => all.filter((each) => each.scrollWidth > each.clientWidth).length);
      expect(cut).toBe(0);
    });
  }

  // A text area is as tall as its placeholder needs while it is empty.
  for (const width of widths) {
    for (const [kind, path] of [
      ['Faktur Penjualan', '/sales/invoices/new'],
      ['Kas Keluar', '/cash-bank/disbursements/new'],
      ['Jurnal Umum', '/finance/manual-journals/new'],
      ['Saldo Awal Piutang', '/sales/opening-receivables/new'],
    ] as const) {
      test(`baris ${kind} yang kosong setinggi satu isian pada ${String(width)}px`, async ({
        page,
      }) => {
        await page.setViewportSize({ width, height: 900 });
        await openAt(page, path, page.getByText(shared.save, { exact: true }), {
          ...instead,
          '/api/v1/me': {
            ...creator,
            permissions: [...creator.permissions, 'sales_invoice.create'],
          },
        });
        const texts = page.getByRole('table', { name: shared.linesTitle }).locator('textarea');

        await expect(texts.first()).toBeVisible();
        const heights = await texts.evaluateAll((all) => all.map((each) => each.clientHeight));
        expect(new Set(heights)).toEqual(new Set([38]));
      });
    }
  }

  // With the browser's own timers: the fixed clock of the other checks runs a timer late enough to
  // hide a list that has not closed yet.
  test('Enter yang memilih di pilihan pindah ke isian berikutnya', async ({ page }) => {
    const text = messages.cashDisbursements;
    await answer(page, {
      ...instead,
      '/api/v1/cash-disbursements/form-options': {
        currency: idr,
        cash_accounts: [bankAccount],
        accounts: [],
        cost_centers: [],
      },
    });
    await page.goto('/cash-bank/disbursements/new');
    await page.getByRole('combobox', { name: text.cashAccountLabel }).focus();
    await page.keyboard.type(bankAccount.code);

    await page.keyboard.press('Enter');

    await expect(page.getByLabel(text.dateLabel)).toBeFocused();
  });

  // Only a browser types the Enter into whatever has the focus once its keydown is over.
  test('Enter di isian satu baris tidak meninggalkan baris kosong di Catatan', async ({ page }) => {
    const text = messages.cashDisbursements;
    await openForm(page, 1200, `/cash-bank/disbursements/${worstDisbursement.id}/edit`);
    const notes = page.getByLabel(text.notesLabel);
    const before = await notes.inputValue();
    // The form takes the focus through a timer once it is on screen; ahead of it, that would
    // take the focus back from Catatan.
    await expect(page.getByRole('combobox', { name: text.cashAccountLabel })).toBeFocused();
    await page.getByLabel(text.referenceLabel).focus();

    await page.keyboard.press('Enter');

    await expect(notes).toBeFocused();
    await expect(notes).toHaveValue(before);
  });
});

// The two forms whose lines come from invoices (#280): many columns of figures, the Faktur they
// settle or cancel beside them, and what differs from expected said under the line.
test.describe('form Penerimaan Pelanggan dan Nota Kredit', () => {
  const shared = messages.documentForm;
  const bar = (page: Page) => page.getByRole('group', { name: shared.barLabel });
  const lines = (page: Page) => page.getByRole('table', { name: shared.linesTitle });
  // The rows of the lines, not the notes under them.
  const rows = (page: Page) => lines(page).locator('tbody tr[data-line]');
  const { instead, open, worstNote, worstPayment } = invoiceForms;
  const openForm = async (page: Page, width: number, path: string) => {
    await page.setViewportSize({ width, height: 900 });
    await openAt(page, path, page.getByText(shared.save, { exact: true }), instead);
    await expect(rows(page)).toHaveCount(60);
  };

  const forms = [
    ['Penerimaan Pelanggan', `/sales/customer-payments/${worstPayment.id}/edit`],
    ['Nota Kredit', `/sales/credit-notes/${worstNote.id}/edit`],
  ] as const;

  const deductionLabels = [
    messages.customerPayments.discountLabel,
    messages.customerPayments.pph23Label,
    messages.customerPayments.creditUsedLabel,
  ];
  const deductionInput = (page: Page, label: string) =>
    page.getByRole('textbox', { name: shared.inLine(label, 1), exact: true });

  test('potongan 9.999.999.999,99 dan nomor faktur terbaca utuh pada 1440px', async ({ page }) => {
    await openForm(page, 1440, forms[0][1]);
    for (const label of deductionLabels) {
      const input = deductionInput(page, label);
      await input.fill('9999999999,99');
      await input.blur();
      await expect(input).toHaveValue('9.999.999.999,99');
      expect(await input.evaluate((each) => each.scrollWidth - each.clientWidth)).toBe(0);
    }
    const number = rows(page).first().locator('output').first();
    await expect(number).toHaveText('INV/2026/12/1000');
    expect(await number.evaluate((each) => each.scrollWidth - each.clientWidth)).toBe(0);
    expect(Math.max(...(await rowSlack(rows(page))))).toBeLessThanOrEqual(10);
    expect(await pageOverflow(page)).toBeLessThanOrEqual(0);
  });

  for (const width of [1439, ...widths]) {
    test(`kolom potongan tetap selebar sebelumnya pada ${String(width)}px`, async ({ page }) => {
      await openForm(page, width, forms[0][1]);

      for (const label of deductionLabels) {
        const cell = lines(page)
          .locator('tbody td')
          .filter({ has: deductionInput(page, label) });
        expect((await cell.boundingBox())?.width).toBeCloseTo(112, 0);
      }
    });
  }

  test('form dari faktur menampilkan baris pertamanya tanpa menggulir pada 1200 × 800', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1200, height: 800 });
    await openAt(
      page,
      `/sales/customer-payments/new?sales_invoice_id=${posted.id}`,
      page.getByText(shared.save, { exact: true }),
      {
        ...instead,
        [`/api/v1/sales-invoices/${posted.id}`]: posted,
        '/api/v1/customer-payments/open-invoices': {
          items: [{ ...open[0], id: posted.id, number: posted.number }],
        },
      },
    );
    await expect(rows(page)).toHaveCount(1);
    // The bar lies over the foot of the window: a row under it is not seen either.
    const row = await rows(page).first().boundingBox();
    const under = await bar(page).boundingBox();
    expect((row?.y ?? 0) + (row?.height ?? 0)).toBeLessThanOrEqual(under?.y ?? 0);
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
  });

  for (const [kind, path] of forms) {
    for (const width of widths) {
      test(`${kind} lolos axe, tidak bergulir ke samping, dan bilahnya terlihat pada ${String(width)}px`, async ({
        page,
      }) => {
        await openForm(page, width, path);

        expect((await new AxeBuilder({ page }).withTags(wcag).analyze()).violations).toEqual([]);
        expect(await pageOverflow(page)).toBeLessThanOrEqual(0);
        for (const name of [shared.save, shared.saveAndSubmit]) {
          await expect(bar(page).getByRole('button', { name })).toBeInViewport({ ratio: 1 });
        }
      });
    }

    test(`baris ${kind} tetap satu baris layar pada 1200px, juga untuk data terburuk`, async ({
      page,
    }) => {
      await openForm(page, 1200, path);

      const heights = await rows(page).evaluateAll((all) =>
        all.map((row) => row.getBoundingClientRect().height),
      );
      expect(Math.max(...heights)).toBeLessThanOrEqual(48);
      // A column name takes a second line rather than running into the next one.
      const spilled = await lines(page)
        .locator('thead th')
        .evaluateAll((all) => all.filter((each) => each.scrollWidth > each.clientWidth).length);
      expect(spilled).toBe(0);
      // Every amount, and the number of the invoice, is read whole.
      const cut = await rows(page)
        .locator('input[inputmode="decimal"], output')
        .evaluateAll((all) =>
          all
            .filter((each) => each.scrollWidth > each.clientWidth)
            // A description as long as they come ends in an ellipsis, said whole on hover.
            .filter((each) => !each.getAttribute('title')?.includes('Sinarjaya'))
            .map((each) => each.getAttribute('title')),
        );
      expect(cut).toEqual([]);
    });
  }
});

// The five reports: title, Excel and Cetak in the frame, then their filters and table on a sheet.
// Figures of 13 digits and names with no space to turn at are what an Akun or a Pelanggan can hold.
test.describe('laporan', () => {
  const {
    answers,
    balanceSheet,
    generalLedger,
    profitAndLoss,
    receivablesAging,
    reports,
    trialBalance,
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
  const onScreen = async (part: Locator) => {
    await expect(part).toBeInViewport({ ratio: 1 });
    expect(await part.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  };
  const titleAndActions = (page: Page, report: (typeof reports)[number]) => [
    page.getByRole('heading', { level: 1, name: report.title }),
    page.getByRole('button', { name: text.exportExcel }),
    ...(report.print ? [page.getByRole('link', { name: text.print })] : []),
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

      test(`${report.name} menjaga kepala kolom di atas saat digulir pada ${String(width)}px`, async ({
        page,
      }) => {
        await openReport(page, report, width);
        await page.evaluate(() => {
          window.scrollTo(0, document.documentElement.scrollHeight);
        });

        const head = column(page, report.column);
        await expect(head).toBeInViewport({ ratio: 1 });
        // It stays at the very top of the window, over the rows.
        expect((await head.boundingBox())?.y).toBeLessThan(2);
      });
    }
  }

  // Columns that do not fit are reached by scrolling inside the card, also with the keyboard. The
  // Buku Besar fits at 1024px, its long names turning to the next line.
  for (const [name, width] of [
    ['Neraca Saldo', 1024],
    ['Buku Besar', 800],
    ['Umur Piutang', 1024],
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
      await openReport(page, report, 1024);
      // The Akun of the first Report Line, one of them with no space to turn at.
      await page.getByRole('button', { name: /0$/ }).first().click();
      await expect(page.getByRole('link', { name: new RegExp(unbroken) })).toBeVisible();

      for (const figure of await page.getByRole('columnheader').all()) {
        await expect(figure).toBeInViewport({ ratio: 1 });
      }
      expect(await pageOverflow(page)).toBeLessThanOrEqual(0);
    });
  }

  test('baris Pos yang bisa dibuka setinggi baris lain, 44px', async ({ page }) => {
    await openReport(page, reportNamed('Laba Rugi'), 1200);
    const row = page.getByRole('row').filter({
      has: page.getByRole('button', { name: /administrasi 0$/ }),
    });

    expect(Math.abs(((await row.boundingBox())?.height ?? 0) - 44)).toBeLessThanOrEqual(1);
  });

  test('susunan Neraca terbaca: judul kelompok berhuruf judul, barisnya menjorok', async ({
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
    await expect(page.getByText('Aset Lancar', { exact: true })).toHaveCSS(
      'font-family',
      /Source Serif/,
    );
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

  for (const [name, date] of [
    ['Umur Piutang', '10 Mar 2026'],
    ['Buku Besar', '10 Apr 2026'],
  ] as const) {
    test(`${name} tidak melipat tanggal pada 1024px`, async ({ page }) => {
      await openReport(page, reportNamed(name), 1024);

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

  test('judul, filter, Excel, dan Cetak berada di tempat yang sama di kelima laporan', async ({
    page,
  }) => {
    const places: { title: number[]; filter: number[]; right: number }[] = [];
    for (const report of reports) {
      await openReport(page, report, 1200);
      const title = page.getByRole('heading', { level: 1, name: report.title });
      // Buku Besar has no printed view: Excel stands where Cetak does elsewhere.
      const action = report.print
        ? page.getByRole('link', { name: text.print })
        : page.getByRole('button', { name: text.exportExcel });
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
        '/api/v1/reports/trial-balance': { ...trialBalance, rows: [] },
        '/api/v1/reports/general-ledger': { ...generalLedger, items: [], total: 0 },
        '/api/v1/reports/receivables-aging': { ...receivablesAging, customers: [] },
      };
      await page.setViewportSize({ width: 1024, height: 800 });
      await openAt(page, report.path, column(page, report.column), { ...answers, ...nothing });

      expect(await pageOverflow(page)).toBeLessThanOrEqual(0);
    });
  }

  test('tampil seperti gambar acuan', async ({ page }) => {
    await page.setViewportSize({ width: 1200, height: 800 });
    await openAt(page, '/finance/trial-balance', page.getByText(text.balanced, { exact: true }), {
      ...answers,
      '/api/v1/reports/trial-balance': reportData.shownTrialBalance,
    });
    await expect(page).toHaveScreenshot('laporan.png', { animations: 'disabled' });
  });
});

test.describe('Beranda', () => {
  const text = messages.home;
  const cash = (page: Page) => page.getByRole('region', { name: text.cash });
  /** Beranda with every part loaded: the last line of each is on screen. */
  async function openHome(page: Page, instead: Record<string, unknown> = {}) {
    await openAt(page, '/', page.getByRole('heading', { level: 1 }), instead);
    await expect(page.locator(busy)).toHaveCount(0);
  }
  const problems = async (page: Page) => ({
    overflow: await pageOverflow(page),
    clipped: await clippedText(page),
    violations: (await new AxeBuilder({ page }).withTags(wcag).analyze()).violations,
  });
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
        '/api/v1/reports/receivables-aging': owed(
          [huge, huge, huge, huge, huge, huge],
          huge,
          `-${huge}`,
        ),
        '/api/v1/sales-invoices': { items: [], total: 1_000_000 },
      });
      await expect(cash(page).getByRole('listitem')).toHaveCount(60);
      expect(await problems(page)).toEqual(none);
    });
  }

  test('tanpa rekening, pekerjaan, dan piutang menyebutnya', async ({ page }) => {
    const empty = { items: [], total: 0 };
    await openHome(page, {
      '/api/v1/cash-accounts': cashAccounts([]),
      '/api/v1/reports/receivables-aging': owed(['0', '0', '0', '0', '0', '0'], '0', '0'),
      ...Object.fromEntries(
        [
          'sales-invoices',
          'customer-payments',
          'credit-notes',
          'customer-refunds',
          'opening-receivables',
          'cash-receipts',
          'cash-disbursements',
          'cash-transfers',
          'manual-journals',
        ].map((list) => [`/api/v1/${list}`, empty]),
      ),
      '/api/v1/reports/unreceived-withholding-certificates': {
        ...unreceived,
        rows: [],
        totals: { ...aging, count: 0 },
      },
    });

    await expect(page.getByText(text.noCashAccounts)).toBeVisible();
    await expect(page.getByText(text.nothingToDo)).toBeVisible();
    await expect(page.getByText(text.noReceivables)).toBeVisible();
    expect(await problems(page)).toEqual(none);
  });

  test('bagian yang gagal di bingkai dan di lembar tetap terbaca', async ({ page }) => {
    await openHome(page);
    // The route registered last answers, so these two fail from the reload on.
    for (const path of ['cash-accounts', 'reports/receivables-aging']) {
      await page.route(
        (url) => url.pathname === `/api/v1/${path}`,
        (route) => route.fulfill({ status: 500 }),
      );
    }
    await page.reload();
    await expect(page.getByRole('button', { name: messages.retry })).toHaveCount(2);
    expect(await problems(page)).toEqual(none);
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
    await openHome(page);
    await expect(cash(page).getByRole('listitem')).toHaveCount(4);
    await expect(page).toHaveScreenshot('beranda.png', { animations: 'disabled', fullPage: true });
  });
});

// The six masters (#283): the list arrangement of the documents, and their dialogs.
test.describe('master', () => {
  const { accounts, answers, masters, short, worst, worstTerms } = masterData;
  const title = (page: Page) => page.getByRole('heading', { level: 1 });
  const rowsIn = (page: Page) => page.locator('tbody tr.ant-table-row');
  const openMaster = async (
    page: Page,
    path: string,
    width: number,
    instead: Record<string, unknown>,
  ) => {
    await page.setViewportSize({ width, height: 800 });
    await openAt(page, path, title(page), instead);
    await expect(page.locator(busy)).toHaveCount(0);
  };
  const violations = async (page: Page) =>
    (await new AxeBuilder({ page }).withTags(wcag).analyze()).violations;

  for (const width of widths) {
    for (const { path, text } of masters) {
      test(`${text.title} lolos axe dan Aksinya terlihat pada ${String(width)}px, juga untuk data terburuk`, async ({
        page,
      }) => {
        await openMaster(page, path, width, answers(worst, worstTerms, accounts(huge, unbroken)));
        await expect(rowsIn(page)).toHaveCount(3);

        expect(await violations(page)).toEqual([]);
        expect(await pageOverflow(page)).toBeLessThanOrEqual(0);
        await onScreen(title(page));
        await onScreen(page.getByRole('button', { name: text.add }));
        // The last column stays at the end of the table, so no row has to be scrolled to.
        const edit = page.getByRole('button', {
          name: messages.masterRecords.editRow(''),
          exact: false,
        });
        await expect(edit).toHaveCount(3);
        for (const button of await edit.all()) {
          await expect(button).toBeInViewport({ ratio: 1 });
        }
      });

      test(`dialog tambah ${text.title} lolos axe dan berfokus di isian pertama pada ${String(width)}px`, async ({
        page,
      }) => {
        await openMaster(page, path, width, answers(short));
        await page.getByRole('button', { name: text.add }).click();
        const dialog = page.getByRole('dialog', { name: text.addTitle });

        await expect(dialog.getByRole('textbox').first()).toBeFocused();
        expect(await violations(page)).toEqual([]);
        expect(await clippedText(page)).toEqual([]);

        await page.keyboard.press('Escape');
        await expect(dialog).toBeHidden();
        await expect(page.getByRole('button', { name: text.add })).toBeFocused();
      });
    }

    test(`Kredit Pelanggan lolos axe pada ${String(width)}px`, async ({ page }) => {
      await openMaster(page, '/sales/customers', width, answers(short));
      const opener = page.getByRole('button', {
        name: messages.customers.creditTitle('PT Sinar Jaya'),
      });
      await opener.click();
      await expect(page.getByRole('cell', { name: 'NK/2026/03/0001' })).toBeVisible();

      expect(await violations(page)).toEqual([]);
      expect(await pageOverflow(page)).toBeLessThanOrEqual(0);
      // What is left of each source is why the dialog is opened: no column waits off to the side.
      const hidden = await page
        .getByRole('dialog')
        .locator('.ant-table-content')
        .evaluate((box) => box.scrollWidth - box.clientWidth);
      expect(hidden).toBeLessThanOrEqual(0);
    });
  }

  test('tanpa hak ubah, tabel yang lebar bergulir juga dengan papan ketik pada 1024px', async ({
    page,
  }) => {
    // No Aksi column: nothing in the table itself can take the focus.
    await openMaster(page, '/sales/items', 1024, {
      ...answers(worst),
      '/api/v1/me': { ...me, permissions: [...me.permissions, 'item.read'] },
    });

    await expect(page.getByRole('group', { name: messages.items.title })).toHaveAttribute(
      'tabindex',
      '0',
    );
    expect(await violations(page)).toEqual([]);
  });

  test('baris Nonaktif mundur selangkah, seperti dokumen Dibatalkan', async ({ page }) => {
    await openMaster(page, '/sales/customers', 1200, answers(short));
    const colorOf = (name: string) =>
      page
        .getByRole('cell', { name, exact: true })
        .evaluate((cell) => getComputedStyle(cell).color);

    expect(await colorOf('CV Lama Abadi')).not.toBe(await colorOf('PT Sinar Jaya'));
  });

  test('tanpa data, keenamnya tidak meluap ke samping pada 1024px', async ({ page }) => {
    const nothing = { items: [], total: 0 };
    const empty = {
      ...answers(short),
      '/api/v1/customers': nothing,
      '/api/v1/items': nothing,
      '/api/v1/payment-terms': nothing,
      '/api/v1/cost-centers': nothing,
      '/api/v1/tax-codes': nothing,
      '/api/v1/cash-accounts': cashAccounts([]),
    };
    for (const { path, text } of masters) {
      await openMaster(page, path, 1024, empty);
      // The table's words; the page also says them to screen readers only.
      await expect(page.getByRole('cell').getByText(text.empty)).toBeVisible();
      expect(await pageOverflow(page)).toBeLessThanOrEqual(0);
      expect(await violations(page)).toEqual([]);
    }
  });

  for (const { path, text } of masters) {
    test(`baris ${text.title} setinggi 44px`, async ({ page }) => {
      await openMaster(page, path, 1440, answers(short));
      const box = await rowsIn(page).first().boundingBox();
      expect(Math.round(box?.height ?? 0)).toBe(44);
    });
  }

  test('tampil seperti gambar acuan', async ({ page }) => {
    await openMaster(page, '/sales/customers', 1200, answers(short));
    await expect(rowsIn(page)).toHaveCount(3);
    await expect(page).toHaveScreenshot('master.png', { animations: 'disabled' });
  });
});

// The four pages with an arrangement of their own (#285), on the shared page components.
test.describe('halaman berpola sendiri', () => {
  const { instead, pages } = ownPages;
  const openPage = async (page: Page, path: string, shown: string, width: number) => {
    await page.setViewportSize({ width, height: 800 });
    await openAt(page, path, page.getByText(shown).first(), instead);
  };

  for (const width of widths) {
    for (const { name, path, title, shown } of pages) {
      test(`${name} lolos axe dan tidak bergulir ke samping pada ${String(width)}px`, async ({
        page,
      }) => {
        await openPage(page, path, shown, width);

        expect((await new AxeBuilder({ page }).withTags(wcag).analyze()).violations).toEqual([]);
        expect(await pageOverflow(page)).toBeLessThanOrEqual(0);
        await onScreen(page.getByRole('heading', { level: 1, name: title }));
      });
    }

    // The last column stays at the end of a table wider than its sheet.
    test(`aksi Bagan Akun dan Tahun Fiskal terjangkau pada ${String(width)}px`, async ({
      page,
    }) => {
      await openPage(page, '/finance/accounts', '6103', width);
      for (const button of await page.getByRole('button', { name: /^Ubah / }).all()) {
        await expect(button).toBeInViewport({ ratio: 1 });
      }

      await openPage(page, '/finance/fiscal-years', 'JP/2026/01', width);
      for (const name of [messages.fiscalPeriods.close, messages.fiscalPeriods.reopen]) {
        await expect(page.getByRole('button', { name, exact: true })).toBeInViewport({ ratio: 1 });
      }
      expect(await pageOverflow(page)).toBeLessThanOrEqual(0);
    });
  }

  test('tiap tingkat pohon Bagan Akun menjorok dari induknya', async ({ page }) => {
    await openPage(page, '/finance/accounts', '6103', 1024);
    const left = async (code: string) =>
      (await page.getByText(code, { exact: true }).boundingBox())?.x ?? 0;

    expect(await left('6100')).toBeGreaterThan(await left('6000'));
    expect(await left('6101')).toBeGreaterThan(await left('6100'));
  });
});

// An underlined isian that is wrong draws the same red line with and without the focus (#324).
test.describe('isian salah yang berfokus', () => {
  /** The red of a wrong isian drawn again, 2px lower: the line thickened. */
  const thickened = 'thickened';
  /** The shadow under the line of the isian holding `input`: on the input, or on what boxes it. */
  const mark = (input: Locator) =>
    input.evaluate((element, name) => {
      let lined: Element = element;
      while (getComputedStyle(lined).borderBottomWidth === '0px' && lined.parentElement !== null) {
        lined = lined.parentElement;
      }
      const { borderBottomColor, boxShadow } = getComputedStyle(lined);
      return boxShadow === `${borderBottomColor} 0px 2px 0px 0px` ? name : boxShadow;
    }, thickened);
  /** Focused, a wrong isian is marked and stays where it was; left, the mark goes with it. */
  const expectMarkedOnFocus = async (input: Locator) => {
    await expect(input).toHaveAttribute('aria-invalid', 'true');
    // A dialog still zooming in draws its isian smaller: measured there, it seems to have moved.
    await expect(input.page().locator('.ant-zoom-appear')).toHaveCount(0);
    await input.blur();
    await expect.poll(() => mark(input)).not.toBe(thickened);
    const before = await input.boundingBox();
    await input.focus();
    await expect.poll(() => mark(input)).toBe(thickened);
    expect(await input.boundingBox()).toEqual(before);
  };

  test('di form: pilihan dan tanggal, dan sel kisi tetap', async ({ page }) => {
    const text = messages.salesInvoices;
    const shared = messages.documentForm;
    const writer = { ...me, permissions: [...me.permissions, 'sales_invoice.create' as const] };
    await openAt(page, '/sales/invoices/new', page.getByText(shared.save, { exact: true }), {
      '/api/v1/me': writer,
    });
    const customerField = page.getByRole('combobox', { name: text.customerLabel });
    const date = page.getByLabel(text.invoiceDateLabel);
    await date.fill('');
    await date.press('Tab');

    await page.getByRole('button', { name: shared.save }).click();

    // The first wrong isian holds the focus, and is told from the other.
    await expect(customerField).toBeFocused();
    await expect(date).toHaveAttribute('aria-invalid', 'true');
    await expect.poll(() => mark(customerField)).toBe(thickened);
    expect(await mark(date)).not.toBe(thickened);
    await expectMarkedOnFocus(customerField);
    await expectMarkedOnFocus(date);

    const quantity = page.getByRole('textbox', { name: shared.inLine(text.quantityLabel, 1) });
    await expect(quantity).toHaveAttribute('aria-invalid', 'true');
    await quantity.focus();
    expect(
      await quantity.evaluate((element) => {
        const shadows: string[] = [];
        let part: Element | null = element;
        while (part !== null && part.tagName !== 'TD') {
          shadows.push(getComputedStyle(part).boxShadow);
          part = part.parentElement;
        }
        return shadows.filter((shadow) => shadow !== 'none');
      }),
    ).toEqual([]);
  });

  test('di dialog: teks', async ({ page }) => {
    const text = messages.taxCodes;
    await openAt(page, '/finance/tax-codes', page.getByRole('button', { name: text.add }), {
      '/api/v1/me': {
        ...me,
        permissions: [...me.permissions, 'tax_code.read', 'tax_code.create'],
      },
      '/api/v1/tax-codes': { items: [], total: 0 },
    });
    await page.getByRole('button', { name: text.add }).click();
    const dialog = page.getByRole('dialog');

    await dialog.getByRole('button', { name: text.submit }).click();

    await expectMarkedOnFocus(dialog.getByRole('textbox', { name: text.codeLabel }));
  });

  test('di dialog: tanggal dan teks panjang', async ({ page }) => {
    const cycle = messages.sourceDocument(messages.manualJournals.title);
    await openAt(
      page,
      `/finance/manual-journals/${journal.id}`,
      page.getByRole('heading', { level: 1 }),
    );
    await page.getByRole('button', { name: cycle.moreActions }).click();
    await page.getByRole('menuitem', { name: cycle.void }).click();
    const dialog = page.getByRole('dialog');
    const date = dialog.getByLabel(messages.voidForm.dateLabel);
    await date.fill('');
    await date.press('Tab');

    await dialog.getByRole('button', { name: cycle.confirmVoid }).click();

    await expectMarkedOnFocus(date);
    await expectMarkedOnFocus(dialog.getByLabel(messages.voidForm.reasonLabel));
  });

  test('di dialog: angka', async ({ page }) => {
    const text = messages.fiscalPeriods;
    await openAt(page, '/finance/fiscal-years', page.getByRole('button', { name: text.create }), {
      '/api/v1/me': {
        ...me,
        permissions: [...me.permissions, 'fiscal_period.read', 'fiscal_period.create'],
      },
      '/api/v1/fiscal-years': { items: [], total: 0 },
    });
    await page.getByRole('button', { name: text.create }).click();
    const year = page.getByRole('dialog').getByLabel(text.startYearLabel);
    await year.fill('');

    await page.getByRole('dialog').getByRole('button', { name: text.submit }).click();

    await expectMarkedOnFocus(year);
  });

  test('di dialog Akun: pilihan', async ({ page }) => {
    const text = messages.accounts;
    await openAt(page, '/finance/accounts', page.getByRole('button', { name: text.add }), {
      '/api/v1/me': { ...me, permissions: [...me.permissions, 'account.create'] },
      '/api/v1/accounts': { items: [] },
      '/api/v1/report-lines': { items: [] },
    });
    await page.getByRole('button', { name: text.add }).click();
    const dialog = page.getByRole('dialog');
    // The Pos Laporan is asked for only once the rest of the Akun is filled in.
    await dialog.getByRole('textbox', { name: text.codeLabel }).fill('6104');
    await dialog.getByRole('textbox', { name: text.nameLabel }).fill('Beban Rapat');
    await dialog.getByRole('radio', { name: text.type.EXPENSE }).check();
    await dialog.getByRole('radio', { name: text.kind.detail }).check();

    await dialog.getByRole('button', { name: text.submit }).click();

    await expectMarkedOnFocus(dialog.getByRole('combobox', { name: text.reportLineLabel }));
  });

  test('di halaman masuk, pada bingkai gelap', async ({ page }) => {
    await page.route('**/api/v1/me', (route) =>
      route.fulfill({
        status: 401,
        json: {
          type: 'about:blank',
          title: 'Unauthorized',
          status: 401,
          code: 'UNAUTHENTICATED',
        },
      }),
    );
    await page.goto('/login');

    await page.getByRole('button', { name: messages.auth.submit }).click();

    await expectMarkedOnFocus(page.getByLabel(messages.auth.emailLabel));
    await expectMarkedOnFocus(page.locator('input[type="password"]'));
  });

  test('di rentang tanggal filter, yang garisnya satu', async ({ page }) => {
    await openAt(page, '/sales/invoices', page.getByRole('link', { name: 'DRAFT-0002' }));
    const from = page.getByLabel(messages.salesInvoices.invoiceDateFromLabel);
    await from.fill('abc');
    await from.press('Enter');

    await from.focus();

    await expect.poll(() => mark(from)).toBe(thickened);
    await from.blur();
    await expect.poll(() => mark(from)).toBe('none');
  });
});

test.describe('nama User 100 karakter tanpa spasi', () => {
  const name = 'W'.repeat(100);
  const by = { ...user, name };
  const instead = {
    '/api/v1/me': { ...me, name },
    [`/api/v1/sales-invoices/${posted.id}`]: {
      ...posted,
      trail: { ...posted.trail, created_by: by, updated_by: by, posted_by: by },
    },
  };

  for (const width of [1200, 1024]) {
    test(`tidak melebarkan menu akun dan Jejak Dokumen pada lebar ${String(width)}px`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 800 });
      await openAt(
        page,
        `/sales/invoices/${posted.id}`,
        page.getByRole('heading', { level: 1 }),
        instead,
      );
      await expect(page.getByText(name).first()).toBeVisible();
      expect(await pageOverflow(page)).toBe(0);

      await page.getByRole('button', { name }).click();

      await expect(page.getByRole('menu')).toBeVisible();
      await expect(page.getByRole('menu').getByText(me.email)).toBeVisible();
      expect(await clippedText(page)).toEqual([]);
    });
  }

  test('turun baris di kop cetakan', async ({ page }) => {
    await open(page, '/print/finance/trial-balance', {
      ...reportData.answers,
      '/api/v1/me': { ...reportData.answers['/api/v1/me'], name },
    });
    await expect(page.getByText(name)).toBeVisible();
    expect(await pageOverflow(page)).toBe(0);
  });
});

// Every page of the application, not one per kind (#288): axe, and no sideways scroll, at both
// desktop widths. Lists, details and edit forms hold the worst data; a print holds ordinary data,
// since paper has one width. The pages and their answers are in visits.ts, and the last test holds
// that list to the router.
test.describe('setiap halaman', () => {
  for (const { route, path, instead, worst, checkedWorst } of visits) {
    test(`${route} lolos axe dan tidak bergulir ke samping`, async ({ page }) => {
      const unanswered: string[] = [];
      page.on('response', (response) => {
        if (response.status() === 500) {
          unanswered.push(response.url());
        }
      });
      await answerHealth(page);
      await page.setViewportSize({ width: widths[0] ?? 1200, height: 800 });
      await open(page, path, checkedWorst ? worst : instead);
      if (route.startsWith('/print/')) {
        await printInArial(page);
      }
      const loaded =
        route === '/login'
          ? page.getByRole('button', { name: messages.auth.submit })
          : page.getByRole('heading', { level: 1 }).first();
      for (const width of widths) {
        await page.setViewportSize({ width, height: 800 });
        await expect(loaded).toBeVisible();
        await expect(page.locator(busy)).toHaveCount(0);
        await page.evaluate(() => document.fonts.ready);
        // The page is what it shows when loaded, not why it could not be.
        await expect(page.locator('.ant-alert-error, .ant-result')).toHaveCount(0);
        await expect(page.getByRole('button', { name: messages.retry })).toHaveCount(0);

        expect
          .soft(
            (await new AxeBuilder({ page }).withTags(wcag).analyze()).violations.map(
              ({ id, nodes }) => `${id}: ${nodes.map((node) => node.target.join(' ')).join(', ')}`,
            ),
            `axe pada ${String(width)}px`,
          )
          .toEqual([]);
        expect
          .soft(await pageOverflow(page), `meluap pada ${String(width)}px`)
          .toBeLessThanOrEqual(0);
      }
      expect(unanswered).toEqual([]);
    });
  }

  // A4 less the side margins of PrintedPage's @page rule, in CSS pixels.
  const paper = { portrait: 703, landscape: 1032 };
  for (const { route, path, worst } of visits.filter((visit) =>
    visit.route.startsWith('/print/'),
  )) {
    test(`${route} dengan data terburuk muat di kertas`, async ({ page }) => {
      expect(worst).toBeDefined();
      await page.setViewportSize({ width: paper.landscape, height: 800 });
      await open(page, path, worst);
      await expect(page.locator('td').first()).toBeVisible();
      await expect(page.locator(busy)).toHaveCount(0);
      await printInArial(page);
      await page.emulateMedia({ media: 'print' });
      const landscape = (await page.locator('style').allTextContents()).some((css) =>
        css.includes('size: A4 landscape'),
      );
      const width = landscape ? paper.landscape : paper.portrait;
      await page.setViewportSize({ width, height: 800 });

      // Six columns of 13 digits leave Umur Piutang no name to turn: the browser shrinks the page
      // to the paper, which it does whole while the page is only a little too wide.
      const spare = route === '/print/sales/receivables-aging' ? width * 0.15 : 0;
      expect(await pageOverflow(page)).toBeLessThanOrEqual(spare);
      expect(await brokenFigures(page)).toEqual([]);
    });
  }

  // With no fixture for what it prints, its load fails: a report, then a Source Document.
  for (const path of [
    '/print/finance/trial-balance',
    '/print/sales/invoices/0190f1d2-0000-7000-8000-000000000999',
  ]) {
    test(`Coba lagi di ${path} yang gagal tidak ikut tercetak`, async ({ page }) => {
      await open(page, path, {
        '/api/v1/me': { ...me, permissions: [...me.permissions, 'journal_entry.read'] },
      });
      const retry = page.getByRole('button', { name: messages.retry });
      await expect(retry).toBeVisible();

      await page.emulateMedia({ media: 'print' });

      await expect(retry).toBeHidden();
    });
  }

  test('daftar halaman di atas sama dengan rute aplikasi', () => {
    const router = readFileSync(new URL('../src/router.tsx', import.meta.url), 'utf8');
    const routes = [...router.matchAll(/getParentRoute: \(\) => (\w+),\s+path: '([^']+)'/g)]
      .map(([, parent, path]) => (parent === 'printRoute' ? `/print${path}` : path))
      .filter((path) => path !== '/print');

    expect([...new Set(visits.map(({ route }) => route))].sort()).toEqual(routes.sort());
  });
});
