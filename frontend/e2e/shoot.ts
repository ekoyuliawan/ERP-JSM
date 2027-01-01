/// <reference lib="dom" />
// `npm run shoot -- <route atau alamat> [--keadaan memuat|kosong|sedikit|gagal|terburuk|ditolak]
// [--diajukan pengaju|pimpinan] [--jendela 1366x650,1024x650]` photographs one page, answered with
// the data of the browser checks, at 1440 × 900, 1366 × 650, and 1200 × 900, or the windows asked
// for, into .scratch/. `ditolak` is a form after a save was refused (refused.ts), with the data of
// `terburuk`. An address with `?status=DRAFT` or `VOIDED`, or `?queue=SUBMITTED`, opens a list whose
// rows are all of that status. `--diajukan` shows a document as Diajukan, to who sent it or to who
// approves it.
// It starts its own Vite server, so it needs no build, backend, or Docker, unless E2E_BASE_URL
// names one, such as `vite preview`, which is several times faster for many pictures.
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

import { type Page, chromium, devices } from '@playwright/test';
import { createServer } from 'vite';

import config from '../playwright.config.ts';
import { busy, fewOf, listKeys, still } from './browser.ts';
import { healthy, journalPreview } from './fixtures.ts';
import { asQueried, asSubmitted } from './fixtures/statuses.ts';
import { responses } from './fixtures/responses.ts';
import { hasForm, refuseForm } from './refused.ts';
import { type Visit, visits } from './visits.ts';

const states = ['memuat', 'kosong', 'sedikit', 'gagal', 'terburuk', 'ditolak'];
const viewers = ['pengaju', 'pimpinan'] as const;
const usage = `Pemakaian: npm run shoot -- <route atau alamat> [--keadaan ${states.join('|')}] [--diajukan ${viewers.join('|')}] [--jendela 1366x650,1024x650]`;
const usualSizes = [
  { width: 1440, height: 900 },
  { width: 1366, height: 650 },
  { width: 1200, height: 900 },
];
/** Always answered as usual, so the frame of the application stays. */
const me = '/api/v1/me';

/** An answer the person who typed the command can act on: printed without a stack. */
class Refusal extends Error {}

function readArguments() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      keadaan: { type: 'string' },
      diajukan: { type: 'string' },
      jendela: { type: 'string' },
    },
  });
  const given = positionals.at(0);
  const state = values.keadaan;
  const viewer = viewers.find((each) => each === values.diajukan);
  const sizes =
    values.jendela?.split(',').map((each) => {
      const [width = 0, height = 0] = each.split('x').map(Number);
      return { width, height };
    }) ?? usualSizes;
  if (
    given === undefined ||
    positionals.length > 1 ||
    (state && !states.includes(state)) ||
    viewer !== values.diajukan ||
    sizes.some(({ width, height }) => !(width > 0 && height > 0))
  ) {
    throw new Refusal(usage);
  }
  const target = new URL(given.startsWith('/') ? given : `/${given}`, 'http://shoot');
  return { target, state, viewer, sizes };
}

/** The visit of a route of src/router.tsx, or of an address that fits one. */
function visitOf({ pathname }: URL): Visit {
  const given = pathname.split('/');
  const fits = visits.filter(({ route }) => {
    const parts = route.split('/');
    return (
      parts.length === given.length &&
      parts.every((part, at) => part === given[at] || (part.startsWith('$') && given[at] !== ''))
    );
  });
  // A fixed segment wins over a parameter: /sales/invoices/new is not the Faktur "new".
  const found =
    fits.find(({ path }) => path === pathname) ??
    fits.find(({ route }) => route === pathname) ??
    fits.at(0);
  if (found === undefined) {
    const routes = [...new Set(visits.map(({ route }) => route))].sort();
    throw new Refusal(
      `Tidak ada route yang cocok dengan ${pathname}. Route yang ada:\n  ${routes.join('\n  ')}`,
    );
  }
  return found;
}

/** What is opened, and how the API answers it. */
function plan(target: URL, state: string | undefined) {
  // `ditolak` is the worst data, saved and refused.
  const crowded = state === 'terburuk' || state === 'ditolak';
  const visit = visitOf(target);
  const known = new URL(visit.path, target);
  // A route with `$` opens the record of the fixtures; an address is opened as typed.
  const isRoute = target.pathname.includes('$');
  const pathname = isRoute ? known.pathname : target.pathname;
  const address = pathname + (target.search || known.search);

  const usualWorst = state === 'ditolak' ? (visit.instead ?? {}) : undefined;
  const answers = crowded ? (visit.worst ?? usualWorst) : (visit.instead ?? {});
  if (answers === undefined) {
    throw new Refusal(`Halaman ${visit.route} tidak punya keadaan terburuk.`);
  }
  // An id the fixtures do not know is answered as the record they do.
  const swaps = new Map(
    visit.route
      .split('/')
      .flatMap((part, at) =>
        part.startsWith('$') ? [[pathname.split('/')[at], known.pathname.split('/')[at]]] : [],
      ),
  );
  const bodyFor = (asked: string): unknown => {
    if (asked === '/healthz') {
      return healthy;
    }
    const swapped = asked
      .split('/')
      .map((part) => swaps.get(part) ?? part)
      .join('/');
    const own = [answers[asked], answers[swapped]];
    const usual = [responses[asked], responses[swapped]];
    // The crowded record stands in for any other.
    const found = crowded ? [...own, ...usual] : [own[0], usual[0], own[1], usual[1]];
    return found.find((body) => body !== undefined);
  };
  const name = (isRoute ? visit.route : pathname).replaceAll('$', '').split('/').filter(Boolean);
  return { visit, address, bodyFor, name: name.join('-') || 'beranda' };
}

/** Every figure of the totals at nothing. */
function zeroed(value: unknown): unknown {
  if (typeof value === 'string') {
    return '0';
  }
  if (typeof value === 'number') {
    return 0;
  }
  return typeof value === 'object' && value !== null
    ? Object.fromEntries(Object.entries(value).map(([key, each]) => [key, zeroed(each)]))
    : value;
}

/** A list, a report, or a form's choices with nothing in it; undefined for a single record. */
function emptied(pathname: string, body: unknown) {
  if (typeof body !== 'object' || body === null) {
    return undefined;
  }
  const choices = pathname.endsWith('/form-options');
  const lists = Object.entries(body).filter(
    ([key, value]) => Array.isArray(value) && (choices || listKeys.includes(key)),
  );
  if (lists.length === 0) {
    return undefined;
  }
  return {
    ...body,
    ...Object.fromEntries(lists.map(([key]) => [key, []])),
    ...('total' in body ? { total: 0 } : {}),
    ...('totals' in body ? { totals: zeroed(body.totals) } : {}),
    ...('summary' in body ? { summary: zeroed(body.summary) } : {}),
  };
}

/** What `state` makes of an answer; undefined where it leaves it as it is. */
function answeredIn(state: string | undefined, pathname: string, body: unknown) {
  if (state === 'kosong') {
    return emptied(pathname, body);
  }
  const few = state === 'sedikit' ? fewOf(body) : body;
  return few === body ? undefined : few;
}

/** What the server says to a save of `ditolak`: each field emptied before it is wrong. */
const refusalOf = (fields: readonly string[]) => ({
  type: 'about:blank',
  title: 'Unprocessable Entity',
  status: 422,
  code: 'VALIDATION_FAILED',
  errors: (fields.length === 0 ? ['description'] : fields).map((field) => ({
    field,
    message: 'wajib diisi',
  })),
});

/** Answers the API for `page` in `state`, and keeps count of what that did. */
async function serve(page: Page, state: string | undefined, bodyFor: (path: string) => unknown) {
  const seen = {
    asked: Date.now(),
    changed: 0,
    unanswered: new Set<string>(),
    emptied: [] as readonly string[],
  };
  await page.route(
    ({ pathname }) => pathname.startsWith('/api/') || pathname === '/healthz',
    async (route) => {
      const { pathname } = new URL(route.request().url());
      seen.asked = Date.now();
      if (state === 'ditolak' && route.request().method() !== 'GET') {
        await route.fulfill({ status: 422, json: refusalOf(seen.emptied) });
        return;
      }
      const data = pathname !== me;
      if (data && state === 'memuat') {
        // Never answered: the page stays loading.
        seen.changed += 1;
        return;
      }
      if (data && state === 'gagal') {
        seen.changed += 1;
        await route.fulfill({ status: 500 });
        return;
      }
      const body = bodyFor(pathname);
      if (body === undefined) {
        seen.unanswered.add(pathname);
        await route.fulfill({ status: 500, body: `no fixture for ${pathname}` });
        return;
      }
      const other = data ? answeredIn(state, pathname, body) : undefined;
      seen.changed += other === undefined ? 0 : 1;
      await route.fulfill({ json: other ?? body });
    },
  );
  return seen;
}

/**
 * Waits until nothing has been asked for a while, longer than the second before a failed read is
 * tried again, and nothing is still on its way, unless the page is meant to be loading.
 */
async function settle(page: Page, seen: { asked: number }, state: string | undefined) {
  const deadline = Date.now() + 30_000;
  seen.asked = Math.max(seen.asked, Date.now());
  for (;;) {
    await page.waitForTimeout(100);
    const quiet = Date.now() - seen.asked >= 1500;
    if (quiet && (state === 'memuat' || (await page.locator(busy).count()) === 0)) {
      break;
    }
    if (Date.now() > deadline) {
      throw new Error('Halaman tidak selesai dimuat dalam 30 detik.');
    }
  }
  await page.evaluate(() => document.fonts.ready);
}

async function main() {
  const { target, state, viewer, sizes } = readArguments();
  const planned = plan(target, state);
  const { visit, address, name } = planned;
  // The status the address or `--diajukan` asks for.
  const bodyFor = (asked: string) => {
    const body =
      planned.bodyFor(asked) ??
      (viewer !== undefined && asked.endsWith('/journal-preview') ? journalPreview : undefined);
    return viewer === undefined ? asQueried(target, asked, body) : asSubmitted(viewer, asked, body);
  };
  const given = process.env.E2E_BASE_URL;
  const server =
    given === undefined
      ? await createServer({
          root: fileURLToPath(new URL('..', import.meta.url)),
          logLevel: 'error',
          // The page's own errors are printed below; its warnings would only bury them.
          server: { forwardConsole: false },
        })
      : null;
  try {
    await server?.listen();
    const browser = await chromium.launch(config.use?.launchOptions);
    try {
      const page = await browser.newPage({
        ...devices['Desktop Chrome'],
        baseURL: given ?? server?.resolvedUrls?.local[0],
        viewport: sizes[0] ?? null,
      });
      const errors: string[] = [];
      page.on('pageerror', (error) => errors.push(error.message));
      await still(page);
      const seen = await serve(page, state, bodyFor);
      await page.goto(address);

      for (const { width, height } of sizes) {
        await page.setViewportSize({ width, height });
        // A save is refused to each window on its own: focus and scroll follow its size.
        if (state === 'ditolak') {
          await page.goto('about:blank');
          await page.goto(address);
        }
        await settle(page, seen, state);
        if (state === 'ditolak') {
          if (!(await hasForm(page))) {
            throw new Refusal(`Halaman ${visit.route} tidak punya keadaan ${state}.`);
          }
          await refuseForm(page, visit.route.endsWith('/new'), (fields) => {
            seen.emptied = fields;
          });
          await settle(page, seen, state);
        } else if (state !== undefined && state !== 'terburuk' && seen.changed === 0) {
          throw new Refusal(`Halaman ${visit.route} tidak punya keadaan ${state}.`);
        }
        const filter = [target.searchParams.get('status'), target.searchParams.get('queue')]
          .filter(Boolean)
          .map((each) => `-${each ?? ''}`)
          .join('');
        const file = fileURLToPath(
          new URL(
            `../../.scratch/${name}${filter}${viewer === undefined ? '' : `-diajukan-${viewer}`}-${state ?? 'biasa'}-${String(width)}.png`,
            import.meta.url,
          ),
        );
        await page.screenshot({ path: file, animations: 'disabled' });
        console.log(file);
      }

      for (const error of errors) {
        console.error(`Kesalahan di halaman: ${error}`);
        process.exitCode = 1;
      }
      for (const path of seen.unanswered) {
        console.error(`Permintaan API tidak dijawab: ${path}`);
        process.exitCode = 1;
      }
    } finally {
      await browser.close();
    }
  } finally {
    await server?.close();
  }
}

try {
  await main();
} catch (error) {
  if (!(error instanceof Refusal)) {
    throw error;
  }
  console.error(error.message);
  process.exitCode = 1;
}
