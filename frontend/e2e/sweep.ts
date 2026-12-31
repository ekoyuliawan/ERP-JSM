/// <reference lib="dom" />
// `npm run sweep -- [<part of a route>] [--jendela 1366x650,1440x900]`
// uses every page as a User would, and writes what goes wrong while it is used to
// .scratch/sweep/laporan.md, with a picture of each: points at every kind of control and row, Tabs
// through the page, presses what may open something, and asks a form to save with nothing in it.
// The answers are those of the page checks, with document numbers as long as the company's own.
// It judges nothing: look at each finding before it is reported (docs/agents/ui-ticket.md).
// It starts its own Vite server unless E2E_BASE_URL names one, such as `vite preview`, which is
// several times faster.
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

import { type Browser, type Page, chromium, devices } from '@playwright/test';
import { createServer } from 'vite';

import config from '../playwright.config.ts';
import { answer, answerHealth, busy, refuseSaves } from './browser.ts';
import { today } from './fixtures.ts';
import { responses } from './fixtures/responses.ts';
import { type Finding, measureRoom } from './spacing/measure.ts';
import { pageOf } from './spacing/rows.ts';
import { type StateFinding, installProbe } from './spacing/states.ts';
import { type Visit, visits } from './visits.ts';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    jendela: { type: 'string', default: '1366x650,1440x900' },
  },
});
const windows = values.jendela.split(',').map((each) => {
  const [width = 0, height = 0] = each.split('x').map(Number);
  return { width, height };
});
const wanted = visits.filter(
  ({ route }) => !route.startsWith('/print/') && route.includes(positionals.at(0) ?? ''),
);
const folder = fileURLToPath(new URL('../../.scratch/sweep/', import.meta.url));
/** On how many pages one look is tried: the same part on a fourth page has told what it can. */
const enough = 3;
/** Pages open at once; more make the frames of a page too few to see a flash in. */
const abreast = 4;

/** How the server begins the numbers of each list of documents. */
const numbers: Partial<Record<string, string>> = {
  '/api/v1/ap-bills': 'TV',
  '/api/v1/cash-disbursements': 'BKK/MANDIRIGIRO1',
  '/api/v1/cash-receipts': 'BKM/MANDIRIGIRO1',
  '/api/v1/cash-transfers': 'TRF/MANDIRIGIRO1',
  '/api/v1/credit-notes': 'NK',
  '/api/v1/customer-deposits': 'UMP',
  '/api/v1/customer-payments': 'PP/MANDIRIGIRO1',
  '/api/v1/customer-refunds': 'PDP/MANDIRIGIRO1',
  '/api/v1/manual-journals': 'JV',
  '/api/v1/opening-payables': 'SAU',
  '/api/v1/opening-receivables': 'SAP',
  '/api/v1/vendor-deposits': 'UMV',
  '/api/v1/vendor-payments': 'PV/MANDIRIGIRO1',
};

/**
 * `body` as the company would fill it: the number of a document paid from a bank names its
 * Rekening Kas/Bank, whose code there has up to 12 letters, and a list whose rows are all Draf
 * holds a posted one of each too. A list of Draf alone showed no number, and none was seen to run
 * over the name beside it (30 December 2026).
 */
function asUsed(path: string, body: unknown): unknown {
  const named: unknown = JSON.parse(
    JSON.stringify(body).replace(
      /"(PAY|PP|PV|BKM|BKK|TRF|PDP)(?:\/[A-Z\d]+)?\/(\d{4}\/\d{2}\/\d{4})"/g,
      (_, kind: string, rest: string) => `"${kind === 'PAY' ? 'PP' : kind}/MANDIRIGIRO1/${rest}"`,
    ),
  );
  const start = numbers[path];
  if (
    start === undefined ||
    typeof named !== 'object' ||
    named === null ||
    !('items' in named) ||
    !Array.isArray(named.items)
  ) {
    return named;
  }
  const rows: unknown[] = named.items;
  const posted = rows.flatMap((row, at) =>
    typeof row === 'object' && row !== null && !('number' in row) && 'id' in row
      ? [
          {
            ...row,
            id: `${String(row.id).slice(0, -3)}9${String(at).padStart(2, '0')}`,
            status: 'POSTED',
            number: `${start}/2026/12/000${String(at + 1)}`,
          },
        ]
      : [],
  );
  return { ...named, items: [...posted, ...rows], total: rows.length + posted.length };
}

interface Size {
  width: number;
  height: number;
}

interface Found {
  kind: string;
  element: string;
  detail: string;
  page: string;
  window: string;
  picture?: string;
}
const found = new Map<string, Found & { pages: Set<string> }>();
let pictures = 0;
const tries = new Map<string, number>();

/** Whether `what` is still to be tried here, and counts it. */
function untried(what: string) {
  const times = tries.get(what) ?? 0;
  tries.set(what, times + 1);
  return times < enough;
}

/** Keeps a finding once, with every page it is on, and a picture of the first. */
async function keep(page: Page, one: Found) {
  const key = `${one.kind}|${one.element}`;
  const known = found.get(key);
  if (known !== undefined) {
    known.pages.add(one.page);
    return;
  }
  pictures += 1;
  const picture = `${String(pictures).padStart(3, '0')}.png`;
  found.set(key, { ...one, picture, pages: new Set([one.page]) });
  await page.screenshot({ path: `${folder}${picture}` });
}

async function openVisit(page: Page, { path }: Visit) {
  await page.goto('about:blank');
  await page.goto(path);
  await page.waitForLoadState('networkidle');
  await page.waitForFunction((spin) => document.querySelector(spin) === null, busy);
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(250);
}

async function roomNow(page: Page): Promise<Room> {
  const all = await page.evaluate(measureRoom);
  return new Map(all.map((each) => [`${each.kind}|${each.element}`, each]));
}

type Room = Map<string, Finding>;

interface Swept {
  atRest: Room;
  withFrame: boolean;
  say: (all: readonly StateFinding[]) => Promise<void>;
  roomLost: (before: Room, state: string) => Promise<void>;
  at: { page: string; window: string };
}

/** Points at, Tabs through and presses what `visit` shows. */
async function tryOut(page: Page, visit: Visit, { atRest, withFrame, say, roomLost, at }: Swept) {
  // The pointer, on one of each.
  await page.mouse.move(1, 1);
  const targets = (await page.evaluate(() => window.probe.targets())).filter(
    ({ frame, look }) => (!frame || withFrame) && untried(look),
  );
  const point = async (id: string, name: string, box: { x: number; y: number }, wait = 60) => {
    // What the one before it moved is back by then.
    await page.mouse.move(1, 1);
    await page.waitForTimeout(wait);
    await page.evaluate((one) => {
      window.probe.rest();
      window.probe.watch(one);
    }, id);
    await page.mouse.move(box.x, box.y);
    await page.waitForTimeout(260);
    return page.evaluate((one) => window.probe.watched(one), name);
  };
  for (const { id, name } of targets) {
    const box = await page.locator(`[data-probe="${id}"]`).boundingBox({ timeout: 1000 });
    if (box === null) {
      continue;
    }
    const middle = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    const first = await point(id, name, middle);
    // Seen twice, so what the page itself did meanwhile is not laid to the pointer.
    const again = first.length === 0 ? [] : await point(id, name, middle, 400);
    await say(first.filter(({ kind }) => again.some((each) => each.kind === kind)));
  }

  // The focus, from stop to stop.
  await page.mouse.move(1, 1);
  await page.waitForTimeout(200);
  await page.evaluate(() => {
    window.probe.rest();
  });
  let last: { id: string; name: string } | null = null;
  for (let stop = 0; stop < 45; stop += 1) {
    await page.keyboard.press('Tab');
    await page.waitForTimeout(200);
    const now = await page.evaluate(() => window.probe.focused());
    if (last !== null) {
      await say(await page.evaluate((one) => window.probe.unfocused(one.id, one.name), last));
    }
    if (now === null) {
      break;
    }
    last = now;
  }

  // What opens. Each on a page opened anew where the one before left it changed.
  const openers = targets.filter(({ opens }) => opens);
  const names = new Set<string>();
  let changed = true;
  for (const { name } of openers) {
    if (names.has(name)) {
      continue;
    }
    names.add(name);
    if (changed) {
      await openVisit(page, visit);
    }
    changed = true;
    const target = await page.evaluate((one) => {
      const same = window.probe.targets().find((each) => each.name === one);
      window.probe.rest();
      return same;
    }, name);
    if (target === undefined) {
      continue;
    }
    const address = page.url();
    await page
      .locator(`[data-probe="${target.id}"]`)
      .click({ timeout: 1500 })
      .catch(() => null);
    await page.waitForTimeout(350);
    if (new URL(page.url()).pathname !== new URL(visit.path, page.url()).pathname) {
      continue;
    }
    const over = await page.evaluate((one) => window.probe.opened(one.id, one.name), target);
    await say(over.found);
    if (over.count > 0) {
      await roomLost(atRest, `sesudah ${name} ditekan`);
    }
    const early = await page.locator('.ant-form-item-explain-error').allTextContents();
    if (early.length > 0 && !target.saves) {
      const detail = `"${early[0] ?? ''}" muncul sesudah ${name} ditekan, belum ada yang diisi`;
      await keep(page, { kind: 'salah sebelum diisi', element: early[0] ?? '', detail, ...at });
    }
    // Closed again and nothing else changed, the page serves for the next one too.
    await page.keyboard.press('Escape');
    await page.mouse.move(1, 1);
    await page.waitForTimeout(300);
    const left = await page.evaluate((one) => window.probe.opened(one.id, one.name), target);
    changed = left.count > 0 || page.url() !== address;
  }
}

async function sweep(
  page: Page,
  {
    visit,
    window,
    whole,
    withFrame,
  }: { visit: Visit; window: Size; whole: boolean; withFrame: boolean },
) {
  const at = { page: pageOf(visit), window: `${String(window.width)}x${String(window.height)}` };
  const say = async (all: readonly StateFinding[]) => {
    for (const one of all) {
      await keep(page, { ...one, ...at });
    }
  };
  /** The room lost since `before`, said with the state the page is in now. */
  const roomLost = async (before: Room, state: string) => {
    for (const [key, { kind, element, gap }] of await roomNow(page)) {
      // The calendar is drawn by AntD, and no theme sets its room.
      if (!before.has(key) && !element.includes('ant-picker')) {
        const detail = `${String(gap)}px, ${state}`;
        await keep(page, { kind: `jarak (${kind})`, element, detail, ...at });
      }
    }
  };

  await openVisit(page, visit);
  await roomLost(new Map(), 'diam');
  const atRest = await roomNow(page);

  if (whole) {
    await tryOut(page, visit, { atRest, withFrame, say, roomLost, at });
  }

  // A form asked to save with nothing in it.
  const save = page.locator('form button[type="submit"], [data-form-bar] button').last();
  await openVisit(page, visit);
  if (/\/(new|edit)$/.test(visit.route) && (await save.count()) > 0) {
    await save.click({ timeout: 1500 }).catch(() => null);
    await page.waitForTimeout(500);
    await roomLost(atRest, 'sesudah simpan ditolak');
  }
}

async function run(browser: Browser, baseURL: string | undefined) {
  // Used in the first window; the others are looked at, at rest and with a save refused.
  const queue = wanted.flatMap((visit, first) =>
    windows.map((window, nth) => ({ visit, window, whole: nth === 0, withFrame: first === 0 })),
  );
  const failed: string[] = [];
  await Promise.all(
    Array.from({ length: abreast }, async () => {
      for (let next = queue.shift(); next !== undefined; next = queue.shift()) {
        const { visit, window } = next;
        const page = await browser.newPage({
          ...devices['Desktop Chrome'],
          baseURL,
          viewport: window,
        });
        try {
          // The clock stands still and the page does not: what moves is what is looked for.
          await page.clock.setFixedTime(today);
          await page.addInitScript(installProbe);
          await answerHealth(page);
          const own = { ...responses, ...visit.instead };
          await answer(
            page,
            Object.fromEntries(
              Object.entries(own).map(([path, body]) => [path, asUsed(path, body)]),
            ),
          );
          await refuseSaves(page);
          const broken: string[] = [];
          page.on('pageerror', ({ message }) => broken.push(message));
          page.on('console', (said) => {
            if (said.type() === 'error' && /^\w*Error: /.test(said.text())) {
              broken.push(said.text());
            }
          });
          await sweep(page, next);
          // A page that breaks shows a tidy message, which every measure passes.
          for (const message of new Set(broken.map((each) => each.split('\n')[0] ?? ''))) {
            await keep(page, {
              kind: 'halaman rusak',
              element: message,
              detail: 'galat saat dipakai',
              page: pageOf(visit),
              window: `${String(window.width)}x${String(window.height)}`,
            });
          }
          console.log(`${pageOf(visit)} ${String(window.width)}`);
        } catch (error) {
          failed.push(`${pageOf(visit)} ${String(window.width)}: ${String(error).split('\n')[0]}`);
        }
        await page.close();
      }
    }),
  );
  return failed;
}

function report(failed: readonly string[]) {
  const all = [...found.values()].sort((a, b) => b.pages.size - a.pages.size);
  const lines = [...new Set(all.map(({ kind }) => kind))].flatMap((kind) => {
    const those = all.filter((one) => one.kind === kind);
    return [
      `\n## ${kind} (${String(those.length)})\n`,
      ...those.map(
        ({ element, detail, pages, window, picture }) =>
          `- ${element}: ${detail} [${window}, ${String(pages.size)} halaman: ${[...pages].slice(0, 3).join(', ')}] ${picture ?? ''}`,
      ),
    ];
  });
  const missed =
    failed.length === 0 ? [] : ['\n## Tidak terperiksa\n', ...failed.map((x) => `- ${x}`)];
  return [`# Sapuan ${String(wanted.length)} halaman`, ...lines, ...missed].join('\n');
}

await rm(folder, { recursive: true, force: true });
await mkdir(folder, { recursive: true });
const given = process.env.E2E_BASE_URL;
const server =
  given === undefined
    ? await createServer({
        root: fileURLToPath(new URL('..', import.meta.url)),
        logLevel: 'error',
        server: { forwardConsole: false },
      })
    : null;
await server?.listen();
// Texts as wide as on the CI runner, as pages-spacing.spec.ts has them.
const fonts = fileURLToPath(new URL('./fontconfig-cloud.conf', import.meta.url));
const browser = await chromium.launch({
  ...config.use?.launchOptions,
  ...(process.env.CLAUDE_CODE_REMOTE === 'true' && {
    env: { ...process.env, FONTCONFIG_FILE: fonts },
  }),
});
try {
  const failed = await run(browser, given ?? server?.resolvedUrls?.local[0]);
  await writeFile(`${folder}laporan.md`, report(failed));
  console.log(`${String(found.size)} temuan: ${folder}laporan.md`);
} finally {
  await browser.close();
  await server?.close();
}
