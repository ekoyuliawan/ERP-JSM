// What the tests of the shell itself share: a page behind a Session whose own data does not matter.
import userEvent from '@testing-library/user-event';
import { vi } from 'vitest';

import type { Me } from '../lib/api/client';
import { admin, signedInAs } from './auth';
import { idr } from './fixtures';
import { findMainMenu, pagesWithoutData } from './menu';
import { renderApp } from './renderApp';
import { http, server } from './server';

/** Lets the Jurnal Umum form open, for a test that needs a page with fields. */
const journalOptions = http.get('/api/v1/manual-journals/form-options', ({ response }) =>
  response(200).json({ currency: idr, accounts: [], cost_centers: [] }),
);

/** Ctrl K asks the server from two letters on; a test that cares what is found says so itself. */
const searchFindsNothing = http.get('/api/v1/search', ({ response }) =>
  response(200).json({ parties: [], documents: [], counts: [] }),
);

export async function openShell(path: string, me: Me = admin) {
  server.use(signedInAs(me), journalOptions, searchFindsNothing, pagesWithoutData);
  const app = { ...renderApp(path), user: userEvent.setup() };
  await findMainMenu();
  return app;
}

/** Makes the browser a Mac's, until vi.restoreAllMocks(). */
export function asMac() {
  vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)',
  );
}
