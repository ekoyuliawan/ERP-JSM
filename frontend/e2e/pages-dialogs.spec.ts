/// <reference lib="dom" />
// The room of what opens over a page: a dialog, a question, a menu and the panel of filters (#638).
// pages-spacing.spec.ts measures the pages with nothing open; here one of each kind is opened in the
// two short windows of a laptop. What these checks are for, and what answers them: browser.ts.
import { type Locator, type Page, expect, test } from '@playwright/test';

import type { components } from '../src/lib/api/schema.d.ts';
import { messages } from '../src/lib/messages/index.ts';
import { answerHealth, open } from './browser.ts';
import { me, posted } from './fixtures.ts';
import { journal, reversedJournal } from './fixtures/documents.ts';
import * as masterData from './fixtures/masters.ts';
import * as userData from './fixtures/users.ts';
import { measureRoom } from './spacing/measure.ts';
import { visits } from './visits.ts';

type Schemas = components['schemas'];

const windows = [
  { width: 1366, height: 650 },
  { width: 1280, height: 600 },
];

/** The least a popup keeps from the edge of the window, and a dialog from its height in all. */
const edge = 8;
const dialogMargin = 48;
/** The bar over every page: it takes no row from the table under it. */
const barHeight = 48;

const answersOf = (path: string) =>
  visits.find((visit) => visit.path === path && visit.state === undefined)?.instead ?? {};

const answersOfState = (path: string, state: string) =>
  visits.find((visit) => visit.path === path && visit.state === state)?.instead ?? {};

interface Opened {
  /** What opened: its box is what keeps off the edges of the window. */
  box: Locator;
  /** The button the User needs, seen without scrolling; a menu and a panel have none. */
  primary?: Locator;
}

interface Kind {
  name: string;
  path: string;
  answers: Record<string, unknown>;
  opens: (page: Page) => Promise<Opened>;
  /** What is left of its room (#697): a row that no longer happens fails too. */
  left?: readonly string[];
}

/** An opening popup zooms in: it is measured once it stands still. */
async function settled(popup: Locator) {
  await expect(popup).toBeVisible();
  await expect(
    popup
      .page()
      .locator('[class*="ant-zoom"][class*="-appear"], [class*="ant-slide"][class*="-appear"]'),
  ).toHaveCount(0);
  await expect(
    popup
      .page()
      .locator('[class*="ant-zoom"][class*="-enter"], [class*="ant-slide"][class*="-enter"]'),
  ).toHaveCount(0);
  await unfolded(popup.page());
}

/** A message under an isian unfolds: it is measured at its full height. */
async function unfolded(page: Page) {
  await expect(
    page.locator('[class*="show-help"][class*="-appear"], [class*="show-help"][class*="-enter"]'),
  ).toHaveCount(0);
}

const dialogBox = (page: Page) => page.locator('.ant-modal-container');
const popoverBox = (page: Page) => page.locator('.ant-popover-container');
const menuBox = (page: Page) => page.locator('.ant-dropdown-menu').first();

const unpaid: Schemas['SalesInvoice'] = {
  ...posted,
  settlement: {
    outstanding: '13320000',
    status: 'UNPAID',
    payments: [],
    credit_notes: [],
    pending_payments: [],
  },
};
const invoice = messages.sourceDocument(messages.salesInvoices.title);

const entry = posted.trail.journal_entry;

/** As `unpaid`, with a Jurnal Pembalik of more lines than the dialog shows at once. */
const longReversal: Schemas['SalesInvoice'] = {
  ...unpaid,
  trail: {
    ...unpaid.trail,
    ...(entry !== undefined && {
      journal_entry: { ...entry, lines: [0, 1, 2, 3].flatMap(() => entry.lines) },
    }),
  },
};

const credit: Kind = {
  name: 'tabel',
  path: '/sales/customers',
  answers: masterData.answers(masterData.short),
  opens: async (page) => {
    const name = messages.customers.creditTitle(masterData.short.customers.items[0].name);
    await page.getByRole('button', { name }).first().click();
    const dialog = page.getByRole('dialog', { name });
    await settled(dialog);
    await expect(dialog.getByRole('columnheader').first()).toBeVisible();
    return {
      box: dialogBox(page),
      primary: page.locator('.ant-modal-footer button'),
    };
  },
};

const voided: Kind = {
  name: 'Void',
  path: `/sales/invoices/${posted.id}`,
  // Unpaid: with a Penerimaan on it the dialog would only say why it cannot be voided.
  answers: {
    ...answersOf(`/sales/invoices/${posted.id}`),
    [`/api/v1/sales-invoices/${posted.id}`]: unpaid,
  },
  opens: async (page) => {
    await page.getByRole('button', { name: invoice.moreActions }).click();
    await page.getByRole('menuitem', { name: invoice.void }).click();
    const dialog = page.getByRole('dialog');
    await settled(dialog);
    await expect(dialog.getByRole('table').last()).toBeVisible();
    return { box: dialogBox(page), primary: dialog.locator('button[type="submit"]') };
  },
};

const manual = messages.sourceDocument(messages.manualJournals.title);

/** Buat pembalikan of a posted Jurnal Umum (#607). */
const reversing: Kind = {
  name: 'pembalikan',
  path: `/finance/manual-journals/${journal.id}`,
  answers: answersOf(`/finance/manual-journals/${journal.id}`),
  opens: async (page) => {
    await page.getByRole('button', { name: manual.moreActions }).click();
    await page.getByRole('menuitem', { name: messages.manualJournals.reverse }).click();
    const dialog = page.getByRole('dialog');
    await settled(dialog);
    return { box: dialogBox(page), primary: dialog.locator('button[type="submit"]') };
  },
};

/** Void of a Jurnal Umum whose pembalikan is still a Draf only says why not (#607). */
const reversedVoid: Kind = {
  name: 'Void jurnal yang sudah dibalik',
  path: `/finance/manual-journals/${reversedJournal.id}`,
  answers: answersOfState(`/finance/manual-journals/${reversedJournal.id}`, 'dibalik'),
  opens: async (page) => {
    await page.getByRole('button', { name: manual.moreActions }).click();
    await page.getByRole('menuitem', { name: manual.void }).click();
    const dialog = page.getByRole('dialog', { name: messages.manualJournals.voidReversedTitle });
    await settled(dialog);
    return { box: dialogBox(page) };
  },
};

/** Hapus tanda of a Jurnal Umum Belum dibalik asks first (#795). */
const unmarking: Kind = {
  name: 'hapus tanda',
  path: `/finance/manual-journals/${journal.id}`,
  answers: {
    ...answersOf(`/finance/manual-journals/${journal.id}`),
    [`/api/v1/manual-journals/${journal.id}`]: { ...journal, reverse_next_month: true },
  },
  opens: async (page) => {
    await page.getByRole('button', { name: manual.moreActions }).click();
    await page.getByRole('menuitem', { name: messages.manualJournals.removeMark }).click();
    const title = messages.manualJournals.removeMarkTitle(journal.number ?? '');
    const dialog = page.getByRole('dialog', { name: title });
    await settled(dialog);
    return {
      box: dialogBox(page),
      primary: dialog.getByRole('button', { name: messages.manualJournals.removeMarkConfirm }),
    };
  },
};

const item: Kind = {
  name: 'isian',
  path: '/sales/items',
  answers: masterData.answers(masterData.short),
  opens: async (page) => {
    await page.getByRole('button', { name: messages.items.add }).click();
    const dialog = page.getByRole('dialog', { name: messages.items.addTitle });
    await settled(dialog);
    const save = dialog.getByRole('button', { name: messages.items.submit });
    // A wrong value in each isian: the room of its message is measured too.
    await save.click();
    await expect(dialog.locator('.ant-form-item-explain-error').first()).toBeVisible();
    await unfolded(page);
    return { box: dialogBox(page), primary: save };
  },
};

const kinds: Kind[] = [
  item,
  credit,
  voided,
  reversing,
  reversedVoid,
  unmarking,
  {
    name: 'konfirmasi',
    path: '/settings/users',
    answers: { '/api/v1/me': userData.manager, '/api/v1/users': userData.list },
    opens: async (page) => {
      await page
        .getByRole('button', { name: messages.users.resetRow(userData.list.items[1].name) })
        .click();
      const question = page.getByRole('dialog', {
        name: messages.users.resetTitle(userData.list.items[1].name),
      });
      await settled(question);
      return {
        box: dialogBox(page),
        primary: question.getByRole('button', { name: messages.users.resetConfirm }),
      };
    },
  },
  {
    name: 'peringatan tutup periode',
    path: '/finance/fiscal-years',
    answers: answersOf('/finance/fiscal-years'),
    opens: async (page) => {
      await page.getByRole('button', { name: messages.fiscalPeriods.close, exact: true }).click();
      const question = page.getByRole('dialog', {
        name: messages.fiscalPeriods.closeConfirm('Maret 2026'),
      });
      await settled(question);
      await expect(question.getByRole('link').first()).toBeVisible();
      return {
        box: dialogBox(page),
        primary: question.getByRole('button', { name: messages.fiscalPeriods.confirmClose }),
      };
    },
  },
  {
    name: 'menu baris',
    path: '/sales/invoices/new',
    answers: answersOf('/sales/invoices/new'),
    opens: async (page) => {
      await page.getByRole('button', { name: messages.documentForm.lineMenu(1) }).click();
      await settled(page.getByRole('menu'));
      return { box: menuBox(page) };
    },
  },
  {
    name: 'menu akun',
    path: '/sales/customers',
    answers: masterData.answers(masterData.short),
    opens: async (page) => {
      await page.getByRole('banner').getByRole('button', { name: me.name }).click();
      await settled(page.getByRole('menu'));
      return { box: menuBox(page) };
    },
  },
  {
    name: 'panel Saring',
    path: '/sales/invoices',
    answers: answersOf('/sales/invoices'),
    opens: async (page) => {
      await page.getByRole('button', { name: messages.documentList.filter, exact: true }).click();
      const panel = page.getByRole('dialog', { name: messages.documentList.filterTitle });
      await settled(panel);
      return { box: popoverBox(page) };
    },
  },
  {
    name: 'menu Beranda',
    path: '/',
    answers: answersOf('/'),
    opens: async (page) => {
      await page.getByRole('button', { name: new RegExp(messages.home.returned) }).click();
      await settled(page.getByRole('menu'));
      return { box: menuBox(page) };
    },
  },
];

/** A field scrolled under the band of a dialog's buttons is not seen: it is measured in its turn. */
async function hideScrolledUnder(page: Page) {
  await page.evaluate(() => {
    const body = document.querySelector('.ant-modal-body');
    const band = body?.querySelector<HTMLElement>('button[type="submit"]')?.parentElement;
    if (!body || !band) {
      return;
    }
    const { top, bottom } = band.getBoundingClientRect();
    for (const element of body.querySelectorAll<HTMLElement>('*')) {
      const at = element.getBoundingClientRect();
      if (
        !band.contains(element) &&
        !element.contains(band) &&
        at.bottom > top &&
        at.top < bottom
      ) {
        element.style.setProperty('visibility', 'hidden');
      }
    }
  });
}

/**
 * The room what is open does not give: the page under it is hidden, so only what is over it is
 * measured. The panel of filters stands inside the page, and stays.
 */
async function roomOfPopups(page: Page) {
  await page.evaluate(() => {
    const app = document.querySelector<HTMLElement>('#root');
    app?.style.setProperty('visibility', 'hidden');
    for (const popup of document.querySelectorAll<HTMLElement>('.ant-popover')) {
      popup.style.setProperty('visibility', 'visible');
      // Nor are the lines of the bar it stands in edges of what it holds.
      for (let at = popup.parentElement; at !== null; at = at.parentElement) {
        at.style.setProperty('border-color', 'transparent');
      }
    }
  });
  const found = await page.evaluate(measureRoom);
  await page.evaluate(() => {
    document.querySelector<HTMLElement>('#root')?.style.removeProperty('visibility');
  });
  return found.map(({ kind, element, gap }) => `${kind} · ${element} · ${String(gap)}px`);
}

/** How far the box stands from each edge of the window. */
async function fromEdges(page: Page, box: Locator) {
  const at = await box.boundingBox();
  const window = page.viewportSize();
  if (at === null || window === null) {
    throw new Error('popup tidak terlihat');
  }
  return {
    left: at.x,
    top: at.y,
    right: window.width - at.x - at.width,
    bottom: window.height - at.y - at.height,
    width: at.width,
    height: at.height,
  };
}

/** Seen whole, with nothing over it. */
async function seenWhole(part: Locator) {
  await expect(part).toBeInViewport({ ratio: 1 });
  expect(
    await part.evaluate((element) => {
      const { left, top, width, height } = element.getBoundingClientRect();
      return element.contains(document.elementFromPoint(left + width / 2, top + height / 2));
    }),
  ).toBe(true);
}

async function arrive(page: Page, { path, answers }: Pick<Kind, 'path' | 'answers'>) {
  await answerHealth(page);
  await open(page, path, answers);
  await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
  await page.waitForLoadState('networkidle');
  await page.evaluate(() => document.fonts.ready);
}

for (const window of windows) {
  test.describe(`pada ${String(window.width)} x ${String(window.height)}`, () => {
    test.use({ viewport: window });

    for (const kind of kinds) {
      test(`${kind.name} berjarak cukup dan tombolnya terlihat`, async ({ page }, info) => {
        await arrive(page, kind);
        const { box, primary } = await kind.opens(page);
        await page.screenshot({ path: info.outputPath('popup.png') });

        const gaps = await fromEdges(page, box);
        for (const side of ['left', 'top', 'right', 'bottom'] as const) {
          expect.soft(gaps[side], `${side} dari tepi jendela`).toBeGreaterThanOrEqual(edge);
        }
        if (await box.evaluate((element) => element.matches('.ant-modal-container'))) {
          expect.soft(gaps.height).toBeLessThanOrEqual(window.height - dialogMargin);
          // A confirmation has no close button: Batal is its way out.
          if (!['konfirmasi', 'peringatan tutup periode', 'hapus tanda'].includes(kind.name)) {
            await expect.soft(page.locator('.ant-modal-close')).toBeVisible();
          }
        }
        if (primary !== undefined) {
          await seenWhole(primary);
        }
        await hideScrolledUnder(page);
        expect.soft([...new Set(await roomOfPopups(page))]).toEqual(kind.left ?? []);
      });
    }

    // Open, the menu colours the button in the bar: its two lines then stand in a box.
    test('nama dan Role User berjarak dari tepi tombolnya selama menunya terbuka', async ({
      page,
    }) => {
      await arrive(page, {
        path: '/sales/customers',
        answers: masterData.answers(masterData.short),
      });
      await page.getByRole('banner').getByRole('button', { name: me.name }).click();
      await settled(page.getByRole('menu'));
      const found = await page.evaluate(measureRoom);
      expect(found.filter(({ element }) => /userName|userRoles/.test(element))).toEqual([]);
      const bar = await page.getByRole('banner').boundingBox();
      expect(bar?.height).toBe(barHeight);
    });

    for (const choice of [messages.home.returned, messages.home.myDrafts]) {
      test(`menu "${choice}" di Beranda tidak menutupi tombolnya`, async ({ page }) => {
        await arrive(page, { path: '/', answers: answersOf('/') });
        const button = page.getByRole('button', { name: new RegExp(choice) });
        await button.click();
        await settled(page.getByRole('menu'));
        const row = await button.boundingBox();
        const menu = await menuBox(page).boundingBox();
        const under = (menu?.y ?? 0) - (row?.y ?? 0) - (row?.height ?? 0);
        const over = (row?.y ?? 0) - (menu?.y ?? 0) - (menu?.height ?? 0);
        // 4px, less the part of a pixel a row may stand on.
        expect(Math.max(under, over)).toBeGreaterThan(3);
        // Scrolled, not cut: the last choice is reached.
        const last = page.getByRole('menuitem').last();
        await page.keyboard.press('End');
        await seenWhole(last);
      });
    }

    test('garis fokus di Beranda utuh saat dicapai dengan Tab', async ({ page }) => {
      await arrive(page, { path: '/', answers: answersOf('/') });
      const cut: string[] = [];
      for (let stop = 0; stop < 60; stop += 1) {
        await page.keyboard.press('Tab');
        const found = await page.evaluate(() => {
          const at = document.activeElement;
          if (!(at instanceof HTMLElement) || at.closest('main') === null) {
            return null;
          }
          const { outlineStyle, outlineWidth, outlineOffset } = getComputedStyle(at);
          const ring = parseFloat(outlineWidth) + parseFloat(outlineOffset);
          const past =
            at.getBoundingClientRect().bottom + ring - document.documentElement.clientHeight;
          return outlineStyle !== 'none' && past > 0.5 ? at.textContent : null;
        });
        if (found !== null) {
          cut.push(found);
        }
      }
      expect(cut).toEqual([]);
    });

    test('Jurnal Pembalik terbaca seluruhnya dengan menggulir isi dialog Void', async ({
      page,
    }) => {
      await arrive(page, {
        ...voided,
        answers: { ...voided.answers, [`/api/v1/sales-invoices/${posted.id}`]: longReversal },
      });
      const { primary } = await voided.opens(page);
      const last = page.getByRole('dialog').getByRole('table').last().getByRole('row').last();
      await expect(last).not.toBeInViewport({ ratio: 1 });

      await last.scrollIntoViewIfNeeded();

      await seenWhole(last);
      await seenWhole(primary ?? last);
    });

    test('fokus pada tombol di pita tidak menggulir isi dialog', async ({ page }) => {
      await arrive(page, item);
      const { primary } = await item.opens(page);
      const body = page.locator('.ant-modal-body');
      await body.evaluate((element) => {
        element.scrollTo(0, 0);
      });

      await (primary ?? body).focus();

      expect(await body.evaluate((element) => element.scrollTop)).toBe(0);
    });

    test('isian yang difokus dari bawah terlihat bersama labelnya', async ({ page }) => {
      await arrive(page, item);
      await item.opens(page);
      const dialog = page.getByRole('dialog');
      // Saving focused the first field with an error: the focus moves on before it comes back.
      await dialog.getByRole('textbox').nth(1).focus();
      await dialog.locator('.ant-modal-body').evaluate((element) => {
        element.scrollTo(0, element.scrollHeight);
      });

      await dialog.getByRole('textbox').first().focus();

      await seenWhole(dialog.locator('label').first());
    });

    test('tombol di kaki pertanyaan berjarak 8px', async ({ page }) => {
      await arrive(page, item);
      await item.opens(page);
      await page.getByRole('dialog').getByRole('textbox').first().fill('X');
      await page.keyboard.press('Escape');
      const buttons = page.locator('.ant-modal-footer button');
      await expect(buttons).toHaveCount(2);
      await settled(buttons.first());

      const [first, second] = [
        await buttons.nth(0).boundingBox(),
        await buttons.nth(1).boundingBox(),
      ];

      expect((second?.x ?? 0) - (first?.x ?? 0) - (first?.width ?? 0)).toBeCloseTo(edge, 0);
    });

    test('yang tersisa di Kredit Pelanggan terlihat tanpa menggulir', async ({ page }) => {
      await arrive(page, credit);
      await credit.opens(page);

      await expect(
        page
          .getByRole('dialog')
          .getByRole('columnheader', { name: messages.customers.creditLeftColumn }),
      ).toBeInViewport({ ratio: 1 });
      await seenWhole(
        page
          .getByRole('dialog')
          .getByRole('columnheader', { name: messages.customers.creditLeftColumn }),
      );
    });

    // The worst data a popup takes (break-ui).
    test('tiap pemakai Kredit Pelanggan satu baris bersama nominalnya', async ({ page }) => {
      await arrive(page, credit);
      await credit.opens(page);

      const lines = await page
        .getByRole('dialog')
        .getByRole('cell', { name: /BKM\/2026\/04\/0002/ })
        .evaluate((cell) => {
          const range = document.createRange();
          range.selectNodeContents(cell);
          return new Set([...range.getClientRects()].map(({ bottom }) => Math.round(bottom))).size;
        });

      expect(lines).toBe(1);
    });

    test('pertanyaan dengan nama 100 huruf selebar dialog paling banyak', async ({ page }) => {
      const name = userData.worstList.items[0].name;
      await arrive(page, {
        path: '/settings/users',
        answers: { '/api/v1/me': userData.manager, '/api/v1/users': userData.worstList },
      });
      await page.getByRole('button', { name: messages.users.resetRow(name) }).click();
      await settled(page.getByRole('dialog'));

      const { width } = await fromEdges(page, dialogBox(page));

      expect(width).toBeLessThanOrEqual(480);
    });

    test('Kredit Pelanggan dengan nominal 13 digit tidak bergulir ke samping', async ({ page }) => {
      const long = JSON.parse(
        JSON.stringify(masterData.answers(masterData.short)).replace(
          /"(amount|used|available)":"[0-9.]+"/g,
          '"$1":"9999999999999.00"',
        ),
      ) as ReturnType<typeof masterData.answers>;
      await arrive(page, { ...credit, answers: long });
      await credit.opens(page);

      const beyond = await page
        .getByRole('dialog')
        .locator('.ant-table-content')
        .evaluate((table) => table.scrollWidth - table.clientWidth);

      expect(beyond).toBeLessThanOrEqual(0);
    });

    test('nomor dokumen di Kredit Pelanggan tidak patah', async ({ page }) => {
      await arrive(page, credit);
      await credit.opens(page);

      const broken = await page.getByRole('dialog').evaluate((dialog) => {
        const found: string[] = [];
        const texts = document.createTreeWalker(dialog, NodeFilter.SHOW_TEXT);
        while (texts.nextNode()) {
          const node = texts.currentNode;
          for (const number of (node.textContent ?? '').matchAll(/[A-Z]+\/\d{4}\/\d{2}\/\d{4}/g)) {
            const range = document.createRange();
            range.setStart(node, number.index);
            range.setEnd(node, number.index + number[0].length);
            const lines = [...range.getClientRects()].map(({ bottom }) => Math.round(bottom));
            if (new Set(lines).size > 1) {
              found.push(number[0]);
            }
          }
        }
        return found;
      });
      expect(broken).toEqual([]);
    });
  });
}

// The box of the Password stood 3px right of its own name: AntD keeps that much around a `code`.
test('kotak Password sementara sejajar dengan labelnya', async ({ page }) => {
  await answerHealth(page);
  await open(page, '/settings/users', {
    '/api/v1/me': userData.manager,
    '/api/v1/users': userData.list,
  });
  await page.route('**/api/v1/users/*/reset-password', async (route) => {
    await route.fulfill({ json: userData.added });
  });
  const name = userData.list.items[1].name;
  await page.getByRole('button', { name: messages.users.resetRow(name) }).click();
  await page.getByRole('button', { name: messages.users.resetConfirm, exact: true }).click();
  const dialog = page.getByRole('dialog', { name: messages.temporaryPassword.title });
  await settled(dialog);

  const leftOf = (part: Locator) => part.evaluate((box) => box.getBoundingClientRect().left);
  const label = dialog.locator('label[for="temporary-password"]');

  expect(await leftOf(dialog.locator('#temporary-password code'))).toBe(await leftOf(label));
});
