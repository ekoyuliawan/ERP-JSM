import { screen, waitFor, within } from '@testing-library/react';
import userEvent, { type UserEvent } from '@testing-library/user-event';
import { HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';

import type { Me } from '../lib/api/client';
import { messages } from '../lib/messages';
import { admin, signedInAs, unauthenticated } from '../test/auth';
import { idr } from '../test/fixtures';
import { renderApp } from '../test/renderApp';
import { http, server } from '../test/server';
import { manualJournal } from '../test/documents';

const text = messages.sessionExpired;
const path = '/finance/manual-journals/new';
const other: Me = { ...admin, id: '0190f1d2-7a3b-7c4d-8e5f-6a7b8c9d0e9f', name: 'Budi Santoso' };

const reference = () => screen.getByLabelText(messages.manualJournals.referenceLabel);
const save = () => screen.getByRole('button', { name: messages.documentForm.save });
const expired = () => screen.findByRole('dialog', { name: text.title });
const lost = () => HttpResponse.json(unauthenticated, { status: 401 });

/** A new Jurnal Umum with a reference typed, whose Session has ended by the time it is saved. */
async function saveAfterTheSessionEnded() {
  let ended = true;
  server.use(
    signedInAs(admin),
    http.get('/api/v1/manual-journals/form-options', () =>
      HttpResponse.json({ currency: idr, accounts: [], cost_centers: [] }),
    ),
    http.post('/api/v1/manual-journals', ({ response }) =>
      response.untyped(ended ? lost() : HttpResponse.json(manualJournal.draft(), { status: 201 })),
    ),
  );
  const user = userEvent.setup();
  const app = renderApp(path);
  await screen.findByRole('button', { name: messages.documentForm.save });
  await user.type(reference(), 'REF-1');
  await user.click(save());
  const dialog = inside(await expired());
  return {
    ...app,
    user,
    dialog,
    renew: (me: Me) => {
      server.use(
        signedInAs(me),
        http.post('/api/v1/auth/login', () => {
          ended = false;
          return HttpResponse.json(me);
        }),
      );
    },
  };
}

function inside(dialog: HTMLElement) {
  return within(dialog);
}

async function signIn(user: UserEvent, dialog: ReturnType<typeof inside>) {
  await user.type(dialog.getByLabelText(messages.auth.passwordLabel), 'rahasia-kantor');
  await user.click(dialog.getByRole('button', { name: text.submit }));
}

describe('sesi yang habis di tengah form', () => {
  it('meminta masuk lagi di atas halamannya, tanpa pindah dan tanpa membuang isian', async () => {
    const { dialog, router } = await saveAfterTheSessionEnded();

    expect(router.state.location.pathname).toBe(path);
    expect(reference()).toHaveValue('REF-1');
    expect(dialog.getByLabelText(messages.auth.emailLabel)).toHaveValue(admin.email);
    await waitFor(() => {
      expect(dialog.getByLabelText(messages.auth.passwordLabel)).toHaveFocus();
    });
    const kept = JSON.stringify([Object.entries(localStorage), Object.entries(sessionStorage)]);
    expect(kept).not.toContain('REF-1');
  });

  it('mengembalikan isian dan fokusnya sesudah User yang sama masuk lagi', async () => {
    const { user, dialog, renew, router } = await saveAfterTheSessionEnded();
    renew(admin);

    await signIn(user, dialog);

    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: text.title })).not.toBeInTheDocument();
    });
    expect(reference()).toHaveValue('REF-1');
    expect(save()).toHaveFocus();

    await user.click(save());
    await waitFor(() => {
      expect(router.state.location.pathname).not.toBe(path);
    });
  });

  it('membuang isian dan memuat ulang halaman bila User yang masuk berbeda', async () => {
    const { user, dialog, renew, router } = await saveAfterTheSessionEnded();
    renew(other);

    await signIn(user, dialog);

    expect(
      await screen.findByRole('button', { name: new RegExp(`^${other.name}`) }),
    ).toBeInTheDocument();
    await waitFor(() => {
      expect(reference()).toHaveValue('');
    });
    expect(screen.queryByRole('dialog', { name: text.title })).not.toBeInTheDocument();
    expect(router.state.location.pathname).toBe(path);
  });

  it('tetap bertanya bila passwordnya salah', async () => {
    const { user, dialog } = await saveAfterTheSessionEnded();
    server.use(
      http.post('/api/v1/auth/login', () => HttpResponse.json(unauthenticated, { status: 401 })),
    );

    await signIn(user, dialog);

    expect(await dialog.findByText(messages.auth.invalidCredentials)).toBeInTheDocument();
    expect(reference()).toHaveValue('REF-1');
  });

  it('tidak membuka pencarian atau bantuan di atas pertanyaannya', async () => {
    const { user } = await saveAfterTheSessionEnded();

    await user.keyboard('{Control>}k{/Control}');

    expect(screen.queryByRole('combobox', { name: messages.search.title })).not.toBeInTheDocument();
  });

  it('menawarkan Keluar ke /login, tanpa menanyakan isian', async () => {
    const { user, dialog, router } = await saveAfterTheSessionEnded();
    server.use(http.post('/api/v1/auth/logout', ({ response }) => response.untyped(lost())));

    await user.click(dialog.getByRole('button', { name: messages.auth.logout }));

    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/login');
    });
    expect(screen.queryByText(messages.unsavedChanges.body)).not.toBeInTheDocument();
    expect(screen.queryByRole('dialog', { name: text.title })).not.toBeInTheDocument();
  });
});
