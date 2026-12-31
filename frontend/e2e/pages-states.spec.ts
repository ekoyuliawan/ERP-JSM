/// <reference lib="dom" />
// The forms while they are used, in a window as tall as the usual desktop one, where their bar also
// names the keys that save: what a folded isian opens, and what a refused save says. The room of a
// page at rest is held by pages-spacing.spec.ts, and `npm run sweep` tries every part of every page.
import { type Page, expect, test } from '@playwright/test';

import { messages } from '../src/lib/messages/index.ts';
import { answerHealth, busy, open } from './browser.ts';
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
  await expect(page.getByRole('group', { name: text.barLabel })).toBeVisible();
  await page.waitForLoadState('networkidle');
  await expect(page.locator(busy)).toHaveCount(0);
  await page.evaluate(() => document.fonts.ready);
}

const said = (found: readonly Finding[]) =>
  found.map(({ kind, element, gap }) => `${kind} · ${element} · ${String(gap)}px`);

const forms = visits.filter(
  ({ route }) => /\/new$/.test(route) && !/roles|handovers|customers|vendors/.test(route),
);

for (const visit of forms) {
  test(`${pageOf(visit)} berjarak cukup sesudah simpan ditolak`, async ({ page }) => {
    await openForm(page, visit);

    await page.getByRole('button', { name: text.saveAndSubmit, exact: true }).click();
    await expect(page.locator('.ant-form-item-explain-error').first()).toBeVisible();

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
