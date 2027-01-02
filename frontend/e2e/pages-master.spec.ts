/// <reference lib="dom" />
// The masters, the User dialogs, the table of a Role, and the pages with an arrangement of their own.
// What these checks are for, and what answers them: browser.ts.
import AxeBuilder from '@axe-core/playwright';
import { type Locator, type Page, expect, test } from '@playwright/test';

import { messages } from '../src/lib/messages/index.ts';
import { workScrollerSelector } from '../src/lib/pageScroller.ts';
import {
  answer,
  answerHealth,
  clippedText,
  onScreen,
  openAt,
  open,
  pageOverflow,
  busy,
  widths,
  wcag,
  scrolledDown,
  still,
} from './browser.ts';
import { sheetsOf } from './pdf.ts';
import { visits } from './visits.ts';
import { account, huge, longName, me, unbroken } from './fixtures.ts';
import { cashAccounts, holding, homeAging } from './fixtures/responses.ts';
import * as ownPages from './fixtures/ownPages.ts';
import * as masterData from './fixtures/masters.ts';
import * as roleData from './fixtures/roles.ts';
import * as userData from './fixtures/users.ts';

// The table of a Role is longer than the window, so its column headings stay in sight (#393).
test('kepala kolom tabel izin tetap terlihat saat baris terbawah dicentang', async ({ page }) => {
  // Short enough that the rows of the one module shown run past the window.
  await page.setViewportSize({ width: 1200, height: 500 });
  await openAt(page, '/settings/roles/new', page.getByRole('heading', { level: 1 }), {
    '/api/v1/me': roleData.manager,
  });
  const last = page.getByRole('checkbox').last();
  await last.check();

  await expect(last).toBeInViewport();
  expect(await scrolledDown(page)).toBeGreaterThan(200);
  const column = page.getByRole('columnheader', { name: messages.roles.actions.void, exact: true });
  await expect(column).toBeInViewport({ ratio: 1 });
});

// The heads and the scrollbar of that table once lay over the foot at a zoom of 200% (#540).
test('tabel izin tidak menutupi Simpan di jendela pendek', async ({ page }) => {
  await page.setViewportSize({ width: 683, height: 325 });
  await openAt(page, '/settings/roles/new', page.getByRole('heading', { level: 1 }), {
    '/api/v1/me': roleData.manager,
  });
  const save = page.getByRole('button', { name: messages.roles.save });
  const covered = () =>
    save.evaluate((button) => {
      const { left, top, width, height } = button.getBoundingClientRect();
      return [0.1, 0.5, 0.9].some(
        (part) =>
          !button.contains(document.elementFromPoint(left + width / 2, top + height * part)),
      );
    });

  const end = await page.evaluate(() => document.documentElement.scrollHeight);
  const hidden: number[] = [];
  for (let at = 0; at < end; at += 20) {
    await page.evaluate((top) => {
      window.scrollTo(0, top);
    }, at);
    if (await covered()) {
      hidden.push(at);
    }
  }
  expect(hidden).toEqual([]);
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

  // An opening dialog zooms in, and AntD holds it small for a moment before the animation starts: a
  // click then lands beside the button, and a dialog with nothing focused takes the focus when the
  // animation ends, away from a question asked sooner than a person can (#474, #574).
  const opened = (dialog: Locator) => expect(dialog).not.toHaveClass(/ant-zoom/);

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
      await opened(adding);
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
      await opened(secret);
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
      await opened(mine);
      await mine.getByRole('button', cancel).click();
      await expect(mine).toBeHidden();

      await edit(other.name).click();
      const theirs = page.getByRole('dialog', { name: messages.users.editTitle(other.name) });
      await opened(theirs);
      await theirs.getByLabel(messages.users.activeLabel).uncheck();
      await theirs.getByRole('button', { name: messages.users.submit }).press('Enter');
      const asked = page.getByRole('dialog').filter({ hasText: messages.users.deactivateHelp });
      await expect(asked.getByRole('button', cancel)).toBeFocused();
      await holds(page);
      await page.keyboard.press('Tab');
      await page.keyboard.press('Enter');
      await expect(theirs).toBeHidden();
      await expect(edit(other.name)).toBeFocused();

      const reset = page.getByRole('button', { name: messages.users.resetRow(other.name) });
      await reset.press('Enter');
      const question = page.getByRole('dialog').filter({ hasText: messages.users.resetHelp });
      await expect(question.getByRole('button', cancel)).toBeFocused();
      await holds(page);
      await page.keyboard.press('Tab');
      await page.keyboard.press('Enter');
      const secret = page.getByRole('dialog', { name: messages.temporaryPassword.title });
      await expect(
        secret.getByRole('button', { name: messages.temporaryPassword.copy }),
      ).toBeFocused();
      await opened(secret);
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

// The masters (#283, #441): the list arrangement of the documents, and their dialogs.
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

  // Pelanggan and Vendor have pages of their own; the others a dialog.
  const paged = [
    { path: '/sales/customers', text: messages.customers },
    { path: '/purchasing/vendors', text: messages.vendors },
  ];
  const dialogs = masters.filter(({ path }) => !paged.some((each) => each.path === path));
  const rowButtons = (page: Page) => page.locator('tbody :is(a, button)');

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
        await onScreen(
          page
            .locator('main')
            .getByRole(paged.some((each) => each.path === path) ? 'link' : 'button', {
              name: text.add,
            }),
        );
        // The column of actions stays at the end of the table, so no row has to be scrolled to.
        for (const button of await rowButtons(page).all()) {
          await expect(button).toBeInViewport({ ratio: 1 });
        }
        expect(await rowButtons(page).count()).toBeGreaterThanOrEqual(3);
      });
    }

    for (const { path, text } of paged) {
      test(`halaman tambah dan ubah ${text.title} utuh pada ${String(width)}px, juga untuk data terburuk`, async ({
        page,
      }) => {
        await openMaster(page, `${path}/new`, width, answers(worst));
        const form = page.getByRole('form', { name: text.addTitle });
        await expect(form.getByLabel(text.codeLabel, { exact: true })).toBeFocused();
        expect(await violations(page)).toEqual([]);
        expect(await pageOverflow(page)).toBeLessThanOrEqual(0);
        expect(await clippedText(page)).toEqual([]);

        // A row of the list opens its record's page, and Batal leads back to the list as it was.
        await openMaster(page, `${path}?status=active`, width, answers(worst));
        await rowsIn(page).first().locator('a').first().press('Enter');
        const save = page.getByRole('button', { name: text.submit });
        await expect(page.getByLabel(text.nameLabel, { exact: true })).toBeFocused();
        await onScreen(save);
        expect(await violations(page)).toEqual([]);
        expect(await pageOverflow(page)).toBeLessThanOrEqual(0);
        await page.getByRole('link', { name: text.cancel }).click();
        await expect(page).toHaveURL(new RegExp(`${path}\\?status=active$`));
      });
    }

    test(`izin Role utuh dengan nama terpanjang pada ${String(width)}px`, async ({ page }) => {
      await openMaster(page, `/settings/roles/${roleData.sales.id}`, width, {
        '/api/v1/me': roleData.manager,
        [`/api/v1/roles/${roleData.sales.id}`]: roleData.worstRole,
      });
      await expect(
        page.getByRole('button', { name: messages.roles.save, exact: true }),
      ).toBeInViewport();
      expect(await pageOverflow(page)).toBeLessThanOrEqual(0);
    });

    for (const { path, text } of dialogs) {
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
      // Seven columns do not fit a narrow dialog (#638): the table scrolls inside it, by keyboard
      // too, and the dialog itself does not. From 1200px the dialog holds them whole (#667).
      const table = page.getByRole('dialog').locator('.ant-table-content');
      if (width < 1200) {
        await expect(
          page.getByRole('group', { name: messages.customers.creditAction }),
        ).toHaveAttribute('tabindex', '0');
      } else {
        expect(await table.evaluate((part) => part.scrollWidth - part.clientWidth)).toBe(0);
      }
      const outside = await page
        .getByRole('dialog')
        .locator('.ant-modal-body')
        .evaluate((body) => body.scrollWidth - body.clientWidth);
      expect(outside).toBeLessThanOrEqual(0);
      await expect(
        page.getByRole('button', { name: messages.customers.creditClose }).last(),
      ).toBeFocused();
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

  test('tanpa data, tiap master tidak meluap ke samping pada 1024px', async ({ page }) => {
    const nothing = { items: [], total: 0 };
    const empty = {
      ...answers(short),
      '/api/v1/customers': nothing,
      '/api/v1/vendors': nothing,
      '/api/v1/items': nothing,
      '/api/v1/payment-terms': nothing,
      '/api/v1/cost-centers': nothing,
      '/api/v1/tax-codes': nothing,
      '/api/v1/cash-accounts': cashAccounts([]),
    };
    for (const { path, text } of masters) {
      await openMaster(page, path, 1024, empty);
      // The table's words; the page also says them to screen readers only.
      await expect(
        page.locator('main').getByText(text.empty).filter({ visible: true }).first(),
      ).toBeVisible();
      expect(await pageOverflow(page)).toBeLessThanOrEqual(0);
      expect(await violations(page)).toEqual([]);
    }
  });

  for (const { path, text } of masters) {
    test(`baris ${text.title} setinggi 36px`, async ({ page }) => {
      await openMaster(page, path, 1440, answers(short));
      const box = await rowsIn(page).first().boundingBox();
      expect(Math.round(box?.height ?? 0)).toBe(36);
    });
  }

  test('tampil seperti gambar acuan', async ({ page }) => {
    await openMaster(page, '/sales/customers', 1200, answers(short));
    await expect(rowsIn(page)).toHaveCount(3);
    await expect(page).toHaveScreenshot('master.png', { animations: 'disabled' });
  });
});

// Who collects the PPN decides what a Faktur bills, and Simpan is always in sight: the choice must
// not be left under the bar at the foot, where a User saves without having seen it (#667).
test.describe('Pemungut PPN tanpa menggulir', () => {
  const { answers, short } = masterData;
  // The narrow window wraps the choices of Penagihan: Pemungut PPN stays on their first line.
  for (const [width, height] of [
    [1366, 650],
    [1024, 700],
  ] as const) {
    for (const [name, path] of [
      ['baru', '/sales/customers/new'],
      ['ubah', `/sales/customers/${short.customers.items[0]?.id ?? ''}`],
    ] as const) {
      test(`tampak di halaman ${name} Pelanggan pada ${String(width)} × ${String(height)}`, async ({
        page,
      }) => {
        await page.setViewportSize({ width, height });
        await open(page, path, answers(short));
        const choice = page
          .locator('.ant-select')
          .filter({ has: page.getByLabel(messages.customers.vatCollectorLabel) });
        await expect(choice).toBeInViewport({ ratio: 1 });
        // Neither corner of its foot lies under the bar of the form.
        await expect
          .poll(() =>
            choice.evaluate((element) => {
              const box = element.getBoundingClientRect();
              return [box.left + 4, box.right - 4].every((x) =>
                element.contains(document.elementFromPoint(x, box.bottom - 2)),
              );
            }),
          )
          .toBe(true);
      });
    }
  }
});

// The four pages with an arrangement of their own (#285), on the shared page components.
// A window of 1440 × 900 at a zoom of 200%.
test.describe('master pada zoom 200%', () => {
  const { answers, worst } = masterData;
  const pages = [
    {
      path: `/sales/customers/${worst.customers.items[0]?.id ?? ''}`,
      submit: messages.customers.submit,
      instead: answers(worst),
    },
    {
      path: `/purchasing/vendors/${worst.vendors.items[0]?.id ?? ''}`,
      submit: messages.vendors.submit,
      instead: answers(worst),
    },
    {
      path: `/settings/roles/${roleData.sales.id}`,
      submit: messages.roles.save,
      instead: {
        '/api/v1/me': roleData.manager,
        [`/api/v1/roles/${roleData.sales.id}`]: roleData.worstRole,
      },
    },
  ];
  for (const { path, submit, instead } of pages) {
    test(`Simpan ${path.split('/')[2] ?? ''} tetap terjangkau`, async ({ page }) => {
      await page.setViewportSize({ width: 720, height: 450 });
      await open(page, path, instead);
      await expect(page.getByRole('button', { name: submit })).toBeInViewport();
      expect(await pageOverflow(page)).toBeLessThanOrEqual(0);
    });
  }
});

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

  // As many Accounts as a company has (#586): the search stays usable and nothing is pushed aside.
  for (const width of widths) {
    test(`cari di 402 Akun lolos axe dan tidak bergulir ke samping pada ${String(width)}px`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 800 });
      await openAt(page, '/finance/accounts', page.getByText('1101', { exact: true }), {
        ...instead,
        '/api/v1/accounts': ownPages.largeChart,
      });
      const search = page.getByRole('searchbox', {
        name: messages.documentList.searchLabel(messages.accounts.title),
      });

      await page.keyboard.press('/');
      await expect(search).toBeFocused();
      await search.pressSequentially('akun contoh 66', { delay: 30 });
      await expect(page.getByText('6610', { exact: true })).toBeVisible();
      await expect(page.getByText('1101', { exact: true })).toHaveCount(0);
      expect((await new AxeBuilder({ page }).withTags(wcag).analyze()).violations).toEqual([]);
      expect(await pageOverflow(page)).toBeLessThanOrEqual(0);

      await search.press('Escape');
      await expect(page.getByText('1101', { exact: true })).toBeVisible();
      // The longest word the box takes, without a space, in the sentence that names it.
      const word = 'x'.repeat(100);
      await search.fill(word);
      await expect(page.getByText(messages.accounts.noMatch(word)).first()).toBeVisible();
      expect(await pageOverflow(page)).toBeLessThanOrEqual(0);
      expect(await clippedText(page)).toEqual([]);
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

// The column beside the cards: a form of documents once took its styles with it.
for (const [route, beside] of [
  ['/sales/customers/$customerId', messages.partyDebts.receivable],
  ['/settings/company', messages.companySettings.logoLabel],
] as const) {
  test(`kolom samping ${route} berdiri di sebelah kartunya`, async ({ page }) => {
    const visit = visits.find((entry) => entry.route === route);
    await page.setViewportSize({ width: 1200, height: 800 });
    const identity = page.getByRole('heading', { name: messages.masterPage.identity });
    await openAt(page, visit?.path ?? '', identity, visit?.instead);

    const side = await page.getByText(beside, { exact: true }).boundingBox();
    const card = await page.getByRole('heading', { level: 2 }).first().boundingBox();
    expect(side?.x ?? 0).toBeGreaterThan((card?.x ?? 0) + 600);
    expect(Math.abs((side?.y ?? 0) - (card?.y ?? 0))).toBeLessThan(40);
  });
}

test('bilah Simpan Pengaturan Perusahaan tetap di dasar jendela yang tinggi', async ({ page }) => {
  const height = 1600;
  await page.setViewportSize({ width: 1440, height });
  const bar = page.getByRole('group', { name: messages.documentForm.barLabel });
  const visit = visits.find((entry) => entry.route === '/settings/company');
  await openAt(page, visit?.path ?? '', bar, visit?.instead);

  const box = await bar.boundingBox();
  expect((box?.y ?? 0) + (box?.height ?? 0)).toBeGreaterThan(height - 2);
});

// Room that the measurer of pages-spacing does not see: edges that stand in line (#639).
test.describe('tepi Beranda, Role, Pengaturan, dan Kesehatan Sistem', () => {
  const visitOf = (route: string) => visits.find((entry) => entry.route === route);

  /** Where the words of `part` start and end, from the edges of the card that holds them. */
  const insetOf = (part: Locator) =>
    part.evaluate((element) => {
      const card = element.closest('.ant-card') ?? element;
      const range = document.createRange();
      range.selectNodeContents(element);
      const words = [...range.getClientRects()].filter(({ width }) => width > 0);
      const box = card.getBoundingClientRect();
      return {
        left: Math.round(Math.min(...words.map(({ left }) => left)) - box.left - card.clientLeft),
        under: Math.round(box.bottom - Math.max(...words.map(({ bottom }) => bottom))),
      };
    });

  for (const window of [
    { width: 1280, height: 600 },
    { width: 1366, height: 650 },
    { width: 1920, height: 950 },
  ]) {
    test(`isi tiap kartu Beranda 16px dari tepinya pada ${String(window.width)}px`, async ({
      page,
    }) => {
      const home = visitOf('/');
      await page.setViewportSize(window);
      await openAt(page, '/', page.getByRole('table').first(), home?.instead);
      await expect(page.locator(busy)).toHaveCount(0);

      const cards = page.getByRole('main').locator('.ant-card');
      const parts = cards.locator(
        'h2, h3, thead th:first-child, tbody tr.ant-table-row > :first-child, li:first-child > a > svg:first-child, p > span:first-child',
      );
      const insets = await Promise.all(
        (await parts.all()).map(async (part) =>
          part.evaluate((element) => {
            const card = element.closest('.ant-card') ?? element;
            const range = document.createRange();
            range.selectNodeContents(element);
            const first =
              element.tagName.toLowerCase() === 'svg'
                ? element.getBoundingClientRect()
                : Array.from(range.getClientRects()).at(0);
            const left = (first?.left ?? 0) - card.getBoundingClientRect().left - card.clientLeft;
            return `${element.tagName.toLowerCase()} ${String(Math.round(left))}`;
          }),
        ),
      );

      expect(insets.length).toBeGreaterThan(8);
      expect(insets.filter((each) => !each.endsWith(' 16'))).toEqual([]);
      // The bar of a title is as tall as that of the board.
      const bar = await cards.locator('.ant-card-head').first().boundingBox();
      expect(bar?.height).toBeGreaterThanOrEqual(44);
    });
  }

  test('kartu Beranda yang tidak berisi setinggi kalimatnya', async ({ page }) => {
    const home = visitOf('/');
    await page.setViewportSize({ width: 1366, height: 650 });
    await openAt(page, '/', page.getByText(messages.home.noOverdueInvoices), {
      ...home?.instead,
      '/api/v1/sales-invoices': { items: [], total: 0 },
      // Nor another document past due, whose line would stand under the sentence.
      '/api/v1/reports/receivables-aging': { ...homeAging, customers: [] },
    });

    expect((await insetOf(page.getByText(messages.home.noOverdueInvoices))).under).toBeLessThan(20);
  });

  // As at a zoom of 400%: the widest figure and the narrowest column (break-ui).
  test('pada 320px angka kas utuh dan nama Pelanggan tidak ditulis ke bawah', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 700 });
    await openAt(page, '/', page.getByRole('table').first(), {
      ...visitOf('/')?.instead,
      '/api/v1/cash-accounts': cashAccounts([holding('1', 'Giro', '999999999999.9999')]),
    });

    const figure = page.getByRole('region', { name: messages.home.cash }).locator('p a');
    await onScreen(figure);
    const head = page.getByRole('columnheader', { name: messages.salesInvoices.customerLabel });
    expect((await head.boundingBox())?.height).toBeLessThan(48);
    expect(await pageOverflow(page)).toBeLessThanOrEqual(0);
  });

  test('garis besar Beranda yang masih memuat 16px dari tepi kartunya', async ({ page }) => {
    await page.setViewportSize({ width: 1366, height: 650 });
    await still(page);
    await answer(page, visitOf('/')?.instead ?? {});
    // Never answered, so the page stays loading.
    await page.route(
      ({ pathname }) => pathname === '/api/v1/cash-accounts',
      () => undefined,
    );
    await page.goto('/');

    // One outline stands for the whole page (#750); the cards of its parts are out of sight.
    const card = page
      .locator('.ant-card')
      .filter({ has: page.locator('.ant-skeleton-title'), visible: true });
    const bar = card.locator('.ant-skeleton-title');
    await expect(bar).toBeVisible();
    const [outer, inner] = [await card.boundingBox(), await bar.boundingBox()];
    expect((inner?.x ?? 0) - (outer?.x ?? 0)).toBeGreaterThanOrEqual(16);
  });

  test('nama modul Role sejajar kepalanya, berjarak 24px', async ({ page }) => {
    await page.setViewportSize({ width: 1366, height: 650 });
    const tabs = page.getByRole('tab');
    await openAt(page, '/settings/roles/new', tabs.first(), { '/api/v1/me': roleData.manager });

    const start = async (part: Locator) =>
      part.evaluate((element) => {
        const range = document.createRange();
        range.selectNodeContents(element);
        const box = Array.from(range.getClientRects()).at(0);
        return { x: box?.x ?? 0, top: box?.top ?? 0, bottom: box?.bottom ?? 0 };
      });
    const head = await start(page.getByText(messages.roles.modulesLabel, { exact: true }));
    const names = await Promise.all(
      (await tabs.all()).map((tab) => start(tab.locator('span').first())),
    );

    expect(names.length).toBeGreaterThan(3);
    for (const [at, name] of names.entries()) {
      expect(name.x).toBeCloseTo(head.x, 0);
      const above = at === 0 ? undefined : names.at(at - 1);
      if (above !== undefined) {
        expect(Math.abs(name.top - above.bottom - 24)).toBeLessThanOrEqual(2);
      }
    }
  });

  test('kartu Logo berjudul seperti kartu lain, tanpa ruang sisa di bawahnya', async ({ page }) => {
    const visit = visitOf('/settings/company');
    await page.setViewportSize({ width: 1366, height: 650 });
    const title = page.getByRole('heading', { level: 2, name: messages.companySettings.logoLabel });
    await openAt(page, visit?.path ?? '', title, visit?.instead);

    const help = page.getByText(messages.companySettings.logoHelp);
    expect((await insetOf(help)).under).toBeLessThan(24);
    expect((await insetOf(title)).left).toBe(16);
  });

  test('Kesehatan Sistem di atas lembar, dengan status tanpa Tag', async ({ page }) => {
    await page.setViewportSize({ width: 1366, height: 650 });
    await answerHealth(page);
    await openAt(page, '/settings/health', page.getByTestId('health-database'));

    await expect(page.getByRole('main').locator('.ant-tag')).toHaveCount(0);
    await expect(page.getByRole('main').locator('.ant-card')).toHaveCount(1);
  });
});

// The head of the column that stays at the end did not stay with the other heads: the rows scrolled
// over it (#711).
test.describe('kepala kolom Aksi', () => {
  for (const [path, shown, answers] of [
    ['/finance/fiscal-years', 'JP/2026/01', {}],
    ['/finance/accounts', '1101', { '/api/v1/accounts': ownPages.largeChart }],
  ] as const) {
    test(`tetap utuh saat ${path} digulir`, async ({ page }) => {
      await page.setViewportSize({ width: 1366, height: 400 });
      await openAt(page, path, page.getByText(shown).first(), { ...ownPages.instead, ...answers });
      const head = page.getByRole('columnheader', { name: messages.fiscalPeriods.actionsLabel });
      await page.mouse.move(700, 250);
      await page.mouse.wheel(0, 300);
      await expect
        .poll(() => page.locator(workScrollerSelector).evaluate((box) => box.scrollTop))
        .toBeGreaterThan(0);

      const over = await head.first().evaluate((cell) => {
        const { x, y, width, height } = cell.getBoundingClientRect();
        return document.elementFromPoint(x + width / 2, y + height / 2)?.closest('th') === cell;
      });
      expect(over).toBe(true);
    });
  }
});

// Paper printed as a browser is first set up, without background graphics: a ticked box that is all
// ground is an empty one there, and a button cannot be pressed (#712).
test.describe('cetak Ctrl P halaman pengaturan dan Role', () => {
  const pages = [
    ['Persetujuan Dokumen', '/settings/approvals', messages.approvalSettings.submit],
    ['Pengaturan Perusahaan', '/settings/company', messages.companySettings.submit],
    ['Role', `/settings/roles/${roleData.sales.id}`, messages.roles.save],
  ] as const;

  for (const [name, path, save] of pages) {
    test(`${name} mencetak centangnya terbaca dan tanpa tombol`, async ({ page }) => {
      const visit = visits.find((each) =>
        name === 'Role' ? each.route === '/settings/roles/$roleId' : each.route === path,
      );
      await openAt(page, path, page.getByRole('button', { name: save }), {
        ...visit?.instead,
        ...(name === 'Role' && {
          '/api/v1/me': roleData.manager,
          [`/api/v1/roles/${roleData.sales.id}`]: roleData.worstRole,
        }),
      });

      const paper = (await sheetsOf(await page.pdf({ format: 'A4', printBackground: false }))).join(
        '\n',
      );

      expect(paper).not.toContain(save);
      await page.emulateMedia({ media: 'print' });
      await expect(
        page.getByRole('main').getByRole('button').filter({ visible: true }),
      ).toHaveCount(0);
      const boxes = await page
        .locator('main .ant-checkbox')
        .evaluateAll((all) => all.map((box) => getComputedStyle(box).printColorAdjust));
      expect(boxes.filter((adjust) => adjust !== 'exact')).toEqual([]);
    });
  }
});

// A Role's paper is read as the whole list of what it may do, whichever module is open (#754).
test('Role mencetak semua modul, bukan hanya yang sedang dibuka', async ({ page }) => {
  await openAt(
    page,
    `/settings/roles/${roleData.sales.id}`,
    page.getByRole('button', { name: messages.roles.save }),
    {
      '/api/v1/me': roleData.manager,
      [`/api/v1/roles/${roleData.sales.id}`]: roleData.sales,
    },
  );
  // What the paper must hold, read off the screen one module at a time.
  const tabs = page.getByRole('tab');
  const panel = page.getByRole('tabpanel');
  const rows: string[] = [];
  let boxesOnScreen = 0;
  for (const tab of await tabs.all()) {
    await tab.click();
    await expect(tab).toHaveAttribute('aria-selected', 'true');
    rows.push(...(await panel.locator('tbody tr > td:first-child').allInnerTexts()));
    boxesOnScreen += await panel.getByRole('checkbox').count();
  }
  expect(await tabs.count()).toBeGreaterThan(1);
  // Left on a module in the middle, which is the one to come back to.
  const open = page.getByRole('tab', { name: new RegExp(messages.nav.finance) });
  await open.click();

  const paper = (await sheetsOf(await page.pdf({ format: 'A4', printBackground: false })))
    .join('')
    .replaceAll(/\s/g, '');
  for (const row of rows) {
    expect(paper).toContain(row.replaceAll(/\s/g, ''));
  }
  // Each module's name and how much of it the Role holds, as its tab says them.
  for (const module of await tabs.allInnerTexts()) {
    expect(paper).toContain(module.replaceAll(/\s/g, ''));
  }

  // The boxes of the paper: one for every Permission, ticked where the Role holds it.
  await page.evaluate(() => window.dispatchEvent(new Event('beforeprint')));
  await page.emulateMedia({ media: 'print' });
  const boxes = page.getByRole('main').getByRole('checkbox').filter({ visible: true });
  await expect(boxes).toHaveCount(boxesOnScreen);
  await expect(boxes.and(page.locator(':checked'))).toHaveCount(roleData.sales.permissions.length);

  // The screen comes back as it was, its chosen module still open.
  await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
  await page.emulateMedia({ media: 'screen' });
  await expect(open).toHaveAttribute('aria-selected', 'true');
});

// A date read in four pieces, and a year's rows spread over two sheets (#760).
test('Tahun Fiskal mencetak tiap rentang tanggal satu baris', async ({ page }) => {
  const visit = visits.find((each) => each.route === '/finance/fiscal-years');
  await openAt(
    page,
    '/finance/fiscal-years',
    page.getByRole('columnheader', { name: messages.fiscalPeriods.datesLabel }).first(),
    visit?.instead,
  );
  await page.setViewportSize({ width: 718, height: 1000 });
  await page.emulateMedia({ media: 'print' });

  const dates = page.getByRole('main').locator('tbody tr[data-row-key] > td:nth-child(-n + 2)');
  const heights = await dates.evaluateAll((cells) =>
    cells.map((cell) => {
      const range = document.createRange();
      range.selectNodeContents(cell);
      return new Set([...range.getClientRects()].map((rect) => Math.round(rect.top))).size;
    }),
  );
  expect(heights.filter((lines) => lines !== 1)).toEqual([]);
  await expect(page.getByRole('main').locator('section').first()).toHaveCSS(
    'break-inside',
    'avoid',
  );
});

// The sheets after the first have lost the title, so each says which Role it is of (#760).
test('Role mengulang nama Role di lembar kedua dan seterusnya', async ({ page }) => {
  await openAt(
    page,
    `/settings/roles/${roleData.sales.id}`,
    page.getByRole('button', { name: messages.roles.save }),
    {
      '/api/v1/me': roleData.manager,
      [`/api/v1/roles/${roleData.sales.id}`]: roleData.sales,
    },
  );

  const sheets = await sheetsOf(await page.pdf({ format: 'A4', printBackground: false }));

  const title = messages.roles.editTitle(roleData.sales.name);
  expect(sheets.length).toBeGreaterThan(1);
  for (const sheet of sheets) {
    expect(sheet.split(title).length - 1).toBe(1);
  }
});

// On paper a button cannot be pressed (#751).
test.describe('cetak Ctrl P halaman master', () => {
  const pages = [
    ['Pelanggan', '/sales/customers/$customerId', messages.customers.submit],
    ['Vendor', '/purchasing/vendors/$vendorId', messages.vendors.submit],
    ['Pemetaan Akun', '/finance/account-mappings', messages.accountMappings.submit],
  ] as const;

  for (const [name, route, save] of pages) {
    test(`${name} mencetak tanpa tombol`, async ({ page }) => {
      const visit = visits.find((each) => each.route === route);
      if (visit === undefined) {
        throw new Error(route);
      }
      // A row's button is named after its row.
      const button = page.getByRole('button', { name: new RegExp(`^${save}`) }).first();
      await openAt(page, visit.path, button, visit.instead);

      const paper = (await sheetsOf(await page.pdf({ format: 'A4', printBackground: false }))).join(
        '\n',
      );

      expect(paper).not.toContain(save);
      await page.emulateMedia({ media: 'print' });
      await expect(
        page.getByRole('main').getByRole('button').filter({ visible: true }),
      ).toHaveCount(0);
    });
  }

  // The head of a column whose buttons are gone names an empty column (#760).
  const actionLists = [
    '/finance/accounts',
    '/finance/fiscal-years',
    '/cash-bank/accounts',
    '/sales/customers',
    '/settings/users',
  ];
  for (const route of actionLists) {
    test(`${route} mencetak tanpa kolom Aksi`, async ({ page }) => {
      const visit = visits.find((each) => each.route === route);
      if (visit === undefined) {
        throw new Error(route);
      }
      const head = page.getByRole('columnheader', { name: messages.accounts.actionsLabel });
      await openAt(page, visit.path, head.first(), visit.instead);

      const paper = (await sheetsOf(await page.pdf({ format: 'A4', printBackground: false }))).join(
        '\n',
      );

      // Not lower case: Transaksi is a word of these pages.
      expect(paper).not.toContain(messages.accounts.actionsLabel);
      // Nor does the column keep its place: the rows end where the table does.
      await page.emulateMedia({ media: 'print' });
      const short = await page
        .getByRole('main')
        .locator('tbody tr[data-row-key]')
        .first()
        .evaluate((row) => {
          const ends = [...row.children].map((cell) => cell.getBoundingClientRect().right);
          return row.getBoundingClientRect().right - Math.max(...ends);
        });
      expect(short).toBeLessThan(1);
    });
  }

  test('Bagan Akun mencetak tanpa tombol, dengan jenjang yang tetap', async ({ page }) => {
    const visit = visits.find((each) => each.route === '/finance/accounts');
    await openAt(
      page,
      '/finance/accounts',
      page.getByText('6103', { exact: true }),
      visit?.instead,
    );
    const codes = ['6000', '6100', '6101'];
    const lefts = () =>
      Promise.all(
        codes.map(
          async (code) => (await page.getByText(code, { exact: true }).boundingBox())?.x ?? 0,
        ),
      );
    await page.emulateMedia({ media: 'print' });

    await expect(page.getByRole('main').getByRole('button').filter({ visible: true })).toHaveCount(
      0,
    );
    const [root = 0, header = 0, leaf = 0] = await lefts();
    expect(header).toBeGreaterThan(root);
    expect(leaf).toBeGreaterThan(header);
    const paper = (await sheetsOf(await page.pdf({ format: 'A4', printBackground: false }))).join(
      '\n',
    );
    for (const code of codes) {
      expect(paper).toContain(code);
    }
  });

  test('Bagan Akun mencetak juga Akun di bawah jenjang yang sedang ditutup', async ({ page }) => {
    const visit = visits.find((each) => each.route === '/finance/accounts');
    const leaf = page.getByText('6103', { exact: true });
    await openAt(page, '/finance/accounts', leaf, visit?.instead);
    await page.getByRole('button', { name: messages.accounts.collapseAll }).click();
    await expect(leaf).toBeHidden();

    const paper = (await sheetsOf(await page.pdf({ format: 'A4', printBackground: false }))).join(
      '\n',
    );

    for (const code of ['6000', '6100', '6101', '6103']) {
      expect(paper).toContain(code);
    }
    // On screen the branches stay as they were closed.
    await expect(leaf).toBeHidden();
  });

  // A box of one line ends where the box does, and paper cannot be scrolled (#753).
  const address = Array.from({ length: 4 }, () => longName).join(', ');
  const company = { ...ownPages.company, address };
  // Not the words of the locked row, which is no box and was whole already.
  const chosen = account('2103', `PPN Keluaran ${unbroken}`);
  const mappings = {
    items: ownPages.mappings.items.map((mapping) =>
      mapping.code === 'PPN_OUT' ? { ...mapping, account: chosen, candidates: [chosen] } : mapping,
    ),
  };
  /** No box stands on paper: its words stand in its place. */
  const expectNoBoxes = async (page: Page) => {
    await page.emulateMedia({ media: 'print' });
    await expect(
      page
        .getByRole('main')
        .locator('input.ant-input, textarea.ant-input, .ant-select')
        .filter({ visible: true }),
    ).toHaveCount(0);
  };
  const longValues = [
    [
      'Pengaturan Perusahaan',
      '/settings/company',
      { ...ownPages.instead, '/api/v1/company-settings': company },
      [company.legal_name, address],
    ],
    [
      'Pemetaan Akun',
      '/finance/account-mappings',
      { ...ownPages.instead, '/api/v1/account-mappings': mappings },
      [`${chosen.code} — ${chosen.name}`],
    ],
    [
      'Role',
      `/settings/roles/${roleData.sales.id}`,
      {
        '/api/v1/me': roleData.manager,
        [`/api/v1/roles/${roleData.sales.id}`]: roleData.worstRole,
      },
      [roleData.worstRole.name],
    ],
  ] as const;

  // A master's page: what was typed, its Nama among it. A chosen value is Pemetaan Akun's case.
  for (const route of ['/sales/customers/$customerId', '/purchasing/vendors/$vendorId']) {
    test(`${route} mencetak isian panjang secara utuh`, async ({ page }) => {
      const visit = visits.find((each) => each.route === route);
      if (visit?.worst === undefined) {
        throw new Error(route);
      }
      await openAt(page, visit.path, page.getByRole('main').getByRole('button').first(), {
        ...visit.instead,
        ...visit.worst,
      });
      // What the boxes hold, as the screen has it.
      const held = await page
        .getByRole('main')
        .locator('input[type="text"]:not([role="combobox"]), textarea')
        .evaluateAll((boxes) => boxes.map((box) => (box as HTMLInputElement).value));
      expect(held.some((value) => value.length >= 100)).toBe(true);

      const paper = (await sheetsOf(await page.pdf({ format: 'A4', printBackground: false })))
        .join('')
        .replaceAll(/\s/g, '');

      for (const value of held) {
        expect(paper).toContain(value.replaceAll(/\s/g, ''));
      }
      await expectNoBoxes(page);
    });
  }

  for (const [name, path, instead, values] of longValues) {
    test(`${name} mencetak isian panjang secara utuh`, async ({ page }) => {
      await openAt(page, path, page.getByRole('main').getByRole('button').first(), instead);

      const paper = (await sheetsOf(await page.pdf({ format: 'A4', printBackground: false })))
        .join('')
        .replaceAll(/\s/g, '');

      for (const value of values) {
        expect(paper).toContain(value.replaceAll(/\s/g, ''));
      }
      // The row says it is not mapped; an empty box asking for an Akun says nothing on paper.
      expect(paper).not.toContain(messages.accountMappings.placeholder.replaceAll(/\s/g, ''));
      await expectNoBoxes(page);
    });
  }
});
