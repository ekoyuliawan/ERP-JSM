import type { Page } from '@playwright/test';
import { answer } from '../browser.ts';
import { visits } from '../visits.ts';

/** The Draf of a Nota Kredit, with three lines. */
export async function openNote(page: Page) {
  const at = visits.find((v) => v.route.includes('credit-notes') && v.route.endsWith('/edit'));
  if (at === undefined) throw new Error('no visit');
  const instead = structuredClone(at.instead ?? {}) as Record<string, any>;
  for (const [url, body] of Object.entries(instead)) {
    if (/credit-notes\/[^/]+$/.test(url) && Array.isArray(body.lines)) {
      body.lines = [1, 2, 3].map((n) => ({ ...body.lines[0], line_no: n, invoice_line_no: n }));
    }
    if (url.endsWith('invoice-lines')) {
      body.items = [1, 2, 3].map((n) => ({ ...body.items[0], invoice_line_no: n }));
    }
  }
  await answer(page, instead);
  await page.goto(at.path);
}
