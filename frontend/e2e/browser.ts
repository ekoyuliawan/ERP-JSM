/// <reference lib="dom" />
// How the browser checks open a page and what they measure on it, shared by the page checks
// (pages-*.spec.ts) and `npm run shoot` (shoot.ts). The page checks hold what only a real browser
// can see (spec #262, Testing Decisions): contrast, layout at the two desktop widths, motion, fonts,
// and the look of each kind of page. The API is answered with fixed data, so a run never depends on
// what the Instance holds or on today's date.
import { type Locator, type Page, type Route, expect } from '@playwright/test';

import { healthy, huge, today, unbroken } from './fixtures.ts';
import { responses } from './fixtures/responses.ts';
import { workScrollerSelector } from '../src/lib/pageScroller.ts';

/** The two desktop widths every page is held at. */
export const widths = [1200, 1024];

export const wcag = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

/** What a page shows while something is still on its way: a spinner, or rows in outline. */
export const busy = '.ant-spin-spinning, .ant-skeleton';

/** Answers the API; a request without an answer here fails the page loudly. */
export async function answer(target: Pick<Page, 'route'>, instead: Record<string, unknown>) {
  await target.route(
    (url) => url.pathname.startsWith('/api/'),
    async (route: Route) => {
      const url = new URL(route.request().url());
      const body = instead[url.pathname] ?? responses[url.pathname];
      if (body === undefined) {
        await route.fulfill({ status: 500, body: `no fixture for ${url.pathname}` });
        return;
      }
      await route.fulfill({ json: body });
    },
  );
}

/**
 * Refuses to save a document, as the server does one with nothing in it; to be called after
 * `answer`, which would hand a save the list of documents and break the page that asked.
 */
export async function refuseSaves(
  page: Page,
  errors = [{ field: 'description', message: 'wajib diisi' }],
) {
  await page.route(/\/api\/v1\/[a-z-]+(\/[^/]+)?$/, async (route) => {
    const path = new URL(route.request().url()).pathname.split('/').length;
    const saves = route.request().method() === (path === 4 ? 'POST' : 'PUT');
    if (!saves) {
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
        errors,
      },
    });
  });
}

/** Answers /healthz, which is outside /api/. */
export async function answerHealth(page: Page) {
  await page.route('**/healthz', (health) => health.fulfill({ json: healthy }));
}

const worstText = new Set([
  'name',
  'payer',
  'payee',
  'legal_name',
  'address',
  'billing_address',
  'description',
  'memo',
  'notes',
  'reason',
  'reference',
  'customer_reference',
  'subject',
  'payee',
  'payer',
  'invoice_number',
  'item_name',
]);
const worstFigure = new Set([
  'amount',
  'amount_base',
  'amount_tx',
  'available',
  'balance',
  'book_balance',
  'cash',
  'cash_received',
  'difference',
  'dpp_amount',
  'estimated_pph23',
  'last_price',
  'invoice_line_amount',
  'net_total',
  'outstanding',
  'outstanding_amount',
  'ppn_amount',
  'ppn_collected',
  'settled',
  'statement_balance',
  'subtotal',
  'total',
  'total_credit',
  'total_debit',
  'total_dpp',
  'total_ppn',
  'total_settled',
  'unit_price',
]);

/**
 * `value` as bad as it gets: names of 100 characters with no space to turn at, figures of 13
 * digits, and 60 of every list of rows or lines.
 */
export function worstOf<T>(value: T): T {
  return worsened(value, '') as T;
}

export function worsened(value: unknown, key: string): unknown {
  if (typeof value === 'string') {
    if (worstText.has(key)) {
      return unbroken;
    }
    return worstFigure.has(key) ? huge : value;
  }
  if (Array.isArray(value)) {
    const rows = ['items', 'lines', 'allocations'].includes(key) && value.length > 0;
    return Array.from({ length: rows ? 60 : value.length }, (_, index) => {
      const each = worsened(value[index % value.length], '');
      if (!rows || typeof each !== 'object' || each === null) {
        return each;
      }
      // A row is told from another by its own id or line number.
      const suffix = String(index).padStart(3, '0');
      return {
        ...each,
        ...('line_no' in each ? { line_no: index + 1 } : {}),
        ...('invoice_line_no' in each ? { invoice_line_no: index + 1 } : {}),
        ...('id' in each && typeof each.id === 'string'
          ? { id: `${each.id.slice(0, -3)}${suffix}` }
          : {}),
      };
    });
  }
  if (typeof value === 'object' && value !== null) {
    return Object.fromEntries(
      Object.entries(value).map(([name, each]) => [name, worsened(each, name)]),
    );
  }
  return value;
}

/** The keys an answer holds its rows under. */
export const listKeys = ['items', 'rows', 'customers'];

/** `body` on a quiet day: each list of rows cut to three, and `total` with it. */
export function fewOf(body: unknown): unknown {
  if (typeof body !== 'object' || body === null) {
    return body;
  }
  const cut = Object.entries(body).flatMap(([key, value]) =>
    listKeys.includes(key) && Array.isArray(value) ? [[key, value.slice(0, 3)] as const] : [],
  );
  if (cut.length === 0) {
    return body;
  }
  const kept = cut[0]?.[1].length ?? 0;
  return {
    ...body,
    ...Object.fromEntries(cut),
    ...('total' in body && typeof body.total === 'number' ? { total: kept } : {}),
  };
}

/** Fixes the clock, and stills the page so nothing is read halfway through a fade. */
export async function still(page: Page) {
  await page.clock.setFixedTime(today);
  await page.emulateMedia({ reducedMotion: 'reduce' });
}

/** Opens `path` stilled, with the API answered. */
export async function open(page: Page, path: string, instead: Record<string, unknown> = {}) {
  await still(page);
  await answer(page, instead);
  await page.goto(path);
}

/**
 * Draws a print in Arial, or in Liberation Sans, which is as wide. A print takes the font of the
 * device it is opened on (Segoe UI on Windows, which is narrower), so without this its measures
 * would be those of the machine that runs the checks (#364).
 */
export async function printInArial(page: Page) {
  await page.addStyleTag({
    content: ".printed-report * { font-family: Arial, 'Liberation Sans' !important; }",
  });
}

/** The figures and document numbers that stand on more than one line. */
export function brokenFigures(page: Page) {
  return page.evaluate(() => {
    const broken: string[] = [];
    const texts = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    while (texts.nextNode()) {
      const text = (texts.currentNode.textContent ?? '').trim();
      if (!/^\(?[\d.]+,\d+\)?$|^[A-Z]+(\/[A-Z\d]+)+$/.test(text)) {
        continue;
      }
      const range = document.createRange();
      range.selectNodeContents(texts.currentNode);
      if (new Set([...range.getClientRects()].map(({ bottom }) => Math.round(bottom))).size > 1) {
        broken.push(text);
      }
    }
    return broken;
  });
}

/** How far the page scrolls sideways: the window, or the box beside the rail it scrolls in. */
export function pageOverflow(page: Page) {
  return page.evaluate(() =>
    Math.max(
      ...[document.documentElement, ...document.querySelectorAll('main')].map(
        (box) => box.scrollWidth - box.clientWidth,
      ),
    ),
  );
}

/** How far down the page behind a Session is scrolled: all of it, or on a list its rows alone. */
export function scrolledDown(page: Page) {
  return page
    .getByRole('main')
    .evaluate(
      (main, rows) => Math.max(main.scrollTop, main.querySelector(rows)?.scrollTop ?? 0),
      workScrollerSelector,
    );
}

/** Text that runs past its box, or past the window, and can only be read by scrolling sideways. */
export function clippedText(page: Page) {
  return page.evaluate(() => {
    const clipped: string[] = [];
    for (const element of document.body.querySelectorAll<HTMLElement>('*')) {
      const hasText = [...element.childNodes].some(
        (node) => node instanceof Text && node.data.trim() !== '',
      );
      // Nor what is not seen at all, such as the value a focused list repeats for screen readers.
      if (
        !hasText ||
        !element.checkVisibility({ visibilityProperty: true, opacityProperty: true })
      ) {
        continue;
      }
      const hides = getComputedStyle(element).overflowX !== 'visible';
      const box = element.getBoundingClientRect();
      if (
        (hides && element.scrollWidth > element.clientWidth) ||
        box.right > document.documentElement.clientWidth ||
        box.left < 0
      ) {
        clipped.push(element.textContent.trim());
      }
    }
    return clipped;
  });
}

/** Elements that still move: an animation that repeats or lasts, or a transition that lasts. */
export function moving(page: Page) {
  return page.evaluate(() => {
    const longest = (value: string) =>
      Math.max(...value.split(',').map((part) => parseFloat(part)));
    const found: string[] = [];
    for (const element of document.querySelectorAll('*')) {
      for (const pseudo of [null, '::before', '::after']) {
        const style = getComputedStyle(element, pseudo);
        const animates =
          style.animationName !== 'none' &&
          (longest(style.animationDuration) > 0.001 ||
            style.animationIterationCount.includes('infinite'));
        if (animates || longest(style.transitionDuration) > 0.001) {
          found.push(`${element.tagName}.${element.getAttribute('class') ?? ''}${pseudo ?? ''}`);
        }
      }
    }
    return found;
  });
}

/**
 * Placeholders under 4.5:1, the pair of #239 axe does not read: the text of `::placeholder`
 * against the first background behind its field.
 */
export function faintPlaceholders(page: Page) {
  return page.evaluate(() => {
    const channels = (color: string) => (color.match(/[\d.]+/g) ?? []).map(Number);
    const luminance = (color: string) =>
      channels(color)
        .slice(0, 3)
        .map((c) => c / 255)
        .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
        .reduce((sum, c, i) => sum + c * ([0.2126, 0.7152, 0.0722][i] ?? 0), 0);
    const background = (element: Element): string => {
      const color = getComputedStyle(element).backgroundColor;
      if (channels(color)[3] !== 0 || element.parentElement === null) {
        return color;
      }
      return background(element.parentElement);
    };
    return [...document.querySelectorAll<HTMLInputElement>('input[placeholder], textarea')]
      .filter((field) => field.placeholder !== '')
      .filter((field) => {
        const text = getComputedStyle(field, '::placeholder').color;
        const pair = [luminance(background(field)), luminance(text)];
        return (Math.max(...pair) + 0.05) / (Math.min(...pair) + 0.05) < 4.5;
      })
      .map((field) => field.placeholder);
  });
}

/** A part of a head that is read whole: inside the window, and not cut by its box. */
export async function onScreen(part: Locator) {
  await expect(part).toBeInViewport({ ratio: 1 });
  expect(await part.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
}

/** Opens a page and waits until it shows `shown` in its own fonts. */
export async function openAt(
  page: Page,
  path: string,
  shown: Locator,
  instead: Record<string, unknown> = {},
) {
  await open(page, path, instead);
  await expect(shown).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
}

/**
 * Presses a choice of the menu that is open. AntD gives a menu the focus three frames after it
 * opens, even when a choice has closed it by then: pressed sooner, which a hand never is, the focus
 * is taken from where the choice put it and goes with the menu (#801).
 */
export async function chooseFromMenu(page: Page, name: string) {
  // The menu itself, or its first choice.
  await expect(page.locator('[role="menu"]:focus-within')).toHaveCount(1);
  await page.getByRole('menuitem', { name }).click();
}
