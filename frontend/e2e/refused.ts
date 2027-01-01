/// <reference lib="dom" />
// A form as it stands after a save was refused, where most late findings were born (#741): what it
// left empty filled with the longest there is, one required isian of its head and one of its lines
// emptied, and then asked to save. For `npm run shoot -- <alamat form> --keadaan ditolak`.
import type { Locator, Page } from '@playwright/test';

import { huge, unbroken } from './fixtures.ts';

const saveButtons = 'form button[type="submit"], [data-form-bar] button';
const isian =
  'main input:not([type="checkbox"], [type="radio"], [type="hidden"], [type="file"]), main textarea';
const markedRequired = [
  '.ant-form-item:has(.ant-form-item-required) :is(input, textarea)',
  ':is(input, textarea)[aria-required="true"]',
  ':is(input, textarea)[required]',
]
  .map((each) => `main ${each}:not([type="checkbox"], [readonly], [disabled])`)
  .join(', ');

/** What an isian is, as far as filling or emptying it goes. */
function kindOf(field: Locator) {
  return field.evaluate((input: HTMLInputElement) => {
    const empty =
      input.getAttribute('role') === 'combobox'
        ? input.closest('.ant-select')?.querySelector('.ant-select-placeholder') != null
        : input.value === '';
    return {
      empty,
      fixed: input.readOnly || input.disabled,
      choice: input.getAttribute('role') === 'combobox',
      date: input.closest('.ant-picker') !== null,
      // The one range of a form's head is of months, the Periode jasa.
      months: input.closest('.ant-picker-range') !== null,
      count: (input.getAttribute('aria-label') ?? '').startsWith('Kuantitas'),
      figure: input.inputMode === 'decimal' || input.inputMode === 'numeric',
      email: input.type === 'email',
      password: input.type === 'password',
      line: input.closest('td') !== null,
    };
  });
}

/** Takes the first choice of a select; one without choices stays as it is. */
async function choose(page: Page, field: Locator) {
  // Focused and opened by its key: at a narrow window a message may lie over the line (a finding
  // of its own, which the picture then shows).
  await field.focus();
  await page.keyboard.press('ArrowDown');
  const first = page
    .locator('.ant-select-dropdown:visible .ant-select-item-option:not([aria-disabled="true"])')
    .first();
  await first.click({ timeout: 1500 }).catch(() => null);
  await page.keyboard.press('Escape');
}

/** Each isian in turn, as many as there are once those before it are filled. */
async function fillEmpty(page: Page) {
  const all = page.locator(isian);
  for (let at = 0; at < (await all.count()) && at < 60; at += 1) {
    const field = all.nth(at);
    if (!(await field.isVisible())) {
      continue;
    }
    const kind = await kindOf(field);
    if (!kind.empty || kind.fixed || kind.password) {
      continue;
    }
    if (kind.choice) {
      await choose(page, field);
      continue;
    }
    const value = kind.email
      ? 'nama.yang.panjang.sekali@perusahaan-contoh.co.id'
      : kind.months
        ? '3/2026'
        : kind.date
          ? '15/4/2026'
          : kind.count
            ? // A count as long as an amount would put the line past what any total holds.
              '9999'
            : kind.figure
              ? huge
              : unbroken;
    await field.fill(value, { timeout: 1500 }).catch(() => null);
    await field.press('Tab');
  }
}

/**
 * Empties one required isian of the head and one of the lines, a typed one before a date, and says
 * the names the server knows them by.
 */
async function emptyTwo(page: Page) {
  const emptied: string[] = [];
  const found: { field: Locator; date: boolean; line: boolean }[] = [];
  for (const field of await page.locator(markedRequired).all()) {
    const { choice, fixed, date, line } = await kindOf(field);
    // A choice cannot be taken back.
    if (!choice && !fixed && (await field.isVisible())) {
      found.push({ field, date, line });
    }
  }
  for (const inLine of [false, true]) {
    const those = found.filter(({ line }) => line === inLine);
    const one = those.find(({ date }) => !date) ?? those.at(0);
    if (one === undefined) {
      continue;
    }
    await one.field.fill('', { timeout: 1500 }).catch(() => null);
    await one.field.press('Tab');
    const name = await one.field.evaluate(
      (input) => input.closest('[data-field]')?.getAttribute('data-field')?.split(' ')[0] ?? null,
    );
    if (name !== null) {
      emptied.push(name);
    }
  }
  return emptied;
}

/** Whether the page has a form to save. */
export async function hasForm(page: Page) {
  return (await page.locator(saveButtons).count()) > 0;
}

/**
 * Fills, empties, and saves the form on `page`, whose saves are to be refused. The button is the
 * last: Simpan & ajukan on a document, which asks for the most. Only a new form is filled: a record
 * holds the longest there is already, and what it leaves out may have a format.
 */
export async function refuseForm(
  page: Page,
  isNew: boolean,
  /** Told what was emptied before the save, which the server's refusal then names. */
  onEmptied: (fields: readonly string[]) => void,
) {
  if (isNew) {
    await fillEmpty(page);
  }
  onEmptied(await emptyTwo(page));
  const save = page.locator(saveButtons).last();
  // A settings page's Simpan waits for a change.
  if (await save.isDisabled()) {
    await page.locator('main input[type="checkbox"]').first().click();
  }
  await save.click();
}
