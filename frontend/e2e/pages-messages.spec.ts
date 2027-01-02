/// <reference lib="dom" />
// No message of a wrong field lies over a text or an isian, however long it is (#727): the server
// writes some of them, so no list of the short ones holds this. In the head of a document a message
// of one line moves nothing.
// The message of a line's cell is a box that opens over the lines while the cell has the focus or
// the pointer (LineGrid), and is not measured here.
import { type Page, expect, test } from '@playwright/test';

import { messages } from '../src/lib/messages/index.ts';
import { answerHealth, busy, open, refuseSaves } from './browser.ts';
import * as masterData from './fixtures/masters.ts';
import * as ownPages from './fixtures/ownPages.ts';
import { type Visit, visits } from './visits.ts';

const text = messages.documentForm;

/** Longer than any the application writes, for a field as narrow as a date, with a number as the
    server may quote it, which has no place to wrap. */
const long =
  'Jatuh tempo tidak boleh lebih awal dari tanggal tagihan, juga tidak boleh lebih awal dari tanggal pembukuan dokumen INV/PT-SUMBERMAKMURSEJAHTERA/2026/0000001';

/** A tall window, and the short ones where the room under an isian is smallest. */
const windows = [
  { width: 1440, height: 900 },
  { width: 1366, height: 650 },
  { width: 1024, height: 650 },
];

const visitOf = (route: string): Visit => {
  const visit = visits.find((each) => each.route === route);
  if (visit === undefined) {
    throw new Error(`tidak ada kunjungan ${route}`);
  }
  return visit;
};

const forms = [
  ...visits.filter(({ route }) => route.endsWith('/new') && !route.includes('roles')),
  // The one form with a part under a title of its own, and the draft the server refuses.
  visitOf('/cash-bank/transfers/$cashTransferId/edit'),
  visitOf('/purchasing/deposits/$vendorDepositId/edit'),
];

const submitOf = ({ route }: Visit) => {
  if (/customers|vendors\//.test(route)) {
    return messages.vendors.submit;
  }
  return route.includes('handovers') ? messages.invoiceHandovers.save : text.saveAndSubmit;
};

async function openForm(page: Page, visit: Visit) {
  await answerHealth(page);
  await open(page, visit.path, visit.instead);
  await refuseSaves(page);
}

async function reload(page: Page, visit: Visit) {
  await page.reload();
  await expect(page.getByRole('button', { name: submitOf(visit), exact: true })).toBeVisible();
  await page.waitForLoadState('networkidle');
  await expect(page.locator(busy)).toHaveCount(0);
  await page.evaluate(() => document.fonts.ready);
}

const inPlace = (page: Page) =>
  expect(
    page.locator('[class*="show-help"][class*="-appear"], [class*="show-help"][class*="-enter"]'),
  ).toHaveCount(0);

/** Where the names of the isian and the column names stand, from the top of the first. */
const places = (page: Page) =>
  page.locator('main').evaluate((main) => {
    const marks = [
      ...main.querySelectorAll('.ant-form-item-label label, thead th:first-child'),
    ].filter((mark) => mark.closest('td') === null);
    const top = marks[0]?.getBoundingClientRect().top ?? 0;
    return marks
      .filter((mark) => {
        // Not what is folded away: its panel takes no room, and is not seen.
        for (let at: Element | null = mark; at !== null; at = at.parentElement) {
          if (getComputedStyle(at).clipPath.startsWith('inset(50%')) {
            return false;
          }
        }
        return mark.checkVisibility({ visibilityProperty: true });
      })
      .map((mark) => {
        const { x, y } = mark.getBoundingClientRect();
        return `${mark.textContent}: ${String(Math.round(x))},${String(Math.round(y - top))}`;
      });
  });

/** Across the page: a message, however long its words, makes no isian wider. */
const across = async (page: Page) => (await places(page)).map((place) => place.split(',')[0]);

/** The messages that the open panel of folded fields lies over. */
const underPanel = (page: Page) =>
  page.locator('[data-opens]').evaluate((panel) => {
    const over = panel.getBoundingClientRect();
    return [...document.querySelectorAll('main .ant-form-item-explain-error, [data-field-error]')]
      .filter((message) => {
        if (panel.contains(message) || message.closest('td') !== null) {
          return false;
        }
        const range = document.createRange();
        range.selectNodeContents(message);
        return [...range.getClientRects()].some(
          (line) =>
            Math.min(line.right, over.right) - Math.max(line.left, over.left) > 2 &&
            Math.min(line.bottom, over.bottom) - Math.max(line.top, over.top) > 1,
        );
      })
      .map((message) => message.textContent.slice(0, 30));
  });

/** Opens each panel of folded fields of the head in turn, as a press of its button does. */
async function coveredByPanels(page: Page) {
  const found: string[] = [];
  for (const button of await page
    .locator('main [data-header-fields] button[aria-expanded]')
    .all()) {
    await button.click();
    await expect(page.locator('[data-opens]')).toHaveCount(1);
    found.push(...(await underPanel(page)).map((each) => `panel menutupi «${each}»`));
    await button.click();
    await expect(page.locator('[data-opens]')).toHaveCount(0);
  }
  return found;
}

/** What a message lies over, or stands hard on, of what is not its own isian. */
const covered = (page: Page) =>
  page.locator('main').evaluate((main, bar) => {
    // Not what is folded away or kept for screen readers.
    const seen = (element: Element) => {
      if (!element.checkVisibility({ visibilityProperty: true, opacityProperty: true })) {
        return false;
      }
      for (let at: Element | null = element; at !== null; at = at.parentElement) {
        const { clipPath, overflow } = getComputedStyle(at);
        const box = at.getBoundingClientRect();
        if (
          clipPath.startsWith('inset(50%') ||
          (overflow === 'hidden' && (box.width <= 1.5 || box.height <= 1.5))
        ) {
          return false;
        }
      }
      return true;
    };
    const rectsOf = (node: Node) => {
      const range = document.createRange();
      range.selectNodeContents(node);
      return [...range.getClientRects()].filter(({ width, height }) => width > 2 && height > 4);
    };
    const targets: { of: Element; name: string; rect: DOMRect }[] = [];
    const walker = document.createTreeWalker(main, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const node = walker.currentNode;
      const holder = node.parentElement;
      const words = (node.textContent ?? '').trim();
      if (words !== '' && holder !== null && seen(holder)) {
        targets.push(
          ...rectsOf(node).map((rect) => ({ of: holder, name: words.slice(0, 30), rect })),
        );
      }
    }
    for (const control of main.querySelectorAll(
      '.ant-input, .ant-input-affix-wrapper, .ant-picker, .ant-select, .ant-btn, .ant-checkbox, thead',
    )) {
      if (seen(control)) {
        const label = control.getAttribute('aria-label') ?? control.tagName.toLowerCase();
        targets.push({ of: control, name: label, rect: control.getBoundingClientRect() });
      }
    }
    return [...main.querySelectorAll('.ant-form-item-explain-error, [data-field-error]')]
      .filter((message) => message.closest('td') === null && seen(message))
      .flatMap((message) => {
        const lines = rectsOf(message);
        const top = Math.min(...lines.map((line) => line.top));
        const bottom = Math.max(...lines.map((line) => line.bottom));
        const left = Math.min(...lines.map((line) => line.left));
        const right = Math.max(...lines.map((line) => line.right));
        const item = message.closest('.ant-form-item');
        const found = targets.filter(
          ({ of, rect }) =>
            item?.contains(of) !== true &&
            // The bar stays at the foot of the window, over what is scrolled under it.
            of.closest(`[aria-label="${bar}"]`) === null &&
            Math.min(rect.right, right) - Math.max(rect.left, left) > 2 &&
            rect.bottom > top + 1 &&
            rect.top < bottom + 3.5,
        );
        return [...new Set(found.map(({ name }) => name))].map(
          (name) => `«${message.textContent.slice(0, 30)}» menutupi «${name}»`,
        );
      });
  }, text.barLabel);

for (const visit of forms) {
  test(`pesan sepanjang apa pun di ${visit.route} tidak menutupi apa pun`, async ({ page }) => {
    await openForm(page, visit);
    const found: string[] = [];
    for (const size of windows) {
      await page.setViewportSize(size);
      await reload(page, visit);
      const at = `${String(size.width)}x${String(size.height)}`;
      const before = await places(page);
      expect(before.length).toBeGreaterThan(0);

      // A date left empty is marked too, as every other isian a save asks for.
      for (const date of await page.locator('main [data-header-fields] .ant-picker input').all()) {
        await date.fill('');
        await date.press('Tab');
      }
      await page.getByRole('button', { name: submitOf(visit), exact: true }).click();
      const said = page.locator('main .ant-form-item-explain-error:not(td *)');
      await expect(said.first()).toBeVisible();
      await inPlace(page);
      found.push(...(await covered(page)).map((each) => `${at}: ${each}`));
      found.push(...(await coveredByPanels(page)).map((each) => `${at}: ${each}`));

      const oneLine = await said.evaluateAll((all) =>
        all.every((message) => {
          const range = document.createRange();
          range.selectNodeContents(message);
          return range.getBoundingClientRect().height <= 24;
        }),
      );
      // A master page keeps less room under its isian, and steps down for its messages.
      const isDocument = (await page.locator('main [data-header-fields]').count()) > 0;
      if (isDocument && oneLine) {
        expect(await places(page), `tidak ada yang bergeser pada ${at}`).toEqual(before);
      }

      const columns = await across(page);
      await said.evaluateAll((all, words) => {
        for (const message of all) {
          const span = message.querySelector('span') ?? message;
          span.textContent = words;
        }
      }, long);
      found.push(...(await covered(page)).map((each) => `${at}, pesan panjang: ${each}`));
      found.push(...(await coveredByPanels(page)).map((each) => `${at}, pesan panjang: ${each}`));
      expect(await across(page), `tidak ada isian yang melebar pada ${at}`).toEqual(columns);
    }
    expect(found).toEqual([]);
  });
}

/** The messages of the open panel of folded fields that do not end inside it, 4px clear. */
const outOfPanel = (page: Page) =>
  page.locator('[data-opens]').evaluate((panel) => {
    const { bottom, left, right } = panel.getBoundingClientRect();
    return [...panel.querySelectorAll('.ant-form-item-explain-error')]
      .filter((message) => {
        const box = message.getBoundingClientRect();
        return box.bottom > bottom - 3.5 || box.left < left || box.right > right;
      })
      .map((message) => message.textContent);
  });

// The panel floats over the form, so what is wrong in it must not reach past it onto the lines.
for (const size of windows) {
  const at = `${String(size.width)}x${String(size.height)}`;

  test(`pesan di panel Lainnya tetap di dalam panel pada ${at}`, async ({ page }) => {
    const visit = visitOf('/purchasing/bills/new');
    await page.setViewportSize(size);
    await openForm(page, visit);
    await reload(page, visit);
    const number = page.getByLabel(messages.apBills.taxInvoiceNumberLabel);
    await number.fill('010.000-26.00000001');
    await number.press('Tab');
    await page.getByRole('button', { name: text.save, exact: true }).click();
    await number.focus();
    await expect(page.getByText(messages.apBills.taxInvoiceNumberInvalid)).toBeVisible();
    await inPlace(page);
    expect(await outOfPanel(page)).toEqual([]);
  });

  test(`jawaban server untuk Catatan tetap di dalam panelnya pada ${at}`, async ({ page }) => {
    const visit = visitOf('/purchasing/deposits/$vendorDepositId/edit');
    await page.setViewportSize(size);
    await openForm(page, visit);
    await page.route(/\/api\/v1\/[a-z-]+\/[^/]+$/, async (route) => {
      if (route.request().method() !== 'PUT') {
        await route.fallback();
        return;
      }
      await route.fulfill({
        status: 422,
        json: {
          type: 'about:blank',
          title: 'Unprocessable Entity',
          status: 422,
          code: 'VALIDATION_FAILED',
          errors: [{ field: 'notes', message: long }],
        },
      });
    });
    await reload(page, visit);
    await page.getByRole('button', { name: text.save, exact: true }).click();
    await expect(page.locator('main .ant-form-item-explain-error')).not.toHaveCount(0);
    await page.locator('main textarea').focus();
    await inPlace(page);
    expect(await outOfPanel(page)).toEqual([]);
  });
}

// The Periode jasa writes what is wrong in its own element, under the button of the Catatan.
for (const size of windows) {
  test(`panel Catatan tidak menutupi salah Periode jasa pada ${String(size.width)}x${String(size.height)}`, async ({
    page,
  }) => {
    const visit = visitOf('/sales/invoices/$salesInvoiceId/edit');
    await page.setViewportSize(size);
    await openForm(page, visit);
    await reload(page, visit);
    const { servicePeriodFromLabel, servicePeriodToLabel, servicePeriodOrder } =
      messages.salesInvoices;
    await page.getByLabel(servicePeriodFromLabel).fill('3/2026');
    await page.getByLabel(servicePeriodFromLabel).press('Tab');
    await page.getByLabel(servicePeriodToLabel).fill('1/2026');
    await page.getByLabel(servicePeriodToLabel).press('Tab');
    await page.getByRole('button', { name: text.save, exact: true }).click();
    await expect(page.locator('[data-field-error]')).toHaveText(servicePeriodOrder);
    await inPlace(page);
    expect(await covered(page)).toEqual([]);
    expect(await coveredByPanels(page)).toEqual([]);
  });
}

// The click that opens the panel is the one that leaves the isian, whose message comes then.
test('pesan yang muncul saat panel Lainnya dibuka tidak tertutup', async ({ page }) => {
  const visit = visitOf('/purchasing/bills/$apBillId/edit');
  await page.setViewportSize({ width: 1366, height: 650 });
  await openForm(page, visit);
  await reload(page, visit);
  await page.getByLabel(messages.apBills.dueDateLabel).fill('abc');
  await page.getByRole('button', { name: text.moreFields }).click();
  await expect(page.getByText(messages.date.unreadable, { exact: true })).toBeVisible();
  await inPlace(page);
  await expect.poll(() => underPanel(page)).toEqual([]);
});

// The mistake as a User makes it: a Jatuh tempo before the day of the Tagihan.
test('pesan urutan tanggal di Tagihan Vendor tidak menutupi apa pun', async ({ page }) => {
  const visit = visitOf('/purchasing/bills/new');
  await page.setViewportSize({ width: 1366, height: 650 });
  await openForm(page, visit);
  await reload(page, visit);
  const { billDateLabel, dueDateLabel, dueBeforeBill } = messages.apBills;
  await page.getByLabel(billDateLabel).fill('10/3/2026');
  await page.getByLabel(billDateLabel).press('Tab');
  await page.getByLabel(dueDateLabel).fill('1/3/2026');
  await page.getByLabel(dueDateLabel).press('Tab');
  await page.getByRole('button', { name: text.save, exact: true }).click();
  await expect(page.getByText(dueBeforeBill, { exact: true })).toBeVisible();
  await inPlace(page);
  expect(await covered(page)).toEqual([]);
});

// A hint stands under its message, and the name of the next isian under the hint: with no room
// between the two, the hint reads as that name's (#741).
for (const route of ['/purchasing/vendors/new', '/sales/customers/new']) {
  test(`keterangan di bawah pesan salah di ${route} berjarak dari nama isian berikutnya`, async ({
    page,
  }) => {
    const visit = visitOf(route);
    await page.setViewportSize({ width: 1280, height: 600 });
    await openForm(page, visit);
    await reload(page, visit);
    await page.getByLabel(messages.vendors.npwpLabel).fill('abc');
    await page.getByRole('button', { name: messages.vendors.submit, exact: true }).click();
    await expect(page.locator('main .ant-form-item-explain-error').first()).toBeVisible();
    await inPlace(page);

    const near = await page.locator('main').evaluate((main) => {
      const names = [...main.querySelectorAll('label')].map((name) => name.getBoundingClientRect());
      return [...main.querySelectorAll('.ant-form-item-has-error .ant-form-item-extra')].flatMap(
        (hint) => {
          const words = document.createRange();
          words.selectNodeContents(hint);
          const box = words.getBoundingClientRect();
          return names
            .filter(
              (name) =>
                name.top > box.bottom - 2 &&
                name.top < box.bottom + 7.5 &&
                name.left < box.right &&
                name.right > box.left,
            )
            .map(() => hint.textContent);
        },
      );
    });
    expect(near).toEqual([]);
  });
}

// A message takes the focus so that it is read and Tab starts there (FailureMessage); a ring around
// its box made it look like an isian that was chosen (#777).
const focused = (page: Page) =>
  page.evaluate(() => {
    const at = document.activeElement ?? document.body;
    const { outlineStyle, outlineWidth } = getComputedStyle(at);
    return {
      // A message, or the box that holds one; not the control in it.
      message:
        at.getAttribute('role') === 'status' || at.matches('[tabindex="-1"]:has(.ant-alert)'),
      ring: outlineStyle !== 'none' && parseFloat(outlineWidth) > 0,
    };
  });

const bareMessage = (page: Page) =>
  expect.poll(() => focused(page)).toEqual({ message: true, ring: false });

const refuse = (page: Page, url: string, method: string, status: number, code: string) =>
  page.route(url, async (route) => {
    if (route.request().method() !== method) {
      await route.fallback();
      return;
    }
    await route.fulfill({
      status,
      json: { type: 'about:blank', title: code, status, code },
    });
  });

test('pesan login salah berfokus tanpa cincin', async ({ page }) => {
  await answerHealth(page);
  await open(page, '/login');
  await refuse(page, '**/api/v1/auth/login', 'POST', 401, 'INVALID_CREDENTIALS');
  await page.getByLabel(messages.auth.emailLabel).fill('staf@jsm.co.id');
  await page.getByLabel(messages.auth.passwordLabel, { exact: true }).fill('kata-sandi-salah');
  await page.keyboard.press('Enter');
  await bareMessage(page);
});

test('pesan bentrok berfokus tanpa cincin, tombol di dalamnya tetap bercincin', async ({
  page,
}) => {
  await answerHealth(page);
  await open(page, '/settings/company', ownPages.instead);
  await refuse(page, '**/api/v1/company-settings', 'PUT', 409, 'COMPANY_SETTINGS_VERSION_CONFLICT');
  await page.getByRole('button', { name: messages.companySettings.submit }).press('Enter');
  await bareMessage(page);

  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: messages.openLatest })).toBeFocused();
  expect((await focused(page)).ring).toBe(true);
});

// A date is narrower than what is said of a closed period, which stays on one line all the same:
// what is wrong under the isian beside it then comes below, not through it (#779).
for (const size of windows) {
  test(`tanggal di periode tertutup diberi tahu satu baris pada ${String(size.width)}x${String(size.height)}`, async ({
    page,
  }) => {
    const visit = visitOf('/cash-bank/disbursements/new');
    await page.setViewportSize(size);
    await openForm(page, visit);
    await reload(page, visit);
    const date = page.getByLabel(messages.cashDisbursements.dateLabel);
    await date.fill('5/1/2026');
    await date.press('Tab');
    const note = page.getByText(messages.date.periodClosed('Mar 2026'), { exact: true });
    await expect(note).toBeVisible();
    await page.getByRole('button', { name: text.saveAndSubmit, exact: true }).click();
    await expect(page.locator('main .ant-form-item-explain-error:not(td *)').first()).toBeVisible();
    await inPlace(page);

    expect((await note.boundingBox())?.height).toBeLessThanOrEqual(24);
    expect(await covered(page)).toEqual([]);
    const beyond = await page
      .locator('main')
      .evaluate((main) => main.scrollWidth - main.clientWidth);
    expect(beyond).toBeLessThanOrEqual(0);
  });
}

test('pesan bentrok di form dokumen menawarkan versi terbaru dan bertanya dulu', async ({
  page,
}) => {
  const visit = visitOf('/cash-bank/disbursements/$cashDisbursementId/edit');
  await page.setViewportSize({ width: 1024, height: 650 });
  await openForm(page, visit);
  await reload(page, visit);
  await refuse(page, '**/api/v1/cash-disbursements/*', 'PUT', 409, 'VERSION_CONFLICT');
  await page.getByLabel(messages.cashDisbursements.referenceLabel).fill('PO-777');
  await page.getByRole('button', { name: text.save, exact: true }).click();
  await bareMessage(page);
  await expect(page.getByText(messages.losesInput, { exact: true })).toBeVisible();

  await page.getByRole('button', { name: messages.openLatest }).click();
  const question = page.getByRole('dialog', { name: messages.openLatestQuestion });
  await expect(question).toBeVisible();
  await question.getByRole('button', { name: messages.unsavedChanges.stay }).click();

  await expect(page.getByLabel(messages.cashDisbursements.referenceLabel)).toHaveValue('PO-777');
});

test('pesan bentrok di dialog tidak terjepit di samping tombolnya', async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 650 });
  await answerHealth(page);
  await open(page, '/finance/cost-centers', masterData.answers(masterData.short));
  await page.getByRole('button', { name: /^Ubah/ }).first().click();
  // Someone else saves meanwhile: the next read of the list has a newer version of each.
  const { costCenters } = masterData.short;
  await page.route(/\/api\/v1\/cost-centers(\?|$)/, (route) =>
    route.fulfill({
      json: {
        ...costCenters,
        items: costCenters.items.map((item) => ({ ...item, version: item.version + 1 })),
      },
    }),
  );
  await refuse(page, '**/api/v1/cost-centers/*', 'PUT', 409, 'VERSION_CONFLICT');
  const dialog = page.getByRole('dialog');
  await dialog.locator('button[type="submit"]').click();
  const message = dialog.locator('.ant-alert-section');
  await expect(message).toBeVisible();
  await inPlace(page);

  // The width of the words, and the button under them.
  const words = await message.boundingBox();
  const button = await dialog.getByRole('button', { name: messages.openLatest }).boundingBox();
  expect(words?.width).toBeGreaterThanOrEqual(300);
  expect(button?.y).toBeGreaterThanOrEqual((words?.y ?? 0) + (words?.height ?? 0));
});

test('pesan berhasil berfokus tanpa cincin', async ({ page }) => {
  await answerHealth(page);
  await open(page, '/settings/company', ownPages.instead);
  await page.getByRole('button', { name: messages.companySettings.submit }).press('Enter');
  await bareMessage(page);
});

// A dialog stands outside the application's own element, where no rule scoped to it reaches.
test('pesan di dalam dialog berfokus tanpa cincin', async ({ page }) => {
  const visit = visitOf('/sales/invoices/$salesInvoiceId');
  await answerHealth(page);
  await open(page, visit.path, visit.instead);
  await refuse(page, '**/api/v1/sales-invoices/*/return-to-draft', 'POST', 409, 'VERSION_CONFLICT');
  const cycle = messages.sourceDocument(messages.salesInvoices.title);
  await page.getByRole('button', { name: cycle.returnToDraft, exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel(messages.returnForm.reasonLabel).fill('harga belum sesuai PO');
  await dialog.locator('button[type="submit"]').press('Enter');
  await bareMessage(page);
});
