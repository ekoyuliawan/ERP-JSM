/// <reference lib="dom" />
// `npm run sweep -- [<part of a route>] [--jendela 1366x650,1440x900] [--bagian i/n] [--periksa]`
// uses every page as a User would, and writes what goes wrong while it is used to
// .scratch/sweep/laporan.md, with a picture of each: points at every kind of control and row, Tabs
// through the page, presses what may open something, and asks a form to save with nothing in it.
// The answers are those of the page checks, with data as long as the company's own
// (fixtures/asUsed.ts). In the first window alone it also measures what is cut, small or out of
// line, what the focus, a slow load, a scroll and a print change (spacing/faults.ts, uses.ts).
// `--bagian i/n` uses the i-th of n parts of the pages. It judges nothing:
// look at each finding before it is reported (docs/agents/ui-ticket.md). `--periksa`, which CI
// runs, fails on a finding that spacing/sapuan-sisa.ts does not list and on a page not looked at.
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
import { asUsed } from './fixtures/asUsed.ts';
import { responses } from './fixtures/responses.ts';
import { installFaults } from './spacing/faults.ts';
import { type Finding, measureRoom } from './spacing/measure.ts';
import { pageOf } from './spacing/rows.ts';
import { sisa } from './spacing/sapuan-sisa.ts';
import { type StateFinding, installProbe } from './spacing/states.ts';
import {
  arrowFaults,
  choiceFaults,
  focusFaults,
  footFaults,
  installUses,
  loadFaults,
} from './spacing/uses.ts';
import { type Visit, visits } from './visits.ts';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    jendela: { type: 'string', default: '1366x650,1440x900' },
    bagian: { type: 'string', default: '1/1' },
    periksa: { type: 'boolean', default: false },
  },
});
const windows = values.jendela.split(',').map((each) => {
  const [width = 0, height = 0] = each.split('x').map(Number);
  return { width, height };
});
const [part = 0, parts = 0] = values.bagian.split('/').map(Number);
if (!Number.isInteger(part) || !Number.isInteger(parts) || part < 1 || part > parts) {
  throw new Error(`--bagian ${values.bagian}: tulis i/n dengan i dari 1 sampai n`);
}
// Every n-th page, so each part holds some of each kind.
const wanted = visits
  .filter(({ route }) => !route.startsWith('/print/') && route.includes(positionals.at(0) ?? ''))
  .filter((_, at) => at % parts === part - 1);
const folder = fileURLToPath(new URL('../../.scratch/sweep/', import.meta.url));
/** On how many pages one look is tried: the same part on a fourth page has told what it can. */
const enough = 3;
/** Pages open at once; more make the frames of a page too few to see a flash in. */
const abreast = 4;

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
/** `row` is that of spacing/sapuan-sisa.ts that lists the finding, or -1. */
const found = new Map<string, Found & { pages: Set<string>; row: number; details: Set<string> }>();
let pictures = 0;
const tries = new Map<string, number>();

/** Whether `what` is still to be tried here, and counts it. */
function untried(what: string) {
  const times = tries.get(what) ?? 0;
  tries.set(what, times + 1);
  return times < enough;
}

/**
 * Keeps a finding once, with every page it is on, and a picture of the first. One that no row lists
 * stays apart from a listed one of the same kind and element.
 */
async function keep(page: Page, one: Found) {
  const row = sisa.findIndex(
    ({ kind, element, saat }) =>
      kind === one.kind &&
      element === one.element &&
      (saat === undefined || one.detail.includes(saat)),
  );
  const key = `${one.kind}|${one.element}|${String(row)}`;
  const known = found.get(key);
  if (known !== undefined) {
    known.pages.add(one.page);
    known.details.add(one.detail);
    return;
  }
  pictures += 1;
  const picture = `${String(pictures).padStart(3, '0')}.png`;
  found.set(key, {
    ...one,
    picture,
    row,
    pages: new Set([one.page]),
    details: new Set([one.detail]),
  });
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

/**
 * The turn of a page to choose what it tries. The pages choose in the order of the list, not in the
 * order they load, so a run tries the same parts on the same pages as the run before it.
 */
interface Turn {
  /** Resolved once the pages before have chosen. */
  mine: Promise<unknown>;
  /** Says this page has chosen, or never will. */
  pass: () => void;
}

interface Swept {
  turn: Turn;
  atRest: Room;
  withFrame: boolean;
  say: (all: readonly StateFinding[]) => Promise<void>;
  roomLost: (before: Room, state: string) => Promise<void>;
  at: { page: string; window: string };
}

/** Points at, Tabs through and presses what `visit` shows. */
async function tryOut(
  page: Page,
  visit: Visit,
  { turn, atRest, withFrame, say, roomLost, at }: Swept,
) {
  // The pointer, on one of each.
  await page.mouse.move(1, 1);
  const all = await page.evaluate(() => window.probe.targets());
  await turn.mine;
  const targets = all.filter(({ frame, look }) => (!frame || withFrame) && untried(look));
  turn.pass();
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
    window.uses.hold();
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
    await say(await focusFaults(page));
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
      await say(await page.evaluate((one) => window.uses.asks(one), name));
      await say(
        await page.evaluate(() =>
          window.faults.cut('.ant-select-dropdown:not(.ant-select-dropdown-hidden)'),
        ),
      );
      // What opened, such as a calendar or a dialog, draws on the body of the page.
      await say(await page.evaluate(() => window.faults.fonts()));
      await say(await choiceFaults(page, name));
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

async function sweep(page: Page, { visit, window: size, turn, withFrame }: Job) {
  const at = { page: pageOf(visit), window: `${String(size.width)}x${String(size.height)}` };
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
  await say(await page.evaluate(() => window.faults.lanes()));
  const atRest = await roomNow(page);

  if (turn !== undefined) {
    await say(
      await page.evaluate(() => [
        ...window.faults.cut(),
        ...window.faults.small(),
        ...window.faults.fonts(),
        ...window.faults.uneven(),
      ]),
    );
    await tryOut(page, visit, { turn, atRest, withFrame, say, roomLost, at });
  }

  // A form asked to save with nothing in it.
  const save = page.locator('form button[type="submit"], [data-form-bar] button').last();
  await openVisit(page, visit);
  // Signing in is a form too.
  const form = /\/(new|edit)$|^\/login$/.test(visit.route);
  if (/\/(new|edit)$/.test(visit.route) && (await save.count()) > 0) {
    await save.click({ timeout: 1500 }).catch(() => null);
    await page.waitForTimeout(500);
    await roomLost(atRest, 'sesudah simpan ditolak');
    if (turn !== undefined) {
      await say(await page.evaluate(() => window.faults.crowded()));
    }
  }
  if (turn !== undefined) {
    await sweepOnce(page, visit, { form, say });
  }
}

/** What is tried in the first window alone, each on the page opened anew. */
async function sweepOnce(
  page: Page,
  visit: Visit,
  { form, say }: { form: boolean; say: Swept['say'] },
) {
  await say(await loadFaults(page, () => openVisit(page, visit)));

  // Scrolled down, as far as each box goes up to 300px.
  await page.evaluate(() => {
    for (const box of document.querySelectorAll('*')) {
      if (/auto|scroll/.test(getComputedStyle(box).overflowY)) {
        box.scrollTop = 300;
      }
    }
    scrollTo(0, 300);
  });
  await page.waitForTimeout(200);
  await say(await page.evaluate(() => window.faults.heads()));

  if (form) {
    await openVisit(page, visit);
    await say(await footFaults(page));
    // A date that cannot be read, in every date of the head.
    await openVisit(page, visit);
    const dates = page.locator('main .ant-picker input');
    const count = await dates.count();
    for (let at = 0; at < count && at < 3; at += 1) {
      const date = dates.nth(at);
      if ((await date.evaluate((input) => input.closest('td'))) === null) {
        await date.fill('32/13', { timeout: 1500 }).catch(() => null);
        // Left, not Tabbed on: the next stop may unfold a panel over the message.
        await date.blur({ timeout: 1500 }).catch(() => null);
        await page.waitForTimeout(500);
        await say(await page.evaluate(() => window.faults.crowded()));
      }
    }
    return;
  }

  await openVisit(page, visit);
  await say(await arrowFaults(page));

  // Ctrl K is on every page, so one page opens it.
  if (visit.route === '/sales/invoices' && visit.state === undefined) {
    await openVisit(page, visit);
    await page.keyboard.press('Control+k');
    await page.keyboard.type('sinar');
    await page.waitForTimeout(900);
    await say(await page.evaluate(() => window.faults.cut('.ant-modal')));
    await say(await choiceFaults(page, 'Ctrl K'));
  }

  // On paper, as wide as an A4 sheet.
  await openVisit(page, visit);
  await page.emulateMedia({ media: 'print' });
  await page.setViewportSize({ width: 718, height: 1000 });
  await page.waitForTimeout(300);
  await say(await page.evaluate(() => window.faults.paper()));
}

interface Job {
  visit: Visit;
  window: Size;
  /** Set where the page is used, not only looked at. */
  turn: Turn | undefined;
  withFrame: boolean;
}

function jobs(): Job[] {
  let before: Promise<unknown> = Promise.resolve();
  const next = (): Turn => {
    const mine = before;
    let chosen: () => void = () => undefined;
    before = new Promise<void>((resolve) => {
      chosen = resolve;
    });
    return {
      mine,
      pass: () => {
        void mine.then(chosen);
      },
    };
  };
  // Used in the first window; the others are looked at, at rest and with a save refused.
  return wanted.flatMap((visit, first) =>
    windows.map((window, nth) => ({
      visit,
      window,
      turn: nth === 0 ? next() : undefined,
      withFrame: first === 0,
    })),
  );
}

async function run(browser: Browser, baseURL: string | undefined) {
  const queue = jobs();
  const failed: string[] = [];
  await Promise.all(
    Array.from({ length: abreast }, async () => {
      for (let next = queue.shift(); next !== undefined; next = queue.shift()) {
        const { visit, window, turn } = next;
        const page = await browser.newPage({
          ...devices['Desktop Chrome'],
          baseURL,
          viewport: window,
        });
        try {
          // The clock stands still and the page does not: what moves is what is looked for.
          await page.clock.setFixedTime(today);
          await page.addInitScript(installProbe);
          await page.addInitScript(installFaults);
          await page.addInitScript(installUses);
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
        } finally {
          // A page that broke before it chose must not hold up those after it.
          turn?.pass();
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

/** Says what fails the run, and which listed rows this run did not see. */
function check(failed: readonly string[]) {
  const all = [...found.values()];
  const seen = new Set(all.map(({ row }) => row));
  // One part sees only its own pages, so a row it misses is no fault.
  sisa.forEach(({ kind, element, saat }, row) => {
    if (!seen.has(row)) {
      console.log(
        `Peringatan: tidak terlihat di bagian ini: ${kind} · ${element} ${saat ?? ''}`.trimEnd(),
      );
    }
  });
  const unlisted = all.filter(({ row }) => row === -1);
  // Every way it was seen: a bare element may stand for more than one part.
  for (const { kind, element, details, page, window, picture } of unlisted) {
    for (const detail of details) {
      console.log(
        `TIDAK TERCATAT ${kind} · ${element}: ${detail} [${window}, ${page}] ${picture ?? ''}`,
      );
    }
  }
  for (const each of failed) {
    console.log(`TIDAK TERPERIKSA ${each}`);
  }
  if (wanted.length === 0) {
    console.log('Tidak ada halaman yang cocok.');
  }
  return unlisted.length === 0 && failed.length === 0 && wanted.length > 0;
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
  if (values.periksa && !check(failed)) {
    process.exitCode = 1;
  }
} finally {
  await browser.close();
  await server?.close();
}
