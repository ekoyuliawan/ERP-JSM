// The tasks of #289 with NVDA on Windows (#372), run by the NVDA workflow only. What NVDA said is
// written to transkrip.md beside each task's results.
import { writeFile } from 'node:fs/promises';

import type { NVDAPlaywright } from '@guidepup/playwright';
import { nvdaTest as test } from '@guidepup/playwright';

import { type Voice, Listener, open, tasks } from './tasks.ts';

// Everything said to a key, not its first phrase alone.
test.use({ nvdaStartOptions: { capture: true } });

function voiceOf(nvda: NVDAPlaywright): Voice {
  return {
    press: async (key) => {
      await nvda.press(key);
      return nvda.lastSpokenPhrase();
    },
    // Only the last character waits to be spoken to: each one that does takes over a second.
    type: async (text) => {
      await nvda.type(text.slice(0, -1), { capture: false });
      await nvda.type(text.slice(-1));
      return nvda.lastSpokenPhrase();
    },
    reportFocus: async () => {
      await nvda.perform(nvda.keyboardCommands.reportCurrentFocus);
      return nvda.lastSpokenPhrase();
    },
  };
}

for (const task of tasks) {
  test(task.name, async ({ page, nvda }, testInfo) => {
    // NVDA is brought to the browser on a page of its own: its helper clicks the middle of the page
    // it finds, which on a page of the application could open a document. It also presses Tab,
    // which on a page with nothing to reach leaves the focus on the browser's toolbar.
    await page.setContent('<title>Mulai</title><button>Mulai</button>');
    await nvda.navigateToWebContent();
    const writes = await open(page, task);
    const listener = new Listener(voiceOf(nvda));
    try {
      await task.run(page, listener, writes);
    } finally {
      const path = testInfo.outputPath('transkrip.md');
      await writeFile(path, listener.transcript(task.name));
      await testInfo.attach('transkrip', { path, contentType: 'text/markdown' });
    }
  });
}
