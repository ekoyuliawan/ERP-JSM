/// <reference lib="dom" />
// The forms while they are used, in a window as tall as the usual desktop one, where their bar also
// names the keys that save: what a folded isian opens, and what a refused save says. The room of a
// page at rest is held by pages-spacing.spec.ts, and `npm run sweep` tries every part of every page.
import { type Page, expect, test } from '@playwright/test';

import { messages } from '../src/lib/messages/index.ts';
import { answerHealth, busy, open, refuseSaves } from './browser.ts';
import { idr } from './fixtures.ts';
import { bankAccount } from './fixtures/records.ts';
import { type Finding, measureRoom } from './spacing/measure.ts';
import { pageOf } from './spacing/rows.ts';
import { installProbe } from './spacing/states.ts';
import { type Visit, visits } from './visits.ts';

const size = { width: 1440, height: 900 };
const text = messages.documentForm;

async function openForm(page: Page, { path, instead }: Visit) {
  await page.setViewportSize(size);
  await page.addInitScript(installProbe);
  await answerHealth(page);
  await open(page, path, instead);
  await refuseSaves(page);
  await expect(page.getByRole('group', { name: text.barLabel })).toBeVisible();
  await settled(page);
}

async function settled(page: Page) {
  await page.waitForLoadState('networkidle');
  await expect(page.locator(busy)).toHaveCount(0);
  await page.evaluate(() => document.fonts.ready);
}

const said = (found: readonly Finding[]) =>
  found.map(({ kind, element, gap }) => `${kind} · ${element} · ${String(gap)}px`);

/**
 * Each message of a wrong field against the texts over and under it, on its own background or not,
 * which `measureRoom` takes for covering them: 4px or more, and nearer to its own isian than to
 * the name of the one under it (#716).
 */
const crowdedMessages = (page: Page) =>
  page.locator('main').evaluate((main) => {
    const linesOf = (node: Node) => {
      const range = document.createRange();
      range.selectNodeContents(node);
      return [...range.getClientRects()].filter(({ width, height }) => width > 2 && height > 4);
    };
    const texts: { node: Node; words: string; rect: DOMRect; isName: boolean }[] = [];
    const walker = document.createTreeWalker(main, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const node = walker.currentNode;
      if (node.parentElement?.checkVisibility({ visibilityProperty: true }) === true) {
        for (const rect of linesOf(node)) {
          const isName = node.parentElement.closest('label') !== null;
          texts.push({ node, words: (node.textContent ?? '').trim(), rect, isName });
        }
      }
    }
    return [...main.querySelectorAll('.ant-form-item-explain-error')]
      .filter((message) => message.closest('td') === null)
      .flatMap((message) => {
        const lines = linesOf(message);
        const top = Math.min(...lines.map((line) => line.top));
        const bottom = Math.max(...lines.map((line) => line.bottom));
        const left = Math.min(...lines.map((line) => line.left));
        const right = Math.max(...lines.map((line) => line.right));
        const isian = message
          .closest('.ant-form-item')
          ?.querySelector('.ant-form-item-control-input')
          ?.getBoundingClientRect();
        const own = top - (isian?.bottom ?? top);
        return texts
          .filter(
            ({ node, words, rect }) =>
              words !== '' &&
              !message.contains(node) &&
              Math.min(rect.right, right) - Math.max(rect.left, left) > 2,
          )
          .flatMap(({ words, rect, isName }) => {
            const under = rect.top + rect.bottom > top + bottom;
            const gap = under ? rect.top - bottom : top - rect.bottom;
            // The name of the next isian, which the message may not read as part of.
            return gap < 4 || (under && isName && gap <= own)
              ? [
                  `«${message.textContent}» ${under ? 'di atas' : 'di bawah'} «${words.slice(0, 30)}»: ${gap.toFixed(1)}px, ke isiannya ${own.toFixed(1)}px`,
                ]
              : [];
          });
      });
  });

const isMaster = ({ route }: Visit) => /\/(customers|vendors)\//.test(route);

const forms = visits.filter(
  ({ route }) => route.endsWith('/new') && !/roles|handovers|customers|vendors/.test(route),
);

/** The two master pages, and the one draft whose Keterangan the server still asks for (#716). */
const alsoRefused = [
  '/sales/customers/new',
  '/purchasing/vendors/new',
  '/purchasing/deposits/$vendorDepositId/edit',
].map((route) => {
  const visit = visits.find((each) => each.route === route);
  if (visit === undefined) {
    throw new Error(`tidak ada kunjungan ${route}`);
  }
  return visit;
});

/** The usual desktop window, and the short ones of a laptop (#716). */
const windows = [
  { ...size, room: true },
  { width: 1366, height: 650, room: true },
  { width: 1280, height: 650, room: false },
  { width: 1440, height: 650, room: false },
];

for (const visit of [...forms, ...alsoRefused]) {
  test(`${pageOf(visit)} berjarak cukup sesudah simpan ditolak`, async ({ page }) => {
    const master = isMaster(visit);
    const submit = master ? messages.vendors.submit : text.saveAndSubmit;
    const wrong: string[] = [];
    await page.addInitScript(installProbe);
    await answerHealth(page);
    await open(page, visit.path, visit.instead);
    await refuseSaves(page);
    for (const { width, height, room } of windows) {
      await page.setViewportSize({ width, height });
      await page.reload();
      await expect(page.getByRole('button', { name: submit, exact: true })).toBeVisible();
      await settled(page);

      await page.getByRole('button', { name: submit, exact: true }).click();
      await expect(page.locator('.ant-form-item-explain-error').first()).toBeVisible();
      // A message still coming in is not yet where it stays.
      await expect(
        page.locator(
          '[class*="show-help"][class*="-appear"], [class*="show-help"][class*="-enter"]',
        ),
      ).toHaveCount(0);

      const at = `${String(width)}x${String(height)}`;
      const found = room ? said(await page.evaluate(measureRoom)) : [];
      wrong.push(...[...found, ...(await crowdedMessages(page))].map((each) => `${at}: ${each}`));
    }
    expect(wrong).toEqual([]);
  });
}

for (const visit of forms) {
  test(`isian terlipat di ${pageOf(visit)} terbuka lepas dari tombol dan isian di sebelahnya`, async ({
    page,
  }) => {
    await openForm(page, visit);
    const main = page.getByRole('main');
    // The buttons of FoldedFields: what they open takes the stop of Tab in their place.
    const names = await main.locator('button[aria-expanded][tabindex="-1"]').allInnerTexts();
    test.skip(names.length === 0, 'form ini tidak punya isian terlipat');

    for (const name of names) {
      const button = main.getByRole('button', { name, exact: true });
      const target = await page.evaluate((one) => {
        window.probe.rest();
        return window.probe.targets().find((each) => each.name.includes(`«${one}`));
      }, name);
      await button.click();
      await expect(button).toHaveAttribute('aria-expanded', 'true');

      const { found, count } = await page.evaluate(
        (one) => window.probe.opened(one, one),
        target?.id ?? '',
      );
      expect(count, `${name} membuka panel`).toBe(1);
      expect(found.map(({ kind, detail }) => `${name}: ${kind}, ${detail}`)).toEqual([]);
      expect(said(await page.evaluate(measureRoom)), `jarak di ${name}`).toEqual([]);
      await button.click();
    }
  });
}

// The one message of a head that takes two lines, over the title of the part below it (#707).
for (const width of [1440, 1366]) {
  test(`pesan rekening tujuan yang sama berdiri lepas dari judul di bawahnya pada ${String(width)}px`, async ({
    page,
  }) => {
    const { sameAccount, feeTitle } = messages.cashTransfers;
    // Its data holds one Rekening on both sides.
    const route = '/cash-bank/transfers/$cashTransferId/edit';
    const visit = visits.find((each) => each.route === route);
    if (visit === undefined) {
      throw new Error(`tidak ada kunjungan ${route}`);
    }
    await openForm(page, visit);
    // Short, where the room under an isian is smallest.
    await page.setViewportSize({ width, height: 650 });
    await page.getByRole('button', { name: text.saveAndSubmit, exact: true }).click();
    const message = page.getByText(sameAccount, { exact: true });
    await expect(message).toBeVisible();
    await expect(
      page.locator('[class*="show-help"][class*="-appear"], [class*="show-help"][class*="-enter"]'),
    ).toHaveCount(0);

    const above = await message.boundingBox();
    const title = await page.getByRole('heading', { level: 2, name: feeTitle }).boundingBox();
    expect((title?.y ?? 0) - ((above?.y ?? 0) + (above?.height ?? 0))).toBeGreaterThanOrEqual(4);
  });
}

/** The visit of a new document's form, answered with `instead` over what it has. */
const newForm = (route: string, instead: Record<string, unknown> = {}): Visit => {
  const visit = visits.find((each) => each.route === route);
  if (visit === undefined) {
    throw new Error(`tidak ada kunjungan ${route}`);
  }
  return { ...visit, instead: { ...visit.instead, ...instead } };
};

/** What the widths of #709 are measured in: the usual windows of a laptop. */
const laptops = [1280, 1366, 1440];

// The frame of a focused cell was one line tall while the text typed in it opened to three (#709).
test('isian Deskripsi yang terbuka dibingkai satu kali mengelilingi seluruh kotaknya', async ({
  page,
}) => {
  await openForm(page, newForm('/sales/invoices/new'));
  const description = page.getByRole('textbox', {
    name: text.inLine(messages.salesInvoices.descriptionLabel, 1),
  });
  const frames = () =>
    description.evaluate((textarea) => {
      const cell = textarea.closest('td') ?? textarea;
      const own = getComputedStyle(textarea);
      return {
        cell: getComputedStyle(cell, '::before').content,
        outline: own.outlineStyle === 'none' ? 0 : parseFloat(own.outlineWidth),
        height: textarea.getBoundingClientRect().height,
      };
    });
  await description.fill('Jasa Pengemudi Operasional direksi dan staf kantor pusat '.repeat(2));
  await description.focus();

  const typed = await frames();
  expect(typed.height).toBeGreaterThan(36);
  expect(typed.cell).toBe('none');
  expect(typed.outline).toBeGreaterThanOrEqual(2);

  // One longer than the server takes is wrong, and framed once all the same.
  await description.fill('Jasa Pengemudi Operasional '.repeat(80));
  await page.getByRole('button', { name: text.save, exact: true }).click();
  await description.focus();
  await expect(description).toHaveAttribute('aria-invalid', 'true');
  const wrong = await frames();
  expect(wrong.cell).toBe('none');
  expect(wrong.outline).toBeGreaterThanOrEqual(2);

  // The frame of a wrong cell whose isian stays in it is red, with the focus and without.
  const quantity = page.getByRole('textbox', {
    name: text.inLine(messages.salesInvoices.quantityLabel, 1),
  });
  await quantity.fill('abc');
  await page.getByRole('button', { name: text.save, exact: true }).click();
  await expect(quantity).toHaveAttribute('aria-invalid', 'true');
  const edge = () =>
    quantity.evaluate(
      (input) => getComputedStyle(input.closest('td') ?? input, '::before').borderTopColor,
    );
  expect(await edge()).toBe('rgb(179, 38, 30)');
  await quantity.focus();
  expect(await edge()).toBe('rgb(179, 38, 30)');
});

for (const [route, button] of [
  ['/purchasing/bills/new', messages.apBills.termTitle],
  ['/sales/invoices/new', messages.salesInvoices.termTitle],
] as const) {
  test(`pesan di kepala ${route} berjarak 4px dari Termin, dan barisnya tidak berkurang`, async ({
    page,
  }) => {
    await openForm(page, newForm(route));
    for (const width of laptops) {
      await page.setViewportSize({ width, height: 650 });
      await page.reload();
      await expect(page.getByRole('group', { name: text.barLabel })).toBeVisible();
      await page.waitForLoadState('networkidle');
      await page.getByRole('button', { name: text.saveAndSubmit, exact: true }).click();
      const message = page.locator('.ant-form-item-explain-error').first();
      await expect(message).toBeVisible();
      await expect(
        page.locator(
          '[class*="show-help"][class*="-appear"], [class*="show-help"][class*="-enter"]',
        ),
      ).toHaveCount(0);

      const gap = await message.evaluate((said, title) => {
        const next = [...document.querySelectorAll('h2')].find((h) => h.textContent === title);
        return (next?.getBoundingClientRect().top ?? 0) - said.getBoundingClientRect().bottom;
      }, button);
      expect(gap, `jarak pada ${String(width)}px`).toBeGreaterThanOrEqual(4);
      // The Termin stays 4px clear of the column names below it too.
      const under = await page
        .locator('main thead th')
        .first()
        .evaluate((head, title) => {
          const above = [...document.querySelectorAll('h2')].find((h) => h.textContent === title);
          return head.getBoundingClientRect().top - (above?.getBoundingClientRect().bottom ?? 0);
        }, button);
      expect(under, `jarak bawah pada ${String(width)}px`).toBeGreaterThanOrEqual(4);
      // The column names stand where they stood before the room was made, so as many lines show.
      const names = await page.locator('main thead th').first().boundingBox();
      expect(names?.y, `kepala tabel pada ${String(width)}px`).toBeLessThanOrEqual(196);
    }
  });
}

test('pesan tanggal yang tidak terbaca satu baris dan tidak menutup label di bawahnya', async ({
  page,
}) => {
  await openForm(page, newForm('/purchasing/payments/new'));
  for (const width of laptops) {
    await page.setViewportSize({ width, height: 650 });
    const date = page.getByLabel(messages.vendorPayments.dateLabel);
    await date.fill('32/13');
    await date.press('Tab');
    const message = page.getByText(messages.date.unreadable, { exact: true });
    await expect(message).toBeVisible();
    await expect(
      page.locator('[class*="show-help"][class*="-appear"], [class*="show-help"][class*="-enter"]'),
    ).toHaveCount(0);

    const covered = await message.evaluate((said) => {
      const box = said.getBoundingClientRect();
      const labels = [...document.querySelectorAll('main label')].filter((label) => {
        const other = label.getBoundingClientRect();
        return (
          other.left < box.right &&
          other.right > box.left &&
          other.top < box.bottom &&
          other.bottom > box.top
        );
      });
      return { height: box.height, labels: labels.map((label) => label.textContent) };
    });
    expect(covered.height, `tinggi pada ${String(width)}px`).toBeLessThanOrEqual(20);
    expect(covered.labels, `label pada ${String(width)}px`).toEqual([]);
  }
  // Away from its field, the list of mistakes still says what is wrong.
  await page.getByRole('button', { name: text.save, exact: true }).click();
  await page.getByRole('button', { name: text.allErrors }).click();
  await expect(
    page
      .getByText(
        text.errorInField(messages.vendorPayments.dateLabel, messages.date.unreadableApart),
      )
      .first(),
  ).toBeVisible();
});

for (const route of [
  '/cash-bank/receipts/new',
  '/cash-bank/disbursements/new',
  '/purchasing/opening-payables/new',
]) {
  test(`pesan di kepala ${route} tidak mengurangi baris yang tampak`, async ({ page }) => {
    await openForm(page, newForm(route));
    await page.setViewportSize({ width: 1366, height: 650 });
    await page.reload();
    await expect(page.getByRole('group', { name: text.barLabel })).toBeVisible();
    await settled(page);
    const names = page.locator('main thead th').first();
    const before = (await names.boundingBox())?.y;
    // Where the column names stood before the head made its room, so as many lines show.
    expect(before).toBeLessThanOrEqual(197);

    await page.getByRole('button', { name: text.saveAndSubmit, exact: true }).click();
    await expect(page.locator('.ant-form-item-explain-error').first()).toBeVisible();
    expect((await names.boundingBox())?.y).toBe(before);
  });
}

test('kalimat di kepala Saldo Awal Piutang satu ukuran huruf di jendela pendek', async ({
  page,
}) => {
  await openForm(page, newForm('/sales/opening-receivables/new'));
  await page.setViewportSize({ width: 1366, height: 650 });
  const sizes = await page.locator('[data-header-note]').evaluateAll((notes) =>
    notes.flatMap((note) => {
      const walker = document.createTreeWalker(note, NodeFilter.SHOW_TEXT);
      const found: string[] = [];
      while (walker.nextNode()) {
        const holder = walker.currentNode.parentElement ?? note;
        found.push(getComputedStyle(holder).fontSize);
      }
      return found;
    }),
  );
  expect(sizes.length).toBeGreaterThan(1);
  expect(new Set(sizes).size).toBe(1);
});

/** The forms of a new document with a date above their lines. */
const datedForms = [
  '/sales/invoices/new',
  '/sales/deposits/new',
  '/sales/opening-receivables/new',
  '/sales/customer-payments/new',
  '/sales/customer-refunds/new',
  '/sales/credit-notes/new',
  '/purchasing/bills/new',
  '/purchasing/deposits/new',
  '/purchasing/opening-payables/new',
  '/purchasing/payments/new',
  '/cash-bank/receipts/new',
  '/cash-bank/disbursements/new',
  '/cash-bank/transfers/new',
  '/finance/manual-journals/new',
];

// A message naming a long label took two lines under an isian as narrow as a date, and covered the
// sentence or the isian below it (#724).
for (const route of datedForms) {
  test(`pesan tanggal kosong di ${route} satu baris dan lepas dari sekitarnya`, async ({
    page,
  }) => {
    await openForm(page, newForm(route));
    const dates = page.locator('main [data-header-fields] .ant-picker input');
    const wrong: string[] = [];
    // 1200px and 1024px hold a narrower isian (theme.ts).
    for (const [width, height] of [
      [1440, 900],
      [1366, 650],
      [1280, 650],
      [1200, 900],
      [1024, 650],
    ] as const) {
      await page.setViewportSize({ width, height });
      await page.reload();
      await expect(page.getByRole('group', { name: text.barLabel })).toBeVisible();
      await settled(page);
      await expect(dates.first()).toBeVisible();
      for (const input of await dates.all()) {
        await input.fill('');
        await input.press('Tab');
      }
      await page.getByRole('button', { name: text.saveAndSubmit, exact: true }).click();
      await expect(page.getByText(messages.date.required, { exact: true }).first()).toBeVisible();
      await expect(
        page.locator(
          '[class*="show-help"][class*="-appear"], [class*="show-help"][class*="-enter"]',
        ),
      ).toHaveCount(0);

      const at = `${String(width)}x${String(height)}`;
      const tall = await page
        .locator('main [data-header-fields] .ant-picker')
        .evaluateAll((pickers) =>
          pickers.flatMap((picker) => {
            const message = picker
              .closest('.ant-form-item')
              ?.querySelector('.ant-form-item-explain-error');
            const height = message?.getBoundingClientRect().height ?? 0;
            return height > 20 ? [`«${message?.textContent ?? ''}» ${String(height)}px`] : [];
          }),
        );
      const crowded = width >= 1280 ? await crowdedMessages(page) : [];
      wrong.push(...[...tall, ...crowded].map((each) => `${at}: ${each}`));
    }
    expect(wrong).toEqual([]);
  });
}

// Tanda Terima Faktur is a form of its own, without the bar of a document.
test('pesan tanggal kosong di Tanda Terima Faktur baru satu baris', async ({ page }) => {
  await page.addInitScript(installProbe);
  await answerHealth(page);
  const visit = newForm('/sales/invoice-handovers/new');
  await open(page, visit.path, visit.instead);
  await refuseSaves(page);
  for (const { width, height } of windows) {
    await page.setViewportSize({ width, height });
    await page.reload();
    const date = page.getByLabel(messages.invoiceHandovers.handoverDateLabel, { exact: true });
    await expect(date).toBeVisible();
    await settled(page);
    await date.fill('');
    await date.press('Tab');
    await page.getByRole('button', { name: messages.invoiceHandovers.save, exact: true }).click();
    const message = page.getByText(messages.date.required, { exact: true });
    await expect(message).toBeVisible();
    await expect(
      page.locator('[class*="show-help"][class*="-appear"], [class*="show-help"][class*="-enter"]'),
    ).toHaveCount(0);
    expect((await message.boundingBox())?.height).toBeLessThanOrEqual(20);
    expect(await crowdedMessages(page), `pada ${String(width)}x${String(height)}`).toEqual([]);
  }
});

test('daftar salah masih menyebut isian tanggal yang di bawah isiannya disingkat', async ({
  page,
}) => {
  await openForm(page, newForm('/sales/customer-refunds/new'));
  const date = page.getByLabel(messages.customerRefunds.dateLabel);
  await date.fill('');
  await date.press('Tab');
  await page.getByRole('button', { name: text.save, exact: true }).click();
  await expect(page.getByText(messages.date.required, { exact: true })).toBeVisible();
  await page.getByRole('button', { name: text.allErrors }).click();
  await expect(
    page.getByText(text.errorInHeader(messages.customerRefunds.dateRequired)).first(),
  ).toBeVisible();
});

// A name of 30 letters, under a code as long as the company's own.
const longAccountName = {
  ...bankAccount,
  code: 'MANDIRIGIRO1',
  name: 'Bank Mandiri Giro Operasional',
};

for (const [route, api, labels] of [
  [
    '/cash-bank/disbursements/new',
    'cash-disbursements',
    [messages.cashDisbursements.cashAccountLabel],
  ],
  ['/cash-bank/receipts/new', 'cash-receipts', [messages.cashReceipts.cashAccountLabel]],
  [
    '/cash-bank/transfers/new',
    'cash-transfers',
    [messages.cashTransfers.sourceLabel, messages.cashTransfers.destinationLabel],
  ],
  [
    '/sales/customer-payments/new',
    'customer-payments',
    [messages.customerPayments.cashAccountLabel],
  ],
  ['/purchasing/payments/new', 'vendor-payments', [messages.vendorPayments.cashAccountLabel]],
  ['/sales/customer-refunds/new', 'customer-refunds', [messages.customerRefunds.cashAccountLabel]],
] as const) {
  test(`pilihan Rekening di ${route} memuat nama 30 huruf utuh`, async ({ page }) => {
    await openForm(
      page,
      newForm(route, {
        [`/api/v1/${api}/form-options`]: {
          currency: idr,
          customers: [],
          vendors: [],
          cash_accounts: [longAccountName],
          accounts: [],
          fee_accounts: [],
          cost_centers: [],
        },
      }),
    );
    for (const width of laptops) {
      await page.setViewportSize({ width, height: 650 });
      for (const label of labels) {
        const list = page.getByRole('combobox', { name: label });
        await list.click();
        // Its own panel: that of the list before may still be on screen.
        const panel = await list.getAttribute('aria-controls');
        const option = page
          .locator('.ant-select-dropdown', { has: page.locator(`[id="${String(panel)}"]`) })
          .locator('.ant-select-item-option-content', { hasText: longAccountName.name });
        await expect(option).toBeVisible();
        await expect
          .poll(() => option.evaluate((each) => each.scrollWidth - each.clientWidth))
          .toBeLessThanOrEqual(0);
        await list.press('Escape');
        await expect(option).toBeHidden();
      }
    }
  });
}

// The probe itself, on pages drawn for it: each fault the user found on 31 December 2026, and the
// same part without it.
test.describe('alat keadaan', () => {
  const draw = async (page: Page, body: string) => {
    await page.setViewportSize(size);
    await page.setContent(`<style>body { margin: 0; font: 14px/20px sans-serif }</style>${body}`);
    await page.evaluate(installProbe);
  };
  const pointedAt = async (page: Page) => {
    const id = await page.evaluate(() => {
      const target = window.probe.targets().at(0);
      window.probe.rest();
      window.probe.watch(target?.id ?? '');
      return target?.id ?? '';
    });
    await page.locator(`[data-probe="${id}"]`).hover();
    await page.waitForTimeout(400);
    const found = await page.evaluate(() => window.probe.watched('Ubah'));
    return found.map(({ kind }) => kind);
  };
  const row = (hover: string) =>
    `<style>button { border: 0; padding: 0; background: none; transition: border-color 160ms } button:hover { ${hover} }</style>
     <table><tbody><tr><td>Aktif</td><td><button style="border-color: rgb(91, 52, 201)">Ubah</button></td><td>x</td></tr></tbody></table>`;

  test('tombol yang melebar dan garisnya berkilat saat disorot dilaporkan', async ({ page }) => {
    await draw(page, row('border: 1px solid transparent !important'));
    expect(await pointedAt(page)).toEqual(['goyang', 'kilat']);
  });

  test('tombol yang hanya berganti warna tulisan saat disorot tidak dilaporkan', async ({
    page,
  }) => {
    await draw(page, row('color: rgb(91, 52, 201)'));
    expect(await pointedAt(page)).toEqual([]);
  });

  const folded = (place: string) =>
    `<main style="position: relative; padding: 40px 40px 300px 400px">
       <label style="position: absolute; left: 120px; top: 44px">Referensi</label>
       <button aria-haspopup="true" onclick="panel.hidden = false">Catatan</button>
       <div id="panel" hidden style="position: absolute; ${place}; width: 300px; height: 40px; background: #fff; box-shadow: 0 2px 8px #0004"></div>
     </main>`;
  const openedBy = async (page: Page) => {
    const target = await page.evaluate(() => {
      window.probe.rest();
      return window.probe.targets().at(0)?.id ?? '';
    });
    await page.getByRole('button').click();
    const { found } = await page.evaluate((id) => window.probe.opened(id, 'Catatan'), target);
    return found.map(({ kind }) => kind);
  };

  test('panel yang menempel di samping tombolnya dan menutupi isian dilaporkan', async ({
    page,
  }) => {
    await draw(page, folded('left: 100px; top: 36px'));
    expect(await openedBy(page)).toEqual(['panel menempel', 'panel menutupi barisnya']);
  });

  test('panel di bawah tombolnya dengan jarak tidak dilaporkan', async ({ page }) => {
    await draw(page, folded('left: 400px; top: 72px'));
    expect(await openedBy(page)).toEqual([]);
  });

  const message = (gap: number) =>
    `<div style="margin: 40px"><div>1 isian perlu diperbaiki</div>
     <kbd style="display: inline-block; margin-top: ${String(gap)}px; border: 1px solid #000; padding: 5px 8px">Ctrl S</kbd></div>`;

  test('tulisan yang menempel ke kotak di bawahnya dilaporkan', async ({ page }) => {
    await draw(page, message(0));
    expect((await page.evaluate(measureRoom)).map(({ kind }) => kind)).toEqual(['tegak']);
    await draw(page, message(4));
    expect(await page.evaluate(measureRoom)).toEqual([]);
  });
});

// The server's words for a field name none: "wajib diisi". The list of mistakes says which (#729).
const headFields = [
  'amount',
  'bill_date',
  'buyer_note_date',
  'buyer_note_number',
  'cash_account_id',
  'cash_received',
  'customer_id',
  'customer_reference',
  'date',
  'description',
  'destination_cash_account_id',
  'document_date',
  'due_date',
  'fee_account_id',
  'fee_amount',
  'fee_bearer',
  'fee_cost_center_id',
  'invoice_date',
  'journal_date',
  'payee',
  'payer',
  'posting_date',
  'ppn_amount',
  'pph23_amount',
  'reference',
  'sales_invoice_id',
  'service_period_from',
  'service_period_to',
  'source_cash_account_id',
  'vendor_bill_number',
  'vendor_id',
  'withholds_pph23',
];

// Not the transfer, whose draft of the fixtures the form itself refuses, so no save reaches a server.
const drafts = visits.filter(
  ({ route }) => route.endsWith('/edit') && !/customers|vendors\/|roles|transfers/.test(route),
);

for (const visit of drafts) {
  test(`daftar salah di ${pageOf(visit)} menyebut isian yang ditolak server`, async ({ page }) => {
    await openForm(page, visit);
    // The box stands only where a Pelanggan collects the PPN, and the taxes of a Uang Muka Vendor
    // only once it is filled in: the server refuses neither where there is none.
    const shown = headFields.filter(
      (field) => !pageOf(visit).includes('Belum lengkap') || !/^(ppn|pph23)_amount$/.test(field),
    );
    if (pageOf(visit).includes('PPN dipungut')) {
      shown.push('ppn_collected_by_customer');
    }
    await refuseSaves(
      page,
      shown.map((field) => ({ field, message: 'wajib diisi' })),
    );
    await page.getByRole('button', { name: text.save, exact: true }).click();
    // One of the head said after its name.
    await expect(page.getByText(/^[^:]+: wajib diisi$/).first()).toBeVisible();
    // A Saldo Awal has one isian in its head; every other form has a list of them to open.
    if (!visit.route.includes('opening')) {
      await page.getByRole('button', { name: text.allErrors }).click();
      await expect(page.getByRole('menuitem').nth(1)).toBeVisible();
    }
    await expect(page.getByText(text.errorInHeader('wajib diisi'), { exact: true })).toHaveCount(0);
  });
}
