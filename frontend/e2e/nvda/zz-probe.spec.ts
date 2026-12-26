import { writeFile } from 'node:fs/promises';
import { nvdaTest as test } from '@guidepup/playwright';
import { today } from '../fixtures.ts';
import { openNote } from './zz-open.ts';
import { messages } from '../../src/lib/messages.ts';

test.use({ nvdaStartOptions: { capture: true } });
for (const variant of ['sekarang', 'role-none']) {
  test(`baris catatan ${variant}`, async ({ page, nvda }, testInfo) => {
    const out: string[] = [];
    await page.setContent('<title>Mulai</title><button>Mulai</button>');
    await nvda.navigateToWebContent();
    await page.clock.setFixedTime(today);
    await openNote(page);
    const table = page.getByRole('table', { name: messages.documentForm.linesTitle });
    await table.waitFor();
    if (variant === 'role-none') {
      await table.evaluate((t) => {
        for (const row of t.querySelectorAll('tbody > tr:not([data-line])')) {
          for (const el of [row, ...row.children]) el.setAttribute('role', 'none');
        }
      });
    }
    out.push(await table.evaluate((t) => `baris DOM: ${String(t.querySelectorAll('tr').length)}`));
    const amount = page.getByRole('textbox', { name: messages.documentForm.inLine(messages.creditNotes.amountLabel, 1) });
    await amount.focus();
    const key = async (k: string) => {
      const before = (await nvda.spokenPhraseLog()).length;
      await nvda.press(k);
      out.push(`${k}: ${(await nvda.spokenPhraseLog()).slice(before).join(' / ')}`);
    };
    await page.waitForTimeout(2000);
    await key('Tab');
    await key('Shift+Tab');
    await key('Control+a');
    const before = (await nvda.spokenPhraseLog()).length;
    await nvda.type('999999999');
    await nvda.capture(
      async () => {
        await page.keyboard.press('Backspace');
        await page.waitForTimeout(5000);
      },
      { capture: true },
    );
    const shown = await table.getByRole('status').filter({ hasText: 'Melebihi' }).allTextContents();
    out.push(`di layar: ${shown.join()}`);
    out.push(`ketik: ${(await nvda.spokenPhraseLog()).slice(before).join(' / ')}`);
    const path = testInfo.outputPath('transkrip.md');
    await writeFile(path, out.join('\n'));
    console.log(`=== ${variant}\n${out.join('\n')}`);
  });
}
