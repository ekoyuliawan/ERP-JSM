/// <reference lib="dom" />
// No message of a wrong field lies over a text or an isian, however long it is (#727): the server
// writes some of them, so no list of the short ones holds this. A message of one line moves nothing.
// The message of a line's cell is a box that opens over the lines while the cell has the focus or
// the pointer (LineGrid), and is not measured here.
import { type Page, expect, test } from '@playwright/test';

import { messages } from '../src/lib/messages/index.ts';
import { answerHealth, busy, open, refuseSaves } from './browser.ts';
import { type Visit, visits } from './visits.ts';

const text = messages.documentForm;

/** Longer than any the application writes, for a field as narrow as a date. */
const long =
  'Jatuh tempo tidak boleh lebih awal dari tanggal tagihan, juga tidak boleh lebih awal dari tanggal pembukuan dokumen yang sedang diisi ini';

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

/** Where the names above the lines and the column names stand, from the top of the first. */
const places = (page: Page) =>
  page.locator('main').evaluate((main) => {
    const marks = [...main.querySelectorAll('[data-header-fields] label, thead th:first-child')];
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
    return [...main.querySelectorAll('.ant-form-item-explain-error')]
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

      const oneLine = await said.evaluateAll((all) =>
        all.every((message) => message.getBoundingClientRect().height <= 24),
      );
      if (oneLine) {
        expect(await places(page), `tidak ada yang bergeser pada ${at}`).toEqual(before);
      }

      await said.evaluateAll((all, words) => {
        for (const message of all) {
          const span = message.querySelector('span') ?? message;
          span.textContent = words;
        }
      }, long);
      found.push(...(await covered(page)).map((each) => `${at}, pesan panjang: ${each}`));
    }
    expect(found).toEqual([]);
  });
}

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
