/// <reference lib="dom" />
// The detail of a Source Document.
// What these checks are for, and what answers them: browser.ts.
import AxeBuilder from '@axe-core/playwright';
import { type Locator, type Page, expect, test } from '@playwright/test';

import { messages } from '../src/lib/messages/index.ts';
import {
  answer,
  chooseFromMenu,
  clippedText,
  onScreen,
  openAt,
  pageOverflow,
  still,
  widths,
  wcag,
  worstOf,
} from './browser.ts';
import { sheetsOf } from './pdf.ts';
import {
  type Schemas,
  account,
  huge,
  journalPreview,
  line,
  me,
  posted,
  submitted,
  unbroken,
  user,
} from './fixtures.ts';
import {
  apBill,
  cashLines,
  disbursement,
  journal,
  longAccount,
  note,
  others,
  payment,
  waiting,
} from './fixtures/documents.ts';
import { long, threeLines, unposted, worst, worstUnposted } from './fixtures/invoices.ts';
import { visits } from './visits.ts';

/** The names and texts of the fixtures longer than a row holds. */
const longInARow = [
  longAccount.name,
  cashLines[0]?.description ?? '',
  ...journal.lines.flatMap(({ account, memo }) => [account?.name ?? '', memo ?? '']),
].filter((words) => words.length > 35);

// The detail of a Source Document: its head, its sheet, and the column beside it.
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
    page.getByRole('link', { name: messages.reports.print, exact: true }),
    page.getByRole('link', { name: messages.customerPayments.createFromInvoice }),
  ];
  /** Shows the lines past the first 12, which a long document holds back. */
  const showAllLines = (page: Page) =>
    page.getByRole('button', { name: messages.documentForm.showAllLines(60) }).click();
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
      await showAllLines(page);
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
      await onScreen(page.getByRole('link', { name: messages.reports.print, exact: true }));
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
      // Named by its question, so a screen reader says what is asked (#710).
      const question = page.getByRole('dialog', { name: cycle.postConfirm(unposted.draft_code) });
      await expect(question).toBeVisible();
      await expect(page.locator('.ant-modal')).not.toHaveClass(/-(appear|enter)/);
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
    const background = (of = row) =>
      of
        .getByRole('cell')
        .first()
        .evaluate((cell) => getComputedStyle(cell).backgroundColor);
    // Line 50 is not shown yet: the colour of a line that is.
    const plain = await background(
      page.getByRole('row').filter({ has: page.getByRole('cell', { name: '1', exact: true }) }),
    );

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
    await showAllLines(page);
    await page.getByRole('cell', { name: '50', exact: true }).scrollIntoViewIfNeeded();

    await page.getByRole('button', { name: cycle.post, exact: true }).click();
    // By key, which is when a browser shows where the focus is.
    await page.getByRole('button', { name: cycle.confirmPost }).press('Enter');

    const reason = page.getByRole('alert').filter({ hasText: 'Periode Fiskal sudah ditutup' });
    await expect(reason).toBeInViewport({ ratio: 1 });
    // It takes the focus, without a ring that would show the message as an isian chosen (#777).
    await expect(page.locator(':focus').filter({ hasText: 'Periode Fiskal' })).toHaveCSS(
      'outline-style',
      'none',
    );
    // Under the head, not behind it.
    const head = await title(page).locator('xpath=ancestor::header').boundingBox();
    const below = await reason.boundingBox();
    expect(below?.y ?? 0).toBeGreaterThanOrEqual((head?.y ?? 0) + (head?.height ?? 0) - 1);
  });

  // The column of the names must not be what is squeezed between the columns of figures, and
  // making room for it must not push a figure out of sight.
  // 190px, from 200px: the Pusat Biaya's title keeps one line now, which the names pay for (#636).
  test('baris muat di lembar pada 1200px dengan kolom Barang/Jasa paling sempit 190px', async ({
    page,
  }) => {
    await openInvoice(page, posted, 1200);
    const head = page.getByRole('columnheader', { name: messages.salesInvoices.itemLabel });
    expect((await head.boundingBox())?.width ?? 0).toBeGreaterThanOrEqual(190);
    const centre = page
      .getByRole('columnheader', { name: messages.salesInvoices.costCenterLabel })
      .first();
    // One line: a title of two is as tall as two lines of 18px.
    expect((await centre.boundingBox())?.height ?? 0).toBeLessThan(36);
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
    await chooseFromMenu(page, cycle.void);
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
        first_date: '2026-03-12',
        recorded_at: '2026-03-12T03:00:00Z',
        recorded_by: user,
      },
    };
    await openInvoice(page, posted, 1200);
    await answer(page, { [`/api/v1/sales-invoices/${posted.id}`]: recorded });
    await page.reload();

    await openMenu(page);
    await chooseFromMenu(page, messages.salesInvoices.recordTaxInvoice);
    const dialog = page.getByRole('dialog');
    await expect(dialog).not.toHaveClass(/ant-zoom-appear/);
    await expect(dialog.locator(':focus')).toHaveCount(1);
    await page.keyboard.press('Escape');

    await expect(dialog).toBeHidden();
    await expect(page.getByRole('button', { name: cycle.moreActions })).toBeFocused();
  });

  test('peringatan Faktur Pajak lewat 3 bulan terbaca di panel dan di dialognya', async ({
    page,
  }) => {
    const late: Schemas['SalesInvoice'] = {
      ...posted,
      tax_invoice: {
        number: '04002600000012345',
        date: '2027-01-02',
        first_date: '2027-01-02',
        recorded_at: '2027-01-02T03:00:00Z',
        recorded_by: user,
      },
    };
    const invoiced = new Date(posted.invoice_date).toLocaleDateString('id-ID', {
      dateStyle: 'medium',
      timeZone: 'UTC',
    });
    const warning = messages.salesInvoices.taxInvoiceLapsed(invoiced);
    await openInvoice(page, posted, 1366);
    await page.setViewportSize({ width: 1366, height: 650 });
    await answer(page, { [`/api/v1/sales-invoices/${posted.id}`]: late });
    await page.reload();
    await expect(
      page.getByRole('region', { name: messages.salesInvoices.taxInvoiceColumn }),
    ).toContainText(warning);

    await openMenu(page);
    await chooseFromMenu(page, messages.salesInvoices.recordTaxInvoice);
    const dialog = page.getByRole('dialog');
    await expect(dialog).not.toHaveClass(/ant-zoom-appear/);
    const said = dialog.getByText(warning);
    await expect(said).toBeInViewport({ ratio: 1 });
    // There as the dialog opens: nothing under it moves a second later.
    const save = dialog.getByRole('button', { name: messages.salesInvoices.saveTaxInvoice });
    const before = await save.boundingBox();
    await page.clock.runFor(2_000);
    expect(await save.boundingBox()).toEqual(before);
    const words = await said.boundingBox();
    const field = await dialog.getByLabel(messages.salesInvoices.taxInvoiceDateLabel).boundingBox();
    if (words === null || field === null || before === null) {
      throw new Error('no box');
    }
    expect(words.y - field.y - field.height).toBeGreaterThanOrEqual(4);
    expect(before.y - words.y - words.height).toBeGreaterThanOrEqual(8);

    // The tallest it gets: a Pengganti asks a second date, in the lowest window.
    await dialog.getByLabel(messages.salesInvoices.taxInvoiceNumberLabel).fill('04012600000067890');
    const replaced = dialog.getByLabel(messages.salesInvoices.taxInvoiceFirstDateLabel);
    await replaced.fill('2/1/2027');
    await replaced.press('Tab');
    await page.clock.runFor(2_000);
    await expect(said).toBeInViewport({ ratio: 1 });
    await expect(save).toBeInViewport({ ratio: 1 });
  });

  // The acceptance of #521: a common Faktur is read without scrolling.
  test('faktur 3 baris dengan Entri Jurnal terbaca utuh di 1440 x 900', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const path = `/api/v1/sales-invoices/${posted.id}`;
    const instead = { ...cashier, [path]: threeLines };
    await openAt(page, `/sales/invoices/${posted.id}`, title(page), instead);

    for (const part of [
      page.getByRole('group', { name: messages.settlement.outstandingLabel }),
      page.getByRole('status', { name: messages.salesInvoices.totalLabel, exact: true }),
      page.getByRole('region', { name: messages.sourceDocument('').journalEntryTitle }),
    ]) {
      await expect(part).toBeInViewport({ ratio: 1 });
    }
  });

  // The head stays at the top, so a part scrolled under it must come out when it takes the focus.
  test('tautan yang dicapai lewat Tab tidak tertutup kepala di 1280 x 600', async ({ page }) => {
    // Long, so that there is something to scroll away under the head.
    await openInvoice(page, long, 1280);
    await page.setViewportSize({ width: 1280, height: 600 });
    await showAllLines(page);
    const link = page.getByRole('link', { name: 'PAY/2026/03/0001' });
    // The link under the head, as after a scroll down, and the focus on what comes before it.
    await link.evaluate((el) => {
      const scroller = el.closest('main');
      if (scroller === null) {
        return;
      }
      scroller.scrollTop +=
        el.getBoundingClientRect().top - scroller.getBoundingClientRect().top - 10;
      // A line's Kode Pajak and Pusat Biaya are stops too (#636).
      const stops = [...scroller.querySelectorAll<HTMLElement>('a[href], button, [tabindex="0"]')];
      stops[stops.indexOf(el as HTMLElement) - 1]?.focus({ preventScroll: true });
    });

    await page.keyboard.press('Tab');

    await expect(link).toBeFocused();
    const uncovered = await link.evaluate((el) => {
      const box = el.getBoundingClientRect();
      return el.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2));
    });
    expect(uncovered).toBe(true);
  });

  // A phone's width, or a 1280px window zoomed to 400%.
  for (const [name, invoice] of [
    ['faktur biasa', posted],
    ['data terburuk', worst],
  ] as const) {
    test(`${name} tidak menggeser halaman ke samping pada 320px`, async ({ page }) => {
      await openInvoice(page, invoice, 320);

      expect(await pageOverflow(page)).toBeLessThanOrEqual(0);
      // The sheet cuts what sticks out of it, so the page not shifting does not show the totals.
      // The whole row of each total, its label with its amount.
      const cut = await page.getByRole('status').evaluateAll((amounts) =>
        amounts
          .filter((amount) => {
            const page = amount.closest('main')?.getBoundingClientRect();
            const row = amount.parentElement?.getBoundingClientRect();
            return page && row && (row.left < page.left || row.right > page.right);
          })
          .map((amount) => amount.textContent),
      );
      expect(cut).toEqual([]);
    });
  }

  // break-ui, #521: names of 100 characters took half of a short window.
  test('kepala tetap pendek dengan nama yang sangat panjang di jendela 600px', async ({ page }) => {
    await openInvoice(page, worst, 1200);
    await page.setViewportSize({ width: 1200, height: 600 });

    const head = await title(page).locator('xpath=ancestor::header').boundingBox();
    expect(head?.height ?? 0).toBeLessThanOrEqual(200);
  });

  // break-ui, #521: a long Akun pushed Debit and Kredit of the Jurnal Pembalik out of the dialog.
  test('Jurnal Pembalik di dialog Void utuh dengan nama Akun yang sangat panjang', async ({
    page,
  }) => {
    const unpaid: Schemas['SalesInvoice'] = {
      ...worstOf(posted),
      settlement: {
        outstanding: '13320000',
        status: 'UNPAID',
        payments: [],
        credit_notes: [],
        pending_payments: [],
      },
    };
    const path = `/api/v1/sales-invoices/${posted.id}`;
    await page.setViewportSize({ width: 1024, height: 800 });
    await openAt(page, `/sales/invoices/${posted.id}`, title(page), {
      ...cashier,
      [path]: unpaid,
    });

    await openMenu(page);
    await page.getByRole('menuitem', { name: cycle.void }).click();

    // The last table: the column heads stick in one of their own.
    const reversal = page.getByRole('dialog').getByRole('table').last();
    await expect(reversal).toBeVisible();
    const hidden = await reversal.evaluate((table) => {
      const box = table.parentElement;
      return box === null ? undefined : box.scrollWidth - box.clientWidth;
    });
    expect(hidden).toBeLessThanOrEqual(1);
  });

  test('cetak memuat semua baris, juga yang belum ditampilkan', async ({ page }) => {
    await openInvoice(page, long, 1200);
    const last = page.getByRole('cell', { name: '60', exact: true });
    await expect(last).toBeHidden();

    await page.emulateMedia({ media: 'print' });

    await expect(last).toBeVisible();
  });

  // Ctrl P once drew the heads in the widths of the screen: Debit stood over the credits, Kredit
  // was cut, and the buttons were on paper (#540).
  test('Ctrl P mencetak tiap judul kolom di atas angkanya, tanpa tombol', async ({ page }) => {
    await openInvoice(page, posted, 1366);

    await page.evaluate(() => window.dispatchEvent(new Event('beforeprint')));
    await page.emulateMedia({ media: 'print' });
    await page.setViewportSize({ width: 703, height: 1000 });

    const journal = page.getByRole('region', { name: cycle.journalEntryTitle });
    await expect(journal.getByRole('table')).toHaveCount(1);
    const { side } = messages.journalEntry;
    const head = await journal.getByRole('columnheader', { name: side.CREDIT }).boundingBox();
    const amounts = journal.getByRole('row').nth(1).getByRole('cell');
    const credit = await amounts.last().boundingBox();
    expect(head?.width).toBeGreaterThan(0);
    expect(head?.x).toBe(credit?.x);
    expect(await pageOverflow(page)).toBeLessThanOrEqual(0);
    await expect(page.getByRole('button', { name: cycle.moreActions })).toBeHidden();
  });

  // #636: what a line says stands on the sheet of a 1366 x 650 window, however large its amounts.
  const thirteenDigits: Schemas['SalesInvoice'] = {
    ...posted,
    lines: posted.lines.map((each) => ({
      ...each,
      unit_price: huge,
      amount: huge,
      dpp_amount: huge,
      ppn_amount: huge,
      cost_center: {
        id: '0190f1d2-0000-7000-8000-00000000c009',
        code: 'OPS-JKT',
        name: 'Operasional Jakarta',
      },
    })),
  };
  /** `openInvoice` answers with the fixtures of each id; this answers with `invoice` itself. */
  const openAsGiven = async (page: Page, invoice: Schemas['SalesInvoice'], width = 1366) => {
    await page.setViewportSize({ width, height: 650 });
    await openAt(page, `/sales/invoices/${invoice.id}`, title(page), {
      ...cashier,
      [`/api/v1/sales-invoices/${invoice.id}`]: invoice,
    });
  };
  const lines = (page: Page) =>
    page.getByRole('table').filter({ has: page.getByRole('cell', { name: '1', exact: true }) });
  test('semua kolom baris tampil tanpa digulir pada 1366 x 650 dengan nominal 13 digit', async ({
    page,
  }) => {
    await openAsGiven(page, thirteenDigits);
    await expect(page.getByRole('cell', { name: /^OPS-JKT\s*Operasional Jakarta$/ })).toBeVisible();

    const hidden = await lines(page)
      .last()
      .evaluate((table) => {
        const box = table.parentElement;
        return box === null ? undefined : box.scrollWidth - box.clientWidth;
      });
    expect(hidden).toBeLessThanOrEqual(1);
  });

  test('nama pajak baris dibaca lewat papan ketik, dan tertulis di kertas', async ({ page }) => {
    await openInvoice(page, posted, 1366);
    const taxName = posted.lines[0]?.tax_code?.name ?? '';
    const code = page.getByRole('cell').getByText(posted.lines[0]?.tax_code?.code ?? '', {
      exact: true,
    });
    await code.focus();

    // With the DPP it was worked out on, which the row leaves out (#774).
    await expect(page.getByRole('tooltip')).toHaveText(
      `${taxName}${messages.salesInvoices.dppLabel} 11.000.000,00`,
    );

    // An A4 sheet less 10 mm margins, narrower than any screen.
    await page.setViewportSize({ width: 718, height: 1123 });
    await page.emulateMedia({ media: 'print' });
    const printed = page.getByRole('cell').getByText(taxName, { exact: true });
    const above = await code.boundingBox();
    expect((await printed.boundingBox())?.y).toBeGreaterThanOrEqual(
      (above?.y ?? 0) + (above?.height ?? 0) - 1,
    );
    // Jumlah, which stays at the right edge, covers nothing: every column has its place on paper.
    const head = (name: string) =>
      page.getByRole('columnheader', { name, exact: true }).first().boundingBox();
    const centre = await head(messages.salesInvoices.costCenterLabel);
    const amount = await head(messages.salesInvoices.amountLabel);
    expect((centre?.x ?? 0) + (centre?.width ?? 0)).toBeLessThanOrEqual((amount?.x ?? 0) + 1);
  });

  // The name under a code once held its column wider on paper, and Jumlah was cut off the sheet.
  for (const code of ['OPS-JKT', 'CABANGSURABAYATIMURDANSEKITARNYA']) {
    test(`Pusat Biaya ${code} tertulis di kertas tanpa mendorong Jumlah keluar`, async ({
      page,
    }) => {
      const centre = { id: '0190f1d2-0000-7000-8000-00000000c010', code, name: 'Operasional' };
      await openAsGiven(page, {
        ...posted,
        lines: posted.lines.map((each) => ({ ...each, cost_center: centre })),
      });
      await page.setViewportSize({ width: 718, height: 1123 });
      await page.emulateMedia({ media: 'print' });

      const table = lines(page).last();
      await expect(table.getByText(code, { exact: true }).first()).toBeVisible();
      expect(
        await table.evaluate((el) => el.scrollWidth - (el.parentElement?.clientWidth ?? 0)),
      ).toBeLessThanOrEqual(0);
    });
  }

  // A row shows its cut texts to the keyboard, but not beside a stop with words of its own.
  test('Kode Pajak yang difokus hanya membuka nama pajak dan DPP-nya', async ({ page }) => {
    await openAsGiven(page, thirteenDigits);
    const { code = '', name = '' } = posted.lines[0]?.tax_code ?? {};

    await page.getByRole('cell').getByText(code, { exact: true }).focus();
    await expect(page.getByRole('tooltip')).toBeVisible();
    // Longer than the keyboard must rest on a row before the row's cut texts are shown.
    await page.waitForTimeout(500);

    // Neither the name of the line's item nor its Akun.
    await expect(page.getByRole('tooltip')).toHaveText([
      `${name}${messages.salesInvoices.dppLabel} 9.999.999.999.999,00`,
    ]);
  });

  // Cut after the code, the name said nothing but the code and an ellipsis on every line.
  for (const width of [1280, 1366, 1920]) {
    test(`Pusat Biaya ditulis kodenya, namanya lewat papan ketik pada ${String(width)}px`, async ({
      page,
    }) => {
      const centre = {
        id: '0190f1d2-0000-7000-8000-00000000c010',
        code: 'OPS-JKT',
        name: 'Operasional Jakarta',
      };
      await openAsGiven(
        page,
        { ...posted, lines: posted.lines.map((each) => ({ ...each, cost_center: centre })) },
        width,
      );
      const code = page.getByRole('cell').getByText(centre.code, { exact: true }).first();
      expect(await code.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);

      await code.focus();

      await expect(code).toBeFocused();
      await expect(page.getByRole('tooltip')).toHaveText('OPS-JKT — Operasional Jakarta');
    });
  }

  // #823: the journal is read right before Posting, so the Akun takes its room first.
  const akunName = 'Beban Gaji dan Tunjangan Petugas Pengamanan A';
  const centre = {
    id: '0190f1d2-0000-7000-8000-00000000c010',
    code: 'KMN-CKG',
    name: 'Keamanan Cakung',
  };
  const memo = 'Pengamanan gudang Cakung, April 2027';
  /** `posted` whose journal names a Pusat Biaya and a memo on every line, in 13 digits. */
  const journalled = (name = akunName): Schemas['SalesInvoice'] => {
    const entry = posted.trail.journal_entry;
    return {
      ...posted,
      trail: {
        ...posted.trail,
        ...(entry && {
          journal_entry: {
            ...entry,
            lines: entry.lines.map((each) => ({
              ...each,
              account: account('6110', name),
              cost_center: centre,
              memo,
              amount_tx: huge,
              amount_base: huge,
            })),
          },
        }),
      },
    };
  };
  const journalRegion = (page: Page) =>
    page.getByRole('region', { name: messages.sourceDocument('').journalEntryTitle });
  const cutBy = (text: Locator) => text.evaluate((el) => el.scrollWidth - el.clientWidth);
  const tallest = (rows: Locator) =>
    rows.evaluateAll((all) => Math.max(...all.map((row) => row.getBoundingClientRect().height)));

  for (const width of [1366, 1440]) {
    test(`Entri Jurnal menulis nama Akun utuh dan Pusat Biaya sebagai kode pada ${String(width)}px`, async ({
      page,
    }) => {
      expect(akunName).toHaveLength(45);
      await openAsGiven(page, journalled(), width);
      const journal = journalRegion(page);
      const name = journal.getByText(`6110 — ${akunName}`, { exact: true }).first();
      await expect(name).toBeVisible();

      expect(await cutBy(name)).toBeLessThanOrEqual(0);
      expect(await tallest(journal.locator('tbody > tr[data-row-key]'))).toBeLessThanOrEqual(52);
      const code = journal.getByText(centre.code, { exact: true }).first();
      await code.focus();
      await expect(page.getByRole('tooltip')).toHaveText(`${centre.code} — ${centre.name}`);
      expect((await clippedText(page)).filter((words) => words.includes('9.999'))).toEqual([]);
    });
  }

  test('keterangan jurnal yang tidak kebagian 88px tidak digambar, dan ikut nama Akun', async ({
    page,
  }) => {
    const name = `${akunName} dan Kebersihan Gedung Kantor Pusat`;
    await openAsGiven(page, journalled(name), 1200);
    const journal = journalRegion(page);
    await expect(journal.getByRole('table').first()).toBeVisible();

    // Only read out: no box of it is drawn in the row.
    await expect(journal.getByText(memo, { exact: true }).first()).not.toBeInViewport({
      ratio: 0.5,
    });
    await journal.getByText(`6110 — ${name}`, { exact: true }).first().hover();
    await expect(page.getByRole('tooltip')).toContainText(memo);
  });

  test('keterangan jurnal memakai sisa ruang nama Akun yang pendek', async ({ page }) => {
    await openAsGiven(page, journalled('Kas'), 1366);
    const text = journalRegion(page).getByText(memo, { exact: true }).first();

    await expect(text).toBeInViewport({ ratio: 1 });
    expect((await text.boundingBox())?.width ?? 0).toBeGreaterThanOrEqual(88);
  });

  // #823: its cancelled value stands under the amount, not in a column that took the name's room.
  const itemName = 'Jasa Tenaga Pengamanan';
  const creditNoted = (amount: string, cancelledValue: string): Schemas['SalesInvoice'] => ({
    ...thirteenDigits,
    lines: thirteenDigits.lines.map((each) => ({
      ...each,
      item: { ...line.item, code: 'JSA-PAM-01', name: itemName },
      quantity: '10',
      unit: 'Orang/Bulan',
      unit_price: amount,
      amount,
      dpp_amount: amount,
      ppn_amount: '7177500',
      cancelled: cancelledValue,
    })),
  });
  const cancelled = 'dibatalkan 6.525.000,00';

  for (const width of [1200, 1280, 1366]) {
    test(`faktur ber-Nota Kredit muat di kartunya pada ${String(width)}px`, async ({ page }) => {
      expect(`JSA-PAM-01 — ${itemName}`).toHaveLength(35);
      await openAsGiven(page, creditNoted('65250000', '6525000'), width);
      const note = page.getByText(cancelled);
      await expect(note).toBeVisible();

      const sheet = page.locator('[data-sheet-lines]').first();
      expect(
        await sheet
          .getByRole('table')
          .last()
          .evaluate((table) => table.scrollWidth - (table.parentElement?.clientWidth ?? 0)),
      ).toBeLessThanOrEqual(1);
      expect(await tallest(sheet.locator('tbody > tr[data-row-key]'))).toBeLessThanOrEqual(52);
      expect((await clippedText(page)).filter((words) => words.includes('.000'))).toEqual([]);
      // Where it stands out of Jumlah it is over nothing: 16px at least from the next figure.
      const ppn = await sheet.getByText('7.177.500,00').first().boundingBox();
      const said = await note.boundingBox();
      expect((said?.x ?? 0) - (ppn?.x ?? 0) - (ppn?.width ?? 0)).toBeGreaterThanOrEqual(16);
      if (width === 1366) {
        expect(await cutBy(sheet.getByText(itemName, { exact: true }).first())).toBeLessThanOrEqual(
          0,
        );
      }
    });
  }

  test('nilai dibatalkan 13 digit terbaca utuh pada 1366px', async ({ page }) => {
    await openAsGiven(page, {
      ...thirteenDigits,
      lines: thirteenDigits.lines.map((each) => ({ ...each, cancelled: huge })),
    });

    await expect(page.getByText('dibatalkan 9.999.999.999.999,00')).toBeInViewport({ ratio: 1 });
    expect(
      await page
        .locator('[data-sheet-lines]')
        .first()
        .getByRole('table')
        .last()
        .evaluate((table) => table.scrollWidth - (table.parentElement?.clientWidth ?? 0)),
    ).toBeLessThanOrEqual(1);
    expect((await clippedText(page)).filter((words) => words.includes('9.999'))).toEqual([]);
  });

  test('kertas memuat Pusat Biaya, keterangan jurnal, dan nilai dibatalkan', async ({ page }) => {
    const { lines: noted } = creditNoted('65250000', '6525000');
    await openAsGiven(page, { ...journalled(), lines: noted }, 1366);
    await expect(journalRegion(page).getByRole('table').first()).toBeVisible();

    const paper = (await sheetsOf(await page.pdf({ format: 'A4' }))).join('\n');
    const words = paper.replaceAll(/\s+/g, '');

    for (const what of [centre.code, centre.name, memo, cancelled]) {
      expect(words).toContain(what.replaceAll(/\s+/g, ''));
    }
  });

  // The same shape at every width: the time beside the step's name, the User under it.
  for (const width of [1280, 1366, 1920]) {
    test(`Jejak Dokumen menulis waktu di sebelah nama langkah pada ${String(width)}px`, async ({
      page,
    }) => {
      await openInvoice(page, posted, width);
      const step = page
        .getByRole('region', { name: cycle.trailTitle })
        .getByRole('listitem')
        .first();
      const label = await step.getByText(cycle.createdLabel, { exact: true }).boundingBox();
      const when = await step.getByText(/\d{4}, \d{2}\.\d{2}$/).boundingBox();
      const who = await step.getByText(posted.trail.created_by.name, { exact: true }).boundingBox();

      expect(Math.abs((when?.y ?? 0) - (label?.y ?? 0))).toBeLessThanOrEqual(2);
      expect(when?.x).toBeGreaterThan((label?.x ?? 0) + (label?.width ?? 0));
      expect(who?.y).toBeGreaterThanOrEqual((label?.y ?? 0) + (label?.height ?? 0) - 1);
      expect(who?.x).toBe(label?.x);
    });
  }

  test('nomor faktur di Tanda Terima seberat tautan nomor di tabel lain', async ({ page }) => {
    const receipt = visits.find(
      ({ route }) => route === '/sales/invoice-handovers/$invoiceHandoverId',
    );
    await openAt(page, receipt?.path ?? '', title(page), receipt?.instead);

    const number = page.getByRole('table').getByRole('link').first();
    await expect(number).toHaveCSS('font-weight', '600');
  });

  test('nomor faktur di Tanda Terima tetap satu baris pada 1200px dengan data terburuk', async ({
    page,
  }) => {
    const receipt = visits.find(
      ({ route }) => route === '/sales/invoice-handovers/$invoiceHandoverId',
    );
    await page.setViewportSize({ width: 1200, height: 800 });
    await openAt(page, receipt?.path ?? '', title(page), receipt?.worst);

    const rows = await page
      .getByRole('table')
      .getByRole('link')
      .evaluateAll((links) => links.map((link) => link.getClientRects().length));

    expect(Math.max(...rows)).toBe(1);
  });

  test('tampil seperti gambar acuan', async ({ page }) => {
    await openInvoice(page, posted, 1200);
    await expect(page).toHaveScreenshot('detail.png', { animations: 'disabled', fullPage: true });
  });
});

// The examination screen: a Faktur Diajukan, the Entri Jurnal its Posting would write, and its place
// in the queue (#531).
test.describe('detail dokumen Diajukan', () => {
  const cycle = messages.sourceDocument(messages.salesInvoices.title);
  const preview = messages.journalPreview;
  const title = (page: Page) => page.getByRole('heading', { level: 1 });
  const visit = visits.find((each) => each.state === 'Diajukan');
  const usual = visit?.instead ?? {};
  const openWaiting = async (page: Page, answers: Record<string, unknown>, width: number) => {
    await page.setViewportSize({ width, height: 800 });
    await openAt(page, visit?.path ?? '', title(page), answers);
  };
  const card = (page: Page) => page.getByRole('region', { name: preview.title }).first();

  // break-ui: the bold totals of 13 digits were wider than their column.
  for (const width of [1024, 1200, 1440]) {
    test(`jurnal dengan data terburuk terbaca tanpa digulir ke samping pada ${String(width)}px`, async ({
      page,
    }) => {
      await openWaiting(page, visit?.worst ?? {}, width);
      await expect(
        card(page)
          .getByRole('cell', { name: messages.journalEntry.refLabel('1201', unbroken) })
          .first(),
      ).toBeVisible();

      expect(
        await card(page).evaluate((el) =>
          [...el.querySelectorAll('.ant-table-content, .ant-table-body, td')]
            .filter((box) => box.scrollWidth > box.clientWidth + 1)
            .map((box) => box.textContent.slice(0, 60)),
        ),
      ).toEqual([]);
      expect(await pageOverflow(page)).toBeLessThanOrEqual(0);
    });
  }

  for (const width of widths) {
    test(`Posting yang akan ditolak lolos axe dan terbaca utuh pada ${String(width)}px`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 800 });
      await still(page);
      await answer(page, usual);
      // Added after the answers above, so it is the one asked first.
      await page.route('**/journal-preview', (route) =>
        route.fulfill({
          status: 422,
          json: {
            type: 'about:blank',
            title: 'Unprocessable Entity',
            status: 422,
            code: 'ACCOUNT_NOT_POSTABLE',
            errors: [
              {
                field: 'lines.0.revenue_account_id',
                code: 'ACCOUNT_NOT_POSTABLE',
                message: `Akun ${unbroken} tidak bisa diposting`,
              },
            ],
          },
        }),
      );
      await page.goto(visit?.path ?? '');

      await expect(page.getByText(preview.rejected)).toBeVisible();
      await onScreen(page.getByRole('link', { name: preview.fixes.accounts }));
      expect((await new AxeBuilder({ page }).withTags(wcag).analyze()).violations).toEqual([]);
      expect(await pageOverflow(page)).toBeLessThanOrEqual(0);
      expect(await clippedText(page)).toEqual([]);
    });

    test(`sesudah Posting dokumen berikutnya terbuka dengan pesannya pada ${String(width)}px`, async ({
      page,
    }) => {
      const list = usual['/api/v1/sales-invoices'] as { items: { id: string }[] };
      const at = list.items.findIndex(({ id }) => id === submitted.id);
      const nextId = list.items[at + 1]?.id ?? '';
      const asked = `/api/v1/sales-invoices/${submitted.id}`;
      const waiting = usual[asked] as Schemas['SalesInvoice'];
      await openWaiting(
        page,
        {
          ...usual,
          [`${asked}/post`]: { ...waiting, status: 'POSTED', number: 'INV/2026/03/0009' },
          [`/api/v1/sales-invoices/${nextId}`]: {
            ...waiting,
            id: nextId,
            draft_code: 'DRAFT-0003',
          },
          [`/api/v1/sales-invoices/${nextId}/journal-preview`]: journalPreview,
        },
        width,
      );

      await page.getByRole('button', { name: cycle.post, exact: true }).click();
      await page.getByRole('button', { name: cycle.confirmPost }).click();

      await onScreen(
        page.getByRole('link', {
          name: messages.documentQueue.see('faktur'),
        }),
      );
      await expect(title(page)).toContainText('DRAFT-0003');
      await expect(title(page)).toBeFocused();
      await expect(card(page)).toBeVisible();
      expect((await new AxeBuilder({ page }).withTags(wcag).analyze()).violations).toEqual([]);
      expect(await pageOverflow(page)).toBeLessThanOrEqual(0);
      expect(await clippedText(page)).toEqual([]);
    });
  }

  test('antrean dan tombolnya tidak menggeser halaman ke samping pada 320px', async ({ page }) => {
    await openWaiting(page, visit?.worst ?? {}, 320);
    await onScreen(page.getByRole('group', { name: messages.documentQueue.label }));
    await expect(card(page)).toBeVisible();

    expect(await pageOverflow(page)).toBeLessThanOrEqual(0);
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

  /**
   * The texts cut short that should not be. A Pusat Biaya beside few figures keeps one line (#636),
   * and so does a name or a Deskripsi of more than 35 letters on a line (#774): each is whole on
   * hover and focus.
   */
  const cutInError = async (page: Page) =>
    (await clippedText(page)).filter(
      (text) => !text.startsWith('OPS-JKT — ') && !longInARow.some((long) => text.endsWith(long)),
    );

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
          ...(print ? [page.getByRole('link', { name: messages.reports.print, exact: true })] : []),
        ];
        for (const part of parts) {
          await expect(part).toBeInViewport({ ratio: 1 });
          expect(await part.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(
            1,
          );
        }
        expect(await pageOverflow(page)).toBeLessThanOrEqual(0);
        expect(await cutInError(page)).toEqual([]);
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
        expect(await cutInError(page)).toEqual([]);
      });
    }
  }

  // A name of 100 characters with no space once ran under the Nominal, Kode Pajak and all (#540).
  test('Keterangan Uang Muka yang panjang tidak mendorong Kode Pajak keluar', async ({ page }) => {
    for (const visit of visits.filter(({ route }) =>
      ['/sales/deposits/$customerDepositId', '/purchasing/deposits/$vendorDepositId'].includes(
        route,
      ),
    )) {
      await page.setViewportSize({ width: 1280, height: 800 });
      await openAt(page, visit.path, title(page), visit.worst);
      const value = page.getByRole('table').last();
      await expect(value).toBeVisible();

      expect(
        await value.evaluate((table) => {
          const box = table.parentElement;
          return box === null ? undefined : box.scrollWidth - box.clientWidth;
        }),
      ).toBeLessThanOrEqual(0);
    }
  });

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

// Why a document was returned to Draf (#532): the dialog that asks for it, and the banner that says
// it. `setiap halaman` reads the banner at the two desktop widths; these go narrower and open the
// dialog.
test.describe('alasan dikembalikan', () => {
  const cycle = messages.sourceDocument(messages.salesInvoices.title);
  const title = (page: Page) => page.getByRole('heading', { level: 1 });
  const sentBack = visits.find((each) => each.state === 'Dikembalikan');
  const examined = visits.find((each) => each.state === 'Diajukan');

  // break-ui: a reason at the server's limit, opening with a word nothing breaks, on a phone too.
  for (const width of [320, ...widths]) {
    test(`alasan terpanjang terbaca utuh di banner pada ${String(width)}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      await openAt(page, sentBack?.path ?? '', title(page), sentBack?.worst ?? {});
      const banner = page.getByRole('note');
      await expect(banner).toBeVisible();

      expect(await banner.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
      expect(await pageOverflow(page)).toBeLessThanOrEqual(0);
    });
  }

  for (const width of [320, ...widths]) {
    test(`dialog Kembalikan ke Draf lolos axe dan terbaca utuh pada ${String(width)}px`, async ({
      page,
    }) => {
      const answers = examined?.worst ?? {};
      const asked = `/api/v1/sales-invoices/${submitted.id}`;
      const held = answers[asked] as Schemas['SalesInvoice'];
      await page.setViewportSize({ width, height: 800 });
      await openAt(page, examined?.path ?? '', title(page), {
        ...answers,
        // Submitted by someone else with the longest name, whom the dialog names.
        [asked]: {
          ...held,
          trail: {
            ...held.trail,
            submitted_by: { ...held.trail.created_by, id: 'x', name: unbroken },
          },
        },
      });
      await page.getByRole('button', { name: cycle.returnToDraft }).click();
      const dialog = page.getByRole('dialog');
      await expect(dialog).not.toHaveClass(/ant-zoom-appear/);
      await expect(dialog.getByText(cycle.returnHelp(unbroken))).toBeVisible();
      const reason = dialog.getByLabel(messages.returnForm.reasonLabel);
      await reason.fill(`${unbroken} ${'harga belum sesuai PO '.repeat(20)}`);
      await dialog.getByRole('button', { name: cycle.returnToDraft }).click();
      await expect(dialog.getByText(messages.returnForm.tooLong(500))).toBeVisible();

      // The message still fades in for a frame or two, which reads as a fainter colour.
      await expect(async () => {
        expect((await new AxeBuilder({ page }).withTags(wcag).analyze()).violations).toEqual([]);
      }).toPass({ timeout: 5000 });
      expect(await pageOverflow(page)).toBeLessThanOrEqual(0);
      expect(await dialog.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
      await onScreen(dialog.getByRole('button', { name: cycle.returnToDraft }));
    });
  }
});

// #774: a row of a detail page is two rows of text at most, so a document is matched against its
// paper without scrolling after every line. Names are as long as the company's own, 35 letters.
test.describe('baris detail paling banyak dua baris teks', () => {
  const name = 'Jasa Petugas Keamanan Gedung Kantor';
  const other = 'Pengamanan gudang Cakung, April 2027';
  const twelve = Array.from({ length: 12 }, (_, index) => index + 1);
  /** Odd lines say their name again as Deskripsi; even ones something else. */
  const said = (line_no: number) => (line_no % 2 === 1 ? name : other);
  const centre = {
    id: '0190f1d2-0000-7000-8000-00000000c009',
    code: 'OPS-JKT',
    name: 'Operasional Jakarta',
  };
  const taxCode = {
    id: '0190f1d2-0000-7000-8000-0000000d0099',
    code: 'PPN12-PPH23',
    name: 'PPN 12% dan PPh 23 Jasa',
    is_active: true,
  };
  const akun = { code: '4101', name: 'Pendapatan Jasa Pengamanan Terpadu' };
  const invoice: Schemas['SalesInvoice'] = {
    ...posted,
    lines: twelve.map((line_no) => ({
      ...line,
      line_no,
      item: { ...line.item, code: 'JSA-PAM-02', name },
      description: said(line_no),
      quantity: '11',
      unit: 'Orang/Bulan',
      tax_code: taxCode,
      revenue_account: account(akun.code, akun.name),
      cost_center: centre,
    })),
  };
  const bill: Schemas['APBill'] = {
    ...apBill,
    lines: apBill.lines.flatMap((each) =>
      twelve.map((line_no) => ({
        ...each,
        line_no,
        account: account(akun.code, akun.name),
        description: said(line_no),
        quantity: '11',
        tax_code: taxCode,
        cost_center: centre,
      })),
    ),
  };
  const receipt: Schemas['CustomerPayment'] = {
    ...payment,
    allocations: payment.allocations.slice(0, 1).flatMap((each) =>
      twelve.map((line_no) => ({
        ...each,
        line_no,
        invoice: { ...each.invoice, number: `INV/2027/01/${String(line_no).padStart(4, '0')}` },
      })),
    ),
  };
  const spent: Schemas['CashDisbursement'] = {
    ...disbursement,
    lines: disbursement.lines.slice(0, 1).flatMap((each) =>
      twelve.map((line_no) => ({
        ...each,
        line_no,
        account: account(akun.code, akun.name),
        description: said(line_no),
      })),
    ),
  };
  const faktur = {
    label: 'Faktur Penjualan',
    at: `/sales/invoices/${invoice.id}`,
    api: 'sales-invoices',
    body: invoice,
  };
  const tagihan = {
    label: 'Tagihan Vendor',
    at: `/purchasing/bills/${bill.id}`,
    api: 'ap-bills',
    body: bill,
  };
  const details = [
    faktur,
    tagihan,
    {
      label: 'Penerimaan Pelanggan',
      at: `/sales/customer-payments/${receipt.id}`,
      api: 'customer-payments',
      body: receipt,
    },
    {
      label: 'Kas Keluar',
      at: `/cash-bank/disbursements/${spent.id}`,
      api: 'cash-disbursements',
      body: spent,
    },
  ];
  const title = (page: Page) => page.getByRole('heading', { level: 1 });
  const opened = async (
    page: Page,
    { at, api, body }: (typeof details)[number],
    size = { width: 1366, height: 650 },
  ) => {
    await page.setViewportSize(size);
    await openAt(page, at, title(page), { [`/api/v1/${api}/${body.id}`]: body });
    await expect(sheet(page).locator('tbody > tr[data-row-key]').first()).toBeVisible();
  };
  const sheet = (page: Page) => page.locator('[data-sheet-lines]').first();
  const boxes = (rows: Locator) =>
    rows.evaluateAll((all) =>
      all
        .filter((row) => row.getClientRects().length > 0)
        .map((row) => row.getBoundingClientRect())
        .map(({ height, bottom }) => ({ height, bottom })),
    );

  for (const detail of details) {
    for (const size of [
      { width: 1366, height: 650 },
      { width: 1280, height: 600 },
      { width: 1200, height: 800 },
    ]) {
      test(`${detail.label}: tiap baris paling banyak 52px pada ${String(size.width)} x ${String(size.height)}`, async ({
        page,
      }) => {
        await opened(page, detail, size);

        const rows = await boxes(sheet(page).locator('tbody > tr[data-row-key]'));

        expect(rows).toHaveLength(12);
        expect(Math.max(...rows.map(({ height }) => height))).toBeLessThanOrEqual(52);
        expect(await pageOverflow(page)).toBeLessThanOrEqual(0);
        // Every column stands on the sheet.
        expect(
          await sheet(page)
            .getByRole('table')
            .last()
            .evaluate((table) => table.scrollWidth - (table.parentElement?.clientWidth ?? 0)),
        ).toBeLessThanOrEqual(1);
      });
    }

    test(`${detail.label}: sedikitnya 8 baris terlihat pada 1366 x 650`, async ({ page }) => {
      await opened(page, detail);

      const rows = await boxes(sheet(page).locator('tbody > tr[data-row-key]'));

      expect(rows.filter(({ bottom }) => bottom <= 650).length).toBeGreaterThanOrEqual(8);
    });
  }

  // #834: a name as ordinary as the company's own is whole beside every column, and its code is in
  // sight under it, as people match a line by it.
  test('nama Barang/Jasa 35 huruf utuh pada 1366px, dengan kodenya selalu terlihat', async ({
    page,
  }) => {
    await opened(page, faktur);
    const rows = sheet(page).locator('tbody > tr[data-row-key]');

    for (const row of [rows.nth(0), rows.nth(1)]) {
      const shown = row.getByText(name, { exact: true }).first();
      await expect(shown).toBeInViewport();
      expect(await shown.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
      await expect(row.getByText('JSA-PAM-02', { exact: true })).toBeInViewport({ ratio: 1 });
    }
    // The Deskripsi beside the code is whole, under Kuantitas and Harga satuan, and stops before
    // what the row says of its Kode Pajak.
    const description = rows.nth(1).getByText(other, { exact: true });
    const words = await description.boundingBox();
    const beside = await rows.nth(1).getByRole('cell').nth(4).boundingBox();
    expect((words?.x ?? 0) + (words?.width ?? 0)).toBeLessThanOrEqual(beside?.x ?? 0);
    await expect(description).toBeInViewport({ ratio: 1 });
    // Also while the pointer gives the row's cells their colour.
    await rows.nth(1).getByRole('cell').first().hover();
    expect(
      await description.evaluate((el) => {
        const { right, top, height } = el.getBoundingClientRect();
        const found = document.elementFromPoint(right - 1, top + height / 2);
        // What is drawn there is the line's own text, not a cell over it.
        return found !== null && found.closest('td')?.contains(el) === true;
      }),
    ).toBe(true);
    await page.emulateMedia({ media: 'print' });
    await expect(rows.nth(1).getByText('JSA-PAM-02', { exact: true })).toBeInViewport({ ratio: 1 });
  });

  for (const width of [1200, 1366]) {
    test(`Deskripsi panjang di baris kedua berhenti sebelum Kode Pajak pada ${String(width)}px`, async ({
      page,
    }) => {
      const long = `${other}, ${other}, ${other}`;
      await opened(
        page,
        {
          ...faktur,
          body: {
            ...invoice,
            lines: invoice.lines.map((each) => ({ ...each, description: long })),
          },
        },
        { width, height: 650 },
      );
      const row = sheet(page).locator('tbody > tr[data-row-key]').first();

      const text = row.getByText(long, { exact: true }).first();
      const edge = await text.evaluate((el) => el.parentElement?.getBoundingClientRect().right);
      // The Kode Pajak's words start 8px inside their cell, 16px from these at the least.
      const beside = await row.getByRole('cell').nth(4).boundingBox();
      expect((beside?.x ?? 0) - (edge ?? 0)).toBeGreaterThanOrEqual(8);
    });
  }

  test('Deskripsi yang sama dengan nama tidak ditulis dua kali, dan Akun tetap bisa dibaca', async ({
    page,
  }) => {
    await opened(page, faktur);
    const rows = sheet(page).locator('tbody > tr[data-row-key]');
    const account = `${messages.salesInvoices.revenueAccountLabel}: 4101 — ${akun.name}`;

    // Line 1: the Akun stands in the second row, in place of the Deskripsi. Without its label, so
    // the Akun itself is read in a narrow column.
    await expect(rows.nth(0).getByText(`4101 — ${akun.name}`, { exact: true })).toBeInViewport();
    // The name stands once on screen: the other is the Deskripsi, kept for paper.
    await expect(rows.nth(0).getByText(name, { exact: true })).toHaveCount(2);
    await expect(rows.nth(0).getByText(name, { exact: true }).last()).not.toBeInViewport({
      ratio: 0.5,
    });
    // Line 2: the Deskripsi stands there, and the Akun comes with the name.
    await expect(rows.nth(1).getByText(other, { exact: true })).toBeInViewport();
    await rows.nth(1).getByText(name, { exact: true }).first().hover();
    await expect(page.getByRole('tooltip')).toContainText(account);
    // By keyboard too.
    await page.mouse.move(0, 0);
    await expect(page.getByRole('tooltip')).toBeHidden();
    await rows.nth(1).locator('[tabindex="0"]').first().focus();
    await expect(page.getByRole('tooltip')).toContainText(account);
  });

  // Counting the words on paper passes a name stacked a word a line, or a column covered.
  for (const detail of [faktur, tagihan]) {
    test(`${detail.label}: di kertas semua kolom muat, dan nama tidak menjadi tumpukan kata`, async ({
      page,
    }) => {
      await opened(page, detail);
      // An A4 sheet less 10 mm margins, narrower than any screen.
      await page.evaluate(() => window.dispatchEvent(new Event('beforeprint')));
      await page.setViewportSize({ width: 718, height: 1123 });
      await page.emulateMedia({ media: 'print' });

      expect(
        await sheet(page)
          .getByRole('table')
          .last()
          .evaluate((table) => table.scrollWidth - (table.parentElement?.clientWidth ?? 0)),
      ).toBeLessThanOrEqual(0);
      const named = await sheet(page).locator('thead th').nth(1).boundingBox();
      expect(named?.width ?? 0).toBeGreaterThanOrEqual(140);
      const rows = await boxes(sheet(page).locator('tbody > tr[data-row-key]'));
      expect(Math.max(...rows.map(({ height }) => height))).toBeLessThanOrEqual(160);
    });
  }

  for (const detail of [faktur, tagihan]) {
    test(`${detail.label}: kertas memuat Deskripsi, Akun, DPP, dan PPN tiap baris`, async ({
      page,
    }) => {
      await opened(page, detail);

      const paper = (await sheetsOf(await page.pdf({ format: 'A4' }))).join('\n');
      const words = paper.replaceAll(/\s+/g, '');
      const times = (what: string) => words.split(what.replaceAll(/\s+/g, '')).length - 1;

      // Six lines of the twelve say something else than their name.
      expect(times(other)).toBe(6);
      // The Akun of every line, and on a Faktur its Deskripsi that repeats the name too.
      expect(times(akun.name)).toBeGreaterThanOrEqual(12);
      expect(times(name)).toBeGreaterThanOrEqual(detail === faktur ? 18 : 6);
      expect(
        times(messages.salesInvoices.dppLabel + '11.000.000') +
          times(messages.apBills.dppLabel + '9.166.667'),
      ).toBeGreaterThanOrEqual(12);
      expect(
        times(messages.salesInvoices.ppnLabel + '1.320.000') +
          times(messages.apBills.ppnLabel + '1.100.000'),
      ).toBeGreaterThanOrEqual(12);
    });
  }

  test('Entri Jurnal: satu baris tiap Akun, dan "Tampilkan semua" sejajar kolom pertama', async ({
    page,
  }) => {
    const entry = posted.trail.journal_entry;
    if (entry === undefined) {
      return;
    }
    const long: Schemas['SalesInvoice'] = {
      ...invoice,
      lines: [
        ...invoice.lines,
        ...invoice.lines.map((each) => ({ ...each, line_no: each.line_no + 12 })),
      ],
      trail: {
        ...posted.trail,
        journal_entry: {
          ...entry,
          lines: entry.lines.map((each) => ({
            ...each,
            account: account(akun.code, akun.name),
            cost_center: centre,
            memo: 'Pengamanan gudang Cakung dan kantor pusat, April 2027',
          })),
        },
      },
    };
    await opened(page, { ...faktur, body: long });
    const journal = page.getByRole('region', {
      name: messages.sourceDocument('').journalEntryTitle,
    });

    const rows = await boxes(journal.locator('tbody > tr[data-row-key]'));
    expect(Math.max(...rows.map(({ height }) => height))).toBeLessThanOrEqual(38);

    /** Where the words of `of` begin, whatever room its box keeps before them. */
    const wordsAt = (of: Locator) =>
      of.evaluate((element) => {
        const words = document.createRange();
        words.selectNodeContents(element);
        return words.getBoundingClientRect().x;
      });
    const more = sheet(page).getByText(messages.documentForm.showAllLines(24), { exact: true });
    const first = sheet(page).locator('thead th').first();
    expect(await wordsAt(more)).toBe(await wordsAt(first));
  });
});
