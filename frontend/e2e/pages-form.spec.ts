/// <reference lib="dom" />
// The forms of a document.
// What these checks are for, and what answers them: browser.ts.
import AxeBuilder from '@axe-core/playwright';
import { type Locator, type Page, expect, test } from '@playwright/test';

import { messages } from '../src/lib/messages/index.ts';
import {
  answer,
  busy,
  chooseFromMenu,
  clippedText,
  faintPlaceholders,
  openAt,
  pageOverflow,
  widths,
  wcag,
  scrolledDown,
} from './browser.ts';
import {
  account,
  costCenterRef,
  customer,
  type Schemas,
  draft,
  draftLines,
  formOptions,
  idr,
  me,
  posted,
  submitted,
  unbroken,
} from './fixtures.ts';
import { customerDeposit, journal, longAccount } from './fixtures/documents.ts';
import { longDraft, worstDraft } from './fixtures/invoices.ts';
import { bankAccount } from './fixtures/records.ts';
import { reconciliationAnswers } from './fixtures/reconciliation.ts';
import { responses } from './fixtures/responses.ts';
import { asUsed } from './fixtures/asUsed.ts';
import * as billForms from './fixtures/billForms.ts';
import * as cashForms from './fixtures/cashForms.ts';
import * as invoiceForms from './fixtures/invoiceForms.ts';
import * as invoices from './fixtures/invoices.ts';
import { visits } from './visits.ts';

/** How tall each row is, whatever it holds: one line of text, its rule included. */
const rowHeights = async (rows: Locator) => [
  ...new Set(await rows.evaluateAll((all) => all.map((row) => row.getBoundingClientRect().height))),
];

/** The texts of a line cut short where their column ends that do not say themselves on hover. */
const lostTexts = (rows: Locator) =>
  rows
    .locator('textarea')
    .evaluateAll((all) =>
      all.flatMap((each) =>
        each instanceof HTMLTextAreaElement &&
        each.scrollWidth > each.clientWidth &&
        each.title !== each.value
          ? [each.value]
          : [],
      ),
    );

/** The figures typed or worked out in the rows that are cut short. */
const cutFigures = (rows: Locator) =>
  rows
    .locator('input[inputmode="decimal"], [data-align="end"] output, .ant-picker input')
    .evaluateAll((all) =>
      all
        .filter((each) => each.scrollWidth > each.clientWidth)
        .map((each) => (each instanceof HTMLInputElement ? each.value : each.textContent)),
    );

/** Whether nothing lies over the middle of `part`, such as the bar or the column names. */
const uncovered = (part: Locator) =>
  part.evaluate((element) => {
    const box = element.getBoundingClientRect();
    const top = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
    return top !== null && (element === top || element.contains(top));
  });

/** The names of the isian, in the window, that the open panel of Catatan lies over. */
const covered = (notes: Locator) =>
  notes.evaluate((textarea) => {
    const panel = textarea.closest('[data-opens]');
    return [...(textarea.closest('form')?.querySelectorAll('input, textarea') ?? [])].flatMap(
      (isian) => {
        const box = isian.getBoundingClientRect();
        const top = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
        return panel?.contains(top) === true && !panel.contains(isian)
          ? [isian.getAttribute('aria-label') ?? isian.id]
          : [];
      },
    );
  });

/** How far the open panel stands off its button, under it or beside it, and its Catatan's lines. */
const stands = (notes: Locator) =>
  notes.evaluate((textarea) => {
    const panel = textarea.closest('[data-opens]');
    const at = panel?.getBoundingClientRect();
    const button = panel?.parentElement?.querySelector('button')?.getBoundingClientRect();
    return {
      off: Math.max((at?.top ?? 0) - (button?.bottom ?? 0), (at?.left ?? 0) - (button?.right ?? 0)),
      lines: Math.floor(textarea.clientHeight / parseFloat(getComputedStyle(textarea).lineHeight)),
    };
  });

/** Scrolls the lines until `part` stands half under their foot, where the strip and the bar are. */
const scrollUnderFoot = (part: Locator) =>
  part.evaluate((element) => {
    const lines = element.closest('#baris');
    if (lines !== null) {
      const box = element.getBoundingClientRect();
      lines.scrollBy(0, box.top + 0.4 * box.height - lines.getBoundingClientRect().bottom);
    }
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
  const openForm = async (page: Page, width: number, id = draft.id, height = 900) => {
    await page.setViewportSize({ width, height });
    await openAt(
      page,
      `/sales/invoices/${id}/edit`,
      page.getByText(shared.save, { exact: true }),
      asWriter,
    );
  };
  for (const width of widths) {
    test(`lolos axe WCAG A/AA pada ${String(width)}px`, async ({ page }) => {
      await openForm(page, width);

      expect((await new AxeBuilder({ page }).withTags(wcag).analyze()).violations).toEqual([]);
      await bar(page).getByRole('button', { name: shared.save }).focus();
      expect(await faintPlaceholders(page)).toEqual([]);
    });

    test(`nama isian kepala tetap satu baris pada ${String(width)}px, juga dengan huruf yang lebih lebar`, async ({
      page,
    }) => {
      await openForm(page, width);
      // As the same font is drawn on another machine: CI put the longest of them on two lines.
      await page.addStyleTag({ content: 'label { letter-spacing: 0.5px }' });

      const names = page.locator('form label:visible');
      await expect(names).not.toHaveCount(0);
      const heights = await names.evaluateAll((all) => all.map((name) => name.clientHeight));
      expect(new Set(heights).size).toBe(1);
      expect(await pageOverflow(page)).toBeLessThanOrEqual(0);
    });

    test(`setiap baris dokumen setinggi satu baris teks, dan yang terpotong menyebut utuhnya, pada ${String(width)}px`, async ({
      page,
    }) => {
      await openForm(page, width);

      await expect(rows(page)).toHaveCount(draftLines.length);
      expect(await rowHeights(rows(page))).toEqual([36]);
      expect(await lostTexts(rows(page))).toEqual([]);
      expect(await cutFigures(rows(page))).toEqual([]);
      expect(await pageOverflow(page)).toBeLessThanOrEqual(0);
      expect(await spilledNames(page)).toEqual([]);
      // A long name or Deskripsi is cut inside its isian, which says it whole on hover.
      const cut = (await clippedText(page)).filter(
        (part) =>
          !draftLines.some(({ item, description }) => [item.name, description].includes(part)),
      );
      expect(cut).toEqual([]);
      for (const [index, { item }] of draftLines.entries()) {
        await expect(rows(page).nth(index).getByTitle(item.name)).not.toHaveCount(0);
      }
    });
  }

  for (const [width, height] of [
    [1440, 900],
    [1024, 768],
    [1024, 650],
  ] as const) {
    // With only the count in the bar, the Draf the server kept was made a second time (#771).
    test(`sesudah Ajukan ditolak karena satu isian, Draf yang tersimpan disebut utuh pada ${String(width)} × ${String(height)}`, async ({
      page,
    }) => {
      await openForm(page, width, worstDraft.id, height);
      await page.route(`**/api/v1/sales-invoices/${worstDraft.id}`, (route) =>
        route.request().method() === 'PUT'
          ? route.fulfill({ json: { ...worstDraft, version: worstDraft.version + 1 } })
          : route.fallback(),
      );
      await page.route(`**/api/v1/sales-invoices/${worstDraft.id}/submit`, (route) =>
        route.fulfill({
          status: 422,
          json: {
            type: 'about:blank',
            title: 'Unprocessable Entity',
            status: 422,
            code: 'VALIDATION_FAILED',
            errors: [{ field: 'lines.0.item_id', message: 'belum punya Akun Pendapatan' }],
          },
        }),
      );

      await bar(page).getByRole('button', { name: shared.saveAndSubmit, exact: true }).click();

      await expect(bar(page).getByRole('alert')).toHaveText(shared.errorCount(1));
      const kept = bar(page)
        .getByRole('status')
        .filter({ hasText: shared.submitRefused(worstDraft.draft_code) });
      await expect(kept).toBeInViewport({ ratio: 1 });
      expect(await kept.evaluate((each) => each.scrollWidth - each.clientWidth)).toBe(0);
      expect(await pageOverflow(page)).toBeLessThanOrEqual(0);
      await page.screenshot({
        path: `../.scratch/ditolak-${String(width)}x${String(height)}.png`,
        animations: 'disabled',
      });
    });
  }

  for (const width of [1440, ...widths]) {
    test(`Deskripsi yang diisi tampil utuh di atas baris bawahnya, yang tidak bergeser, pada ${String(width)}px`, async ({
      page,
    }) => {
      await openForm(page, width);
      const description = page.getByRole('textbox', {
        name: shared.inLine(text.descriptionLabel, 1),
      });
      const height = async () => (await description.boundingBox())?.height ?? 0;
      const places = () =>
        rows(page).evaluateAll((all) => all.map((row) => row.getBoundingClientRect().y));
      const before = await places();

      // A short one is a single line, as tall as its row but for the rule.
      await description.fill('Jasa');
      expect(await height()).toBe(35);
      // It grows while it is typed in.
      await description.pressSequentially(' pengamanan gudang Desember 2026 tiga regu');
      await expect(description).toHaveValue('Jasa pengamanan gudang Desember 2026 tiga regu');
      expect(await height()).toBeGreaterThan(35);
      expect(await description.evaluate((area) => area.scrollHeight - area.clientHeight)).toBe(0);
      expect(await places()).toEqual(before);
      // A new line typed or pasted stays out, and the caret where it was.
      await description.press('Shift+Enter');
      await description.press('ArrowLeft');
      await page.keyboard.insertText('\n');
      await page.keyboard.type('.');
      await expect(description).toHaveValue('Jasa pengamanan gudang Desember 2026 tiga reg .u');
      // Left, it is one line again, and shown whole once it is back.
      await description.press('Enter');
      expect(await height()).toBe(35);
      await page.keyboard.press('Shift+Tab');
      await expect(description).toBeFocused();
      expect(await height()).toBeGreaterThan(35);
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

  test('Deskripsi tetap satu baris dan tampil utuh saat difokus sesudah jendela menyempit', async ({
    page,
  }) => {
    await openForm(page, 1440);
    await page.setViewportSize({ width: 1024, height: 900 });
    const description = page.getByRole('textbox', {
      name: shared.inLine(text.descriptionLabel, 1),
    });

    expect(await rowHeights(rows(page))).toEqual([36]);
    await description.focus();
    expect(await description.evaluate((area) => area.scrollHeight - area.clientHeight)).toBe(0);
  });

  // Hal is a sentence of its own: whole before it is typed in, and the same box while it is (#748).
  for (const width of [1366, 1280, 1200, 1024]) {
    test(`Hal 50 huruf utuh tanpa difokus, dan kotaknya tetap saat difokus, pada ${String(width)}px`, async ({
      page,
    }) => {
      await openForm(page, width, undefined, 700);
      const subject = page.getByRole('textbox', { name: text.subjectLabel });
      await subject.fill('Jasa pengamanan dan kebersihan gedung April 2026 A');
      await subject.blur();

      expect(await subject.evaluate((input) => input.scrollWidth - input.clientWidth)).toBe(0);
      const box = await subject.boundingBox();

      await subject.focus();

      expect(await subject.boundingBox()).toEqual(box);
      expect(await pageOverflow(page)).toBeLessThanOrEqual(0);
    });
  }

  for (const width of [1440, 1366, 1280, 1200, 1024]) {
    test(`kepala Faktur paling banyak dua baris isian dan tidak ada kolom yang hilang pada ${String(width)}px`, async ({
      page,
    }) => {
      await openForm(page, width, undefined, 650);

      const rowsOfHead = await page.locator('[data-header-fields] > *').evaluateAll((all) =>
        all
          .map((each) => each.getBoundingClientRect())
          .sort((a, b) => a.top - b.top)
          // A row begins where something starts under all that came before it.
          .reduce<{ count: number; foot: number }>(
            (so, box) => ({
              count: so.count + (box.top >= so.foot - 1 ? 1 : 0),
              foot: Math.max(so.foot, box.bottom),
            }),
            { count: 0, foot: 0 },
          ),
      );
      expect(rowsOfHead.count).toBe(width > 1600 ? 1 : 2);
      const narrowest = await lines(page)
        .locator('thead th')
        .evaluateAll((all) => Math.min(...all.map((each) => each.getBoundingClientRect().width)));
      expect(narrowest).toBeGreaterThanOrEqual(36);
      expect(await pageOverflow(page)).toBeLessThanOrEqual(0);
    });
  }

  // From 1240px the column of Barang/Jasa takes a share of the table, enough for 25 letters.
  for (const [width, height] of [
    [1366, 650],
    [1280, 600],
  ] as const) {
    test(`nama Barang/Jasa 25 huruf utuh di barisnya pada ${String(width)} × ${String(height)}`, async ({
      page,
    }) => {
      const name = 'Seragam Lapangan Lengkapi';
      const [first, ...others] = draft.lines;
      await page.setViewportSize({ width, height });
      await openAt(
        page,
        `/sales/invoices/${draft.id}/edit`,
        page.getByText(shared.save, { exact: true }),
        {
          ...asWriter,
          // Named alike among the choices and on the line saved.
          '/api/v1/sales-invoices/form-options': {
            ...formOptions,
            items: formOptions.items.map((each) =>
              each.id === first.item?.id ? { ...each, name } : each,
            ),
          },
          [`/api/v1/sales-invoices/${draft.id}`]: {
            ...draft,
            lines: [{ ...first, item: { ...first.item, name } }, ...others],
          },
        },
      );

      const chosen = rows(page).first().locator('.ant-select-content', { hasText: name });
      await expect(chosen).toBeVisible();
      await expect
        .poll(() => chosen.evaluate((each) => each.scrollWidth - each.clientWidth))
        .toBeLessThanOrEqual(0);
    });
  }

  // An amount its column cuts is said whole under it, so it is not misread (#667).
  test('nominal yang terpotong kolomnya disebut utuh selama isiannya dipakai', async ({ page }) => {
    await openForm(page, 1366, undefined, 700);
    const price = page.getByRole('textbox', {
      name: shared.inLine(text.unitPriceLabel, 1),
    });
    const cell = price.locator('xpath=ancestor::td[1]');

    await price.fill('999999999999999');
    await price.blur();
    await price.focus();
    await expect(cell).toHaveAttribute('data-whole', '999.999.999.999.999,00');

    // Typed in, what was said is no longer what it holds.
    await price.press('End');
    await price.press('Backspace');
    await expect(cell).not.toHaveAttribute('data-whole');
  });

  // What is said of a form stands beside its figures while there is room for a short sentence: a
  // second row would move the figures down and take two rows of lines (#773).
  for (const width of [1200, 1280]) {
    test(`bilah bawah setinggi satu tingkat pada ${String(width)} × 900`, async ({ page }) => {
      await openForm(page, width);

      const { height } = (await bar(page).boundingBox()) ?? { height: Number.NaN };
      expect(height).toBeLessThanOrEqual(64);
    });
  }

  // Rows seen whole between the names of the columns and the strip: at a usual window, and at a
  // short one with every figure of the bar at its longest.
  for (const [width, height, id, least] of [
    [1440, 900, longDraft.id, 12],
    [1366, 650, longDraft.id, 9],
    [1280, 600, worstDraft.id, 6],
  ] as const) {
    test(`paling sedikit ${String(least)} baris terlihat pada ${String(width)} × ${String(height)}`, async ({
      page,
    }) => {
      await openForm(page, width, id, height);
      await expect(rows(page)).toHaveCount(60);

      const seen = await page.locator('#baris').evaluate((work) => {
        const top = work.querySelector('thead')?.getBoundingClientRect().bottom ?? 0;
        const foot = work.getBoundingClientRect().bottom;
        return [...work.querySelectorAll('tr[data-line]')]
          .map((row) => row.getBoundingClientRect())
          .filter((row) => row.top >= top - 1 && row.bottom <= foot).length;
      });
      expect(seen).toBeGreaterThanOrEqual(least);
    });
  }

  test('Total dan tombol simpan terlihat, dan kepala kolom tetap, pada 60 baris', async ({
    page,
  }) => {
    await openForm(page, 1200, longDraft.id);
    await expect(rows(page)).toHaveCount(60);
    const inBar = [
      bar(page).getByLabel(text.totalLabel, { exact: true }),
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
    await quantity.fill('0');
    // In the window already, but under the bar: a browser left to itself would not scroll to it.
    await scrollUnderFoot(quantity);
    expect(await uncovered(quantity)).toBe(false);

    await bar(page).getByRole('button', { name: shared.save }).click();

    await expect(quantity).toBeFocused();
    await expect(bar(page).getByRole('alert')).toHaveText(shared.errorCount(1));
    await expect.poll(() => uncovered(quantity)).toBe(true);
  });

  // Stacked with no room between them, what was wrong and the keys that save read as one thing.
  test('bilah memisahkan keadaan form dari tombol pintasnya, dan hanya menyebut yang salah saat simpan ditolak', async ({
    page,
  }) => {
    await openForm(page, 1440, longDraft.id);
    const standing = bar(page).locator('[class*="_standing_"]');
    const [said, keys] = [
      standing.locator('[class*="_said_"]'),
      standing.locator('[class*="_keys_"]'),
    ];
    await expect(keys).toBeVisible();
    const above = await said.boundingBox();
    const below = await keys.boundingBox();
    expect((below?.y ?? 0) - ((above?.y ?? 0) + (above?.height ?? 0))).toBeGreaterThanOrEqual(4);

    await page
      .getByRole('textbox', { name: shared.inLine(text.quantityLabel, 1), exact: true })
      .fill('0');
    await bar(page).getByRole('button', { name: shared.save }).click();

    await expect(bar(page).getByRole('alert')).toHaveText(shared.errorCount(1));
    await expect(keys).toHaveCount(0);
  });

  // The bar with its figures, the names of the columns, and an isian high or low in the window.
  test('isian yang difokus tidak tertutup, dan kisi tidak bergeser, saat fokus berpindah', async ({
    page,
  }) => {
    await openForm(page, 1280, longDraft.id, 600);
    const focused = page.locator(':focus');
    const still = () =>
      page.locator('#baris').evaluate((work) =>
        [work, ...work.querySelectorAll('thead th')].map((part) => {
          const { x, y, width, height } = part.getBoundingClientRect();
          return [x, y, width, height].map(Math.round).join(' ');
        }),
      );
    const before = await still();

    // Through the fields of the head, the folded Catatan too, and the cells of the first line.
    await page.getByRole('combobox', { name: text.customerLabel }).focus();
    for (let stop = 0; stop < 12; stop += 1) {
      await page.keyboard.press('Tab');
      expect(await still()).toEqual(before);
      expect(await uncovered(focused)).toBe(true);
    }
    // Down the lines and back up them.
    await page
      .getByRole('textbox', { name: shared.inLine(text.quantityLabel, 1), exact: true })
      .focus();
    for (const key of ['Alt+ArrowDown', 'Alt+ArrowUp']) {
      for (let step = 0; step < 20; step += 1) {
        await page.keyboard.press(key);
        expect(await uncovered(focused)).toBe(true);
      }
    }
    expect(await still()).toEqual(before);
    await expect(focused).toHaveAccessibleName(shared.inLine(text.quantityLabel, 1));
  });

  // The widths and heights whose bar holds its standing on one line or two (#642).
  for (const [width, height] of [
    [1024, 768],
    [1200, 800],
    [1280, 600],
    [1366, 650],
    [1366, 768],
    [1440, 900],
  ] as const) {
    test(`Ctrl+S di baris 40 faktur 60 baris menyimpan tanpa memindahkan fokus, gulir, atau bilah pada ${String(width)} × ${String(height)}`, async ({
      page,
    }) => {
      await openForm(page, width, longDraft.id, height);
      // The form takes its first focus through a timer, which the held clock keeps.
      await page.clock.runFor(1_000);
      const quantity = page.getByRole('textbox', {
        name: shared.inLine(text.quantityLabel, 40),
        exact: true,
      });
      await quantity.focus();
      await page.keyboard.press('ControlOrMeta+a');
      await page.keyboard.type('7');
      const place = () =>
        page.locator('#baris').evaluate((work) => {
          const focused = document.activeElement?.getBoundingClientRect();
          return [
            work.scrollTop,
            work.scrollLeft,
            work.getBoundingClientRect().height,
            focused?.x,
            focused?.y,
          ];
        });
      const before = await place();
      const sent = page.waitForRequest((request) => request.method() === 'PUT');

      await page.keyboard.press('Control+s');

      expect((await sent).postDataJSON()).toMatchObject({
        lines: { 39: { quantity: '7' } },
      });
      const saved = page.getByRole('status').filter({ hasText: /^Draf tersimpan pukul / });
      await expect(saved).toBeInViewport({ ratio: 1 });
      await expect(quantity).toBeFocused();
      expect(await place()).toEqual(before);
      // It stands as far from the figures beside it as two columns do (#658).
      const room = await saved.evaluate((said) => {
        const figures = said.closest('[role="group"]')?.lastElementChild?.firstElementChild;
        const own = said.getBoundingClientRect();
        const next = figures?.getBoundingClientRect();
        // Above them, on a line of its own, there is nothing beside it.
        return next && own.bottom > next.top && own.top < next.bottom ? next.left - own.right : 16;
      });
      expect(room).toBeGreaterThanOrEqual(16);
      // And the figures as far from the buttons.
      const after = await saved.evaluate((said) => {
        const end = said.closest('[role="group"]')?.lastElementChild;
        const figures = end?.firstElementChild?.getBoundingClientRect();
        const actions = end?.lastElementChild?.getBoundingClientRect();
        return figures && actions && actions.top < figures.bottom
          ? actions.left - figures.right
          : 16;
      });
      expect(after).toBeGreaterThanOrEqual(16);
      expect(await pageOverflow(page)).toBeLessThanOrEqual(0);
      await expect(bar(page).getByRole('button', { name: shared.save })).toBeInViewport({
        ratio: 1,
      });
    });
  }

  test('menu baris dibuka dan dipilih dengan tetikus, lalu diurungkan', async ({ page }) => {
    await openForm(page, 1200);
    const choose = async (line: number, action: string) => {
      await page.getByRole('button', { name: shared.lineMenu(line) }).click();
      await chooseFromMenu(page, action);
      await expect(page.getByRole('menu')).toHaveCount(0);
    };
    const items = () =>
      rows(page)
        .locator('textarea')
        .evaluateAll((all) =>
          all.map((each) => (each instanceof HTMLTextAreaElement ? each.value : '')),
        );
    const before = await items();

    await choose(1, shared.copyLine);
    await expect(rows(page)).toHaveCount(before.length + 1);
    await expect(
      page.getByRole('combobox', { name: shared.inLine(text.itemLabel, 2) }),
    ).toBeFocused();
    await choose(2, shared.moveLineDown);
    await expect(page.getByRole('button', { name: shared.lineMenu(3) })).toBeFocused();
    await choose(3, shared.deleteLine);
    await expect(rows(page)).toHaveCount(before.length);

    for (let undone = 0; undone < 3; undone += 1) {
      await page.keyboard.press('Control+Z');
    }
    await expect(rows(page)).toHaveCount(before.length);
    expect(await items()).toEqual(before);
  });

  test('penunjuk kesalahan membawa ke setiap yang salah, dan pesannya terbaca utuh', async ({
    page,
  }) => {
    await openForm(page, 1280, longDraft.id, 600);
    const wrong = [
      page.getByRole('textbox', { name: shared.inLine(text.quantityLabel, 3), exact: true }),
      page.getByRole('textbox', { name: shared.inLine(text.unitPriceLabel, 50), exact: true }),
    ] as const;
    // Wrong, not empty: a Draf may leave an isian empty.
    await wrong[0].fill('0');
    await wrong[1].fill('x');
    await bar(page).getByRole('button', { name: shared.save }).click();
    const steps = page.getByRole('group', { name: shared.errorsLabel });
    const [first, last] = wrong;
    const message = (field: Locator) =>
      field.evaluate((input) => {
        const said = document.getElementById(input.getAttribute('aria-describedby') ?? '');
        const work = document.getElementById('baris');
        const box = said?.getBoundingClientRect();
        const room = work?.getBoundingClientRect();
        return (
          box !== undefined &&
          room !== undefined &&
          box.top >= room.top &&
          box.bottom <= room.bottom
        );
      });

    await expect(first).toBeFocused();
    await steps.getByRole('button', { name: shared.nextError }).click();
    await expect(last).toBeFocused();
    await expect(steps.getByText(shared.errorPosition(2, 2))).toBeInViewport({ ratio: 1 });
    expect(await uncovered(last)).toBe(true);
    expect(await message(last)).toBe(true);
    await steps.getByRole('button', { name: shared.allErrors }).click();
    await chooseFromMenu(page, shared.errorOnLine(3, text.quantityPositive));
    await expect(first).toBeFocused();
    expect(await uncovered(first)).toBe(true);
    expect(await message(first)).toBe(true);
    // A line stays as tall as it was, whatever is wrong with it.
    expect(await rowHeights(rows(page))).toEqual([30]);
  });

  for (const width of [1440, ...widths]) {
    test(`Catatan yang dibuka utuh di dalam jendela pada ${String(width)}px`, async ({ page }) => {
      await openForm(page, width, worstDraft.id);
      // The form takes the focus as it opens, which a hand never outruns.
      await expect(page.getByRole('combobox', { name: text.customerLabel })).toBeFocused();
      const folded = page.getByRole('button', { name: text.notesLabel });
      await folded.click();

      const notes = page.getByRole('textbox', { name: text.notesLabel });
      await expect(notes).toBeFocused();
      await expect(notes).toBeInViewport({ ratio: 1 });
      expect(await uncovered(notes)).toBe(true);
      expect(await pageOverflow(page)).toBeLessThanOrEqual(0);
      await folded.click();
      await expect(notes).not.toBeInViewport({ ratio: 1 });
    });
  }

  /** The forms with no folded Catatan: every other one has to have it, or the check says nothing. */
  const withoutCatatan =
    /manual-journals|invoice-handovers|sales\/customers\/|purchasing\/vendors\/|settings\/roles/;
  // Enter from the isian before it lands on Catatan, which opens its panel: the next click is for
  // what stands below it, the first line above all (#620). Beside the button it covered the isian
  // before it, against which it also stood with no room between them.
  for (const visit of visits.filter((each) => /\/(new|edit)$/.test(each.route))) {
    test(`Catatan yang terbuka di tombolnya tidak menutupi isian: ${visit.route}${visit.state === undefined ? '' : ` (${visit.state})`}`, async ({
      page,
    }) => {
      for (const [width, height] of [
        [1440, 900],
        [1366, 650],
        [1200, 700],
        [1024, 768],
      ] as const) {
        await page.setViewportSize({ width, height });
        // An ordinary day, with a Catatan of one line at most: a longer one grows down as it must.
        await openAt(page, visit.path, page.locator('form').first(), visit.instead);
        // The one folded behind its button.
        const notes = page.locator('form button[aria-expanded] + div textarea');
        if (withoutCatatan.test(visit.route)) {
          await expect(notes).toHaveCount(0);
          return;
        }
        await expect(notes).toHaveCount(1);
        const beside = page.locator('form button[aria-expanded] + div [data-holds]');
        // The form takes the focus through a timer as it opens, which would take it back.
        await expect(page.locator('form :focus')).toHaveCount(1);
        await notes.focus();

        await expect(notes).toBeInViewport({ ratio: 1 });
        expect(await uncovered(notes)).toBe(true);
        expect(await covered(notes), `${String(width)}px`).toEqual([]);
        const { off, lines } = await stands(notes);
        expect(off).toBeGreaterThanOrEqual(4);
        // Lainnya keeps its fields on one line; a Catatan alone shows two of its own.
        const tops = await beside.evaluateAll((fields) =>
          fields.map((field) => Math.round(field.getBoundingClientRect().top)),
        );
        if (tops.length === 0) {
          expect(lines).toBeGreaterThanOrEqual(2);
        } else {
          expect(new Set(tops).size, `${String(width)}px`).toBe(1);
        }
      }
    });
  }

  // Beside its button a panel stands on the row of the taxes' heading: a long Catatan growing down
  // would cover the PPN under it, so it scrolls in its isian instead (#707).
  test('Catatan panjang yang dibuka di samping tombolnya tidak menutupi baris PPN', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1024, height: 768 });
    const visit = visits.find(
      ({ route, state }) =>
        route === '/purchasing/deposits/$vendorDepositId/edit' && state === undefined,
    );
    await openAt(page, visit?.path ?? '', page.locator('form').first(), visit?.instead);
    await expect(page.locator('form :focus')).toHaveCount(1);
    const notes = page.locator('form button[aria-expanded] + div textarea');
    await notes.fill('Uang muka jasa pengamanan gudang Cakung untuk bulan April. '.repeat(5));
    // The taxes of its Kode Pajak are what stands under that row.
    await expect(page.getByRole('textbox', { name: messages.apBills.ppnLabel })).toBeVisible();

    await expect(page.locator('form [data-opens="beside"]')).toHaveCount(1);
    expect(await covered(notes)).toEqual([]);
    const { lines } = await stands(notes);
    expect(lines).toBe(3);
  });

  test('bilah berada di kaki jendela juga pada form yang pendek', async ({ page }) => {
    await openForm(page, 1200);
    // Taller than the form.
    await page.setViewportSize({ width: 1200, height: 1400 });

    const box = await bar(page).boundingBox();
    expect((box?.y ?? 0) + (box?.height ?? 0)).toBeCloseTo(1400, 0);
  });

  for (const width of [1440, 1280, ...widths]) {
    test(`data terburuk tidak melebarkan halaman atau menutupi tombol pada ${String(width)}px`, async ({
      page,
    }) => {
      await openForm(page, width, worstDraft.id);
      await expect(rows(page)).toHaveCount(60);

      expect(await pageOverflow(page)).toBeLessThanOrEqual(0);
      expect(await spilledNames(page)).toEqual([]);
      expect(await rowHeights(rows(page))).toEqual([36]);
      // A Deskripsi of 100 characters without a space is said whole, and widens nothing.
      expect(await lostTexts(rows(page))).toEqual([]);
      expect(
        await lines(page).evaluate(
          (table) => table.scrollWidth - (table.parentElement?.clientWidth ?? 0),
        ),
      ).toBeLessThanOrEqual(0);
      // Every figure in the bar and every button, on as many rows as they need.
      const parts = [
        ...[text.subtotalLabel, text.totalDppLabel, text.totalPpnLabel, text.totalLabel].map(
          (label) => bar(page).getByLabel(label, { exact: true }),
        ),
        bar(page).getByRole('button', { name: shared.save }),
        bar(page).getByRole('button', { name: shared.saveAndSubmit }),
      ];
      for (const part of parts) {
        await expect(part).toBeInViewport({ ratio: 1 });
        expect(await uncovered(part)).toBe(true);
      }
      // A price and a Jumlah of 13 digits are read whole.
      expect(await cutFigures(rows(page))).toEqual([]);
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

  // A window at twice the size of text, and a phone held upright.
  for (const [width, height] of [
    [720, 450],
    [390, 844],
  ] as const) {
    test(`isian tidak saling menindih dan kisi digulir sendiri ke samping pada ${String(width)}px`, async ({
      page,
    }) => {
      await openForm(page, width, worstDraft.id, height);

      expect(await pageOverflow(page)).toBeLessThanOrEqual(0);
      for (const part of [
        page.getByLabel(text.customerReferenceLabel),
        page.getByRole('region', { name: text.termTitle }),
        page.getByRole('combobox', { name: shared.inLine(text.itemLabel, 1), exact: true }),
        page.getByRole('textbox', { name: shared.inLine(text.descriptionLabel, 60) }),
        page.getByRole('button', { name: shared.addLine }),
        bar(page).getByRole('button', { name: shared.save }),
      ]) {
        await part.evaluate((element) => {
          element.scrollIntoView({ block: 'center', inline: 'center' });
        });
        expect(await uncovered(part)).toBe(true);
      }
      // The columns of the names keep their room.
      const widest = await rows(page)
        .first()
        .locator('textarea')
        .evaluate((area) => area.clientWidth);
      expect(widest).toBeGreaterThan(60);
    });
  }

  test('nama terpanjang tampil utuh saat selnya difokus', async ({ page }) => {
    await page.setViewportSize({ width: 1200, height: 900 });
    await openAt(
      page,
      `/sales/invoices/${worstDraft.id}/edit`,
      page.getByText(shared.save, { exact: true }),
      {
        ...asWriter,
        '/api/v1/sales-invoices/form-options': {
          ...formOptions,
          items: formOptions.items.map((item) => ({ ...item, name: unbroken })),
        },
      },
    );
    // The form takes the focus through a timer once it is on screen.
    await expect(page.getByRole('combobox', { name: text.customerLabel })).toBeFocused();
    const cell = rows(page).nth(1).getByRole('cell').nth(1);
    await page
      .getByRole('combobox', { name: shared.inLine(text.itemLabel, 2), exact: true })
      .focus();

    // Drawn by the style sheet over the lines below, inside an edge of its own.
    const whole = await cell.evaluate((element) => {
      const { content, width, overflowWrap } = getComputedStyle(element, '::after');
      return { content, width: Number.parseFloat(width), overflowWrap };
    });
    expect(whole.content).toContain(unbroken);
    expect(whole.width).toBeLessThanOrEqual(400);
    expect(whole.overflowWrap).toBe('anywhere');
    expect(await rowHeights(rows(page))).toEqual([36]);
  });

  for (const width of widths) {
    // break-ui: PPN dipungut Pelanggan with 13 digits, then chosen otherwise than the fill-in.
    test(`PPN dipungut 13 digit dan peringatannya muat di bilah pada ${String(width)}px`, async ({
      page,
    }) => {
      const [first] = draftLines;
      const [offered] = formOptions.customers;
      await page.setViewportSize({ width, height: 900 });
      await openAt(
        page,
        `/sales/invoices/${draft.id}/edit`,
        page.getByText(shared.save, { exact: true }),
        {
          ...asWriter,
          '/api/v1/sales-invoices/form-options': {
            ...formOptions,
            customers: [{ ...offered, vat_collector: 'OTHER' }],
          },
          [`/api/v1/sales-invoices/${draft.id}`]: {
            ...draft,
            lines: [
              { ...first, quantity: '1', unit_price: '8000000000000', amount: '8000000000000' },
            ],
            vat_collector: 'OTHER',
            ppn_collected_by_customer: true,
          },
        },
      );
      const collected = page.getByRole('checkbox', { name: text.ppnCollectedChoiceLabel });
      await expect(collected).toBeChecked();
      await expect(page.getByText(text.fakturCodeNote('03'))).toBeInViewport({ ratio: 1 });
      const net = bar(page).getByLabel(text.netTotalLabel);
      await expect(net).toHaveText('8.000.000.000.000,00');
      await expect(net).toBeInViewport({ ratio: 1 });
      expect(await pageOverflow(page)).toBeLessThanOrEqual(0);

      await collected.uncheck();
      const warning = bar(page).getByText(text.otherCollectorLimit('10.000.000'));
      await expect(warning).toBeInViewport({ ratio: 1 });
      for (const name of [shared.save, shared.saveAndSubmit]) {
        await expect(bar(page).getByRole('button', { name })).toBeInViewport({ ratio: 1 });
      }
      expect(await pageOverflow(page)).toBeLessThanOrEqual(0);
      expect((await new AxeBuilder({ page }).withTags(wcag).analyze()).violations).toEqual([]);
    });
  }

  for (const width of widths) {
    // break-ui (#549): the same on a Uang Muka, whose Nominal is what the bar ends on.
    test(`uang muka ber-PPN dipungut 13 digit muat di bilah pada ${String(width)}px`, async ({
      page,
    }) => {
      const depositText = messages.customerDeposits;
      const [offered] = formOptions.customers;
      await page.setViewportSize({ width, height: 900 });
      await openAt(
        page,
        `/sales/deposits/${customerDeposit.id}/edit`,
        page.getByText(shared.save, { exact: true }),
        {
          '/api/v1/me': {
            ...me,
            permissions: [...me.permissions, 'customer_deposit.create', 'customer_deposit.submit'],
          },
          '/api/v1/customer-deposits/form-options': {
            currency: idr,
            customers: [{ ...offered, vat_collector: 'OTHER' }],
            tax_codes: formOptions.tax_codes,
          },
          [`/api/v1/customer-deposits/${customerDeposit.id}`]: {
            ...customerDeposit,
            status: 'DRAFT',
            settlement: undefined,
            amount: '8000000000000',
            vat_collector: 'OTHER',
            ppn_collected_by_customer: true,
          },
        },
      );
      const collected = page.getByRole('checkbox', {
        name: depositText.ppnCollectedChoiceLabel,
      });
      await expect(collected).toBeChecked();
      const net = bar(page).getByLabel(depositText.netTotalLabel);
      await expect(net).toHaveText('8.000.000.000.000,00');
      await expect(net).toBeInViewport({ ratio: 1 });

      await collected.uncheck();
      await expect(
        bar(page).getByText(depositText.otherCollectorLimit('10.000.000')),
      ).toBeInViewport({ ratio: 1 });
      for (const name of [shared.save, shared.saveAndSubmit]) {
        await expect(bar(page).getByRole('button', { name })).toBeInViewport({ ratio: 1 });
      }
      expect(await pageOverflow(page)).toBeLessThanOrEqual(0);
      expect((await new AxeBuilder({ page }).withTags(wcag).analyze()).violations).toEqual([]);
    });
  }

  // break-ui (#549): a long-running contract deducts many Uang Muka, and every one of them differs.
  test('dua belas uang muka yang pemungutnya berbeda tidak mendorong tombol keluar di 1024px', async ({
    page,
  }) => {
    const [offered] = formOptions.customers;
    const many = Array.from({ length: 12 }, (_, at) => ({
      id: `0190f1d2-0000-7000-8000-0000000c5${String(at).padStart(3, '0')}`,
      number: `UMP/2026/03/${String(at + 1).padStart(4, '0')}`,
      description: unbroken,
      invoice_date: '2026-03-01',
      amount: '100000',
      ppn_amount: '11000',
      pph23_amount: '2000',
      remaining: '100000',
      remaining_ppn: '11000',
      remaining_pph23: '2000',
      paid_on: '2026-03-05',
      ppn_collected_by_customer: true,
    }));
    await page.setViewportSize({ width: 1024, height: 640 });
    await openAt(
      page,
      `/sales/invoices/${draft.id}/edit`,
      page.getByText(shared.save, { exact: true }),
      {
        ...asWriter,
        '/api/v1/sales-invoices/form-options': {
          ...formOptions,
          customers: [{ ...offered, vat_collector: 'OTHER' }],
        },
        '/api/v1/sales-invoices/open-deposits': { items: many },
        [`/api/v1/sales-invoices/${draft.id}`]: {
          ...draft,
          vat_collector: 'OTHER',
          ppn_collected_by_customer: false,
          deposits: many.map((each) => ({
            customer_deposit_id: each.id,
            number: each.number,
            amount: each.amount,
            ppn_amount: each.ppn_amount,
            pph23_amount: each.pph23_amount,
            ppn_collected_by_customer: true,
          })),
        },
      },
    );
    await expect(bar(page).getByText(shared.notSubmittable)).toBeInViewport({ ratio: 1 });
    for (const name of [shared.save, shared.saveAndSubmit]) {
      await expect(bar(page).getByRole('button', { name })).toBeInViewport({ ratio: 1 });
    }
    // The lines above the bar keep room to work in.
    await expect(rows(page).first()).toBeInViewport({ ratio: 1 });
    expect(await pageOverflow(page)).toBeLessThanOrEqual(0);
  });

  test('kisi tidak bergeser saat baris pertama ber-PPN memunculkan pilihan PPN dipungut', async ({
    page,
  }) => {
    const [first] = draftLines;
    const [offered] = formOptions.customers;
    await page.setViewportSize({ width: 1200, height: 900 });
    await openAt(
      page,
      `/sales/invoices/${draft.id}/edit`,
      page.getByText(shared.save, { exact: true }),
      {
        ...asWriter,
        '/api/v1/sales-invoices/form-options': {
          ...formOptions,
          customers: [{ ...offered, vat_collector: 'OTHER' }],
        },
        [`/api/v1/sales-invoices/${draft.id}`]: {
          ...draft,
          lines: [{ ...first, tax_code: undefined, dpp_amount: '0', ppn_amount: '0' }],
          vat_collector: 'OTHER',
          // Nothing to collect yet, so the choice is still the fill-in's.
          total_ppn: '0',
        },
      },
    );
    const collected = page.getByRole('checkbox', { name: text.ppnCollectedChoiceLabel });
    await expect(collected).toBeHidden();
    const before = await columnName(page).boundingBox();

    await page.getByRole('combobox', { name: shared.inLine(text.taxCodeLabel, 1) }).click();
    await page.getByTitle(/PPN12/).last().click();

    await expect(collected).toBeChecked();
    expect(await columnName(page).boundingBox()).toEqual(before);
  });

  test('harga terakhir yang paling lebar tetap bisa dipakai di 1024px', async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 640 });
    await openAt(
      page,
      `/sales/invoices/${draft.id}/edit`,
      page.getByText(shared.save, { exact: true }),
      { ...asWriter, '/api/v1/sales-invoices/last-prices': invoices.widestLastPrices },
    );
    // The form takes the focus through a timer once it is on screen.
    await expect(page.getByRole('combobox', { name: text.customerLabel })).toBeFocused();
    const price = page.getByRole('textbox', {
      name: shared.inLine(text.unitPriceLabel, 1),
      exact: true,
    });
    await price.fill('');
    await price.press('Tab');
    await price.focus();

    const use = page.getByRole('button', { name: messages.lastPrice.use('9.999.999.999.999,00') });
    await expect(use).toBeInViewport({ ratio: 1 });
    // A click that lands proves nothing lies over it, such as the column names over the first line.
    await use.click({ trial: true });
    // Above its isian: what is under it and the line filled in next stay in sight.
    const [cell, offer] = [await price.boundingBox(), await use.boundingBox()];
    expect((offer?.y ?? 0) + (offer?.height ?? 0)).toBeLessThanOrEqual(cell?.y ?? 0);
    // The offer stands over the lines below, which do not move for it: 30px in a short window.
    expect(await rowHeights(rows(page))).toEqual([30]);
    expect(await pageOverflow(page)).toBeLessThanOrEqual(0);
    await use.click();

    await expect(price).toHaveValue('9.999.999.999.999,00');
    await expect(use).toBeHidden();

    // Back from the isian after the price, Shift Tab reaches the offer and goes on past it.
    await price.fill('');
    await price.press('Tab');
    await expect(use).toBeFocused();
    await page.keyboard.press('Tab');
    await page.keyboard.press('Shift+Tab');
    await expect(use).toBeFocused();
    await page.keyboard.press('Shift+Tab');
    await expect(price).toBeFocused();
  });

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
    await rows(page)
      .getByRole('button', { name: shared.removeLine(1) })
      .click();

    await expect(rows(page)).toHaveCount(0);
    await expect(columnName(page)).toBeInViewport({ ratio: 1 });
    await expect(bar(page).getByLabel(text.totalLabel, { exact: true })).toHaveText('0,00');
    expect(await pageOverflow(page)).toBeLessThanOrEqual(0);
  });

  // Each figure of the bar stands under its name and ends where that does.
  const totals = [
    ['Faktur Penjualan', `/sales/invoices/${draft.id}/edit`],
    ['Jurnal Umum', '/finance/manual-journals/new'],
    ['Kas Keluar', '/cash-bank/disbursements/new'],
    ['Transfer Kas/Bank', '/cash-bank/transfers/new'],
    ['Saldo Awal Piutang', '/sales/opening-receivables/new'],
  ] as const;
  for (const [kind, path] of totals) {
    test(`angka total ${kind} berada di bawah namanya, rata kanan, dalam satu baris`, async ({
      page,
    }) => {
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
            under: amount.top >= named.top + 0.7 * named.height,
            aside: Math.abs(named.right - amount.right),
            foot: Math.round(amount.bottom),
          };
        }),
      );
      expect(measured.length).toBeGreaterThan(0);
      for (const { under, aside } of measured) {
        expect(under).toBe(true);
        expect(aside).toBeLessThanOrEqual(1);
      }
      const feet = measured.map(({ foot }) => foot);
      expect(Math.max(...feet) - Math.min(...feet)).toBeLessThanOrEqual(6);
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
    for (const label of [
      text.invoiceDateLabel,
      text.customerReferenceLabel,
      text.servicePeriodFromLabel,
      text.servicePeriodToLabel,
      text.notesLabel,
      text.subjectLabel,
    ]) {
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

  test('bilah judul form ubah memasang lencana status, form baru tidak', async ({ page }) => {
    const usual = billForms.usualBill;
    const head = page.getByRole('heading', { level: 1 }).locator('..');
    const returned = {
      ...usual,
      trail: {
        ...usual.trail,
        returned_at: usual.trail.updated_at,
        returned_by: usual.trail.updated_by,
        return_reason: 'Harga belum sesuai PO.',
      },
    };
    for (const [document, said] of [
      [usual, messages.documentStatus.DRAFT],
      [returned, messages.sourceDocument('').returnedLabel],
    ] as const) {
      await openAt(
        page,
        `/purchasing/bills/${usual.id}/edit`,
        page.getByText(shared.save, { exact: true }),
        { ...billForms.usual, [`/api/v1/ap-bills/${usual.id}`]: document },
      );

      await expect(head.locator('[data-status="DRAFT"]')).toHaveText(said);
    }

    await openAt(
      page,
      '/purchasing/bills/new',
      page.getByText(shared.save, { exact: true }),
      billForms.usual,
    );

    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(head.locator('[data-status]')).toHaveCount(0);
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
      await scrollUnderFoot(amount);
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

  for (const width of widths) {
    test(`salinan Jurnal Umum dengan yang tidak bisa dipakai lagi tetap utuh pada ${String(width)}px`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 900 });
      await openAt(
        page,
        `/finance/manual-journals/new?copy_of=${worstJournal.id}`,
        page.getByText(shared.save, { exact: true }),
        {
          ...instead,
          '/api/v1/manual-journals/form-options': { currency: idr, accounts: [], cost_centers: [] },
        },
      );
      const text = messages.manualJournals;
      const notice = page.getByRole('region', {
        name: text.copiedFrom(worstJournal.number ?? worstJournal.draft_code),
      });
      await expect(notice).toContainText(text.copiedEmptied);

      expect(await pageOverflow(page)).toBeLessThanOrEqual(0);
      expect((await new AxeBuilder({ page }).withTags(wcag).analyze()).violations).toEqual([]);
      for (const name of [shared.save, shared.saveAndSubmit]) {
        await expect(bar(page).getByRole('button', { name })).toBeInViewport({ ratio: 1 });
      }
      // The notice does not leave the grid without room to work in.
      const line = page.getByRole('textbox', {
        name: shared.inLine(text.amountLabel, 1),
        exact: true,
      });
      await line.focus();
      await expect(line).toBeInViewport({ ratio: 1 });
    });
  }

  for (const [kind, path] of gridForms) {
    test(`baris ${kind} setinggi satu baris teks pada 1200px, juga untuk data terburuk`, async ({
      page,
    }) => {
      await openForm(page, 1200, path);
      const grid = page.getByRole('table', { name: shared.linesTitle });
      const rows = grid.locator('tbody tr');
      await expect(rows).toHaveCount(60);

      expect(await rowHeights(rows)).toEqual([36]);
      expect(await lostTexts(rows)).toEqual([]);
      // A column name wider than its column would run into the next one.
      const spilled = await grid
        .locator('thead th')
        .evaluateAll((all) => all.filter((each) => each.scrollWidth > each.clientWidth).length);
      expect(spilled).toBe(0);
      // An amount of 13 digits and a date are read whole.
      expect(await cutFigures(rows)).toEqual([]);
    });
  }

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
        expect(new Set(heights)).toEqual(new Set([35]));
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

// The forms whose lines are picked from invoices and bills (#280, #524): a checkbox per row, many
// columns of figures with their sums at the foot, and what differs from expected said under the line.
test.describe('form Penerimaan Pelanggan, Pembayaran Vendor, dan Nota Kredit', () => {
  const shared = messages.documentForm;
  const bar = (page: Page) => page.getByRole('group', { name: shared.barLabel });
  const lines = (page: Page) => page.getByRole('table', { name: shared.linesTitle });
  // The rows of the lines, not the notes under them.
  const rows = (page: Page) => lines(page).locator('tbody tr[data-line]');
  const { instead, open, worstNote, worstPayment, worstVendorPayment } = invoiceForms;
  const openForm = async (page: Page, width: number, path: string) => {
    await page.setViewportSize({ width, height: 900 });
    await openAt(page, path, page.getByText(shared.save, { exact: true }), instead);
    await expect(rows(page)).toHaveCount(60);
  };

  const forms = [
    ['Penerimaan Pelanggan', `/sales/customer-payments/${worstPayment.id}/edit`],
    ['Nota Kredit', `/sales/credit-notes/${worstNote.id}/edit`],
    ['Pembayaran Vendor', `/purchasing/payments/${worstVendorPayment.id}/edit`],
  ] as const;
  /** The amounts and names of the rows and of the sums at the foot that are not read whole. */
  const cutFigures = (page: Page) =>
    lines(page)
      .locator('tbody tr[data-line] :is(input[inputmode="decimal"], output), tfoot output')
      .evaluateAll((all) =>
        all
          .filter((each) => each.scrollWidth > each.clientWidth)
          // A description as long as they come ends in an ellipsis, said whole on hover.
          .filter((each) => !each.getAttribute('title')?.includes('Sinarjaya'))
          .map((each) => each.getAttribute('title') ?? each.textContent),
      );

  // The sentence under the head names the Pelanggan of the invoice chosen: 100 of the widest
  // letters and no space, the longest the server keeps (#748).
  test('kalimat Pelanggan di bawah kepala Nota Kredit tidak melewati halaman pada 1024px', async ({
    page,
  }) => {
    const name = 'W'.repeat(100);
    await page.setViewportSize({ width: 1024, height: 650 });
    await openAt(
      page,
      `/sales/credit-notes/${worstNote.id}/edit`,
      page.getByText(shared.save, { exact: true }),
      {
        ...instead,
        [`/api/v1/credit-notes/${worstNote.id}`]: {
          ...worstNote,
          customer: { ...worstNote.customer, name },
        },
        '/api/v1/credit-notes/form-options': { currency: idr, invoices: [] },
      },
    );

    const note = page.locator('[data-header-note]');
    await expect(note).toContainText(name);
    expect(await note.evaluate((each) => each.scrollWidth - each.clientWidth)).toBe(0);
    expect(await pageOverflow(page)).toBeLessThanOrEqual(0);
  });

  for (const [name, path] of forms) {
    test(`${name}: angka di kolom terakhir berhenti di tepi isi halaman, tidak di tepi jendela`, async ({
      page,
    }) => {
      await openForm(page, 1440, path);

      // Where the text of the last cell of each part ends, from the end of the table.
      const gaps = () =>
        lines(page).evaluate((table) =>
          ['thead th:last-child', 'tbody tr[data-line] td:last-child', 'tfoot td:last-child'].map(
            (last) => {
              const cell = table.querySelector(last) ?? table;
              const text = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT);
              const range = document.createRange();
              while (text.nextNode()) {
                range.selectNodeContents(text.currentNode);
              }
              return Math.round(
                table.getBoundingClientRect().right - range.getBoundingClientRect().right,
              );
            },
          ),
        );
      // The figures come a moment after the rows they stand in.
      await expect.poll(gaps).toEqual([16, 16, 16]);
    });
  }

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
    expect(await rowHeights(rows(page))).toEqual([36]);
    expect(await pageOverflow(page)).toBeLessThanOrEqual(0);
  });

  for (const width of [1439, ...widths]) {
    test(`potongan 999.999.999,99 terbaca utuh pada ${String(width)}px`, async ({ page }) => {
      await openForm(page, width, forms[0][1]);

      for (const label of deductionLabels) {
        const input = deductionInput(page, label);
        await input.fill('999999999,99');
        await input.blur();
        await expect(input).toHaveValue('999.999.999,99');
        expect(await input.evaluate((each) => each.scrollWidth - each.clientWidth)).toBe(0);
      }
    });
  }

  // Invoices that add up to more than a column of deductions holds widen it (#667).
  for (const width of [1366, 1200]) {
    test(`potongan 10 miliar ke atas terbaca utuh pada ${String(width)}px`, async ({ page }) => {
      await openForm(page, width, forms[0][1]);

      for (const label of deductionLabels) {
        const input = deductionInput(page, label);
        await input.fill('99999999999');
        await input.blur();
        await expect(input).toHaveValue('99.999.999.999,00');
        expect(await input.evaluate((each) => each.scrollWidth - each.clientWidth)).toBe(0);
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
    expect(await scrolledDown(page)).toBe(0);
  });

  // Saved lines of 13 digits add up to more than a column holds, also where the invoices they paid
  // are no longer open and the list sums to nothing (#741).
  for (const route of [
    '/sales/customer-payments/$customerPaymentId/edit',
    '/purchasing/payments/$vendorPaymentId/edit',
  ]) {
    for (const width of [1366, 1024]) {
      test(`jumlah di kaki tabel ${route} terbaca utuh pada ${String(width)}px`, async ({
        page,
      }) => {
        const visit = visits.find((each) => each.route === route);
        await page.setViewportSize({ width, height: 650 });
        await openAt(page, visit?.path ?? '', page.getByText(shared.save, { exact: true }), {
          ...instead,
          ...visit?.worst,
        });
        await expect(rows(page)).toHaveCount(60);

        await expect.poll(() => cutFigures(page)).toEqual([]);
      });
    }
  }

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

      expect(await rowHeights(rows(page))).toEqual([36]);
      // A column name takes a second line rather than running into the next one.
      const spilled = await lines(page)
        .locator('thead th')
        .evaluateAll((all) => all.filter((each) => each.scrollWidth > each.clientWidth).length);
      expect(spilled).toBe(0);
      // Every amount and sum, and the number of the invoice, is read whole, once the list is in:
      // the columns take the width its sums need.
      await expect.poll(() => cutFigures(page)).toEqual([]);
    });

    test(`${kind} pada 1280 × 600 membaca utuh angka 13 digit, dengan nama baris tetap terlihat saat digulir ke samping`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: 1280, height: 600 });
      await openAt(page, path, page.getByText(shared.save, { exact: true }), instead);
      await expect(rows(page)).toHaveCount(60);
      const name = rows(page).first().locator('td').nth(1);
      const before = (await name.boundingBox())?.x;

      await rows(page).first().locator('td').last().scrollIntoViewIfNeeded();

      expect((await name.boundingBox())?.x).toBe(before);
      await expect.poll(() => cutFigures(page)).toEqual([]);
      expect(await pageOverflow(page)).toBeLessThanOrEqual(0);
      await expect(bar(page).getByRole('button', { name: shared.saveAndSubmit })).toBeInViewport({
        ratio: 1,
      });
    });
  }

  // Amounts in the hundreds of millions, as a real list has them: no column is out of sight (#658).
  const usual = {
    ...instead,
    '/api/v1/customer-payments/open-invoices': {
      items: open.slice(0, 8).map((each) => ({ ...each, outstanding: '757075500' })),
    },
    '/api/v1/vendor-payments/open-bills': {
      items: invoiceForms.openBills
        .slice(0, 8)
        .map((each) => ({ ...each, outstanding: '757075500' })),
    },
  };
  const pickForms = [
    [
      'Penerimaan Pelanggan',
      '/sales/customer-payments/new',
      messages.customerPayments.customerLabel,
    ],
    ['Pembayaran Vendor', '/purchasing/payments/new', messages.vendorPayments.vendorLabel],
  ] as const;
  for (const [name, path, whoLabel] of pickForms) {
    for (const width of [1200, 1280, 1366]) {
      test(`${name}: semua kolom angka biasa tampak tanpa menggulir pada ${String(width)}px`, async ({
        page,
      }) => {
        await page.setViewportSize({ width, height: 600 });
        await openAt(page, path, page.getByText(shared.save, { exact: true }), usual);
        await page.getByRole('combobox', { name: whoLabel }).click();
        await page.keyboard.press('Enter');
        await expect(rows(page)).toHaveCount(8);
        await rows(page).first().getByRole('checkbox').check();
        if (path === '/sales/customer-payments/new') {
          // A deduction of ten digits is read whole, in its line and in the sum under it.
          const credit = page.getByRole('textbox', {
            name: shared.inLine(messages.customerPayments.creditUsedLabel, 1),
            exact: true,
          });
          await credit.fill('2500000000');
          await credit.blur();
        }
        await page.evaluate(() => document.fonts.ready);

        // A scrollbar as Windows draws it takes this much more of the window.
        const hidden = await lines(page).evaluate((table) => {
          let box = table.parentElement;
          while (box !== null && getComputedStyle(box).overflowX === 'visible') {
            box = box.parentElement;
          }
          if (box === null) {
            return { box: 'none' };
          }
          box.style.width = `${String(box.clientWidth - 15)}px`;
          return {
            over: box.scrollWidth - box.clientWidth,
            client: box.clientWidth,
            columns: [...table.querySelectorAll('thead th')].map((each) => each.clientWidth),
          };
        });
        expect(hidden.over).toBeLessThanOrEqual(0);
        await expect.poll(() => cutFigures(page)).toEqual([]);
        const spilled = await lines(page)
          .locator('thead th')
          .evaluateAll((all) => all.filter((each) => each.scrollWidth > each.clientWidth).length);
        expect(spilled).toBe(0);
      });
    }
  }

  // Scrolled to its last columns, a line's warning is still under the document it warns of (#765).
  // The two payment forms, whose worst rows have something to warn of as they open.
  for (const [name, path] of [forms[0], forms[2]]) {
    test(`${name}: catatan di bawah baris tetap di tempat saat kisi digulir ke samping`, async ({
      page,
    }) => {
      await openForm(page, 1024, path);
      const note = lines(page).locator('tbody tr[data-note] [role="status"]:not(:empty)').first();
      await note.scrollIntoViewIfNeeded();
      const before = (await note.boundingBox())?.x;

      const scrolled = await lines(page).evaluate((table) => {
        let box = table.parentElement;
        while (box !== null && getComputedStyle(box).overflowX === 'visible') {
          box = box.parentElement;
        }
        box?.scrollTo({ left: box.scrollWidth });
        return box?.scrollLeft ?? 0;
      });

      expect(scrolled).toBeGreaterThan(0);
      expect((await note.boundingBox())?.x).toBe(before);
    });
  }

  test('penerimaan untuk 4 faktur diisi dan disimpan hanya dengan papan ketik', async ({
    page,
  }) => {
    const four = open.slice(0, 4).map((each) => ({ ...each, outstanding: '1000000' }));
    let sent: unknown;
    page.on('request', (request) => {
      if (request.method() === 'POST') {
        sent = request.postDataJSON();
      }
    });
    await openAt(
      page,
      '/sales/customer-payments/new',
      page.getByText(shared.save, { exact: true }),
      {
        ...instead,
        '/api/v1/customer-payments/open-invoices': { items: four },
        '/api/v1/customer-payments': worstPayment,
      },
    );
    await page.clock.runFor(1_000);
    const text = messages.customerPayments;
    const press = (key: string) => page.keyboard.press(key);
    await expect(page.getByRole('combobox', { name: text.customerLabel })).toBeFocused();
    await page.keyboard.type(customer.name);
    await press('Enter');
    await expect(page.getByRole('combobox', { name: text.cashAccountLabel })).toBeFocused();
    await page.keyboard.type(bankAccount.name);
    await press('Enter');
    await expect(rows(page)).toHaveCount(4);
    const first = page.getByRole('checkbox', { name: text.pickLabel(four[0].number) });
    for (let step = 0; step < 10; step += 1) {
      if (await first.evaluate((each) => each === document.activeElement)) {
        break;
      }
      await press('Tab');
    }
    await expect(first).toBeFocused();
    for (let line = 0; line < 4; line += 1) {
      await press('Space');
      if (line < 3) {
        await press('Alt+ArrowDown');
      }
    }
    await page.getByRole('textbox', { name: text.cashReceivedLabel }).focus();
    await page.keyboard.type('4000000');
    await press('Control+s');

    await expect
      .poll(() => sent)
      .toMatchObject({
        cash_received: '4000000',
        allocations: four.map(({ id }) => ({ invoice_id: id, cash: '1000000' })),
      });
  });

  test('lebih dari 100 faktur terbuka bisa dicari di dalam tabel, dan Kredit tersedia satu baris', async ({
    page,
  }) => {
    const many = Array.from({ length: 130 }, (_, index) => ({
      ...open[0],
      id: invoiceForms.invoiceId(index),
      number: `INV/2026/12/${String(1000 + index)}`,
    }));
    await page.setViewportSize({ width: 1280, height: 600 });
    await openAt(
      page,
      '/sales/customer-payments/new',
      page.getByText(shared.save, { exact: true }),
      {
        ...instead,
        '/api/v1/customer-payments/open-invoices': { items: many },
      },
    );
    const text = messages.customerPayments;
    await page.getByRole('combobox', { name: text.customerLabel }).click();
    await page.keyboard.press('Enter');
    await expect(rows(page)).toHaveCount(130);
    const credit = page.getByRole('status', { name: text.creditAvailableLabel });
    expect((await credit.boundingBox())?.height).toBeLessThanOrEqual(24);
    // A sum of more digits than a column usually holds widens the columns instead of being cut.
    await expect.poll(() => cutFigures(page)).toEqual([]);

    await page.getByRole('searchbox', { name: text.searchLabel }).fill('1129');

    await expect(rows(page)).toHaveCount(1);
    await expect(
      rows(page).getByRole('checkbox', { name: text.pickLabel(many[129].number) }),
    ).toBeInViewport();
  });
});

// An isian that is wrong has the same red edge with and without the focus (#324).
// The form of a Tagihan Vendor: the taxes of the line in use stand in a lane under the grid (#523).
test.describe('form Tagihan Vendor', () => {
  const text = messages.apBills;
  const shared = messages.documentForm;
  const bar = (page: Page) => page.getByRole('group', { name: shared.barLabel });
  const lines = (page: Page) => page.getByRole('table', { name: shared.linesTitle });
  const lane = (page: Page, line: number) =>
    page.getByRole('group', { name: text.taxLane(line), exact: true });
  /** Whether the lane of `line` is the one drawn: the others stand unseen at the same place. */
  const shown = (page: Page, line: number) =>
    lane(page, line).evaluate((element) => {
      const holder = element.parentElement;
      return holder !== null && getComputedStyle(holder).opacity === '1';
    });
  const cell = (page: Page, label: string, line: number) =>
    page.getByRole('textbox', { name: shared.inLine(label, line), exact: true });
  const openForm = async (page: Page, width: number, height = 900) => {
    await page.setViewportSize({ width, height });
    await openAt(
      page,
      `/purchasing/bills/${billForms.worstBill.id}/edit`,
      page.getByText(shared.save, { exact: true }),
      billForms.instead,
    );
    // The form puts the cursor in Vendor on opening, through timers the fixed clock holds back:
    // run them now, so that none takes the focus from a check half way.
    await page.clock.runFor(1_000);
  };

  // A Faktur Pajak Pengganti adds an isian with the longest name of the header (#543).
  for (const width of [1440, 1200, 1024]) {
    test(`isian Faktur Pajak Pengganti tidak menurunkan baris atau melebarkan halaman pada ${String(width)}px`, async ({
      page,
    }) => {
      await openForm(page, width);
      await page.getByLabel(text.taxInvoiceNumberLabel).fill('04012600000012345');
      // As the same font is drawn on another machine.
      await page.addStyleTag({ content: 'label { letter-spacing: 0.5px }' });

      await expect(page.getByLabel(text.taxInvoiceFirstDateLabel)).toBeVisible();
      // The header's names only: those of the grid's cells are read out, not drawn.
      const headed = [
        text.vendorLabel,
        text.taxInvoiceNumberLabel,
        text.taxInvoiceDateLabel,
        text.taxInvoiceFirstDateLabel,
      ];
      const heights = await Promise.all(
        headed.map((name) =>
          page
            .locator('label', { hasText: new RegExp(`^${name}$`) })
            .evaluate((label) => label.clientHeight),
        ),
      );
      expect(new Set(heights).size).toBe(1);
      expect(await pageOverflow(page)).toBeLessThanOrEqual(0);
      await expect(
        bar(page).getByRole('button', { name: shared.save, exact: true }),
      ).toBeInViewport({ ratio: 1 });
    });
  }

  for (const width of [1440, 1280, 1200, 1024]) {
    test(`data terburuk utuh pada ${String(width)}px: angka, tombol, dan jalur pajak`, async ({
      page,
    }) => {
      await openForm(page, width, width === 1280 ? 600 : 900);

      expect(await pageOverflow(page)).toBeLessThanOrEqual(0);
      for (const name of [shared.save, shared.saveAndSubmit]) {
        const button = bar(page).getByRole('button', { name, exact: true });
        await expect(button).toBeInViewport({ ratio: 1 });
        expect(await uncovered(button)).toBe(true);
      }
      // Each figure of the bar is said whole.
      expect(
        await bar(page)
          .locator('output')
          .evaluateAll((all) =>
            all.filter((each) => each.scrollWidth > each.clientWidth).map((e) => e.textContent),
          ),
      ).toEqual([]);
      const first = lane(page, 1);
      expect(await shown(page, 1)).toBe(true);
      expect(
        await first
          .locator('input[inputmode="decimal"]')
          .evaluateAll((all) =>
            all.flatMap((each) =>
              each instanceof HTMLInputElement && each.scrollWidth > each.clientWidth
                ? [each.value]
                : [],
            ),
          ),
      ).toEqual([]);
    });

    test(`lolos axe WCAG A/AA pada ${String(width)}px`, async ({ page }) => {
      await openForm(page, width);

      expect((await new AxeBuilder({ page }).withTags(wcag).analyze()).violations).toEqual([]);
    });
  }

  for (const [width, height] of [
    [1440, 900],
    [1366, 650],
  ] as const) {
    test(`PPN dan PPh 23 16 digit disebut utuh saat dipakai atau disorot pada ${String(width)}px`, async ({
      page,
    }) => {
      await openUsual(page, width, height);

      for (const label of [text.ppnLabel, text.pph23Label]) {
        const amount = cell(page, label, 1);
        const said = page.getByRole('tooltip', { name: '9.999.999.999.999.999,00' });
        await amount.fill('9999999999999999');
        // Typed in, nothing is said over what is being typed.
        await expect(said).toBeHidden();
        await amount.press('Tab');
        await page.mouse.move(0, 0);
        await page.clock.runFor(1_000);

        await amount.focus();
        await page.clock.runFor(1_000);
        await expect(said).toBeVisible();
        // The pointer passing over does not take it from an isian still in use; Escape does.
        await amount.hover();
        await page.clock.runFor(1_000);
        await page.mouse.move(0, 0);
        await page.clock.runFor(1_000);
        // Asked of the isian: a tooltip on its way out still counts as visible.
        await expect(amount).toHaveAccessibleDescription(/9\.999\.999\.999\.999\.999,00/);
        await expect(said).toBeVisible();
        await amount.press('Escape');
        await page.clock.runFor(1_000);
        await expect(said).toBeHidden();
        await amount.blur();
        await page.clock.runFor(1_000);
        await amount.focus();
        await page.clock.runFor(1_000);
        await expect(said).toBeVisible();
        await amount.blur();
        await page.clock.runFor(1_000);
        await expect(said).toBeHidden();

        await amount.hover();
        await page.clock.runFor(1_000);
        await expect(said).toBeVisible();
        await page.mouse.move(0, 0);
        await page.clock.runFor(1_000);
        await expect(said).toBeHidden();

        // 13 digits fit the isian, which then says nothing more.
        await amount.fill('9999999999999');
        await amount.blur();
        await page.clock.runFor(1_000);
        await amount.focus();
        await page.clock.runFor(1_000);
        await expect(page.getByRole('tooltip')).toHaveCount(0);
        await amount.blur();
        await page.clock.runFor(1_000);
      }
    });
  }

  test('tabel tidak bergeser dan jalur mengikuti baris saat fokus berpindah', async ({ page }) => {
    await openForm(page, 1440);
    const firstRow = lines(page).locator('tbody tr[data-line]').first();
    await cell(page, text.quantityLabel, 1).click();
    const box = await firstRow.boundingBox();

    for (const line of [2, 3, 1]) {
      await cell(page, text.quantityLabel, line).click();
      expect(await shown(page, line)).toBe(true);
      expect(await shown(page, line === 1 ? 2 : line - 1)).toBe(false);
      expect(await firstRow.boundingBox()).toEqual(box);
    }
  });

  test('hanya baris yang dibicarakan jalur yang ditandai di nomornya', async ({ page }) => {
    await openForm(page, 1440);

    const marked = await page
      .getByRole('table', { name: shared.linesTitle })
      .locator('tbody > tr > td:first-child')
      .evaluateAll(
        (cells) => cells.filter((cell) => getComputedStyle(cell).boxShadow !== 'none').length,
      );

    expect(marked).toBe(1);
  });

  test('isian pajak dicapai dari barisnya dengan papan ketik, dan kembali lagi', async ({
    page,
  }) => {
    await openForm(page, 1440);
    const costCenterOf = (line: number) =>
      page.getByRole('combobox', {
        name: shared.inLine(text.costCenterLabel, line),
        exact: true,
      });
    await costCenterOf(1).focus();

    await page.keyboard.press('Tab');

    await expect(cell(page, text.ppnLabel, 1)).toBeFocused();
    expect(await shown(page, 1)).toBe(true);
    await page.keyboard.press('Shift+Tab');
    await expect(costCenterOf(1)).toBeFocused();
    // Back from the next line's first isian into the lane of the line before it.
    await page
      .getByRole('combobox', { name: shared.inLine(text.accountLabel, 2), exact: true })
      .focus();
    await page.keyboard.press('Shift+Tab');
    expect(await shown(page, 1)).toBe(true);
    expect(
      await lane(page, 1).evaluate((element) => element.contains(document.activeElement)),
    ).toBe(true);
  });

  test('di layar pendek isian pajak yang difokus tidak tertutup bilah yang tinggi', async ({
    page,
  }) => {
    await openForm(page, 1280, 600);

    await cell(page, text.ppnLabel, 2).focus();

    await expect.poll(() => uncovered(cell(page, text.ppnLabel, 2))).toBe(true);
  });

  // The short window of a laptop, where an ordinary bill left its way to add a line under the bar
  // (#569).
  const openUsual = async (page: Page, width: number, height: number) => {
    await page.setViewportSize({ width, height });
    await openAt(
      page,
      `/purchasing/bills/${billForms.usualBill.id}/edit`,
      page.getByText(shared.save, { exact: true }),
      billForms.usual,
    );
    await page.clock.runFor(1_000);
  };
  /** How far the page itself can still be scrolled down. */
  const pageScroll = (page: Page) =>
    page.evaluate(() =>
      Math.max(
        ...[document.documentElement, ...document.querySelectorAll('main')].map(
          (box) => box.scrollHeight - box.clientHeight,
        ),
      ),
    );
  /** The lines whole between the column names and the lane. */
  const linesSeen = (page: Page) =>
    lines(page).evaluate((table) => {
      const top = table.querySelector('thead th')?.getBoundingClientRect().bottom ?? 0;
      const foot = table.closest('#baris')?.getBoundingClientRect().bottom ?? 0;
      return [...table.querySelectorAll('tbody tr[data-line]')]
        .map((row) => row.getBoundingClientRect())
        .filter((row) => row.top >= top - 1 && row.bottom <= foot + 1).length;
    });
  const headInput = (page: Page, label: string) => page.getByLabel(label, { exact: true });
  const terms = (page: Page) => page.getByRole('region', { name: text.termTitle });
  const boxOf = async (part: Locator) => {
    const box = await part.boundingBox();
    if (box === null) {
      throw new Error('tidak tergambar');
    }
    return box;
  };
  /** Where the box starts that a date is typed in: the input stands lower, inside it. */
  const isianTop = (input: Locator) =>
    input.evaluate(
      (part) =>
        (part.closest('.ant-picker, .ant-input-affix-wrapper') ?? part).getBoundingClientRect().y,
    );

  for (const [width, height] of [
    [1280, 600],
    [1366, 650],
  ] as const) {
    const size = `${String(width)} × ${String(height)}`;

    test(`tagihan biasa pada ${size}: Tambah baris dan tiga baris tampak tanpa menggulir`, async ({
      page,
    }) => {
      await openUsual(page, width, height);

      expect(await pageScroll(page)).toBeLessThanOrEqual(0);
      const add = page.getByRole('button', { name: shared.addLine, exact: true });
      await expect(add).toBeInViewport({ ratio: 1 });
      expect(await uncovered(add)).toBe(true);
      expect(await linesSeen(page)).toBeGreaterThanOrEqual(3);
      // The keys of the lines give their room up: Bantuan names them.
      await expect(page.getByText(shared.addLine, { exact: true })).toBeVisible();
      await expect(page.getByText('salin dari atas')).toBeHidden();
      expect((await boxOf(headInput(page, text.billNumberLabel))).height).toBe(32);
      // The isian stand on one line, the seldom filled ones behind Lainnya, with the Termin under.
      const first = await boxOf(headInput(page, text.billNumberLabel));
      expect(await isianTop(headInput(page, text.dueDateLabel))).toBe(first.y);
      expect((await boxOf(terms(page))).y).toBeGreaterThan(first.y + first.height);
      expect(await pageOverflow(page)).toBeLessThanOrEqual(0);
    });

    test(`pesan salah di kepala form tidak menggeser kisi pada ${size}`, async ({ page }) => {
      await openUsual(page, width, height);
      const first = lines(page).locator('thead th').first();
      // Where the lines come to rest: a message grows into place, and read at once they have yet to
      // move, which hid that it did move them (#612).
      const place = async () => {
        await first.evaluate(async (head) => {
          for (let still = 0, y = NaN; still < 10; still += 1) {
            await new Promise(requestAnimationFrame);
            const now = head.getBoundingClientRect().y;
            still = now === y ? still : 0;
            y = now;
          }
        });
        return boxOf(first);
      };
      const before = await place();
      for (const [label, typed] of [
        // One in each row of isian, and the number that may come later, which says so inside it.
        [text.billNumberLabel, unbroken + unbroken],
        [text.taxInvoiceNumberLabel, '123'],
        [text.taxInvoiceDateLabel, ''],
        // The longest one, under the narrowest isian.
        [text.dueDateLabel, 'abc'],
      ] as const) {
        const input = headInput(page, label);
        await input.fill(typed);
        await input.press('Tab');
        await expect(input).toHaveAttribute('aria-invalid', 'true');
        expect(await place()).toEqual(before);
        const gap = await input.evaluate((element) => {
          const item = element.closest('.ant-form-item');
          const box = element.closest('.ant-picker, .ant-input-affix-wrapper') ?? element;
          const said = item?.querySelector('.ant-form-item-explain');
          return (said?.getBoundingClientRect().top ?? 0) - box.getBoundingClientRect().bottom;
        });
        expect(gap).toBeCloseTo(4, 0);
      }
      expect(await pageScroll(page)).toBeLessThanOrEqual(0);
    });
  }

  // The lines of a bill are what is checked against the paper one (#637). Below 1680px the taxes
  // of the line in use keep a second line under them, one row of the grid (#773).
  for (const [width, height, least] of [
    [1280, 600, 6],
    [1366, 650, 8],
  ] as const) {
    test(`tagihan biasa memperlihatkan paling sedikit ${String(least)} baris pada ${String(width)} × ${String(height)}`, async ({
      page,
    }) => {
      const usual = billForms.usualBill;
      await page.setViewportSize({ width, height });
      await openAt(
        page,
        `/purchasing/bills/${usual.id}/edit`,
        page.getByText(shared.save, { exact: true }),
        {
          ...billForms.usual,
          [`/api/v1/ap-bills/${usual.id}`]: {
            ...usual,
            lines: Array.from({ length: 12 }, (_, index) => ({
              ...usual.lines[0],
              line_no: index + 1,
            })),
          },
        },
      );

      expect(await linesSeen(page)).toBeGreaterThanOrEqual(least);
    });
  }

  test('Faktur Pajak di balik Lainnya dicapai dengan Tab, dan tombolnya menandai yang terisi', async ({
    page,
  }) => {
    await openUsual(page, 1366, 650);
    const more = page.getByRole('button', { name: shared.moreFields });
    const number = headInput(page, text.taxInvoiceNumberLabel);
    await expect(number).not.toBeInViewport({ ratio: 1 });
    await expect(more.getByRole('img', { name: shared.notesFilled })).toBeVisible();

    await headInput(page, text.dueDateLabel).focus();
    await page.keyboard.press('Tab');

    await expect(number).toBeFocused();
    await expect(number).toBeInViewport({ ratio: 1 });
    expect(await uncovered(number)).toBe(true);
    // Its date stands beside it.
    const date = headInput(page, text.taxInvoiceDateLabel);
    expect(await isianTop(date)).toBe((await boxOf(number)).y);
    await page.keyboard.press('Tab');
    await expect(date).toBeFocused();
    await expect(date).toBeInViewport({ ratio: 1 });

    // A click between two isian does not fold them away.
    const first = await boxOf(number);
    await page.mouse.click(first.x + first.width + 6, first.y + first.height / 2);
    await expect(more).toHaveAttribute('aria-expanded', 'true');
    await expect(date).toBeFocused();

    // What is wrong with one of them does not lie over the name of another.
    await number.fill('123');
    await date.focus();
    await expect(number).toHaveAttribute('aria-invalid', 'true');
    const said = page.getByText(text.taxInvoiceNumberInvalid, { exact: true });
    for (const other of [text.taxInvoiceDateLabel, text.notesLabel]) {
      const name = page.locator('[data-opens] label', { hasText: other });
      await expect
        .poll(async () => {
          const [wrong, at] = [await boxOf(said), await boxOf(name)];
          return (
            at.x >= wrong.x + wrong.width ||
            wrong.x >= at.x + at.width ||
            at.y >= wrong.y + wrong.height ||
            wrong.y >= at.y + at.height
          );
        })
        .toBe(true);
    }
  });

  // Deducted, the bar says more and grows: the row must not end up under it (#658).
  test('baris uang muka yang baru dicentang tetap tampak pada 1280 × 600', async ({ page }) => {
    await openUsual(page, 1280, 600);
    await page.getByRole('button', { name: /^Potong uang muka/ }).click();
    const group = page.getByRole('group', { name: text.depositsTitle });

    await group.getByRole('checkbox').check();
    // The frame after the bar has grown.
    await page.clock.runFor(100);

    const row = group.locator('tbody tr.ant-table-row');
    await expect(row.getByRole('textbox')).toBeVisible();
    // Whole, between the head of the lines and where the box around them ends.
    const hidden = () =>
      row.evaluate((element) => {
        const box = element.closest('#baris')?.getBoundingClientRect();
        const own = element.getBoundingClientRect();
        return box ? Math.round(own.bottom - box.bottom) : 0;
      });
    await expect.poll(hidden).toBeLessThanOrEqual(0);
    await expect(group.getByRole('checkbox')).toBeFocused();
  });

  test('isian uang muka setinggi baris kisi, dan judulnya 8px dari tabelnya, 16px dari atasnya', async ({
    page,
  }) => {
    await openUsual(page, 1366, 650);
    await page.getByRole('button', { name: /^Potong uang muka/ }).click();
    const group = page.getByRole('group', { name: text.depositsTitle });
    await group.getByRole('checkbox').check();

    const row = await boxOf(group.locator('tbody tr.ant-table-row'));
    const input = await boxOf(group.locator('tbody input[inputmode="decimal"]'));
    const line = await boxOf(lines(page).locator('tbody tr[data-line]').first());
    expect(row.height).toBeCloseTo(line.height, 0);
    expect(row.height - input.height).toBeLessThanOrEqual(1);

    const title = await boxOf(group.getByRole('heading', { name: text.depositsTitle }));
    const head = await boxOf(group.locator('thead'));
    const above = await boxOf(lines(page));
    expect(head.y - (title.y + title.height)).toBeCloseTo(8, 0);
    expect(title.y - (above.y + above.height)).toBeCloseTo(16, 0);
  });

  // What differs of the taxes has its line already, and nothing of it, or of the lines, is covered.
  test('jalur pajak dengan dua selisih terbaca utuh tanpa menutupi baris', async ({ page }) => {
    await openUsual(page, 1280, 600);
    const holder = lane(page, 1).locator('..');
    const low = await boxOf(holder);
    for (const label of [text.ppnLabel, text.pph23Label]) {
      await cell(page, label, 1).fill('1');
      await cell(page, label, 1).press('Tab');
    }

    for (const name of [text.restorePpn, text.restorePph23]) {
      await expect(lane(page, 1).getByRole('button', { name: new RegExp(name) })).toBeInViewport({
        ratio: 1,
      });
    }
    const hidden = await holder.evaluate((part) => part.scrollHeight - part.clientHeight);
    expect(hidden).toBeLessThanOrEqual(0);
    // The lane is as high as it was, and the window of the lines ends where it begins.
    const high = await boxOf(holder);
    expect(high.height).toBe(low.height);
    const window = await boxOf(page.locator('#baris'));
    expect(window.y + window.height).toBeLessThanOrEqual(high.y + 1);
  });

  test('jalur pajak memberi ruang yang sama di atas dan di bawah isiannya', async ({ page }) => {
    await openUsual(page, 1366, 650);
    // The group of the line's taxes, its line for what is said included, and the lane around it.
    const taxes = await boxOf(lane(page, 1));
    const holder = await boxOf(lane(page, 1).locator('..'));

    const above = taxes.y - holder.y;
    const below = holder.y + holder.height - (taxes.y + taxes.height);
    expect(Math.abs(above - below)).toBeLessThanOrEqual(1.5);
  });

  test('di jendela yang tinggi kepala form dan petunjuk tombol tetap seperti biasa', async ({
    page,
  }) => {
    await openUsual(page, 1280, 761);

    await expect(page.getByText('salin dari atas')).toBeVisible();
    expect((await boxOf(headInput(page, text.billNumberLabel))).height).toBe(36);
    const first = await boxOf(headInput(page, text.billNumberLabel));
    expect((await boxOf(terms(page))).y).toBeGreaterThan(first.y + first.height);

    // Made shorter while something is typed in: the isian is not drawn anew.
    await headInput(page, text.billNumberLabel).focus();
    await page.setViewportSize({ width: 1280, height: 600 });
    await expect
      .poll(async () => (await boxOf(headInput(page, text.billNumberLabel))).height)
      .toBe(32);
    await expect(headInput(page, text.billNumberLabel)).toBeFocused();
  });

  test('kesalahan pada pajak sebuah baris membawa ke isiannya di jalur', async ({ page }) => {
    await openForm(page, 1440);
    await cell(page, text.ppnLabel, 2).fill('1,5');
    await cell(page, text.quantityLabel, 3).click();

    await bar(page).getByRole('button', { name: shared.save, exact: true }).click();

    await expect(cell(page, text.ppnLabel, 2)).toBeFocused();
    expect(await shown(page, 2)).toBe(true);
    await expect(page.getByText(text.taxWholeUnit, { exact: true })).toBeVisible();
    expect(await uncovered(cell(page, text.ppnLabel, 2))).toBe(true);
  });
});

// What gives the lines their room in a short window pushes nothing off the page (#569).
test.describe('form dokumen di jendela pendek', () => {
  const shared = messages.documentForm;
  const openShort = async (page: Page, path: string) => {
    await page.setViewportSize({ width: 1280, height: 600 });
    await openAt(
      page,
      path,
      page.getByText(shared.save, { exact: true }),
      visits.find((visit) => visit.path === path)?.instead,
    );
    await page.clock.runFor(1_000);
  };

  // With nobody chosen, the Termin says why it has none: a sentence, beside the isian.
  for (const path of ['/sales/invoices/new', '/purchasing/deposits/new']) {
    test(`${path} tidak bergulir ke samping`, async ({ page }) => {
      await openShort(page, path);

      expect(await pageOverflow(page)).toBeLessThanOrEqual(0);
    });
  }

  // A Termin with a discount and an address says the most: chosen, it takes no line from the grid.
  const whom = {
    ...formOptions.customers[0],
    payment_term: {
      id: '0190f1d2-0000-7000-8000-0000000f1002',
      name: 'Net 30',
      net_days: 30,
      discount_percent: '2',
      discount_days: 10,
    },
  };
  for (const width of [1024, 1280, 1366]) {
    test(`memilih Pelanggan tidak menggeser kisi pada ${String(width)} × 600`, async ({ page }) => {
      await page.setViewportSize({ width, height: 600 });
      await openAt(page, '/sales/invoices/new', page.getByText(shared.save, { exact: true }), {
        '/api/v1/sales-invoices/form-options': { ...formOptions, customers: [whom] },
      });
      await page.clock.runFor(1_000);
      const place = () => page.locator('#baris thead th').first().boundingBox();
      const before = await place();

      await page.getByRole('combobox', { name: messages.salesInvoices.customerLabel }).click();
      await page.getByTitle(whom.name).last().click();
      await expect(
        page.getByRole('region', { name: messages.salesInvoices.termTitle }),
      ).toContainText('Diskon 2%');

      expect(await place()).toEqual(before);
    });
  }

  // The room kept for the box about the PPN is as high as the box that comes.
  test('pilihan PPN dipungut yang menjadi ruang kosong tidak menggeser kisi', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 600 });
    await openAt(page, '/sales/invoices/new', page.getByText(shared.save, { exact: true }), {
      '/api/v1/sales-invoices/form-options': {
        ...formOptions,
        customers: [{ ...whom, vat_collector: 'GOVERNMENT' }],
      },
    });
    await page.clock.runFor(1_000);
    await page.getByRole('combobox', { name: messages.salesInvoices.customerLabel }).click();
    await page.getByTitle(whom.name).last().click();
    const place = () => page.locator('#baris thead th').first().boundingBox();
    const before = await place();

    // A line with PPN brings the box, in the room kept for it.
    await page
      .getByRole('combobox', { name: shared.inLine(messages.salesInvoices.itemLabel, 1) })
      .click();
    await page.getByTitle(formOptions.items[0].name).last().click();
    await page
      .getByRole('combobox', { name: shared.inLine(messages.salesInvoices.taxCodeLabel, 1) })
      .click();
    await page.getByTitle(/PPN12/).last().click();
    await page
      .getByRole('textbox', {
        name: shared.inLine(messages.salesInvoices.quantityLabel, 1),
        exact: true,
      })
      .fill('1');
    await page
      .getByRole('textbox', {
        name: shared.inLine(messages.salesInvoices.unitPriceLabel, 1),
        exact: true,
      })
      .fill('1000000');
    await expect(page.getByRole('checkbox')).toBeVisible();

    expect(await place()).toEqual(before);
  });

  test('kalimat panjang di bilah tidak diperas ke banyak baris oleh angkanya', async ({ page }) => {
    await openShort(page, '/sales/invoices/0190f1d2-0000-7000-8000-00000000f017/edit');

    const sentence = page
      .getByRole('group', { name: shared.barLabel })
      .getByText(/sehingga ditolak/);
    expect((await sentence.boundingBox())?.height).toBeLessThan(45);
  });
});

test.describe('isian salah yang berfokus', () => {
  /** The red of a wrong isian drawn again around it: the edge thickened. */
  const thickened = 'thickened';
  /** The shadow around the edge of the isian holding `input`: on the input, or on what boxes it. */
  const mark = (input: Locator) =>
    input.evaluate((element, name) => {
      let lined: Element = element;
      while (getComputedStyle(lined).borderBottomWidth === '0px' && lined.parentElement !== null) {
        lined = lined.parentElement;
      }
      const { borderBottomColor, boxShadow } = getComputedStyle(lined);
      return boxShadow === `${borderBottomColor} 0px 0px 0px 1px` ? name : boxShadow;
    }, thickened);
  /** Focused, a wrong isian is marked and stays where it was; left, the mark goes with it. */
  const expectMarkedOnFocus = async (input: Locator) => {
    await expect(input).toHaveAttribute('aria-invalid', 'true');
    // A dialog still zooming in draws its isian smaller: measured there, it seems to have moved.
    await expect(input.page().locator('.ant-zoom-appear')).toHaveCount(0);
    await input.blur();
    await expect.poll(() => mark(input)).not.toBe(thickened);
    // A dialog stands in the middle of the window (#638): it moves while a message unfolds in it.
    await expect(
      input
        .page()
        .locator('[class*="show-help"][class*="-appear"], [class*="show-help"][class*="-enter"]'),
    ).toHaveCount(0);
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
    const quantity = page.getByRole('textbox', { name: shared.inLine(text.quantityLabel, 1) });
    await quantity.fill('0');

    await page.getByRole('button', { name: shared.save }).click();

    // The first wrong isian holds the focus, and is told from the other.
    await expect(customerField).toBeFocused();
    await expect(date).toHaveAttribute('aria-invalid', 'true');
    await expect.poll(() => mark(customerField)).toBe(thickened);
    expect(await mark(date)).not.toBe(thickened);
    await expectMarkedOnFocus(customerField);
    await expectMarkedOnFocus(date);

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

  test('di halaman masuk', async ({ page }) => {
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

    // Its message is told to be its own: off its edge, and nearer to it than to the next isian.
    const gaps = await page.getByLabel(messages.auth.emailLabel).evaluate((email) => {
      const said = email.closest('.ant-form-item')?.querySelector('.ant-form-item-explain-error');
      const next = document.querySelector('input[type="password"]');
      const label = next?.closest('.ant-form-item')?.querySelector('label');
      if (!said || !label) {
        return null;
      }
      const words = document.createRange();
      words.selectNodeContents(said);
      const message = words.getBoundingClientRect();
      const box = email.closest('.ant-input-affix-wrapper') ?? email;
      return {
        own: message.top - box.getBoundingClientRect().bottom,
        next: label.getBoundingClientRect().top - message.bottom,
      };
    });
    expect(gaps?.own).toBeGreaterThanOrEqual(3);
    expect(gaps?.next).toBeGreaterThan(gaps?.own ?? 0);
  });

  test('di rentang tanggal filter, yang tepinya satu', async ({ page }) => {
    await openAt(page, '/sales/invoices', page.getByRole('link', { name: 'DRAFT-0002' }));
    await page.getByRole('button', { name: /^Tanggal faktur: / }).click();
    const from = page.getByLabel(messages.salesInvoices.invoiceDateFromLabel);
    await from.fill('abc');
    await from.press('Enter');

    await from.focus();

    await expect.poll(() => mark(from)).toBe(thickened);
    await from.blur();
    await expect.poll(() => mark(from)).toBe('none');
  });
});

test.describe('form Tanda Terima', () => {
  const text = messages.invoiceHandovers;
  const visit = visits.find(({ route }) => route === '/sales/invoice-handovers/new');

  test('isiannya setinggi dan serapat form lain, dan pesan salah tidak menggeser dokumennya', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1366, height: 650 });
    const save = page.getByRole('button', { name: text.save });
    await openAt(page, visit?.path ?? '', save, visit?.instead);
    const boxAt = async (part: Locator) => {
      const box = await part.boundingBox();
      expect(box).not.toBeNull();
      return box ?? { x: 0, y: 0, width: 0, height: 0 };
    };
    const select = page.locator('.ant-select', {
      has: page.getByRole('combobox', { name: text.customerLabel }),
    });
    const date = page.getByLabel(text.handoverDateLabel);
    const picker = page.locator('.ant-picker', { has: date });

    const chosen = await boxAt(select);
    const dated = await boxAt(picker);
    expect(chosen.height).toBe(32);
    expect(dated.height).toBe(32);
    expect(dated.x - (chosen.x + chosen.width)).toBeCloseTo(12, 0);

    // The sentence about the checkboxes is close under them, and clear of the documents.
    const tick = await boxAt(
      page.getByRole('group', { name: text.enclosuresLabel }).locator('label').first(),
    );
    const hint = await boxAt(page.getByText(text.enclosuresHelp, { exact: true }));
    const documents = await boxAt(page.locator('#baris'));
    expect(hint.y - (tick.y + tick.height)).toBeGreaterThanOrEqual(4);
    expect(hint.y - (tick.y + tick.height)).toBeLessThanOrEqual(8);
    expect(documents.y - (hint.y + hint.height)).toBeGreaterThanOrEqual(12);

    await date.fill('abc');
    await date.press('Tab');
    await expect(date).toHaveAttribute('aria-invalid', 'true');
    await expect.poll(async () => (await boxAt(page.locator('#baris'))).y).toBe(documents.y);
  });

  // The fields over the documents turn to more lines in a narrow window.
  for (const [width, height] of [
    [1024, 600],
    [1440, 900],
  ] as const) {
    test(`dokumennya tetap terbaca dan bisa dicentang di ${String(width)} x ${String(height)}`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height });
      const save = page.getByRole('button', { name: text.save });
      await openAt(page, visit?.path ?? '', save, visit?.worst);

      const documents = page.getByRole('group', { name: text.invoicesLabel });
      const last = documents.getByRole('checkbox').last();
      await last.check();
      await expect(last).toBeInViewport({ ratio: 1 });
      // Its column heads and at least two rows, however high the fields stand.
      const box = await page.locator('#baris').boundingBox();
      expect(box?.height ?? 0).toBeGreaterThanOrEqual(108);
      await expect(save).toBeInViewport({ ratio: 1 });
      expect(await pageOverflow(page)).toBeLessThanOrEqual(0);
    });
  }
});

// The room of a document's form: its head, the end of its lines, and its bar (#637).
test.describe('kepala, ujung baris, dan bilah form dokumen', () => {
  const text = messages.salesInvoices;
  const shared = messages.documentForm;
  const openInvoice = async (page: Page, instead: Record<string, unknown> = {}) => {
    await page.setViewportSize({ width: 1366, height: 650 });
    await openAt(
      page,
      `/sales/invoices/${draft.id}/edit`,
      page.getByText(shared.save, { exact: true }),
      instead,
    );
  };

  /**
   * The isian that stand alone on a second or later line of a form's fields; with `buttons`, the
   * button an isian is folded behind counts as one.
   */
  const alone = (page: Page, buttons: boolean) =>
    page.locator('form [data-header-fields]').evaluateAll(
      (groups, buttons) =>
        groups.flatMap((group) => {
          // What is folded behind a button has lines of its own.
          if (group.closest('button[aria-expanded] + div') !== null) {
            return [];
          }
          const lines: { bottom: number; labels: string[]; count: number; hal: boolean }[] = [];
          for (const part of group.children) {
            const { top, bottom, height } = part.getBoundingClientRect();
            if (height === 0) {
              continue;
            }
            const folded = part.querySelector(':scope > button') !== null;
            const count = folded ? Number(buttons) : part.querySelectorAll('.ant-form-item').length;
            let line = lines.at(-1);
            if (line === undefined || top >= line.bottom) {
              line = { bottom, labels: [], count: 0, hal: false };
              lines.push(line);
            }
            line.bottom = Math.max(line.bottom, bottom);
            line.count += count;
            line.hal ||= part.matches('[data-holds="subject"]');
            line.labels.push(part.textContent);
          }
          return (
            lines
              .slice(1)
              // The Hal of a Faktur is a sentence of its own on the second row, with the Termin
              // beside it in a short window (#748).
              .flatMap((line) => (line.count < 2 && !line.hal ? [line.labels.join(' | ')] : []))
          );
        }),
      buttons,
    );

  for (const visit of visits.filter(
    // The forms of documents: those of masters have cards, not fields over lines.
    ({ route }) => /\/(new|edit)$/.test(route) && !/\/(settings|customers|vendors)\//.test(route),
  )) {
    test(`tidak ada isian sendirian di baris kedua: ${visit.route}${visit.state === undefined ? '' : ` (${visit.state})`}`, async ({
      page,
    }) => {
      for (const [width, height] of [
        [1366, 650],
        [1280, 600],
        [1200, 900],
      ] as const) {
        await page.setViewportSize({ width, height });
        await openAt(page, visit.path, page.locator('form').first(), visit.instead);
        await page.evaluate(() => document.fonts.ready);
        await expect(page.locator(busy)).toHaveCount(0);

        // A form without fields of its own would pass for saying nothing.
        await expect(page.locator('form [data-header-fields]').first()).toBeVisible();

        // At 1200px there are two lines, and Catatan goes to the second with an isian.
        expect(await alone(page, width === 1200), `${String(width)}px`).toEqual([]);
      }
    });
  }

  test('nama Pelanggan 24 huruf utuh pada 1366px', async ({ page }) => {
    const name = 'PT Sinar Jaya Abadi Raya';
    expect(name).toHaveLength(24);
    const named = { ...customer, name };
    await openInvoice(page, {
      '/api/v1/sales-invoices/form-options': {
        ...formOptions,
        customers: [{ ...formOptions.customers[0], name }],
      },
      [`/api/v1/sales-invoices/${draft.id}`]: { ...draft, customer: named },
    });
    const chosen = page
      .locator('.ant-select', {
        has: page.getByRole('combobox', { name: text.customerLabel }),
      })
      .locator('.ant-select-content');

    await expect(chosen).toContainText(name);
    expect(await chosen.evaluate((part) => part.scrollWidth - part.clientWidth)).toBe(0);
  });

  test('kepala tabel dua baris berjarak 4px dari tepi atas dan bawahnya', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 600 });
    const receipt = visits.find(({ route }) => route === '/sales/customer-payments/new');
    await openAt(
      page,
      receipt?.path ?? '',
      page.locator('#baris thead th').first(),
      receipt?.instead,
    );
    await page.evaluate(() => document.fonts.ready);

    const rooms = await page.locator('#baris thead th').evaluateAll((heads) =>
      heads.flatMap((head) => {
        const words = document.createRange();
        words.selectNodeContents(head);
        const inner = words.getBoundingClientRect();
        const outer = head.getBoundingClientRect();
        return inner.height === 0
          ? []
          : [Math.min(inner.top - outer.top, outer.bottom - inner.bottom)];
      }),
    );

    expect(rooms.length).toBeGreaterThan(1);
    expect(Math.min(...rooms)).toBeGreaterThanOrEqual(4);
  });

  test('memilih Akun biaya tidak menggeser Nominal biaya di sampingnya', async ({ page }) => {
    await page.setViewportSize({ width: 1366, height: 650 });
    const transfer = visits.find(({ route }) => route === '/cash-bank/transfers/new');
    const amount = page.getByLabel(messages.cashTransfers.feeAmountLabel, { exact: true });
    await openAt(page, transfer?.path ?? '', amount, transfer?.instead);
    await page.evaluate(() => document.fonts.ready);
    const before = await amount.boundingBox();

    await page.getByRole('combobox', { name: messages.cashTransfers.feeAccountLabel }).click();
    await page.locator('.ant-select-item-option').first().click();
    await expect(page.locator('.ant-select-dropdown:visible')).toHaveCount(0);

    expect(await amount.boundingBox()).toEqual(before);
  });

  test('menu baris berdiri 16px dari tepi jendela', async ({ page }) => {
    await openInvoice(page);

    const menu = page.getByRole('button', { name: shared.lineMenu(1) });
    const box = await menu.boundingBox();

    expect(1366 - ((box?.x ?? 0) + (box?.width ?? 0))).toBeCloseTo(16, 0);
  });

  test('label angka di bilah sebaris, dan angkanya duduk di satu garis dasar', async ({ page }) => {
    await openInvoice(page);

    const measured = await page.locator('form output[aria-labelledby]').evaluateAll((outputs) =>
      outputs.map((output) => {
        const label = document.getElementById(output.getAttribute('aria-labelledby') ?? '');
        // An empty box inside the digits stands on their baseline.
        const mark = document.createElement('span');
        mark.style.display = 'inline-block';
        (output.firstElementChild ?? output).append(mark);
        const baseline = mark.getBoundingClientRect().bottom;
        mark.remove();
        return { label: label?.getBoundingClientRect().top ?? 0, baseline };
      }),
    );

    expect(measured.length).toBeGreaterThan(1);
    for (const key of ['label', 'baseline'] as const) {
      const all = measured.map((each) => each[key]);
      expect(Math.max(...all) - Math.min(...all), key).toBeLessThanOrEqual(0.5);
    }
  });

  test('petunjuk berdiri dekat di bawah isian dan berjarak dari tabel', async ({ page }) => {
    await page.setViewportSize({ width: 1366, height: 650 });
    const receipt = visits.find(({ route }) => route === '/cash-bank/receipts/new');
    await openAt(
      page,
      receipt?.path ?? '',
      page.getByText(shared.save, { exact: true }),
      receipt?.instead,
    );
    // Its words, not the box around them, which keeps the room over the table as padding.
    const hint = await page
      .getByText(messages.cashReceipts.linesHelp, { exact: true })
      .evaluate((part) => {
        const words = document.createRange();
        words.selectNodeContents(part);
        const { y, height } = words.getBoundingClientRect();
        return { y, height };
      });
    const input = await page.getByLabel(messages.cashReceipts.referenceLabel).boundingBox();
    const table = await page.getByRole('table', { name: shared.linesTitle }).boundingBox();

    const under = hint.y - ((input?.y ?? 0) + (input?.height ?? 0));
    expect(under).toBeGreaterThanOrEqual(4);
    // 8px from its box, as in a tall window.
    expect(under).toBeLessThanOrEqual(10);
    expect((table?.y ?? 0) - (hint.y + hint.height)).toBeGreaterThanOrEqual(12);
  });

  // The Termin goes with the Hal, the last row of isian of a Faktur (#748): beside it in a short
  // window, and close under it in a taller one.
  for (const height of [650, 800]) {
    test(`Termin pembayaran bersama Hal, dan pesan salah tidak menggeser kisi, pada tinggi ${String(height)}`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: 1366, height });
      const invoice = visits.find(({ route }) => route === '/sales/invoices/new');
      const save = page.getByRole('button', { name: shared.saveAndSubmit });
      await openAt(page, invoice?.path ?? '', save, invoice?.instead);
      const customer = page.getByRole('combobox', { name: messages.salesInvoices.customerLabel });
      const field = page.getByRole('textbox', { name: messages.salesInvoices.subjectLabel });
      const term = page.getByRole('heading', { name: messages.salesInvoices.termTitle });
      const lines = page.getByRole('table', { name: shared.linesTitle });
      const edges = async () => {
        const [above, title, below] = await Promise.all(
          [field, term, lines].map((part) => part.boundingBox()),
        );
        const foot = (above?.y ?? 0) + (above?.height ?? 0);
        return {
          beside:
            (title?.x ?? 0) > (above?.x ?? 0) + (above?.width ?? 0) &&
            (title?.y ?? 0) >= (above?.y ?? 0) &&
            (title?.y ?? 0) + (title?.height ?? 0) <= foot,
          under: (title?.y ?? 0) - foot,
          over: (below?.y ?? 0) - ((title?.y ?? 0) + (title?.height ?? 0)),
          table: below?.y,
        };
      };
      const isShort = height === 650;
      const calm = await edges();
      expect(calm.beside).toBe(isShort);
      if (!isShort) {
        expect(calm.under).toBeGreaterThanOrEqual(7);
        expect(calm.under).toBeLessThanOrEqual(10);
        expect(calm.over).toBeGreaterThanOrEqual(calm.under);
      }

      await save.click();
      await expect(customer).toHaveAttribute('aria-invalid', 'true');
      const message = page.getByText(messages.salesInvoices.customerRequired, { exact: true });
      await expect(message.first()).toBeVisible();
      if (!isShort) {
        await expect.poll(async () => (await edges()).under).toBeGreaterThanOrEqual(17);
      }
      // Nothing else moves.
      await expect.poll(async () => (await edges()).table).toBe(calm.table);
    });
  }
});

test.describe('isian baris', () => {
  const openNew = async (page: Page, route: string, instead: Record<string, unknown>) => {
    const visit = visits.find((each) => each.route === route);
    if (visit === undefined) {
      throw new Error(`tidak ada kunjungan ${route}`);
    }
    await page.setViewportSize({ width: 1366, height: 650 });
    await openAt(page, visit.path, page.getByText(messages.documentForm.save, { exact: true }), {
      ...visit.instead,
      ...instead,
    });
  };
  const inLine = messages.documentForm.inLine;

  // "PPN12-P..." did not tell PPN12 from PPN12-PPH23 (#709).
  const withholding = { ...formOptions.tax_codes[0], code: 'PPN12-PPH23' };
  for (const [route, api, options, label] of [
    ['/sales/invoices/new', 'sales-invoices', formOptions, messages.salesInvoices.taxCodeLabel],
    ['/purchasing/bills/new', 'ap-bills', billForms.options, messages.apBills.taxCodeLabel],
  ] as const) {
    test(`Kode Pajak 11 huruf utuh di baris ${route}`, async ({ page }) => {
      await openNew(page, route, {
        [`/api/v1/${api}/form-options`]: { ...options, tax_codes: [withholding] },
      });
      const list = page.getByRole('combobox', { name: inLine(label, 1) });
      await list.click();
      await page.locator('.ant-select-item-option', { hasText: withholding.code }).click();
      const chosen = page
        .locator('td', { has: list })
        .locator('.ant-select-content', { hasText: withholding.code });
      await expect(chosen).toBeVisible();

      for (const width of [1280, 1366, 1440]) {
        await page.setViewportSize({ width, height: 650 });
        await expect
          .poll(() => chosen.evaluate((each) => each.scrollWidth - each.clientWidth), {
            message: `lebar ${String(width)}px`,
          })
          .toBeLessThanOrEqual(0);
      }
    });
  }

  // Tagihan Vendor at 1024px: the words of an empty Kode Pajak were cut, and Lainnya, on a line of
  // its own, stood a label's height under the isian (#780).
  test('di 1024px "Tanpa pajak" utuh dan Lainnya tidak berjarak kosong di atasnya', async ({
    page,
  }) => {
    await openNew(page, '/purchasing/bills/new', {});
    await page.setViewportSize({ width: 1024, height: 650 });

    const list = page.getByRole('combobox', {
      name: inLine(messages.apBills.taxCodeLabel, 1),
    });
    const words = page.locator('td', { has: list }).locator('.ant-select-placeholder');
    await expect(words).toHaveText(messages.apBills.noTax);
    await expect
      .poll(() => words.evaluate((each) => each.scrollWidth - each.clientWidth))
      .toBeLessThanOrEqual(0);

    const more = page.getByRole('button', { name: messages.documentForm.moreFields });
    const isian = page.getByRole('combobox', { name: messages.apBills.vendorLabel });
    await expect
      .poll(async () => {
        const [button, above] = [await more.boundingBox(), await isian.boundingBox()];
        return (button?.y ?? 0) - ((above?.y ?? 0) + (above?.height ?? 0));
      })
      // The room kept under an isian for its message in a short window, and no more.
      .toBeLessThanOrEqual(32);
  });

  // The mark of a changed tax stands beside the code, and takes none of its room.
  test('Kode Pajak 11 huruf utuh di sebelah tanda pajak yang diubah', async ({ page }) => {
    const { worstBill, options, buyer } = billForms;
    const coded = <Code extends { code: string }>(code: Code) => ({ ...code, code: 'PPN12-PPH23' });
    await page.setViewportSize({ width: 1280, height: 650 });
    await openAt(
      page,
      `/purchasing/bills/${worstBill.id}/edit`,
      page.getByText(messages.documentForm.save, { exact: true }),
      {
        '/api/v1/me': buyer,
        [`/api/v1/ap-bills/${worstBill.id}`]: {
          ...worstBill,
          lines: worstBill.lines.map((line) => ({
            ...line,
            tax_code: line.tax_code === undefined ? undefined : coded(line.tax_code),
          })),
        },
        '/api/v1/ap-bills/form-options': { ...options, tax_codes: options.tax_codes.map(coded) },
        '/api/v1/ap-bills/open-deposits': { items: [] },
      },
    );
    const list = page.getByRole('combobox', {
      name: inLine(messages.apBills.taxCodeLabel, 1),
      exact: true,
    });
    const cell = page.locator('td', { has: list });
    await expect(
      cell.getByRole('img', { name: messages.apBills.ppnDiffersOnLine(1) }),
    ).toBeVisible();
    const chosen = cell.locator('.ant-select-content', { hasText: 'PPN12-PPH23' });

    for (const width of [1280, 1366, 1440]) {
      await page.setViewportSize({ width, height: 650 });
      await expect
        .poll(() => chosen.evaluate((each) => each.scrollWidth - each.clientWidth), {
          message: `lebar ${String(width)}px`,
        })
        .toBeLessThanOrEqual(0);
    }
  });

  // The Deskripsi filled from the Barang/Jasa took what was typed next on its end (#709).
  test('ketikan sesudah memilih Barang/Jasa dengan Enter mengganti Deskripsi otomatis', async ({
    page,
  }) => {
    await openNew(page, '/sales/invoices/new', {
      '/api/v1/sales-invoices/form-options': formOptions,
    });
    const description = page.getByRole('textbox', {
      name: inLine(messages.salesInvoices.descriptionLabel, 1),
    });
    await page.getByRole('combobox', { name: inLine(messages.salesInvoices.itemLabel, 1) }).focus();
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await expect(description).toBeFocused();
    await expect(description).toHaveValue(/./);

    await page.keyboard.type('Pengemudi direksi');

    await expect(description).toHaveValue('Pengemudi direksi');

    // A click puts the caret where it lands, and takes nothing.
    await page.keyboard.press('Tab');
    await description.click();
    expect(
      await description.evaluate(
        (each: HTMLTextAreaElement) => each.selectionEnd - each.selectionStart,
      ),
    ).toBe(0);
  });
});

test.describe('isian kepala dengan data sepanjang data JSM', () => {
  // A Rekening Kas/Bank of 12 letters and a name of 30 capitals (#806), PPN12-PPH23, a Pusat Biaya
  // of 19 letters and a Pelanggan of 25 (#720, #735). Once chosen, all but the Kode Pajak show their
  // name, and their list the code before it.
  const longBank = 'BANK ARTA SEJAHTERA DANA (888)';
  const chosenText =
    /^(BCA Operasional|BANK ARTA SEJAHTERA DANA \(888\)|Operasional Jakarta|PPN12-PPH23 — PPN 12%|PT Sinar Jaya Makmur Raya|PT Mitra Teknik Utama)$/;
  // The lists hold a party of 31 letters since #778; the isian of a head do not yet.
  const inForms = {
    customer: 'PT Sinar Jaya Makmur Raya',
    vendor: 'PT Mitra Teknik Utama',
    billNumber: 'INV/MTU/2026/12/00123',
    paymentTerm: 'Net 30',
    bank: longBank,
  };
  const penerimaan = '/sales/customer-payments/$customerPaymentId/edit';
  const optionText = /MANDIRIGIRO1|PPN12-PPH23|OPS-JKT|SINAR —|MT-01 —/;
  const cut = (parts: Locator) =>
    parts.evaluateAll((all) =>
      all
        .filter((each) => each.scrollWidth > each.clientWidth)
        .map((each) => each.textContent.trim()),
    );

  for (const [route, choices] of [
    ['/sales/invoices/$salesInvoiceId/edit', 1],
    ['/purchasing/bills/$apBillId/edit', 1],
    ['/cash-bank/transfers/$cashTransferId/edit', 3],
    ['/cash-bank/receipts/$cashReceiptId/edit', 1],
    ['/cash-bank/disbursements/$cashDisbursementId/edit', 1],
    ['/sales/customer-payments/$customerPaymentId/edit', 2],
    ['/sales/customer-refunds/$customerRefundId/edit', 2],
    ['/purchasing/payments/$vendorPaymentId/edit', 2],
    ['/sales/deposits/$customerDepositId/edit', 2],
    ['/purchasing/deposits/$vendorDepositId/edit', 2],
  ] as const) {
    test(`pilihan terbaca utuh di ${route}`, async ({ page }) => {
      const visit = visits.find((each) => each.route === route);
      if (visit === undefined) {
        throw new Error(`tidak ada kunjungan ${route}`);
      }
      const answers = Object.fromEntries(
        Object.entries({ ...responses, ...visit.instead }).map(([path, body]) => [
          path,
          asUsed(path, body, inForms),
        ]),
      );
      await page.setViewportSize({ width: 1280, height: 650 });
      await openAt(
        page,
        visit.path,
        page.getByText(messages.documentForm.save, { exact: true }),
        answers,
      );
      const head = page.locator('[data-header-fields]');
      const shown = page.locator('.ant-select-content', { hasText: chosenText });
      const chosen = head.locator(shown);
      await expect(chosen).toHaveCount(choices);

      for (const width of [1280, 1366, 1440]) {
        await page.setViewportSize({ width, height: 650 });
        // Below 1366px a Penerimaan cuts the longest Rekening, so its invoices keep their rows.
        const allowed = route === penerimaan && width < 1366 ? [longBank] : [];
        await expect
          .poll(() => cut(chosen), { message: `lebar ${String(width)}px` })
          .toEqual(allowed);

        const lists = head.locator('.ant-select', { has: shown });
        for (let at = 0; at < choices; at += 1) {
          await lists.nth(at).click();
          const options = page
            .locator('.ant-select-dropdown:visible .ant-select-item-option-content')
            .filter({ hasText: optionText });
          await expect(options.first()).toBeVisible();
          expect(await cut(options), `pilihan di lebar ${String(width)}px`).toEqual([]);
          await page.keyboard.press('Escape');
          await expect(options.first()).toBeHidden();
        }
      }
    });
  }

  test('di 1280px Penerimaan tetap sebaris dengan rekening 30 huruf', async ({ page }) => {
    const visit = visits.find((each) => each.route === penerimaan);
    if (visit === undefined) {
      throw new Error('tidak ada kunjungan Penerimaan Pelanggan');
    }
    const answers = Object.fromEntries(
      Object.entries({ ...responses, ...visit.instead }).map(([path, body]) => [
        path,
        asUsed(path, body, inForms),
      ]),
    );
    await page.setViewportSize({ width: 1280, height: 650 });
    await openAt(
      page,
      visit.path,
      page.getByText(messages.documentForm.save, { exact: true }),
      answers,
    );
    const head = page.locator('[data-header-fields]');
    const chosen = head.locator('.ant-select-content', { hasText: longBank });
    await expect(chosen).toBeVisible();
    const notes = head.locator('button[aria-expanded]');
    const top = async (part: Locator) => (await part.boundingBox())?.y ?? 0;
    await expect.poll(async () => (await top(notes)) - (await top(chosen))).toBeLessThan(40);
  });

  for (const [path, list, answers] of [
    ['/sales/customer-payments', '/api/v1/customer-payments/filter-options', { customers: [] }],
    ['/cash-bank/reconciliations', '/api/v1/bank-reconciliations/form-options', {}],
  ] as const) {
    test(`rekening 30 huruf utuh di pilihan saringan ${path}`, async ({ page }) => {
      await page.setViewportSize({ width: 1280, height: 650 });
      await openAt(page, path, page.getByRole('main'), {
        ...reconciliationAnswers,
        [list]: {
          ...answers,
          cash_accounts: [{ ...bankAccount, code: 'MANDIRIGIRO1', name: longBank }],
        },
      });
      const name =
        path === '/cash-bank/reconciliations'
          ? messages.bankReconciliations.cashAccountLabel
          : messages.customerPayments.cashAccountLabel;
      const account = page.getByRole('combobox', { name });
      if (path === '/sales/customer-payments') {
        await page.getByRole('button', { name: messages.documentList.filter, exact: true }).click();
      }
      await account.click();
      const options = page
        .locator('.ant-select-dropdown:visible .ant-select-item-option-content')
        .filter({ hasText: longBank });
      await expect(options).toBeVisible();
      await expect.poll(() => cut(options)).toEqual([]);
    });
  }

  for (const route of [
    '/cash-bank/transfers/$cashTransferId/edit',
    '/sales/customer-refunds/$customerRefundId/edit',
  ]) {
    test(`Catatan menyusul Referensi di baris kedua ${route}`, async ({ page }) => {
      const visit = visits.find((each) => each.route === route);
      if (visit === undefined) {
        throw new Error(`tidak ada kunjungan ${route}`);
      }
      await page.setViewportSize({ width: 1366, height: 650 });
      await openAt(
        page,
        visit.path,
        page.getByText(messages.documentForm.save, { exact: true }),
        visit.instead,
      );
      const head = page.locator('[data-header-fields]').nth(1);
      const right = async (part: Locator) => {
        const box = await part.boundingBox();
        return (box?.x ?? 0) + (box?.width ?? 0);
      };
      const notes = head.locator('button[aria-expanded]');
      await expect(notes).toBeVisible();
      const reference = head.locator('[data-holds="number"]');
      await expect
        .poll(async () => ((await notes.boundingBox())?.x ?? 0) - (await right(reference)))
        .toBeLessThan(24);
    });
  }

  test('nama akun biaya bank sepanjang milik JSM utuh di sebelah Nominalnya', async ({ page }) => {
    const visit = visits.find((each) => each.route === '/cash-bank/transfers/$cashTransferId/edit');
    if (visit === undefined) {
      throw new Error('tidak ada kunjungan Transfer Kas/Bank');
    }
    // The same Akun on the record and among the choices, under a name as long as the company's.
    const name = 'BIAYA ADM. BANK PERMATA';
    const named = Object.fromEntries(
      Object.entries({ ...responses, ...visit.instead }).map(([path, body]) => [
        path,
        JSON.parse(JSON.stringify(body).replaceAll(longAccount.name, name)) as unknown,
      ]),
    );
    await page.setViewportSize({ width: 1280, height: 650 });
    await openAt(
      page,
      visit.path,
      page.getByText(messages.documentForm.save, { exact: true }),
      named,
    );
    const chosen = page.locator('.ant-select-content', { hasText: name });
    await expect(chosen).toBeVisible();

    for (const width of [1280, 1366, 1440]) {
      await page.setViewportSize({ width, height: 650 });
      await expect.poll(() => cut(chosen), { message: `lebar ${String(width)}px` }).toEqual([]);
    }
  });

  // The wider basis of that Akun was its height once the pair stands in a column (#720).
  test('di ponsel Nominal biaya menyusul tepat di bawah Akun biaya', async ({ page }) => {
    const visit = visits.find((each) => each.route === '/cash-bank/transfers/$cashTransferId/edit');
    if (visit === undefined) {
      throw new Error('tidak ada kunjungan Transfer Kas/Bank');
    }
    await page.setViewportSize({ width: 390, height: 800 });
    await openAt(page, visit.path, page.locator('form').first(), visit.instead);
    const account = page.locator('[data-holds="account"]', {
      has: page.getByRole('combobox', { name: messages.cashTransfers.feeAccountLabel }),
    });
    await expect(account).toBeVisible();
    expect((await account.boundingBox())?.height).toBeLessThan(100);
  });

  // With a Catatan filled its button is at its widest, and the fields of a Faktur at their tightest.
  test('nama Pelanggan 25 huruf utuh di Faktur yang ber-Catatan, masih satu baris', async ({
    page,
  }) => {
    const name = 'PT Sinar Jaya Makmur Raya';
    const named = { ...customer, name };
    await page.setViewportSize({ width: 1280, height: 600 });
    await openAt(
      page,
      `/sales/invoices/${worstDraft.id}/edit`,
      page.getByText(messages.documentForm.save, { exact: true }),
      {
        '/api/v1/sales-invoices/form-options': {
          ...formOptions,
          customers: [{ ...formOptions.customers[0], name }],
        },
        [`/api/v1/sales-invoices/${worstDraft.id}`]: { ...worstDraft, customer: named },
      },
    );
    const chosen = page.locator('[data-header-fields] .ant-select-content', { hasText: name });
    await expect(chosen).toBeVisible();
    await expect.poll(() => cut(chosen)).toEqual([]);

    // The narrowest window whose line held every field before the Pelanggan widened.
    await page.setViewportSize({ width: 1270, height: 600 });
    const notes = page.locator('[data-header-fields] button[aria-expanded]');
    const top = async (part: Locator) => (await part.boundingBox())?.y ?? 0;
    await expect.poll(async () => (await top(notes)) - (await top(chosen))).toBeLessThan(40);
  });
});

// A form gives what it holds the room it needs, and before anyone types (#773). Names as long as
// an ordinary day's, 31 letters: shorter ones hid these faults.
test.describe('form yang lapang', () => {
  const shared = messages.documentForm;
  const invoiceText = messages.salesInvoices;
  const billText = messages.apBills;
  const longParty = 'PT Graha Sarana Nusantara Abadi';
  const bar = (page: Page) => page.getByRole('group', { name: shared.barLabel });
  const lines = (page: Page) => page.getByRole('table', { name: shared.linesTitle });
  const boxOf = async (part: Locator) => {
    const box = await part.boundingBox();
    if (box === null) {
      throw new Error('tidak tergambar');
    }
    return box;
  };
  /** The lines whole between the column names and the foot of the lines. */
  const linesSeen = (page: Page) =>
    lines(page).evaluate((table) => {
      const top = table.querySelector('thead th')?.getBoundingClientRect().bottom ?? 0;
      const foot = table.closest('#baris')?.getBoundingClientRect().bottom ?? 0;
      return [...table.querySelectorAll('tbody tr[data-line]')]
        .map((row) => row.getBoundingClientRect())
        .filter((row) => row.top >= top - 1 && row.bottom <= foot + 1).length;
    });

  const billVendor = billForms.usual['/api/v1/ap-bills/form-options'].vendors[0];
  const longBill = {
    ...billForms.usual,
    '/api/v1/ap-bills/form-options': {
      ...billForms.usual['/api/v1/ap-bills/form-options'],
      vendors: [{ ...billVendor, name: longParty }],
    },
    [`/api/v1/ap-bills/${billForms.usualBill.id}`]: {
      ...billForms.usualBill,
      vendor: { ...billForms.usualBill.vendor, name: longParty },
    },
  };
  const openBill = async (page: Page, width: number, height: number) => {
    await page.setViewportSize({ width, height });
    await openAt(
      page,
      `/purchasing/bills/${billForms.usualBill.id}/edit`,
      page.getByText(shared.save, { exact: true }),
      longBill,
    );
    await page.clock.runFor(1_000);
  };

  for (const [width, height] of [
    [1024, 768],
    [1280, 600],
    [1366, 650],
    [1440, 900],
    [1536, 750],
    [1680, 950],
  ] as const) {
    test(`mengubah PPh 23 lalu PPN tidak memindahkan isian atau tombol pada ${String(width)} × ${String(height)}`, async ({
      page,
    }) => {
      await openBill(page, width, height);
      const group = page.getByRole('group', { name: billText.taxLane(1), exact: true });
      const taxOf = (label: string) =>
        group.getByRole('textbox', { name: shared.inLine(label, 1), exact: true });
      const submit = bar(page).getByRole('button', { name: shared.saveAndSubmit, exact: true });
      // An invoice of Rp1 milyar: at 1536px its two messages do not fit beside the isian.
      await page
        .getByRole('textbox', { name: shared.inLine(billText.unitPriceLabel, 1), exact: true })
        .fill('1000000000');
      await taxOf(billText.ppnLabel).focus();
      await page.clock.runFor(1_000);
      const places = async () => ({
        ppn: await boxOf(taxOf(billText.ppnLabel)),
        pph23: await boxOf(taxOf(billText.pph23Label)),
        submit: await boxOf(submit),
        head: await boxOf(lines(page).locator('thead th').first()),
      });
      const before = await places();

      for (const label of [billText.pph23Label, billText.ppnLabel]) {
        await taxOf(label).fill('1');
        await taxOf(label).press('Tab');
        await page.clock.runFor(1_000);
        const hidden = await group
          .locator('..')
          .evaluate((part) => part.scrollHeight - part.clientHeight);
        expect(hidden, label).toBeLessThanOrEqual(0);
        expect(await places(), label).toEqual(before);
      }
      for (const name of [billText.restorePpn, billText.restorePph23]) {
        await expect(
          group.getByRole('button', { name: shared.inLine(name, 1), exact: true }),
        ).toBeInViewport({ ratio: 1 });
      }
      await expect(group).toContainText(billText.pph23Differs('20.000.000,00'));
    });
  }

  test('sesudah disimpan, waktunya tampil dan peringatan tinggal hitungannya', async ({ page }) => {
    await openBill(page, 1280, 600);
    await page.route('**/api/v1/ap-bills/*', (route) =>
      route.request().method() === 'PUT'
        ? route.fulfill({ json: { ...billForms.usualBill, version: 2 } })
        : route.fallback(),
    );
    const group = page.getByRole('group', { name: billText.taxLane(1), exact: true });
    const input = group.getByRole('textbox', {
      name: shared.inLine(billText.ppnLabel, 1),
      exact: true,
    });
    await input.fill('1');
    await input.press('Tab');
    await page.clock.runFor(1_000);
    const height = (await boxOf(bar(page))).height;
    await page.keyboard.press('Control+s');

    await expect(bar(page).getByText(/^Draf tersimpan pukul /)).toBeInViewport();
    const count = bar(page).getByRole('button', { name: shared.warningCount(2) });
    await expect(count).toBeInViewport({ ratio: 1 });
    expect((await boxOf(bar(page))).height).toBe(height);
    await count.focus();
    await expect(page.getByRole('tooltip')).toContainText(billText.ppnDiffersOnLine(1));
  });

  test('keterangan di kaki form dua baris, dan peringatan lainnya dibuka dengan fokus', async ({
    page,
  }) => {
    await openBill(page, 1366, 650);
    const group = page.getByRole('group', { name: billText.taxLane(1), exact: true });
    for (const label of [billText.ppnLabel, billText.pph23Label]) {
      const input = group.getByRole('textbox', { name: shared.inLine(label, 1), exact: true });
      await input.fill('1');
      await input.press('Tab');
    }
    await page.clock.runFor(1_000);

    const more = bar(page).getByRole('button', { name: shared.moreNotes(2) });
    await expect(more).toBeVisible();
    await expect(bar(page)).toContainText(billText.ppnDiffersOnLine(1));
    await expect(bar(page)).not.toContainText(shared.draftStillSaves);
    await more.focus();
    const all = page.getByRole('tooltip');
    await expect(all).toContainText(billText.pph23DiffersOnLine(1));
    await expect(all).toContainText(billText.depositsUndeductedShort);
  });

  const twenty = Array.from({ length: 20 }, (_, index) => ({
    ...draftLines[index % draftLines.length],
    line_no: index + 1,
  }));
  const source = {
    ...posted,
    customer: { ...posted.customer, name: longParty },
    customer_reference: 'PO-SJ/2026/1204',
    lines: twenty,
  };
  const copyAnswers = {
    '/api/v1/me': {
      ...me,
      permissions: [...me.permissions, 'sales_invoice.submit'],
    },
    '/api/v1/sales-invoices/form-options': {
      ...formOptions,
      customers: formOptions.customers.map((each) => ({ ...each, name: longParty })),
    },
    [`/api/v1/sales-invoices/${source.id}`]: source,
  };
  const openCopy = async (page: Page, width: number, height: number) => {
    await page.setViewportSize({ width, height });
    await openAt(
      page,
      `/sales/invoices/new?copy_of=${source.id}`,
      page.getByText(shared.save, { exact: true }),
      copyAnswers,
    );
    await page.clock.runFor(1_000);
  };
  const notice = (page: Page) =>
    page.getByRole('region', { name: invoiceText.copiedFrom(source.number ?? '') });

  for (const [width, height, least] of [
    [1366, 650, 8],
    [1280, 600, 6],
    [1440, 900, 11],
  ] as const) {
    test(`salinan 20 baris: kotaknya satu baris dan ${String(least)} baris terlihat pada ${String(width)} × ${String(height)}`, async ({
      page,
    }) => {
      await openCopy(page, width, height);

      expect((await boxOf(notice(page))).height).toBeLessThanOrEqual(44);
      expect(await linesSeen(page)).toBeGreaterThanOrEqual(least);
      expect(await pageOverflow(page)).toBeLessThanOrEqual(0);
    });
  }

  test('rincian salinan terbuka di atas isi, dan ditutup membawa ke isian pertama', async ({
    page,
  }) => {
    await openCopy(page, 1366, 650);
    const head = lines(page).locator('thead th').first();
    const before = await boxOf(head);
    await expect(page.getByText(shared.copiedUnsaved)).toBeHidden();

    await notice(page).getByRole('button', { name: shared.copyDetails }).click();

    await expect(page.getByText(shared.copiedUnsaved)).toBeInViewport({ ratio: 1 });
    expect(await boxOf(head)).toEqual(before);

    await notice(page).getByRole('button', { name: shared.closeCopyNotice }).click();

    await expect(notice(page)).toHaveCount(0);
    await expect(page.getByRole('combobox', { name: invoiceText.customerLabel })).toBeFocused();
  });

  const unitLines = draftLines.map((each, index) => ({
    ...each,
    unit: index === 0 ? 'Orang/Bulan' : each.unit,
  }));
  // Below 1200px the names beside it have no room to give, and it is said whole on hover.
  for (const [width, height] of [
    [1200, 900],
    [1280, 600],
    [1366, 650],
    [1440, 900],
  ] as const) {
    test(`satuan Orang/Bulan utuh dan sejajar judulnya pada ${String(width)} × ${String(height)}`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height });
      await openAt(
        page,
        `/sales/invoices/${draft.id}/edit`,
        page.getByText(shared.save, { exact: true }),
        {
          [`/api/v1/sales-invoices/${draft.id}`]: { ...draft, lines: unitLines },
          '/api/v1/sales-invoices/form-options': {
            ...formOptions,
            items: unitLines.map(({ item, unit }) => ({ ...item, unit })),
          },
        },
      );
      const unit = lines(page).locator('tbody tr[data-line="0"] td[data-muted] output');
      await expect(unit).toHaveText('Orang/Bulan');
      expect(
        await unit.evaluate((each) => each.scrollWidth - each.clientWidth),
      ).toBeLessThanOrEqual(0);
      const inside = (part: Locator) =>
        part.evaluate(
          (each) =>
            each.getBoundingClientRect().left + parseFloat(getComputedStyle(each).paddingLeft),
        );
      expect(await inside(unit)).toBe(await inside(lines(page).locator('thead th[data-muted]')));
    });
  }

  test('Nota Kredit atas faktur ber-PPN mengatakan nota pembatalan dalam satu kalimat', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1366, height: 650 });
    await openAt(
      page,
      `/sales/credit-notes/new?sales_invoice_id=${invoiceForms.worstNote.sales_invoice.id}`,
      page.getByText(shared.save, { exact: true }),
      invoiceForms.instead,
    );
    await page.clock.runFor(1_000);

    await expect(page.getByText(messages.creditNotes.buyerNoteMayFollow)).toBeInViewport({
      ratio: 1,
    });
    await expect(
      page.getByRole('alert', { name: messages.creditNotes.buyerNoteIncomplete }),
    ).toHaveCount(0);
    expect(await linesSeen(page)).toBeGreaterThanOrEqual(6);
  });

  for (const visit of visits.filter(
    ({ route }) => /\/(new|edit)$/.test(route) && !/\/(settings|customers|vendors)\//.test(route),
  )) {
    test(`8px di atas label pertama: ${visit.route}${visit.state === undefined ? '' : ` (${visit.state})`}`, async ({
      page,
    }) => {
      for (const [width, height] of [
        [1366, 650],
        [1440, 900],
      ] as const) {
        await page.setViewportSize({ width, height });
        await openAt(page, visit.path, page.locator('form').first(), visit.instead);
        await page.evaluate(() => document.fonts.ready);
        await expect(page.locator(busy)).toHaveCount(0);

        const room = await page.evaluate(() => {
          const title = document.querySelector('h1')?.closest('[class*="head"]');
          const label = [...document.querySelectorAll('form label')].find(
            (each) => each.getBoundingClientRect().height > 0,
          );
          // The box of the label, and what stands last over it: the title's bar, or a message.
          const top = label?.parentElement?.getBoundingClientRect().top;
          return title === null || title === undefined || top === undefined
            ? null
            : top -
                Math.max(
                  title.getBoundingClientRect().bottom,
                  ...[...document.querySelectorAll('main .ant-alert')]
                    .map((each) => each.getBoundingClientRect().bottom)
                    .filter((bottom) => bottom <= top),
                );
        });
        expect(room, `${String(width)}px`).toBe(8);
      }
    });
  }
});

// A line's column is narrow and its choices say what tells them apart only at their end (#822).
test.describe('daftar pilihan di baris form', () => {
  const shared = messages.documentForm;
  const clerk: Schemas['Me'] = {
    ...me,
    permissions: [
      ...me.permissions,
      'ap_bill.create',
      'cash_receipt.create',
      'sales_invoice.create',
    ],
  };
  // Longer than any list is wide, so it turns to a second line.
  const endless =
    'Beban Pemeliharaan Kendaraan Operasional dan Alat Berat Gudang Cabang Balikpapan';
  const accounts = [
    account('1113', 'Bank BCA Tabungan Bisnis'),
    account('6110', 'Beban Gaji dan Tunjangan Tenaga Pengamanan'),
    account('6120', 'Beban Gaji dan Tunjangan Petugas Kebersihan'),
    account('6130', endless),
    account('7102', 'Pendapatan Bunga Jasa Giro'),
  ];
  const taxCodes = [
    {
      ...formOptions.tax_codes[0],
      code: 'PPN12-PPH23',
      name: 'PPN 12% DPP 11/12 dan PPh 23 2%',
    },
  ];
  const costCenters = [
    { ...costCenterRef, code: 'OPS-BPN', name: 'Operasional Cabang Balikpapan' },
  ];
  const items = [
    { code: 'JSA-PAM-01', name: 'Jasa Tenaga Pengamanan Shift 12 Jam' },
    { code: 'JSA-PAM-02', name: 'Jasa Tenaga Pengamanan Gudang dan Kantor Lama' },
    { code: 'JSA-PAM-03', name: endless },
  ].map((item, index) => ({
    ...formOptions.items[0],
    ...item,
    id: `0190f1d2-0000-7000-8000-0000000e100${String(index)}`,
    unit: 'Orang/Bulan',
  }));
  const instead = {
    '/api/v1/me': clerk,
    '/api/v1/sales-invoices/last-prices': invoices.widestLastPrices,
    '/api/v1/sales-invoices/form-options': {
      ...formOptions,
      items: [...formOptions.items, ...items],
      tax_codes: taxCodes,
      cost_centers: costCenters,
    },
    '/api/v1/ap-bills/form-options': {
      ...billForms.options,
      accounts,
      tax_codes: [{ ...taxCodes[0], pph23_rate: '0.02' }],
      cost_centers: costCenters,
    },
    '/api/v1/cash-receipts/form-options': {
      currency: idr,
      cash_accounts: [bankAccount],
      accounts,
      cost_centers: costCenters,
    },
  };

  const list = (page: Page) => page.locator('.ant-select-dropdown:visible');
  /** The texts of the open list cut short, by their own box. */
  const cut = (page: Page) =>
    list(page).evaluate((popup) =>
      [...popup.querySelectorAll('*')]
        .filter(
          (element) =>
            [...element.childNodes].some(
              (node) => node instanceof Text && node.data.trim() !== '',
            ) &&
            getComputedStyle(element).overflowX !== 'visible' &&
            element.scrollWidth > element.clientWidth,
        )
        .map((element) => element.textContent),
    );
  /** How far the open list stands inside the nearest edge of the window; negative when past one. */
  const margin = (page: Page) =>
    list(page).evaluate((popup) => {
      const box = popup.getBoundingClientRect();
      return Math.min(
        box.left,
        box.top,
        document.documentElement.clientWidth - box.right,
        document.documentElement.clientHeight - box.bottom,
      );
    });
  const open = async (page: Page, field: string) => {
    await page.keyboard.press('Escape');
    await expect(list(page)).toHaveCount(0);
    const combobox = page.getByRole('combobox', { name: shared.inLine(field, 1), exact: true });
    await combobox.click();
    await expect(list(page)).toHaveCount(1);
    await expect(list(page).locator('.ant-select-item-option')).not.toHaveCount(0);
  };

  const forms = [
    ['/purchasing/bills/new', ['Akun', 'Kode Pajak', 'Pusat Biaya']],
    ['/cash-bank/receipts/new', ['Akun', 'Pusat Biaya']],
    ['/sales/invoices/new', ['Barang/Jasa', 'Kode Pajak', 'Pusat Biaya']],
    // With a Pelanggan, whose last prices widen the list of Barang/Jasa.
    [`/sales/invoices/${draft.id}/edit`, ['Barang/Jasa']],
  ] as const;

  for (const [width, height] of [
    [1024, 640],
    [1366, 650],
  ] as const) {
    for (const [path, fields] of forms) {
      test(`pilihan utuh dan di dalam jendela: ${path} pada ${String(width)}px`, async ({
        page,
      }) => {
        await page.setViewportSize({ width, height });
        await openAt(page, path, page.getByText(shared.save, { exact: true }), instead);
        await page.clock.runFor(1_000);

        for (const field of fields) {
          await open(page, field);
          // It grows into place first.
          await expect.poll(() => margin(page), field).toBeGreaterThanOrEqual(8);
          expect(await cut(page), field).toEqual([]);
          if (field === 'Barang/Jasa') {
            // The longest of the names JSM sells by stays on one line.
            const usual = list(page).locator('.ant-select-item-option', {
              hasText: 'Shift 12 Jam',
            });
            expect((await usual.boundingBox())?.height).toBeLessThan(40);
          }
        }
      });
    }
  }

  test('Enter mengambil Akun yang katanya berawalan ketikan', async ({ page }) => {
    await page.setViewportSize({ width: 1366, height: 650 });
    await openAt(
      page,
      '/cash-bank/receipts/new',
      page.getByText(shared.save, { exact: true }),
      instead,
    );
    await page.clock.runFor(1_000);
    const field = page.getByRole('combobox', { name: shared.inLine('Akun', 1), exact: true });

    await field.focus();
    await field.pressSequentially('bunga');
    await field.press('Enter');

    await expect(field).toHaveAccessibleDescription(/^7102 — Pendapatan Bunga Jasa Giro/);
  });
});
