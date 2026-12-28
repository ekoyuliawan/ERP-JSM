/// <reference lib="dom" />
// The masters, the User dialogs, the table of a Role, and the pages with an arrangement of their own.
// What these checks are for, and what answers them: browser.ts.
import AxeBuilder from '@axe-core/playwright';
import { type Locator, type Page, expect, test } from '@playwright/test';

import { messages } from '../src/lib/messages.ts';
import { clippedText, onScreen, openAt, pageOverflow, busy, widths, wcag } from './browser.ts';
import { huge, me, unbroken } from './fixtures.ts';
import { cashAccounts } from './fixtures/responses.ts';
import * as ownPages from './fixtures/ownPages.ts';
import * as masterData from './fixtures/masters.ts';
import * as roleData from './fixtures/roles.ts';
import * as userData from './fixtures/users.ts';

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

  // AntD gives an opening dialog the focus when its animation ends, unless the focus is inside it by
  // then: a question asked sooner than a person can would lose the focus to the dialog.
  const opened = (dialog: Locator) =>
    dialog.evaluate(async (element) => {
      await Promise.all(element.getAnimations().map((each) => each.finished));
    });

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
      await opened(theirs);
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
          // Down to its row only: a scroll sideways would hide what this looks for.
          await button.evaluate((element) => {
            window.scrollBy(0, element.getBoundingClientRect().top - window.innerHeight / 2);
          });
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
      await expect(page.getByRole('cell').getByText(text.empty)).toBeVisible();
      expect(await pageOverflow(page)).toBeLessThanOrEqual(0);
      expect(await violations(page)).toEqual([]);
    }
  });

  for (const { path, text } of masters) {
    test(`baris ${text.title} setinggi 49px`, async ({ page }) => {
      await openMaster(page, path, 1440, answers(short));
      const box = await rowsIn(page).first().boundingBox();
      expect(Math.round(box?.height ?? 0)).toBe(49);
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
