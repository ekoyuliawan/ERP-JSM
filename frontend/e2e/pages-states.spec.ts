/// <reference lib="dom" />
// The forms while they are used, in a window as tall as the usual desktop one, where their bar also
// names the keys that save: what a folded isian opens, and what a refused save says. The room of a
// page at rest is held by pages-spacing.spec.ts, and `npm run sweep` tries every part of every page.
import { type Page, expect, test } from '@playwright/test';

import { messages } from '../src/lib/messages/index.ts';
import { answerHealth, busy, open, refuseSaves } from './browser.ts';
import { type Finding, measureRoom } from './spacing/measure.ts';
import { pageOf } from './spacing/rows.ts';
import { installProbe } from './spacing/states.ts';
import { type Visit, visits } from './visits.ts';

const size = { width: 1440, height: 900 };
const text = messages.documentForm;

async function openForm(page: Page, { path, instead }: Visit) {
  await page.setViewportSize(size);
  await page.addInitScript(installProbe);
  await answerHealth(page);
  await open(page, path, instead);
  await refuseSaves(page);
  await expect(page.getByRole('group', { name: text.barLabel })).toBeVisible();
  await page.waitForLoadState('networkidle');
  await expect(page.locator(busy)).toHaveCount(0);
  await page.evaluate(() => document.fonts.ready);
}

const said = (found: readonly Finding[]) =>
  found.map(({ kind, element, gap }) => `${kind} · ${element} · ${String(gap)}px`);

const forms = visits.filter(
  ({ route }) => route.endsWith('/new') && !/roles|handovers|customers|vendors/.test(route),
);

for (const visit of forms) {
  test(`${pageOf(visit)} berjarak cukup sesudah simpan ditolak`, async ({ page }) => {
    await openForm(page, visit);

    await page.getByRole('button', { name: text.saveAndSubmit, exact: true }).click();
    await expect(page.locator('.ant-form-item-explain-error').first()).toBeVisible();
    // A message still coming in is not yet where it stays.
    await expect(
      page.locator('[class*="show-help"][class*="-appear"], [class*="show-help"][class*="-enter"]'),
    ).toHaveCount(0);

    expect(said(await page.evaluate(measureRoom))).toEqual([]);
  });

  test(`isian terlipat di ${pageOf(visit)} terbuka lepas dari tombol dan isian di sebelahnya`, async ({
    page,
  }) => {
    await openForm(page, visit);
    const main = page.getByRole('main');
    // The buttons of FoldedFields: what they open takes the stop of Tab in their place.
    const names = await main.locator('button[aria-expanded][tabindex="-1"]').allInnerTexts();
    test.skip(names.length === 0, 'form ini tidak punya isian terlipat');

    for (const name of names) {
      const button = main.getByRole('button', { name, exact: true });
      const target = await page.evaluate((one) => {
        window.probe.rest();
        return window.probe.targets().find((each) => each.name.includes(`«${one}`));
      }, name);
      await button.click();
      await expect(button).toHaveAttribute('aria-expanded', 'true');

      const { found, count } = await page.evaluate(
        (one) => window.probe.opened(one, one),
        target?.id ?? '',
      );
      expect(count, `${name} membuka panel`).toBe(1);
      expect(found.map(({ kind, detail }) => `${name}: ${kind}, ${detail}`)).toEqual([]);
      expect(said(await page.evaluate(measureRoom)), `jarak di ${name}`).toEqual([]);
      await button.click();
    }
  });
}

// The one message of a head that takes two lines, over the title of the part below it (#707).
for (const width of [1440, 1366]) {
  test(`pesan rekening tujuan yang sama berdiri lepas dari judul di bawahnya pada ${String(width)}px`, async ({
    page,
  }) => {
    const { sameAccount, feeTitle } = messages.cashTransfers;
    // Its data holds one Rekening on both sides.
    const route = '/cash-bank/transfers/$cashTransferId/edit';
    const visit = visits.find((each) => each.route === route);
    if (visit === undefined) {
      throw new Error(`tidak ada kunjungan ${route}`);
    }
    await openForm(page, visit);
    // Short, where the room under an isian is smallest.
    await page.setViewportSize({ width, height: 650 });
    await page.getByRole('button', { name: text.saveAndSubmit, exact: true }).click();
    const message = page.getByText(sameAccount, { exact: true });
    await expect(message).toBeVisible();
    await expect(
      page.locator('[class*="show-help"][class*="-appear"], [class*="show-help"][class*="-enter"]'),
    ).toHaveCount(0);

    const above = await message.boundingBox();
    const title = await page.getByRole('heading', { level: 2, name: feeTitle }).boundingBox();
    expect((title?.y ?? 0) - ((above?.y ?? 0) + (above?.height ?? 0))).toBeGreaterThanOrEqual(4);
  });
}

// The probe itself, on pages drawn for it: each fault the user found on 31 December 2026, and the
// same part without it.
test.describe('alat keadaan', () => {
  const draw = async (page: Page, body: string) => {
    await page.setViewportSize(size);
    await page.setContent(`<style>body { margin: 0; font: 14px/20px sans-serif }</style>${body}`);
    await page.evaluate(installProbe);
  };
  const pointedAt = async (page: Page) => {
    const id = await page.evaluate(() => {
      const target = window.probe.targets().at(0);
      window.probe.rest();
      window.probe.watch(target?.id ?? '');
      return target?.id ?? '';
    });
    await page.locator(`[data-probe="${id}"]`).hover();
    await page.waitForTimeout(400);
    const found = await page.evaluate(() => window.probe.watched('Ubah'));
    return found.map(({ kind }) => kind);
  };
  const row = (hover: string) =>
    `<style>button { border: 0; padding: 0; background: none; transition: border-color 160ms } button:hover { ${hover} }</style>
     <table><tbody><tr><td>Aktif</td><td><button style="border-color: rgb(91, 52, 201)">Ubah</button></td><td>x</td></tr></tbody></table>`;

  test('tombol yang melebar dan garisnya berkilat saat disorot dilaporkan', async ({ page }) => {
    await draw(page, row('border: 1px solid transparent !important'));
    expect(await pointedAt(page)).toEqual(['goyang', 'kilat']);
  });

  test('tombol yang hanya berganti warna tulisan saat disorot tidak dilaporkan', async ({
    page,
  }) => {
    await draw(page, row('color: rgb(91, 52, 201)'));
    expect(await pointedAt(page)).toEqual([]);
  });

  const folded = (place: string) =>
    `<main style="position: relative; padding: 40px 40px 300px 400px">
       <label style="position: absolute; left: 120px; top: 44px">Referensi</label>
       <button aria-haspopup="true" onclick="panel.hidden = false">Catatan</button>
       <div id="panel" hidden style="position: absolute; ${place}; width: 300px; height: 40px; background: #fff; box-shadow: 0 2px 8px #0004"></div>
     </main>`;
  const openedBy = async (page: Page) => {
    const target = await page.evaluate(() => {
      window.probe.rest();
      return window.probe.targets().at(0)?.id ?? '';
    });
    await page.getByRole('button').click();
    const { found } = await page.evaluate((id) => window.probe.opened(id, 'Catatan'), target);
    return found.map(({ kind }) => kind);
  };

  test('panel yang menempel di samping tombolnya dan menutupi isian dilaporkan', async ({
    page,
  }) => {
    await draw(page, folded('left: 100px; top: 36px'));
    expect(await openedBy(page)).toEqual(['panel menempel', 'panel menutupi barisnya']);
  });

  test('panel di bawah tombolnya dengan jarak tidak dilaporkan', async ({ page }) => {
    await draw(page, folded('left: 400px; top: 72px'));
    expect(await openedBy(page)).toEqual([]);
  });

  const message = (gap: number) =>
    `<div style="margin: 40px"><div>1 isian perlu diperbaiki</div>
     <kbd style="display: inline-block; margin-top: ${String(gap)}px; border: 1px solid #000; padding: 5px 8px">Ctrl S</kbd></div>`;

  test('tulisan yang menempel ke kotak di bawahnya dilaporkan', async ({ page }) => {
    await draw(page, message(0));
    expect((await page.evaluate(measureRoom)).map(({ kind }) => kind)).toEqual(['tegak']);
    await draw(page, message(4));
    expect(await page.evaluate(measureRoom)).toEqual([]);
  });
});
