/// <reference lib="dom" />
// The room of every page: how far text, columns, icons, and boxes stand from each other.
// What these checks are for, and what answers them: browser.ts.
import { fileURLToPath } from 'node:url';

import { type Page, expect, test } from '@playwright/test';

import config from '../playwright.config.ts';
import { messages } from '../src/lib/messages/index.ts';
import { answerHealth, busy, fewOf, open, printInArial } from './browser.ts';
import { responses } from './fixtures/responses.ts';
import { daftar } from './spacing/daftar.ts';
import { detail } from './spacing/detail.ts';
import { form } from './spacing/form.ts';
import { grownUnderPointer } from './spacing/hover.ts';
import { kerangka } from './spacing/kerangka.ts';
import { laporan } from './spacing/laporan.ts';
import { master } from './spacing/master.ts';
import { type Finding, measureRoom } from './spacing/measure.ts';
import { type PageKind, type Row, kindOf, pageOf } from './spacing/rows.ts';
import { type Answers, type Visit, visits } from './visits.ts';

const window = { width: 1366, height: 650 };

// A measure of Room is that of CI. A cloud container hints its fonts otherwise than the CI runner,
// and a column then stands up to 5px wider or narrower: there this file alone hints them as CI does.
if (process.env.CLAUDE_CODE_REMOTE === 'true') {
  const fonts = fileURLToPath(new URL('./fontconfig-cloud.conf', import.meta.url));
  test.use({
    launchOptions: {
      ...config.use?.launchOptions,
      env: { ...process.env, FONTCONFIG_FILE: fonts },
    },
  });
}

const lists: Record<PageKind, readonly Row[]> = { daftar, detail, form, master, laporan };
const rowOf = (visit: Visit, { kind, element }: Finding): Row =>
  `${pageOf(visit)} · ${kind} · ${element}`;
/** A row of the frame without its page, which every page shares. */
const anywhere = (row: string) => row.slice(row.indexOf(' · ') + 3);

/** Opens `visit` at `window` answered with `instead`, and waits until it shows what it holds. */
async function openWhole(page: Page, { route, path }: Visit, instead: Answers) {
  await page.setViewportSize(window);
  await answerHealth(page);
  await open(page, path, instead);
  // A print takes the font of its device, which would make the measures those of this machine.
  if (route.startsWith('/print/')) {
    await printInArial(page);
  }
  const loaded =
    route === '/login'
      ? page.getByRole('button', { name: messages.auth.submit })
      : page.getByRole('heading', { level: 1 }).first();
  await expect(loaded).toBeVisible();
  // What a form asks for once its record has arrived, such as the open uang muka of a Faktur, shows
  // no spinner until it is asked: measured before that, its rows would seem gone.
  await page.waitForLoadState('networkidle');
  await expect(page.locator(busy)).toHaveCount(0);
  // The page is what it shows when loaded, not why it could not be.
  await expect(page.locator('.ant-alert-error, .ant-result')).toHaveCount(0);
  await expect(page.getByRole('button', { name: messages.retry })).toHaveCount(0);
  await page.evaluate(() => document.fonts.ready);
}

/**
 * The room `visit` does not give, on an ordinary day. Where the page is a list as tall as the
 * window, its foot is measured with three rows: a full list hides a foot that floats.
 */
async function roomOf(page: Page, visit: Visit) {
  await openWhole(page, visit, visit.instead ?? {});
  const found = (await page.evaluate(measureRoom)).filter(({ kind }) => kind !== 'kaki');
  // Here, on the page as it is measured, and not on the one with three rows below.
  expect
    .soft(await grownUnderPointer(page), 'membesar saat disorot, jadi yang di sekitarnya bergeser')
    .toEqual([]);
  if ((await page.locator('[data-sheet="fill"] .ant-pagination').count()) === 0) {
    return found;
  }
  const answers = { ...responses, ...visit.instead };
  await page.unrouteAll();
  await openWhole(
    page,
    visit,
    Object.fromEntries(
      Object.entries(answers).map(([path, body]) => [
        path,
        path === '/api/v1/me' ? body : fewOf(body),
      ]),
    ),
  );
  return [...found, ...(await page.evaluate(measureRoom)).filter(({ kind }) => kind === 'kaki')];
}

/** Fails on what is found and not listed, and on a row that no longer happens. */
function compare(found: readonly string[], listed: readonly string[], file: string) {
  expect
    .soft(
      found.filter((row) => !listed.includes(row)),
      `jarak yang kurang: betulkan, atau catat di e2e/spacing/${file}.ts`,
    )
    .toEqual([]);
  expect
    .soft(
      listed.filter((row) => !found.includes(row)),
      `sudah beres: hapus barisnya dari e2e/spacing/${file}.ts`,
    )
    .toEqual([]);
}

// WCAG 1.4.12: with the spacing a reader may set, nothing is drawn through what stands beside it.
for (const route of ['/sales/invoices', '/sales/withholding-certificates']) {
  test(`${route} tidak bertumpuk saat jarak huruf dilebarkan`, async ({ page }) => {
    const visit = visits.find((each) => each.route === route);
    if (visit === undefined) {
      throw new Error(`${route} is not among the visits`);
    }
    await openWhole(page, visit, visit.instead ?? {});
    await page.addStyleTag({
      content:
        '* { line-height: 1.5 !important; letter-spacing: 0.12em !important; word-spacing: 0.16em !important }',
    });

    const found = await page.evaluate(measureRoom);
    expect(found.filter(({ kind }) => kind === 'timpa')).toEqual([]);
    const search = page.getByRole('button', { name: messages.search.button });
    const beyond = await search.evaluate((button) => button.scrollWidth - button.clientWidth);
    expect(beyond, 'tombol pintasannya di dalam kotak cari').toBeLessThanOrEqual(0);
  });
}

for (const visit of visits) {
  const name = pageOf(visit);
  test(`${name} berjarak cukup`, async ({ page }, info) => {
    const found = await roomOf(page, visit);
    // The distances, for whoever fixes the row.
    await info.attach('jarak', {
      body: JSON.stringify(found.map((each) => ({ row: rowOf(visit, each), ...each }))),
      contentType: 'application/json',
    });

    const file = kindOf(visit.route);
    compare(
      found.filter(({ frame }) => !frame).map((each) => rowOf(visit, each)),
      lists[file].filter((row) => row.startsWith(`${name} · `)),
      file,
    );
    // Whether a row of the frame still happens is for the check of the frame, below.
    const shared = kerangka.map(anywhere);
    expect
      .soft(
        found
          .filter(({ frame }) => frame)
          .map((each) => rowOf(visit, each))
          .filter((row) => !shared.includes(anywhere(row))),
        'jarak bingkai yang kurang: betulkan, atau catat di e2e/spacing/kerangka.ts',
      )
      .toEqual([]);
  });
}

// One page of each module, which lights each entry of the rail, and those the rows name.
test('bingkai halaman berjarak cukup', async ({ page }) => {
  const modules = [
    '/',
    '/sales/invoices',
    '/purchasing/bills',
    '/cash-bank/receipts',
    '/finance/manual-journals',
    '/settings/company',
  ];
  const named = kerangka.map((row) => row.slice(0, row.indexOf(' · ')));
  const found: string[] = [];
  for (const visit of visits.filter((each) => [...modules, ...named].includes(pageOf(each)))) {
    await page.unrouteAll();
    await openWhole(page, visit, visit.instead ?? {});
    const frame = (await page.evaluate(measureRoom)).filter((each) => each.frame);
    found.push(...frame.map((each) => anywhere(rowOf(visit, each))));
  }

  compare(found, kerangka.map(anywhere), 'kerangka');
});

test('setiap baris sisa menyebut halaman yang ada, di berkas jenisnya, sekali saja', () => {
  const pages = new Map(visits.map((visit) => [pageOf(visit), kindOf(visit.route)]));
  const wrong = Object.entries({ ...lists, kerangka }).flatMap(([file, rows]) =>
    rows.filter((row, at) => {
      const kind = pages.get(row.slice(0, row.indexOf(' · ')));
      return (
        kind === undefined || (file !== 'kerangka' && kind !== file) || rows.indexOf(row) !== at
      );
    }),
  );

  expect(wrong).toEqual([]);
});

// The measurer itself, on pages drawn for it.
test.describe('pengukur jarak', () => {
  const measured = async (page: Page, body: string) => {
    await page.setViewportSize(window);
    await page.setContent(`<style>body { margin: 0; font: 14px/20px sans-serif }</style>${body}`);
    const found = await page.evaluate(measureRoom);
    return found.map(({ kind, element }) => `${kind}: ${element}`);
  };
  const card = (padding: string, content: string) =>
    `<div class="_card_abcde_1" style="background: #ddd; margin: 40px; padding: ${padding}">${content}</div>`;

  test('teks yang menempel ke sisi kotaknya dilaporkan, yang berjarak cukup tidak', async ({
    page,
  }) => {
    const name = '<span class="_name_abcde_2">Nama</span>';

    expect(await measured(page, card('8px 4px', name))).toEqual(['tepi: span.name dalam div.card']);
    expect(await measured(page, card('4px 8px', name))).toEqual([]);
    // Half a pixel short still passes.
    expect(await measured(page, card('8px 7.6px', name))).toEqual([]);
    expect(await measured(page, card('8px 7.4px', name))).not.toEqual([]);
  });

  test('teks yang menempel ke atas atau bawah kotaknya dilaporkan', async ({ page }) => {
    const found = await measured(page, card('0 16px', '<div class="_name_abcde_2">Nama</div>'));

    expect(found).toEqual(['tepi: div.name dalam div.card']);
  });

  test('nama tombol pintasan cukup 5px dari sisinya', async ({ page }) => {
    const key = (padding: number) =>
      `<kbd style="display: inline-block; margin: 40px; border: 1px solid #000; padding: 5px ${String(padding)}px">Ctrl K</kbd>`;

    // Its border is part of the room: 5px and 4px from the edge of the key.
    expect(await measured(page, key(4))).toEqual([]);
    expect(await measured(page, key(3))).toEqual(['tepi: body>kbd dalam body>kbd']);
  });

  test('dua teks yang saling menimpa dilaporkan, yang tertutup kotak berwarna tidak', async ({
    page,
  }) => {
    const over = (look: string) =>
      `<div class="_title_abcde_2" style="margin: 40px 40px 0">Pengembalian Dana</div>
       <div class="_note_abcde_2" style="position: relative; margin: -12px 40px 0; ${look}">Kredit diambil lebih dulu</div>`;

    expect(await measured(page, over(''))).toEqual(['timpa: div.title | div.note']);
    expect(await measured(page, over('margin-top: 0'))).toEqual([]);
    expect(await measured(page, over('background: #fff'))).not.toContainEqual(
      expect.stringMatching(/^timpa/),
    );
  });

  // Each of these has text or a box hard against an edge on purpose.
  const crowded = (inside: string) => card('0 0', inside);

  test('teks yang dipotong elipsis diukur dari bagian yang terlihat', async ({ page }) => {
    const cut = `<div class="_name_abcde_2" style="overflow: hidden; text-overflow: ellipsis; white-space: nowrap">${'Sinarjayaabadi'.repeat(20)}</div>`;

    expect(await measured(page, card('8px 16px', cut))).toEqual([]);
  });

  test('isi panel yang sedang terlipat tidak dilaporkan', async ({ page }) => {
    const folded = `<div style="height: 1px; width: 1px; overflow: hidden; clip-path: inset(50%)">Catatan</div>`;

    expect(await measured(page, crowded(folded))).toEqual([]);
  });

  test('teks pembaca layar tidak dilaporkan', async ({ page }) => {
    const heard = `<span style="position: absolute; width: 1px; height: 1px; overflow: hidden; white-space: nowrap">Total</span>`;

    expect(await measured(page, crowded(heard))).toEqual([]);
  });

  test('angka hitungan di dalam pil tidak dilaporkan', async ({ page }) => {
    const pill = `<span class="_count_abcde_2" style="margin-left: 40px; border-radius: 10px; background: #000; color: #fff; padding: 0 9px">12</span>`;

    expect(await measured(page, pill)).toEqual([]);
  });

  test('isi ant-tag tidak dilaporkan', async ({ page }) => {
    const tag = `<span class="ant-tag" style="margin-left: 40px; border: 1px solid #000; padding: 0 2px">Sehat</span>`;

    expect(await measured(page, tag)).toEqual([]);
  });

  test('teks yang tergulir keluar dari tabelnya tidak diukur terhadap kotak di luarnya', async ({
    page,
  }) => {
    const scrolled = `<div style="height: 30px; overflow: auto; margin: 0 16px">
      <div style="height: 60px"></div><div class="_name_abcde_2">Nama</div>
    </div>`;

    expect(await measured(page, card('8px 0', scrolled))).toEqual([]);
  });

  const table = (
    padding: number,
  ) => `<table class="_lines_abcde_3" style="margin: 40px; border-collapse: collapse">
    <thead><tr><th style="padding: 8px ${String(padding)}px">Harga</th><th style="padding: 8px ${String(padding)}px">Pajak</th></tr></thead>
    <tbody><tr><td style="padding: 8px ${String(padding)}px">100</td><td style="padding: 8px ${String(padding)}px">PPN</td></tr></tbody>
  </table>`;

  test('isi dua kolom tabel yang bersebelahan berjarak 16px, menurut judul kolomnya', async ({
    page,
  }) => {
    expect(await measured(page, table(8))).toEqual([]);
    expect(await measured(page, table(4))).toEqual(['kolom: table.lines: Harga | Pajak']);
  });

  const pair = (gap: number) =>
    `<div style="display: flex; margin: 40px; column-gap: ${String(gap)}px"><span class="_label_abcde_4">Mata uang</span><span class="_value_abcde_4">IDR</span></div>`;

  test('label dan isi di sebelahnya berjarak 8px', async ({ page }) => {
    expect(await measured(page, pair(8))).toEqual([]);
    expect(await measured(page, pair(4))).toEqual(['label: span.label | span.value']);
  });

  test('kata-kata satu kalimat bukan label dan isinya', async ({ page }) => {
    const sentence = `<p style="margin: 40px">Total <b>Rp1.000</b><span class="_cents_abcde_5">,00</span> saja</p>`;

    expect(await measured(page, sentence)).toEqual([]);
  });

  const icon = '<svg width="14" height="14" style="display: inline-block"></svg>';
  const status = (gap: number) =>
    `<div style="margin: 40px"><span class="_status_abcde_6" style="display: inline-flex; align-items: center; column-gap: ${String(gap)}px">${icon}<span>Lunas</span></span></div>`;

  test('ikon dan katanya berjarak 6px', async ({ page }) => {
    expect(await measured(page, status(6))).toEqual([]);
    expect(await measured(page, status(4))).toEqual(['ikon: span.status']);
  });

  const boxes = (gap: number, joined = '') =>
    `<div class="${joined}" style="display: flex; margin: 40px; column-gap: ${String(gap)}px">
      <button class="ant-btn" style="width: 80px; height: 32px; border: 1px solid #000"></button>
      <button class="ant-btn" style="width: 80px; height: 32px; border: 1px solid #000"></button>
    </div>`;

  test('dua kotak bertepi yang bersebelahan berjarak 8px', async ({ page }) => {
    expect(await measured(page, boxes(8))).toEqual([]);
    expect(await measured(page, boxes(4))).toEqual(['kotak: button.ant-btn | button.ant-btn']);
  });

  test('isian berpenambah tidak dilaporkan', async ({ page }) => {
    expect(await measured(page, boxes(0, 'ant-space-compact'))).toEqual([]);
  });

  test('teks pembaca layar di luar layar tidak dilaporkan', async ({ page }) => {
    const heard = `<div style="border: 1px solid #000; margin: 40px; padding: 8px 16px"><span style="position: absolute; left: -10000px">Jumlah</span><span>Rp1</span></div>`;

    expect(await measured(page, heard)).toEqual([]);
  });

  const column = (value: string) =>
    `<td style="padding: 0; border: 1px solid #000"><input class="ant-input" value="${value}" style="width: 120px; border: 0; background: transparent; padding: 4px 10px; text-align: ${value === '12' ? 'right' : 'left'}"></td>`;

  test('isian tanpa tepi di tabel diukur dari isinya, bukan dari kotaknya', async ({ page }) => {
    const grid = `<table class="_grid_abcde_3" style="margin: 40px; border-collapse: collapse"><tbody><tr>${column('12')}${column('Orang')}</tr></tbody></table>`;

    expect(await measured(page, grid)).toEqual([]);
  });

  test('teks yang tertutup bagian lain tidak dipasangkan', async ({ page }) => {
    // "Tertutup" starts 4px past "Tagihan", under the box that holds that.
    const covered = `<div style="position: absolute; top: 40px; left: 102px">Tertutup</div>
      <div style="position: absolute; top: 40px; left: 40px; width: 200px; background: #fff; padding: 0 8px"><span style="display: inline-block; width: 50px">Tagihan</span></div>`;

    expect(await measured(page, covered)).not.toContainEqual(expect.stringMatching(/^label/));
  });

  test('panah pilihan yang dekat dengan nilai terpotong tidak dilaporkan', async ({ page }) => {
    const select = `<div style="display: inline-flex; margin: 40px; column-gap: 4px"><span>SINAR</span><span class="ant-select-suffix">${icon}</span></div>`;

    expect(await measured(page, select)).toEqual([]);
  });

  test('menu di bingkai dan kotak di halaman bukan dua kotak bersebelahan', async ({ page }) => {
    const button =
      '<button class="ant-btn" style="width: 80px; height: 32px; border: 1px solid #000"></button>';
    const framed = `<div style="display: flex; column-gap: 4px">${button}<main>${button}</main></div>`;

    expect(await measured(page, framed)).toEqual([]);
  });

  // A list of one row in a sheet as tall as the window: `scroller` says how its rows take the
  // height the foot leaves.
  const list = (
    scroller: string,
  ) => `<div data-sheet="fill" style="display: flex; flex-direction: column; height: ${String(window.height)}px">
    <div style="flex: ${scroller}; overflow: auto"><div style="padding: 8px 16px">Satu baris</div></div>
    <div class="_foot_abcde_7" style="padding: 8px 16px"><ul class="ant-pagination"><li>1</li></ul></div>
  </div>`;

  test('kaki daftar yang tidak sampai ke ujung bawah jendela dilaporkan', async ({ page }) => {
    expect(await measured(page, list('1 1 auto'))).toEqual([]);
    expect(await measured(page, list('0 1 auto'))).toEqual(['kaki: div.foot']);
  });
});
