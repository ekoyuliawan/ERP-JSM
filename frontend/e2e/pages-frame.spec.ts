/// <reference lib="dom" />
// The frame and what every page shares: login, contrast, motion, the dialogs a key opens, and
// the sweep of every route.
// What these checks are for, and what answers them: browser.ts.
import { readFileSync } from 'node:fs';

import AxeBuilder from '@axe-core/playwright';
import { type Locator, type Page, expect, test } from '@playwright/test';

import { messages } from '../src/lib/messages/index.ts';
import {
  answer,
  answerHealth,
  brokenFigures,
  clippedText,
  faintPlaceholders,
  moving,
  open,
  openAt,
  worsened,
  pageOverflow,
  scrolledDown,
  printInArial,
  still,
  busy,
  widths,
  wcag,
} from './browser.ts';
import * as masterData from './fixtures/masters.ts';
import * as searchData from './fixtures/search.ts';
import { line, me, posted, submitted, unbroken, user } from './fixtures.ts';
import { visits } from './visits.ts';
import * as ownPages from './fixtures/ownPages.ts';
import * as printedData from './fixtures/printed.ts';
import { reconciliationAnswers } from './fixtures/reconciliation.ts';
import * as recordData from './fixtures/records.ts';
import { sheetsOf } from './pdf.ts';
import * as reportData from './fixtures/reports.ts';
import { cashAccounts, holding } from './fixtures/responses.ts';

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

  test('isinya satu bagian utama, dan tombolnya cukup besar untuk ditunjuk', async ({ page }) => {
    await openLogin(page);
    const rules = ['landmark-one-main', 'region', 'target-size'];
    expect((await new AxeBuilder({ page }).withRules(rules).analyze()).violations).toEqual([]);
  });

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
    expect(new Set(loaded)).toEqual(new Set(['Instrument Sans Variable']));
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

  // Faded to 0,65 the yellow button's words read at about 4:1.
  test('tulisan tombol yang sedang sibuk tetap terbaca, paling sedikit 4,5:1', async ({ page }) => {
    await open(page, '/login');
    await page.route('**/api/v1/auth/login', () => undefined);
    await page.getByLabel(messages.auth.emailLabel).fill(user.email);
    await page.getByLabel(messages.auth.passwordLabel, { exact: true }).fill('kata-sandi-uji');
    await submit(page).click();
    await expect(page.locator('form').getByRole('img', { name: messages.busy })).toBeVisible();

    await expect(page.locator('form button[type="submit"]')).toHaveCSS('opacity', '1');
    const contrast = await new AxeBuilder({ page })
      .include('form button[type="submit"]')
      .withRules(['color-contrast'])
      .analyze();
    expect(contrast.violations).toEqual([]);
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

  // Made-up logos: the client's own never enters this repository.
  const drawn = (width: number, height: number) =>
    `<svg xmlns="http://www.w3.org/2000/svg" width="${String(width)}" height="${String(height)}">` +
    `<rect width="100%" height="100%" fill="#1c5dbe"/></svg>`;

  /** Opens the page with the brand's answer held until the returned function is called. */
  async function openBeforeBrand(page: Page, name: string, logo?: string) {
    await still(page);
    await answer(page, {});
    let release: () => void = () => undefined;
    const held = new Promise<boolean>((resolve) => {
      release = () => {
        resolve(true);
      };
    });
    const brand = { legal_name: name, ...(logo === undefined ? {} : { logo_version: '1' }) };
    await page.route('**/api/v1/sign-in-brand', async (route) => {
      await held;
      await route.fulfill({ json: brand });
    });
    await page.route('**/api/v1/sign-in-brand/logo*', (route) =>
      route.fulfill({ contentType: 'image/svg+xml', body: logo ?? '' }),
    );
    await page.goto('/login');
    await expect(submit(page)).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    return release;
  }

  // Two columns of a short laptop and of a narrow window, and one column.
  const signInWindows = [
    { width: 1366, height: 650 },
    { width: 1024, height: 800 },
    { width: 800, height: 600 },
  ];
  for (const [kind, logo] of [
    ['logo lebar', drawn(1200, 120)],
    ['logo tinggi', drawn(120, 1200)],
    ['tanpa logo', undefined],
  ] as const) {
    test(`tanda perusahaan ${kind} dan nama 100 huruf utuh, tanpa menggeser form`, async ({
      page,
    }) => {
      for (const size of signInWindows) {
        await page.setViewportSize(size);
        await page.unrouteAll();
        const release = await openBeforeBrand(page, unbroken, logo);
        const before = await submit(page).boundingBox();

        release();
        await expect(page.getByText(unbroken)).toBeVisible();
        const picture = page.locator('main img');
        await expect(picture).toHaveCount(logo === undefined ? 0 : 1);
        if (logo !== undefined) {
          await expect(picture).toBeVisible();
          const inside = await picture.evaluate((image) => {
            const own = image.getBoundingClientRect();
            const tile = image.parentElement?.getBoundingClientRect();
            return (
              tile !== undefined &&
              own.left >= tile.left &&
              own.right <= tile.right &&
              own.height <= tile.height
            );
          });
          expect(inside).toBe(true);
        }

        expect(await submit(page).boundingBox()).toEqual(before);
        expect(await pageOverflow(page)).toBeLessThanOrEqual(0);
        expect(await clippedText(page)).toEqual([]);
      }
    });
  }

  test('tombol kuningnya selebar isian, 16px di bawah isian terakhir', async ({ page }) => {
    await openLogin(page);
    const password = await page.locator('form .ant-input-affix-wrapper').boundingBox();
    const button = await submit(page).boundingBox();

    expect(button?.width).toBe(password?.width);
    expect((button?.y ?? 0) - ((password?.y ?? 0) + (password?.height ?? 0))).toBe(16);
  });

  test('ganti password wajib memakai lembar yang sama', async ({ page }) => {
    await open(page, '/', { '/api/v1/me': { ...me, must_change_password: true } });
    const change = page.getByRole('button', { name: messages.password.submit });
    await change.click();
    await expect(page.locator('.ant-form-item-explain').first()).toBeVisible();
    await expect(page.locator('.ant-form-item-explain')).toHaveCount(3);

    await expect(page.locator('.ant-card-body')).toHaveCSS('padding', '32px');
    const boxes = await page.locator('form').evaluate((form) => {
      const at = (selector: string) =>
        [...form.querySelectorAll(selector)].map((box) => box.getBoundingClientRect());
      const [current] = at('.ant-input-affix-wrapper');
      const [, complaint] = at('.ant-form-item-explain');
      const [hint] = at('.ant-form-item-extra');
      const [logout] = at('button[type="button"]:has(svg):not(.ant-input-suffix button)').slice(-1);
      const [submit] = at('button[type="submit"]');
      return {
        widths: [current.width, submit.width, logout.width],
        underComplaint: hint.top - complaint.bottom,
        logoutBelow: logout.top > submit.bottom,
      };
    });
    expect(new Set(boxes.widths).size).toBe(1);
    expect(boxes.underComplaint).toBe(4);
    expect(boxes.logoutBelow).toBe(true);
  });

  // No room is kept for a name of five lines: a phone only has to show it whole.
  test('pada 320px nama 100 huruf turun baris, tidak meluapkan halaman', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    const release = await openBeforeBrand(page, unbroken);
    release();
    await expect(page.getByText(unbroken)).toBeVisible();

    expect(await pageOverflow(page)).toBeLessThanOrEqual(0);
    expect(await clippedText(page)).toEqual([]);
  });

  test('lembarnya berjarak 32px, dan pesan salah tidak menempel ke yang sesudahnya', async ({
    page,
  }) => {
    await openLogin(page);
    await expect(page.locator('.ant-card-body')).toHaveCSS('padding', '32px');
    const email = page.getByLabel(messages.auth.emailLabel);
    const before = await email.boundingBox();
    await submit(page).click();
    await expect(page.getByText(messages.auth.passwordRequired)).toBeVisible();
    // The sheet grows downwards: what was typed in stays under the eye and the pointer.
    expect(await email.boundingBox()).toEqual(before);

    const boxes = await page.locator('form').evaluate((form) => {
      const at = (selector: string) =>
        [...form.querySelectorAll(selector)].map((box) => box.getBoundingClientRect());
      const [email, password] = at('.ant-input-affix-wrapper, input#login-email');
      const [emailError, passwordError] = at('.ant-form-item-explain');
      const [, passwordLabel] = at('label');
      const [button] = at('button[type="submit"]');
      const gap = (above?: DOMRect, below?: DOMRect) => (below?.top ?? 0) - (above?.bottom ?? 0);
      return {
        underIsian: [gap(email, emailError), gap(password, passwordError)],
        overNext: [gap(emailError, passwordLabel), gap(passwordError, button)],
      };
    });
    expect(boxes.underIsian).toEqual([4, 4]);
    for (const room of boxes.overNext) {
      expect(room).toBeGreaterThanOrEqual(12);
    }
  });

  test('tampil seperti gambar acuan', async ({ page }) => {
    await page.setViewportSize({ width: 1200, height: 800 });
    await openLogin(page);
    await expect(page).toHaveScreenshot('login.png', { animations: 'disabled' });
  });
});

// A dialog is what moves most: it must stand still and still open and close.
test('dialog tetap terbuka dan tertutup saat perangkat meminta kurangi gerak', async ({ page }) => {
  await open(page, '/finance/tax-codes', masterData.answers(masterData.short));
  await page.getByRole('button', { name: messages.taxCodes.add }).click();
  const dialog = page.getByRole('dialog', { name: messages.taxCodes.addTitle });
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

  await page.getByRole('button', { name: messages.documentList.filter, exact: true }).click();
  await page.getByRole('combobox', { name: messages.statusFilter.label }).click();
  await expect(page.locator('.ant-select-dropdown')).toBeInViewport();
  await page.keyboard.press('Escape');

  await page.getByRole('button', { name: /^Tanggal faktur: / }).click();
  await page.getByLabel(messages.salesInvoices.invoiceDateFromLabel).click();
  await expect(page.locator('.ant-picker-dropdown')).toBeInViewport();
});

// A plain button takes no font from what it stands in, and the month and year over a calendar are
// two of them (#777).
test('semua teks kalender memakai huruf aplikasi', async ({ page }) => {
  await open(page, '/sales/invoices');
  await page.getByRole('button', { name: /^Tanggal faktur: / }).click();
  await page.getByLabel(messages.salesInvoices.invoiceDateFromLabel).click();
  const calendar = page.locator('.ant-picker-dropdown');
  await expect(calendar).toBeInViewport();
  const others = () =>
    calendar.evaluate((box) =>
      [...box.querySelectorAll('*')]
        .filter(
          (element) =>
            [...element.childNodes].some(
              (node) => node.nodeType === Node.TEXT_NODE && node.textContent?.trim() !== '',
            ) && !getComputedStyle(element).fontFamily.includes('Instrument Sans'),
        )
        .map((element) => `${element.textContent}: ${getComputedStyle(element).fontFamily}`),
    );
  expect(await others()).toEqual([]);

  // The months and the years have headings of their own.
  await calendar.locator('.ant-picker-month-btn').first().click();
  expect(await others()).toEqual([]);
  await calendar.locator('.ant-picker-year-btn').first().click();
  expect(await others()).toEqual([]);
});

// Leaving the input accepts what was typed and turns the calendar to it, so a click on the
// calendar must not leave it.
test('hari yang diklik di kalender menang atas ketikan yang belum diterima', async ({ page }) => {
  await open(page, '/sales/invoices');
  await page.getByRole('button', { name: /^Tanggal faktur: / }).click();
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

// The frame every page behind a Session shares: the rail with its panels, and the bar. Seen
// here on a detail page, which shows all of it.
test.describe('kerangka halaman', () => {
  const nav = messages.nav;
  const modules = [
    nav.sales,
    nav.purchasing,
    nav.cashAndBank,
    nav.finance,
    nav.reports,
    nav.settings,
  ];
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

  for (const [width, height] of [
    [1440, 900],
    [1280, 600],
    [1024, 800],
  ] as const) {
    test(`semua entri menu terjangkau dan utuh pada ${String(width)} × ${String(height)}`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height });
      await openDetail(page);

      // Every module at once, without scrolling the rail.
      const entries = [
        menu(page).getByRole('link', { name: nav.home, exact: true }),
        ...modules.map((module) => menu(page).getByRole('button', { name: module })),
      ];
      for (const entry of entries) {
        await expect(entry).toBeInViewport({ ratio: 1 });
      }
      expect(await outside(menu(page))).toEqual([]);
      for (const module of modules) {
        await menu(page).getByRole('button', { name: module }).click();
        const panel = menu(page).getByRole('group', { name: module });
        await expect(panel).toBeInViewport({ ratio: 1 });
        expect(await outside(panel)).toEqual([]);
        await page.keyboard.press('Escape');
      }
      const banner = page.getByRole('banner').first();
      expect(await outside(banner)).toEqual([]);
      // The bar is one row.
      expect((await banner.boundingBox())?.height).toBe(48);
      expect(await pageOverflow(page)).toBeLessThanOrEqual(0);
    });
  }

  for (const width of widths) {
    test(`menu dan remah roti lolos axe WCAG A/AA pada ${String(width)}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      await openDetail(page);
      await menu(page).getByRole('button', { name: nav.sales }).click();
      await expect(menu(page).getByRole('group', { name: nav.sales })).toBeVisible();

      const results = await new AxeBuilder({ page })
        .include('header')
        .include(`nav[aria-label="${nav.menu}"]`)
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
      .getByRole('link', { name: nav.home, exact: true });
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

  test('hanya modul yang dibuka yang ditandai di rel', async ({ page }) => {
    await openDetail(page);
    const open = menu(page).getByRole('button', { name: nav.sales });
    const other = menu(page).getByRole('button', { name: nav.purchasing });

    // A lavender tile with purple on it, softer than the company's white one above it, and no
    // shape of another colour behind the icon.
    await expect(open).toHaveCSS('background-color', 'rgb(207, 195, 245)');
    await expect(open).toHaveCSS('color', 'rgb(71, 39, 159)');
    await expect(open.locator('svg')).toHaveCount(1);
    await expect(other).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
    await expect(other).toHaveCSS('color', 'rgb(207, 199, 224)');

    // Focused from the keyboard, a dark line parts the yellow ring from the tile.
    await other.focus();
    await page.keyboard.press('Shift+Tab');
    await expect(open).toBeFocused();
    await expect(open).toHaveCSS('box-shadow', 'rgb(34, 24, 56) 0px 0px 0px 2px inset');
  });

  test('remah roti membuka panel modulnya di halaman yang terbuka', async ({ page }) => {
    await openDetail(page);
    const trail = page.getByRole('navigation', { name: nav.breadcrumb });

    await trail.getByRole('button', { name: nav.sales }).click();
    const panel = menu(page).getByRole('group', { name: nav.sales });
    await expect(panel.getByRole('link', { name: nav.salesInvoices, exact: true })).toBeFocused();
    await page.keyboard.press('Escape');

    await expect(panel).toBeHidden();
    await expect(menu(page).getByRole('button', { name: nav.sales })).toBeFocused();
  });

  const openLongForm = async (page: Page) => {
    await page.setViewportSize({ width: 1024, height: 600 });
    await openAt(
      page,
      '/settings/company',
      page.getByRole('button', { name: messages.companySettings.submit }),
      ownPages.instead,
    );
  };

  // The page scrolls in a box of its own, which the keys must reach with nothing in focus.
  test('halaman yang baru dimuat digulir dengan papan ketik', async ({ page }) => {
    await openLongForm(page);
    await expect(page.locator(':focus')).toHaveCount(0);

    await page.keyboard.press('PageDown');

    await expect.poll(() => scrolledDown(page)).toBeGreaterThan(100);
  });

  test('Page Down menggulir isi juga dari bilah atas, yang tetap berfokus', async ({ page }) => {
    await openLongForm(page);
    const help = page.getByRole('button', { name: messages.help.title });
    await help.focus();
    await page.keyboard.press('PageDown');
    await expect.poll(() => scrolledDown(page)).toBeGreaterThan(100);
    await expect(help).toBeFocused();
  });

  const openLongList = async (page: Page) => {
    await page.setViewportSize({ width: 1280, height: 600 });
    const { path, worst } = visits.find(({ route }) => route === '/sales/invoices') ?? {};
    await openAt(page, path ?? '', page.locator('tbody a').first(), worst);
    await expect(page.locator(busy)).toHaveCount(0);
  };

  test('daftar panjang hanya menggulir isinya, bukan rel dan bilahnya', async ({ page }) => {
    await openLongList(page);
    await page.getByRole('main').hover();
    await page.mouse.wheel(0, 20_000);
    await expect.poll(() => scrolledDown(page)).toBeGreaterThan(500);
    // Its title and its bar stand still too.
    expect(await page.getByRole('main').evaluate((main) => main.scrollTop)).toBe(0);

    const { scrollHeight, clientHeight } = await page.evaluate(() => ({
      scrollHeight: document.documentElement.scrollHeight,
      clientHeight: document.documentElement.clientHeight,
    }));
    expect(scrollHeight).toBe(clientHeight);
  });

  test('Kembali ke daftar membuka baris yang tadi ditinggalkan', async ({ page }) => {
    await openLongList(page);
    const row = page.locator('tbody a').nth(30);
    await row.scrollIntoViewIfNeeded();
    const left = await scrolledDown(page);
    expect(left).toBeGreaterThan(500);
    await row.click();
    await expect(page).not.toHaveURL(/\/sales\/invoices$/);
    await expect.poll(() => scrolledDown(page)).toBe(0);

    await page.goBack();

    await expect(row).toBeVisible();
    await expect.poll(() => scrolledDown(page)).toBe(left);
  });

  test('panel tertutup saat jendela sempat lebih sempit dari 1024px', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await openDetail(page);
    await menu(page).getByRole('button', { name: nav.sales }).click();
    const panel = page.getByRole('group', { name: nav.sales });
    await expect(panel).toBeVisible();

    await page.setViewportSize({ width: 900, height: 800 });
    await expect(page.getByRole('button', { name: nav.menuButton })).toBeVisible();
    await page.setViewportSize({ width: 1280, height: 800 });

    await expect(menu(page).getByRole('button', { name: nav.sales })).toBeVisible();
    await expect(panel).toBeHidden();
  });

  test('tampil seperti gambar acuan', async ({ page }) => {
    await page.setViewportSize({ width: 1200, height: 800 });
    await openDetail(page);
    // Only the frame: the content beside it is redrawn by the tickets of each kind of page.
    await expect(page.getByRole('banner').first()).toHaveScreenshot('bilah-atas.png', {
      animations: 'disabled',
    });
    await expect(menu(page)).toHaveScreenshot('rel-menu.png', { animations: 'disabled' });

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
  // Beside the page, or a drawer over one too narrow to have it beside.
  const list = (page: Page) =>
    page
      .getByRole('complementary', { name: messages.help.title })
      .or(page.getByRole('dialog', { name: messages.help.title }));
  const openList = (page: Page) =>
    openAt(
      page,
      '/sales/customers',
      page.getByRole('link', { name: messages.masterRecords.editRow('SINAR') }),
    );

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
      const beside = await new AxeBuilder({ page })
        .include(width < 1024 ? '[role="dialog"]' : 'aside')
        .withTags(wcag)
        .analyze();
      expect(beside.violations).toEqual([]);
      expect(await clippedText(page)).toEqual([]);
    });
  }

  for (const width of widths) {
    test(`hasil cari dokumen lolos axe dan nomor serta jumlahnya utuh pada ${String(width)}px`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 600 });
      // Nama 100 karakter tanpa spasi dan jumlah 13 digit.
      await openAt(
        page,
        '/sales/customers',
        page.getByRole('link', { name: messages.masterRecords.editRow('SINAR') }),
        { '/api/v1/search': worsened(searchData.found, '') },
      );
      await page.keyboard.press('Control+k');
      await search(page).fill('cakra');
      const dialog = page.getByRole('dialog', { name: messages.search.title });
      const documents = dialog.getByRole('option', { name: /INV\/2026/ });
      await expect(documents).toHaveCount(3);

      const violations = await new AxeBuilder({ page })
        .include('[role="dialog"]')
        .withTags(wcag)
        .analyze();
      expect(violations.violations).toEqual([]);
      // Kotak daftar tidak bergulir menyamping, dan nomor maupun jumlah tidak dipotong.
      expect(await pageOverflow(page)).toBe(0);
      const cut = await dialog.getByRole('option').evaluateAll((options) =>
        options.flatMap((option) => {
          const box = option.getBoundingClientRect();
          return [...option.querySelectorAll('span')]
            .filter((part) => /^([A-Z]+[-/][A-Z0-9/]+|[\d.]+,\d+)$/.test(part.textContent))
            .filter(
              (part) =>
                part.scrollWidth > part.clientWidth + 1 ||
                part.getBoundingClientRect().right > box.right,
            )
            .map((part) => part.textContent);
        }),
      );
      expect(cut).toEqual([]);

      // Nama yang terpotong utuh di kaki jendela bagi baris yang dipilih.
      const party = dialog.getByRole('option', { name: new RegExp(unbroken) }).first();
      await expect(party).toHaveAttribute('aria-selected', 'true');
      const whole = dialog.locator('[data-whole-words]');
      await expect(whole).toContainText(unbroken);
      expect(await whole.evaluate((each) => each.scrollHeight - each.clientHeight)).toBe(0);
      // A Faktur says its kind before the name, which then has less of the two lines.
      await search(page).press('ArrowDown');
      await expect(whole).toContainText(unbroken);
      expect(await whole.evaluate((each) => each.scrollHeight - each.clientHeight)).toBe(0);
    });
  }

  // Baris yang dipilih dulu melipat teksnya, dan semua di bawahnya turun 31px (#709).
  for (const width of [1280, 1366, 1440]) {
    test(`memilih hasil cari yang namanya terpotong tidak menggeser daftar pada ${String(width)}px`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 650 });
      const name = 'PT Graha Properti Utama Mandiri Sejahtera';
      await openAt(
        page,
        '/sales/customers',
        page.getByRole('link', { name: messages.masterRecords.editRow('SINAR') }),
        {
          '/api/v1/search': {
            ...searchData.found,
            documents: searchData.found.documents.map((each) => ({
              ...each,
              subject: name,
              total: '332445000',
            })),
          },
        },
      );
      await page.keyboard.press('Control+k');
      await search(page).fill('cakra');
      const dialog = page.getByRole('dialog', { name: messages.search.title });
      const options = dialog.getByRole('option');
      await expect(dialog.getByRole('option', { name: /INV\/2026/ })).toHaveCount(3);
      const places = () =>
        options.evaluateAll((all) =>
          all.map((each) => {
            const { top, height } = each.getBoundingClientRect();
            return [Math.round(top + (each.closest('[role="listbox"]')?.scrollTop ?? 0)), height];
          }),
        );
      const before = await places();
      expect(new Set(before.map(([, height]) => height))).toEqual(new Set([36]));
      const foot = dialog.locator('[data-whole-words]');
      const footTop = (await foot.boundingBox())?.y;

      // The second and third rows are Faktur, whose words are longer than their row.
      for (let pressed = 1; pressed <= 3; pressed += 1) {
        await search(page).press('ArrowDown');
        await expect(options.nth(pressed)).toHaveAttribute('aria-selected', 'true');
        expect(await places()).toEqual(before);
        expect((await foot.boundingBox())?.y).toBe(footTop);
      }
      await expect(foot).toContainText(name);
    });
  }

  test('pencarian terbuka di atas dialog, dan fokus kembali ke isian asalnya', async ({ page }) => {
    await openAt(
      page,
      '/finance/tax-codes',
      page.getByRole('heading', { level: 1 }),
      masterData.answers(masterData.short),
    );
    await page.getByRole('button', { name: messages.taxCodes.add }).click();
    const name = page
      .getByRole('dialog', { name: messages.taxCodes.addTitle })
      .getByLabel(messages.taxCodes.nameLabel, { exact: true });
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

    await expect(page.getByRole('button', { name: messages.unsavedChanges.stay })).toBeHidden();
    await expect(name).toBeFocused();
    await expect(name).toHaveValue('PT Baru');
    await expect(page).toHaveURL(/\/finance\/tax-codes$/);
  });

  // An opening animation is drawn first as it starts, and a busy machine holds it there for some
  // frames: the button must already be where it ends, or it leaves the pointer between the press
  // and the release and the click is lost (#723).
  test('jawaban yang diklik saat kotak tanya baru muncul tetap diterima', async ({ page }) => {
    await openAt(
      page,
      '/finance/tax-codes',
      page.getByRole('heading', { level: 1 }),
      masterData.answers(masterData.short),
    );
    await page.getByRole('button', { name: messages.taxCodes.add }).click();
    const form = page.getByRole('dialog', { name: messages.taxCodes.addTitle });
    const name = form.getByLabel(messages.taxCodes.nameLabel, { exact: true });
    await name.fill('PT Baru');
    await expect(form).not.toHaveClass(/ant-zoom/);
    await page.addStyleTag({
      content: '.ant-zoom-appear-active { animation-delay: 60s !important; }',
    });
    await page.evaluate(() => {
      window.addEventListener(
        'mousedown',
        () => {
          for (const animation of document.getAnimations()) {
            animation.finish();
          }
        },
        { capture: true, once: true },
      );
    });

    await name.press('Escape');
    const stay = page.getByRole('button', { name: messages.unsavedChanges.stay });
    await expect(page.getByRole('dialog').filter({ has: stay })).toHaveClass(
      /ant-zoom-appear-active/,
    );
    await stay.click();

    await expect(stay).toBeHidden();
    await expect(name).toBeFocused();
  });

  test('pencarian menutupi konfirmasi Posting yang sedang terbuka', async ({ page }) => {
    await openAt(page, `/sales/invoices/${submitted.id}`, page.getByRole('heading', { level: 1 }));
    await page
      .getByRole('button', {
        name: messages.sourceDocument(messages.salesInvoices.title).post,
        exact: true,
      })
      .click();
    const question = page.getByRole('dialog');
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

  // The longest form there is: 60 lines and 13-digit amounts, under Bantuan.
  for (const width of [1024, 1366]) {
    test(`Bantuan tidak menutup tombol simpan pada ${String(width)}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      const { path, worst } =
        visits.find(
          ({ route, state }) =>
            route === '/sales/invoices/$salesInvoiceId/edit' && state === undefined,
        ) ?? {};
      const save = page.getByRole('button', { name: messages.documentForm.save });
      await openAt(page, path ?? '', page.getByRole('heading', { level: 1 }), worst);
      // Sixty lines take a while to draw.
      await expect(save).toBeVisible({ timeout: 30_000 });
      await expect(page.locator(busy)).toHaveCount(0);

      await page.getByRole('button', { name: messages.help.title }).click();
      await expect(list(page)).toBeFocused();

      // The form's bar lies over the panel: a click still reaches the button.
      await save.click({ trial: true });
      await expect(list(page)).toBeVisible();
      expect(await pageOverflow(page)).toBe(0);
      expect(
        await page.getByRole('main').evaluate((main) => main.scrollWidth - main.clientWidth),
      ).toBe(0);
    });
  }

  // What the panel beside the page once crushed to "J.." (#645).
  test('Bantuan pada 1366px tidak menyempitkan form, dan mundur dari isian di baliknya', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1366, height: 650 });
    await openAt(page, '/sales/invoices/new', page.getByRole('heading', { level: 1 }));
    await expect(page.locator(busy)).toHaveCount(0);
    const widths = () =>
      page
        .getByRole('main')
        .locator('thead th')
        .evaluateAll((heads) => heads.map((head) => head.getBoundingClientRect().width));
    const before = await widths();

    await page.getByRole('button', { name: messages.help.title }).click();
    await expect(list(page)).toBeFocused();
    expect(await widths()).toEqual(before);

    // A field in sight leaves it open, and one under it closes it without losing the focus.
    await page.getByRole('main').getByRole('combobox').first().focus();
    await expect(list(page)).toBeVisible();
    const notes = page.getByRole('button', { name: messages.salesInvoices.notesLabel });
    await notes.focus();
    await expect(list(page)).toBeHidden();
    await expect(notes).toBeFocused();
  });

  // The head of a document stays in place too, and once lay over the panel's own.
  test('Bantuan di halaman detail pada 1366px bisa ditutup dengan tombolnya', async ({ page }) => {
    await page.setViewportSize({ width: 1366, height: 650 });
    const { path, instead } =
      visits.find(({ route }) => route === '/sales/invoices/$salesInvoiceId') ?? {};
    await openAt(page, path ?? '', page.getByRole('heading', { level: 1 }), instead);
    await expect(page.locator(busy)).toHaveCount(0);

    await page.getByRole('button', { name: messages.help.title }).click();
    await list(page).getByRole('button', { name: messages.help.close }).click();

    await expect(list(page)).toBeHidden();
  });

  test('Bantuan pada 1920px berdiri di samping halaman', async ({ page }) => {
    await page.setViewportSize({ width: 1920, height: 950 });
    await openList(page);

    await page.getByRole('button', { name: messages.help.title }).click();

    const panel = await list(page).boundingBox();
    const main = await page.getByRole('main').boundingBox();
    expect((main?.x ?? 0) + (main?.width ?? 0)).toBeLessThanOrEqual(panel?.x ?? 0);
  });

  test('laci Bantuan utuh pada 320px', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await openAt(page, '/sales/customers', page.getByRole('heading', { level: 1 }));

    await page.getByRole('button', { name: messages.help.title }).click();
    await expect(list(page)).toBeVisible();

    const { violations } = await new AxeBuilder({ page })
      .include('[role="dialog"]')
      .withTags(wcag)
      .analyze();
    expect(violations).toEqual([]);
    const sideways = await list(page)
      .locator('.ant-drawer-body')
      .evaluate((body) => body.scrollWidth - body.clientWidth);
    expect(sideways).toBe(0);
  });

  for (const width of [320, 1200]) {
    test(`kotak masuk lagi utuh pada ${String(width)}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 640 });
      const email = `${'a'.repeat(60)}@${'b'.repeat(30)}.co.id`;
      await openAt(page, '/sales/customers', page.getByRole('heading', { level: 1 }), {
        '/api/v1/me': { ...me, email },
      });
      await expect(page.locator(busy)).toHaveCount(0);
      // The Session ends: what the list asks next is refused.
      await page.route('**/api/v1/customers?*', (route) =>
        route.fulfill({
          status: 401,
          contentType: 'application/problem+json',
          body: JSON.stringify({
            type: 'about:blank',
            title: 'Unauthorized',
            status: 401,
            code: 'UNAUTHENTICATED',
          }),
        }),
      );
      await page.locator('label', { hasText: messages.statusFilter.inactive }).click();

      const dialog = page.getByRole('dialog', { name: messages.sessionExpired.title });
      await expect(dialog.getByLabel(messages.auth.passwordLabel)).toBeFocused();
      const { violations } = await new AxeBuilder({ page })
        .include('[role="dialog"]')
        .withTags(wcag)
        .analyze();
      expect(violations).toEqual([]);
      expect(await pageOverflow(page)).toBe(0);
      for (const button of await dialog.getByRole('button').all()) {
        await expect(button).toBeInViewport({ ratio: 1 });
      }
    });
  }

  test('daftar pintasan dibuka dari menu User dan fokus kembali ke tombolnya', async ({ page }) => {
    await openList(page);
    const account = page.getByRole('button', { name: new RegExp(`^${user.email},`) });

    await account.click();
    await page.getByRole('menuitem', { name: messages.help.title }).click();
    await expect(list(page)).toBeVisible();
    await page.keyboard.press('Escape');

    await expect(list(page)).toBeHidden();
    await expect(account).toBeFocused();
  });

  test('daftar pintasan dari tombol bantuan mengembalikan fokus ke tombolnya', async ({ page }) => {
    await openList(page);
    const help = page.getByRole('button', { name: messages.help.title });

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

test.describe('nama User 100 karakter tanpa spasi', () => {
  const name = 'W'.repeat(100);
  const by = { ...user, name };
  // Two Roles, the first as long as a Role's name may be.
  const role = 'R'.repeat(100);
  const roles = [role, 'Kasir'].map((each, at) => ({
    id: `0190f1d2-0000-7000-8000-0000000d000${String(at + 1)}`,
    name: each,
    is_system: false,
  }));
  const held = messages.nav.rolesHeld(role, 1);
  const instead = {
    '/api/v1/me': { ...me, name, roles },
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
      await expect(page.getByRole('main').getByText(name).first()).toBeVisible();
      expect(await pageOverflow(page)).toBe(0);

      await page.getByRole('button', { name }).click();

      await expect(page.getByRole('menu')).toBeVisible();
      await expect(page.getByRole('menu').getByText(me.email)).toBeVisible();
      await expect(page.getByRole('menu').getByText(held)).toBeVisible();
      // The bar has room for the start of the name and Role, from 1200px on; the menu spells
      // them out.
      expect(await clippedText(page)).toEqual(width >= 1200 ? [name, held] : []);
      expect(await pageOverflow(page)).toBe(0);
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
// desktop widths, and the latter in every window it is used in. Lists, details and edit forms hold the worst data; a print holds ordinary data,
// since paper has one width. The pages and their answers are in visits.ts, and the last test holds
// that list to the router.
test.describe('setiap halaman', () => {
  // The rest of the windows the application is used in (#540): a short laptop to a large screen.
  const otherWindows = [
    [1280, 600],
    [1366, 768],
    [1440, 900],
    [1920, 950],
  ] as const;
  for (const { route, path, state, instead, worst, checkedWorst } of visits) {
    const name = state === undefined ? route : `${route} (${state})`;
    test(`${name} lolos axe dan tidak bergulir ke samping`, async ({ page }) => {
      // axe reads a form of 60 lines twice, some 13 seconds each time on a busy machine.
      test.slow(route.endsWith('/edit'));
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
      // Paper has one width.
      for (const [width, height] of route.startsWith('/print/') ? [] : otherWindows) {
        await page.setViewportSize({ width, height });
        await expect(loaded).toBeVisible();
        expect
          .soft(await pageOverflow(page), `meluap pada ${String(width)} × ${String(height)}`)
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
      // A print is a table of lines or, like the Kuitansi, a list of facts.
      await expect(page.locator('td, dd').first()).toBeVisible();
      await expect(page.locator(busy)).toHaveCount(0);
      await printInArial(page);
      await page.emulateMedia({ media: 'print' });
      const landscape = (await page.locator('style').allTextContents()).some((css) =>
        css.includes('size: A4 landscape'),
      );
      const width = landscape ? paper.landscape : paper.portrait;
      await page.setViewportSize({ width, height: 800 });

      // Six columns of 13 digits leave Umur Piutang and Umur Utang no name to turn: the browser
      // shrinks the page to the paper, which it does whole while the page is only a little too wide.
      const spare = route.endsWith('-aging') ? width * 0.15 : 0;
      expect(await pageOverflow(page)).toBeLessThanOrEqual(spare);
      expect(await brokenFigures(page)).toEqual([]);
    });
  }

  for (const { route, path, worst } of visits.filter((visit) =>
    visit.route.startsWith('/print/'),
  )) {
    test(`${route} dengan data terburuk: lembar lanjutan menyebut cetakannya`, async ({ page }) => {
      await page.setViewportSize({ width: paper.portrait, height: 800 });
      await open(page, path, worst);
      await expect(page.locator('td, dd').first()).toBeVisible();
      await expect(page.locator(busy)).toHaveCount(0);
      await printInArial(page);
      const title = await page.locator('.printed-report h1').first().textContent();

      const [, ...later] = await sheetsOf(await page.pdf({ preferCSSPageSize: true }));

      const named = (title ?? '').toLowerCase();
      expect(named).not.toBe('');
      expect(later.filter((sheet) => !sheet.toLowerCase().includes(named))).toEqual([]);
    });
  }

  test('dua Faktur yang dicetak sekaligus masing-masing mulai di lembar baru', async ({ page }) => {
    const print = visits.find((visit) => visit.route === '/print/documents');
    expect(print).toBeDefined();
    await page.setViewportSize({ width: paper.portrait, height: 800 });
    // The same short Faktur twice over, which one sheet would hold.
    const one = `/api/v1/sales-invoices/${posted.id}`;
    const second = '0190f1d2-0000-7000-8000-00000000f0aa';
    // A Draf only a hand-written address names takes no sheet, not even the first one.
    const draft = '0190f1d2-0000-7000-8000-00000000f0bb';
    const ids = [draft, posted.id, second];
    await open(page, `/print/documents?type=SALES_INVOICE&ids=${JSON.stringify(ids)}`, {
      [one]: posted,
      [`/api/v1/sales-invoices/${second}`]: { ...posted, id: second },
      [`/api/v1/sales-invoices/${draft}`]: { ...posted, id: draft, status: 'DRAFT' },
    });
    await expect(page.locator('.printed-report td').first()).toBeVisible();
    await expect(page.locator(busy)).toHaveCount(0);
    await printInArial(page);

    const pdf = await page.pdf({ preferCSSPageSize: true });

    expect(pdf.toString('latin1').match(/\/Type\s*\/Page\b/g)).toHaveLength(2);
  });

  test('Tanda Terima Faktur dengan lima faktur muat di satu halaman A4', async ({ page }) => {
    const print = visits.find(
      (visit) => visit.route === '/print/sales/invoice-handovers/$invoiceHandoverId',
    );
    expect(print).toBeDefined();
    await page.setViewportSize({ width: paper.portrait, height: 800 });
    await open(page, print?.path ?? '', print?.instead ?? {});
    await expect(page.getByRole('cell', { name: 'INV/2026/03/0005' })).toBeVisible();
    await expect(page.locator(busy)).toHaveCount(0);
    await printInArial(page);

    const pdf = await page.pdf({ preferCSSPageSize: true });

    // Each page of a PDF is an object of its own type.
    expect(pdf.toString('latin1').match(/\/Type\s*\/Page\b/g)).toHaveLength(1);
  });

  for (const route of [
    '/print/sales/deposits/$customerDepositId',
    '/print/sales/deposits/$customerDepositId/receipt',
  ]) {
    test(`${route} muat di satu halaman A4`, async ({ page }) => {
      const print = visits.find((visit) => visit.route === route);
      expect(print).toBeDefined();
      await page.setViewportSize({ width: paper.portrait, height: 800 });
      await open(page, print?.path ?? '', print?.instead ?? {});
      await expect(page.locator('td, dd').first()).toBeVisible();
      await expect(page.locator(busy)).toHaveCount(0);
      await printInArial(page);

      const pdf = await page.pdf({ preferCSSPageSize: true });

      expect(pdf.toString('latin1').match(/\/Type\s*\/Page\b/g)).toHaveLength(1);
    });
  }

  const { company, invoice, collectedInvoice, collectedNote, receipt, voucher, wideReceipt } =
    printedData;
  for (const { title, path, suffix = '', api, document } of [
    {
      title: 'Faktur Penjualan tiga baris dengan potongan uang muka',
      path: '/print/sales/invoices',
      api: 'sales-invoices',
      document: invoice,
    },
    {
      title: 'Faktur Penjualan tiga baris dengan Hal 100 karakter dan Periode jasa',
      path: '/print/sales/invoices',
      api: 'sales-invoices',
      document: {
        ...invoice,
        subject:
          'Jasa pengamanan, kebersihan, dan pengemudi untuk gedung kantor pusat serta gudang Cakung di Jakarta ',
        service_period_from: '2025-12-01',
        service_period_to: '2026-01-01',
      },
    },
    {
      title: 'Faktur Penjualan untuk Pemungut PPN dengan Hal 100 karakter dan alamat 120 karakter',
      path: '/print/sales/invoices',
      api: 'sales-invoices',
      document: {
        ...collectedInvoice,
        subject:
          'Jasa pengamanan, kebersihan, dan pengemudi untuk gedung kantor pusat serta gudang Cakung di Jakarta ',
        service_period_from: '2025-12-01',
        service_period_to: '2026-01-01',
        billed_customer: {
          ...collectedInvoice.billed_customer,
          billing_address:
            'Gedung Graha Sentosa Lantai 12 Suite 1205-1208, Jl. Jenderal Gatot Subroto Kavling 27-29, RT 004 RW 002, Kuningan Timur',
        },
      },
    },
    {
      title: 'Faktur Penjualan untuk Pemungut PPN dengan 13 digit',
      path: '/print/sales/invoices',
      api: 'sales-invoices',
      document: collectedInvoice,
    },
    {
      title: 'Kuitansi untuk Pemungut PPN dengan 13 digit',
      path: '/print/sales/invoices',
      suffix: '/receipt',
      api: 'sales-invoices',
      document: collectedInvoice,
    },
    {
      title: 'Nota Kredit untuk Pemungut PPN dengan 13 digit',
      path: '/print/sales/credit-notes',
      api: 'credit-notes',
      document: collectedNote,
    },
    {
      title: 'Bukti Penerimaan lima faktur',
      path: '/print/sales/customer-payments',
      api: 'customer-payments',
      document: receipt,
    },
    {
      title: 'Bukti Penerimaan tiga faktur di kertas lanskap',
      path: '/print/sales/customer-payments',
      api: 'customer-payments',
      document: wideReceipt,
    },
    {
      title: 'Bukti Pembayaran lima tagihan',
      path: '/print/purchasing/payments',
      api: 'vendor-payments',
      document: voucher,
    },
  ]) {
    test(`${title} muat di satu halaman A4`, async ({ page }) => {
      await still(page);
      await answer(page, {
        '/api/v1/me': { ...reportData.answers['/api/v1/me'], company },
        [`/api/v1/${api}/${document.id}`]: document,
      });
      // Asked for after the JSON answers, so it is this one that serves the image.
      await page.route('**/api/v1/company-settings/logo*', (route) =>
        route.fulfill({ contentType: 'image/svg+xml', body: printedData.logo }),
      );
      await page.setViewportSize({ width: paper.portrait, height: 800 });
      await page.goto(`${path}/${document.id}${suffix}`);
      // Cetak waits for the logo, as a User who prints does.
      await expect(page.getByRole('button', { name: messages.reports.print })).not.toHaveClass(
        /ant-btn-loading/,
      );
      // A print is a table of lines or, like the Kuitansi, a list of facts.
      await expect(page.locator('td, dd').first()).toBeVisible();
      await printInArial(page);

      const pdf = await page.pdf({ preferCSSPageSize: true });

      expect(pdf.toString('latin1').match(/\/Type\s*\/Page\b/g)).toHaveLength(1);
    });
  }

  // The name under "Disetujui oleh" (#679), at its longest, on every voucher that has the column.
  for (const [at, api, param] of [
    ['/purchasing/payments', 'vendor-payments', 'vendorPaymentId'],
    ['/cash-bank/disbursements', 'cash-disbursements', 'cashDisbursementId'],
    ['/cash-bank/receipts', 'cash-receipts', 'cashReceiptId'],
    ['/sales/customer-payments', 'customer-payments', 'customerPaymentId'],
    ['/sales/credit-notes', 'credit-notes', 'creditNoteId'],
  ] as const) {
    for (const name of [unbroken.slice(0, 60), 'Raden Ajeng Kartika '.repeat(3)]) {
      test(`${at}: nama penyetuju 60 karakter ${name.includes(' ') ? 'berspasi' : 'tanpa spasi'} tetap di kolomnya pada A4`, async ({
        page,
      }) => {
        const print = visits.find((visit) => visit.route === `/print${at}/$${param}`);
        expect(print).toBeDefined();
        const [address, document] =
          Object.entries(print?.instead ?? {}).find(([key]) => key.startsWith(`/api/v1/${api}/`)) ??
          [];
        const { trail } = document as { trail: object };
        await page.setViewportSize({ width: paper.portrait, height: 800 });
        await open(page, print?.path ?? '', {
          ...print?.instead,
          [address ?? '']: {
            ...(document as object),
            trail: {
              ...trail,
              approved_at: '2026-12-11T03:00:00Z',
              approved_by: { ...user, name },
            },
          },
        });
        const printed = page.getByText(name.trim(), { exact: true });
        await expect(printed).toBeVisible();
        await printInArial(page);

        // The boxes stay as wide as each other, and the name within its own.
        const boxes = await printed.evaluate((element) => {
          const box = element.parentElement;
          const row = box?.parentElement;
          return {
            widths: [...(row?.children ?? [])].map((each) => each.getBoundingClientRect().width),
            spilled: element.scrollWidth - element.clientWidth,
            beyond: (row?.scrollWidth ?? 0) - (row?.clientWidth ?? 0),
          };
        });
        expect(Math.max(...boxes.widths) - Math.min(...boxes.widths)).toBeLessThanOrEqual(1);
        expect(boxes.spilled).toBeLessThanOrEqual(0);
        expect(boxes.beyond).toBeLessThanOrEqual(0);

        const sheets = await sheetsOf(await page.pdf({ preferCSSPageSize: true }));
        expect(sheets).toHaveLength(1);
        expect(sheets[0]?.replaceAll(/\s/g, '')).toContain(name.replaceAll(' ', ''));
      });
    }
  }

  // Fourteen and three ordinary rows once printed a fourth sheet with nothing on it, and other
  // counts left the heading of a table alone at the foot of a page (#588).
  test('cetakan Laporan PPN tanpa lembar kosong, judul bersama tabelnya', async ({ page }) => {
    const { vatReport } = reportData;
    const none = { rows: [], total_dpp: '0', total_ppn: '0' };
    const ordinary = (section: typeof vatReport.output, count: number) => ({
      ...section,
      rows: section.rows.slice(0, count).map((row, index) => ({
        ...row,
        party_name: 'PT Maju Bersama',
        document_number: `INV/2026/04/${String(index + 1)}`,
        tax_invoice_date: '2026-04-10',
        late_credit: false,
      })),
    });
    const output = ordinary(vatReport.output, 12);
    await page.setViewportSize({ width: paper.landscape, height: 800 });
    await open(page, '/print/finance/vat-report?period=2026-04', {
      ...reportData.answers,
      '/api/v1/reports/vat': {
        ...vatReport,
        output: {
          ...output,
          rows: [
            ...output.rows,
            ...output.rows
              .slice(0, 2)
              .map((row) => ({ ...row, document_id: `${row.document_id}b` })),
          ],
        },
        input: ordinary(vatReport.input, 3),
        credit_notes: none,
        output_collected: none,
        output_not_received: none,
        input_without_tax_invoice: none,
        input_not_creditable: none,
        voided_later: [],
      },
    });
    await expect(page.locator('.printed-report td').first()).toBeVisible();
    await expect(page.locator(busy)).toHaveCount(0);
    await printInArial(page);

    const pdf = await page.pdf({ preferCSSPageSize: true });

    expect.soft(pdf.toString('latin1').match(/\/Type\s*\/Page\b/g)).toHaveLength(3);
    // Where a page ends cannot be read from the PDF, so what keeps a heading with its table is
    // asked for instead: no break after it, and no box of its own between the two.
    await page.emulateMedia({ media: 'print' });
    const heading = page.getByRole('heading', { level: 2, name: messages.vatReport.input });
    await expect.soft(heading).toHaveCSS('break-after', 'avoid');
    const spacer = await page
      .locator('.printed-report .ant-table-wrapper')
      .first()
      .evaluate((wrapper) => getComputedStyle(wrapper, '::before').display);
    expect(spacer).toBe('none');
  });

  test('peringatan dan catatan di bawah judul cetakan Laporan PPN menempel tabelnya', async ({
    page,
  }) => {
    await open(page, '/print/finance/vat-report?period=2026-04', reportData.answers);
    await page.emulateMedia({ media: 'print' });

    const warning = page.getByRole('alert');

    await expect(warning).toContainText(messages.vatReport.voidedLaterWarning);
    await expect(warning).toHaveCSS('break-after', 'avoid');
    const note = page.getByText(messages.vatReport.outputCollectedNote);
    await expect(note).toHaveCSS('break-after', 'avoid');
  });

  // The paper is filled by as many lines as a document has, so where a page ends cannot be chosen:
  // what keeps the labels with their lines is asked for instead.
  test('baris tanda tangan tidak pernah terbelah halaman', async ({ page }) => {
    await open(page, `/print/sales/customer-payments/${receipt.id}`, {
      [`/api/v1/customer-payments/${receipt.id}`]: receipt,
    });
    const label = page.getByText(messages.customerPaymentPrint.preparedBy);

    // The label stands in its signer's box, which stands in the row.
    await expect(label.locator('xpath=../..')).toHaveCSS('break-inside', 'avoid');
  });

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

  test('alamat tanpa halaman tetap bermenu, lolos axe, dan tidak bergulir ke samping', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1366, height: 650 });
    await open(page, '/sales/tidak-ada', { '/api/v1/me': me });
    await expect(page.getByText(messages.unknownPage.title)).toBeVisible();
    await expect(page.getByRole('navigation').first()).toBeVisible();

    const found = await new AxeBuilder({ page }).withTags(wcag).analyze();
    expect(found.violations.map(({ id }) => id)).toEqual([]);
    expect(await pageOverflow(page)).toBeLessThanOrEqual(0);
  });

  test('daftar halaman di atas sama dengan rute aplikasi', () => {
    const router = readFileSync(new URL('../src/router.tsx', import.meta.url), 'utf8');
    const routes = [...router.matchAll(/getParentRoute: \(\) => (\w+),\s+path: '([^']+)'/g)]
      .map(([, parent, path]) => (parent === 'printRoute' ? `/print${path}` : path))
      // `$` names no page: what it opens has its own test, below.
      .filter((path) => path !== '/print' && path !== '$');

    expect([...new Set(visits.map(({ route }) => route))].sort()).toEqual(routes.sort());
  });
});

// Beranda's balances and the names of keys, as a judge measured them (#711).
test.describe('posisi kas dan nama tombol', () => {
  const cash = cashAccounts([
    holding('1', 'Bank Operasional', '100000000'),
    holding('2', 'BANK MANDIRI GIRO PENAMPUNGAN KANTOR PUSAT (1001)', '54443500'),
    holding('3', 'BANK PERMATA (4002)', '18500000'),
    holding('4', 'Kas Kecil', '12000000'),
    holding('5', 'Bank Lama', '3000000'),
  ]);
  const openHome = async (page: Page, width: number) => {
    await page.setViewportSize({ width, height: 650 });
    await openAt(page, '/', page.getByText(messages.home.otherAccounts(2)), {
      '/api/v1/cash-accounts': cash,
    });
  };
  /** The top and foot of each account's cell, and the foot of its balance. */
  const cells = (page: Page) =>
    page
      .getByRole('region', { name: messages.home.cash })
      .getByRole('listitem')
      .evaluateAll((all) =>
        all.map((cell) => {
          const balance = cell.querySelector('a > span:last-child')?.getBoundingClientRect();
          return { top: cell.getBoundingClientRect().top, balance: balance?.bottom ?? 0 };
        }),
      );

  for (const width of [1200, 1280, 1366]) {
    test(`angka rekening sebaris di bawah nama satu dan dua baris pada ${String(width)}px`, async ({
      page,
    }) => {
      await openHome(page, width);

      const found = await cells(page);
      expect(new Set(found.map(({ top }) => top)).size).toBe(1);
      expect(new Set(found.map(({ balance }) => balance)).size).toBe(1);
    });
  }

  test('empat sel rekening turun bersama di 1024px, tanpa satu yang sendirian', async ({
    page,
  }) => {
    await openHome(page, 1024);

    const found = await cells(page);
    expect(found).toHaveLength(4);
    expect(new Set(found.map(({ top }) => top)).size).toBe(1);
    expect(await pageOverflow(page)).toBeLessThanOrEqual(0);
  });

  test('nama tombol Ctrl K, /, dan Enter setinggi teks lain', async ({ page }) => {
    await page.setViewportSize({ width: 1366, height: 650 });
    await openAt(page, '/sales/invoices', page.locator('tbody tr[data-row-key]').first());

    const sizes = await page
      .locator('kbd')
      .evaluateAll((keys) => keys.map((key) => parseFloat(getComputedStyle(key).fontSize)));
    expect(sizes.length).toBeGreaterThanOrEqual(3);
    expect(Math.min(...sizes)).toBeGreaterThanOrEqual(13);
  });
});

test.describe('cetakan resmi di kertas (#776)', () => {
  const { company, invoice } = printedData;
  const paperName = 'Jasa Outsourcing';
  /** Twenty lines of an ordinary Faktur: the Deskripsi is the name of the Jasa, but for the first. */
  const twenty = {
    ...invoice,
    lines: Array.from({ length: 20 }, (_, index) => ({
      ...line,
      line_no: index + 1,
      description: index === 0 ? 'Shift malam gudang Cakung' : paperName,
    })),
  };

  /** Opens a print of the company that filled in everything, and waits for what Cetak waits for. */
  const printed = async (page: Page, path: string, documents: Record<string, unknown>) => {
    await still(page);
    await answer(page, {
      '/api/v1/me': { ...reportData.answers['/api/v1/me'], company },
      ...documents,
    });
    // Asked for after the JSON answers, so it is this one that serves the image.
    await page.route('**/api/v1/company-settings/logo*', (route) =>
      route.fulfill({ contentType: 'image/svg+xml', body: printedData.logo }),
    );
    await page.setViewportSize({ width: 703, height: 800 });
    await page.goto(path);
    await expect(page.getByRole('button', { name: messages.reports.print })).not.toHaveClass(
      /ant-btn-loading/,
    );
    await expect(page.locator('td, dd').first()).toBeVisible();
    await expect(page.locator(busy)).toHaveCount(0);
    await printInArial(page);
  };

  /** The sheets of the PDF, each on one line of words. */
  const sheets = async (page: Page) =>
    (await sheetsOf(await page.pdf({ preferCSSPageSize: true }))).map((sheet) =>
      sheet.replaceAll(/\s+/g, ' '),
    );

  const times = (words: string, sheet: string) => sheet.split(words).length - 1;

  test('Faktur dua lembar: nama barang sekali, dan lembar kedua menyebut fakturnya', async ({
    page,
  }) => {
    await printed(page, `/print/sales/invoices/${twenty.id}`, {
      [`/api/v1/sales-invoices/${twenty.id}`]: twenty,
    });

    const [first = '', second = '', ...rest] = await sheets(page);

    expect(rest).toEqual([]);
    expect(second).toContain(
      `${messages.salesInvoicePrint.runningTitle} ${twenty.number ?? ''}, ${twenty.billed_customer?.name ?? ''}`,
    );
    // The first sheet has its kop and its title, and no line over them.
    expect(first).not.toContain(`${twenty.number ?? ''}, `);
    // Once a line: as its name, not again as its Deskripsi.
    expect(times(paperName, first + second)).toBe(20);
    expect(first + second).toContain('Shift malam gudang Cakung');
    // The totals are read together: a sheet that ends on Total reads as what is to be paid.
    expect([first, second].filter((sheet) => sheet.includes('Subtotal'))).toEqual(
      [first, second].filter((sheet) => sheet.includes('Tagihan bersih')),
    );
  });

  test('dua Faktur panjang sekaligus: tiap lembar menyebut fakturnya sendiri', async ({ page }) => {
    const second = {
      ...twenty,
      id: '0190f1d2-0000-7000-8000-00000000f0aa',
      number: 'INV/2026/03/0099',
    };
    const ids = [twenty.id, second.id];
    await printed(page, `/print/documents?type=SALES_INVOICE&ids=${JSON.stringify(ids)}`, {
      [`/api/v1/sales-invoices/${twenty.id}`]: twenty,
      [`/api/v1/sales-invoices/${second.id}`]: second,
    });

    const named = (await sheets(page)).map((sheet) =>
      [twenty.number, second.number].filter((number) => sheet.includes(number ?? '')),
    );

    expect(named).toEqual([[twenty.number], [twenty.number], [second.number], [second.number]]);
  });

  test('nama yang sangat panjang dipotong di kepala lembar lanjutan, utuh di fakturnya', async ({
    page,
  }) => {
    const name = unbroken.slice(0, 200);
    const document = { ...twenty, billed_customer: { ...invoice.billed_customer, name } };
    await printed(page, `/print/sales/invoices/${document.id}`, {
      [`/api/v1/sales-invoices/${document.id}`]: document,
    });

    const [first = '', second = ''] = await sheets(page);

    // The margin of a sheet holds two lines, not four.
    expect(second).toContain(`${name.slice(0, 69)}…`);
    expect(second).not.toContain(name.slice(0, 80));
    expect(first.replaceAll(' ', '')).toContain(name.replaceAll(' ', ''));
  });

  for (const { title, document, due, other } of [
    { title: 'berpotongan uang muka', document: twenty, due: 'Tagihan bersih', other: 'Subtotal' },
    {
      title: 'tanpa potongan uang muka',
      document: { ...twenty, deposits: [], net_total: twenty.total },
      due: 'Total',
      other: 'Subtotal',
    },
  ]) {
    test(`Faktur ${title}: ${due} tebal dan lebih besar daripada ${other}`, async ({ page }) => {
      await printed(page, `/print/sales/invoices/${document.id}`, {
        [`/api/v1/sales-invoices/${document.id}`]: document,
      });
      const look = (label: string) =>
        page.getByRole('rowheader', { name: label, exact: true }).evaluate((head) => {
          const cells = [...(head.parentElement?.children ?? [])];
          return cells.map((cell) => {
            const { fontSize, fontWeight } = getComputedStyle(cell);
            return { size: parseFloat(fontSize), weight: Number(fontWeight) };
          });
        });

      const plain = await look(other);
      for (const [index, cell] of (await look(due)).entries()) {
        expect(cell.weight).toBeGreaterThanOrEqual(600);
        expect(cell.size).toBeGreaterThan(plain[index]?.size ?? Infinity);
      }
    });
  }

  test('Rekonsiliasi tanpa mutasi: kalimatnya terbaca di kertas', async ({ page }) => {
    const { reconciliation } = recordData;
    await open(page, `/print/cash-bank/reconciliations/${reconciliation.id}`, {
      ...reconciliationAnswers,
      [`/api/v1/bank-reconciliations/${reconciliation.id}`]: {
        ...reconciliation,
        lines: reconciliation.lines.map((each) => ({ ...each, is_ticked: true })),
      },
    });
    await expect(page.getByText(messages.bankReconciliations.noInTransit)).toBeVisible();

    const { violations } = await new AxeBuilder({ page })
      .include('.ant-table-placeholder')
      .withRules(['color-contrast'])
      .analyze();

    expect(violations).toEqual([]);
  });

  test('kode Pusat Biaya bertanda hubung utuh pada Bukti Kas Keluar', async ({ page }) => {
    const print = visits.find(
      (visit) => visit.route === '/print/cash-bank/disbursements/$cashDisbursementId',
    );
    expect(print).toBeDefined();
    await page.setViewportSize({ width: 703, height: 800 });
    await open(page, print?.path ?? '', print?.instead ?? {});
    const code = page.getByRole('cell', { name: 'OPS-JKT' });
    await expect(code).toBeVisible();
    await printInArial(page);

    const lines = await code.evaluate((cell) => {
      const range = document.createRange();
      range.selectNodeContents(cell);
      return new Set([...range.getClientRects()].map(({ bottom }) => Math.round(bottom))).size;
    });

    expect(lines).toBe(1);
  });

  // A heading falls at the foot of a sheet for some number of lines above it, so each is tried.
  test('judul kelompok Neraca tidak tertinggal di dasar lembar', async ({ page }) => {
    test.slow();
    const figures = { amount: '1000', comparative_amount: '1000' };
    const filler = (count: number) =>
      Array.from({ length: count }, (_, index) => ({
        kind: 'REPORT_LINE' as const,
        code: `ISI_${String(index)}`,
        label: `Pos pengisi ${String(index)}`,
        ...figures,
        accounts: [],
      }));
    const group = [
      {
        kind: 'HEADING' as const,
        code: 'KELOMPOK',
        label: 'Kelompok uji',
        amount: null,
        comparative_amount: null,
        accounts: [],
      },
      {
        kind: 'REPORT_LINE' as const,
        code: 'POS_AKUN',
        label: 'Pos berakun',
        ...figures,
        accounts: [
          {
            account: { id: '0190f1d2-0000-7000-8000-00000000aa01', code: '2101', name: 'Anak' },
            ...figures,
          },
        ],
      },
    ];
    const apart: string[] = [];
    let turned = 0;
    for (let above = 34; above <= 56; above += 1) {
      await open(page, '/print/finance/balance-sheet?as_of=2026-04-15', {
        ...reportData.answers,
        '/api/v1/reports/balance-sheet': {
          ...reportData.balanceSheet,
          rows: [...filler(above), ...group, ...filler(3)],
        },
      });
      await expect(page.getByRole('cell', { name: 'Pos berakun' })).toBeVisible();
      await printInArial(page);
      const paper = await sheets(page);
      const headed = paper.find((sheet) => sheet.includes('Kelompok uji')) ?? '';
      if (!headed.includes('Pos berakun') || !headed.includes('2101')) {
        apart.push(`${String(above)} baris di atasnya`);
      }
      // The second sheet says what it is of.
      if (paper.length > 1) {
        turned += 1;
        expect(paper[1]).toContain(messages.reports.balanceSheetTitle);
      }
    }
    expect(turned).toBeGreaterThan(0);
    expect(apart).toEqual([]);
  });
});
