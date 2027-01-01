import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';

import { messages } from '../lib/messages';
import { healthy, signedIn, accountButton } from '../test/auth';
import { deferred } from '../test/deferred';
import { renderApp } from '../test/renderApp';
import { http, server } from '../test/server';
import { expectNoQuestion, leave, unsavedQuestion } from '../test/unsavedChanges';

const text = messages.password;

async function openDialog() {
  const user = userEvent.setup();
  const { router } = renderApp('/');
  const account = await screen.findByRole('button', { name: accountButton });
  await user.click(account);
  await user.click(await screen.findByText(text.title));
  const dialog = await screen.findByRole('dialog', { name: text.title });
  const field = (label: string) => within(dialog).getByLabelText(label);
  const fill = async (current: string, next: string, repeat: string) => {
    await user.type(field(text.current), current);
    await user.type(field(text.new), next);
    await user.type(field(text.repeat), repeat);
    await user.click(within(dialog).getByRole('button', { name: text.submit }));
  };
  return { user, router, account, dialog, field, fill };
}

/** Answers every change with 204, keeping what was sent. */
function accepting() {
  const sent: unknown[] = [];
  server.use(
    signedIn,
    healthy,
    http.put('/api/v1/me/password', async ({ request, response }) => {
      sent.push(await request.json());
      return response(204).empty();
    }),
  );
  return sent;
}

function refusing(field: string, message: string) {
  server.use(
    signedIn,
    healthy,
    http.put('/api/v1/me/password', ({ response }) =>
      response(422).json({
        type: 'about:blank',
        title: 'Unprocessable Entity',
        status: 422,
        code: 'VALIDATION_FAILED',
        errors: [{ field, message }],
      }),
    ),
  );
}

describe('dialog ganti password', () => {
  it('menyebut syaratnya sejak awal dan memulai di password lama', async () => {
    server.use(signedIn, healthy);
    const { field } = await openDialog();

    await waitFor(() => {
      expect(field(text.current)).toHaveFocus();
    });
    expect(field(text.current)).toHaveAttribute('autocomplete', 'current-password');
    expect(field(text.new)).toHaveAttribute('autocomplete', 'new-password');
    expect(field(text.repeat)).toHaveAttribute('autocomplete', 'new-password');
    expect(field(text.new)).toHaveAccessibleDescription(text.requirements);
    for (const label of [text.current, text.new, text.repeat]) {
      expect(field(label)).toBeRequired();
      expect(field(label)).toHaveAttribute('type', 'password');
    }
  });

  it('menamai tiap tombol mata menurut isiannya, sebelum dan sesudah ditekan', async () => {
    server.use(signedIn, healthy);
    const { user, dialog } = await openDialog();

    for (const name of ['password lama', 'password baru', 'ulangan password baru']) {
      await user.click(within(dialog).getByRole('button', { name: `Tampilkan ${name}` }));
      expect(
        within(dialog).getByRole('button', { name: `Sembunyikan ${name}` }),
      ).toBeInTheDocument();
    }
  });

  it('mengirim password lama dan baru, mengatakan berhasil, dan kembali ke tombol akun', async () => {
    const sent = accepting();
    const { user, account, dialog, fill } = await openDialog();

    await fill('password-lama-saya', 'kalimat baru yang panjang', 'kalimat baru yang panjang');

    const done = await within(dialog).findByText(text.changed);
    await waitFor(() => {
      expect(document.activeElement).toContainElement(done);
    });
    expect(sent).toEqual([
      { current_password: 'password-lama-saya', new_password: 'kalimat baru yang panjang' },
    ]);
    // Nothing typed is left to lose: closing asks nothing.
    await user.click(within(dialog).getByRole('button', { name: text.done }));
    await waitFor(() => {
      expect(screen.queryByText(text.changed)).not.toBeInTheDocument();
    });
    expectNoQuestion();
    expect(account).toHaveFocus();
  });

  it('menampilkan penolakan password lama di isiannya tanpa membuang ketikan', async () => {
    refusing('current_password', 'password lama salah');
    const { dialog, field, fill } = await openDialog();

    await fill('salah-semua-ini', 'kalimat baru yang panjang', 'kalimat baru yang panjang');

    await waitFor(() => {
      expect(field(text.current)).toHaveAccessibleDescription('Password lama salah');
    });
    expect(field(text.current)).toBeInvalid();
    expect(field(text.current)).toHaveFocus();
    expect(field(text.new)).toHaveValue('kalimat baru yang panjang');
    expect(within(dialog).queryByText(text.changed)).not.toBeInTheDocument();
  });

  it('menampilkan penolakan password baru di isiannya, di samping syaratnya', async () => {
    refusing('new_password', 'terlalu umum dipakai');
    const { field, fill } = await openDialog();

    await fill('password-lama-saya', 'passwordpassword', 'passwordpassword');

    await waitFor(() => {
      expect(field(text.new)).toHaveAccessibleDescription(
        `${text.requirements} Terlalu umum dipakai`,
      );
    });
    expect(field(text.new)).toHaveFocus();
  });

  it('tidak mengirim saat ulangannya tidak sama, dan menghapus pesannya saat sudah sama', async () => {
    const sent = accepting();
    const { user, field, fill } = await openDialog();

    await fill('password-lama-saya', 'kalimat baru yang panjang', 'kalimat baru yang panjan');

    await waitFor(() => {
      expect(field(text.repeat)).toHaveAccessibleDescription(text.mismatch);
    });
    expect(field(text.repeat)).toHaveFocus();
    expect(sent).toEqual([]);
    // Put right in the other field this time.
    await user.type(field(text.new), '{Backspace}');
    await waitFor(() => {
      expect(field(text.repeat)).not.toBeInvalid();
    });
  });

  it('meminta ketiga isian sebelum mengirim', async () => {
    const sent = accepting();
    const { user, dialog, field } = await openDialog();

    await user.click(within(dialog).getByRole('button', { name: text.submit }));

    await waitFor(() => {
      expect(field(text.current)).toHaveAccessibleDescription(text.currentRequired);
    });
    expect(field(text.current)).toHaveFocus();
    expect(sent).toEqual([]);
  });

  it('bertanya sebelum membuang ketikan', async () => {
    server.use(signedIn, healthy);
    const { user, dialog, field } = await openDialog();
    await user.type(field(text.current), 'sedang diketik');

    await user.click(within(dialog).getByRole('button', { name: text.cancel }));

    expect(await unsavedQuestion()).toBeInTheDocument();
  });

  it('tidak bisa ditutup selagi menyimpan, agar hasilnya tidak hilang', async () => {
    const answer = deferred();
    server.use(
      signedIn,
      healthy,
      http.put('/api/v1/me/password', async ({ response }) => {
        await answer.promise;
        return response(204).empty();
      }),
    );
    const { user, dialog, fill } = await openDialog();
    await fill('password-lama-saya', 'kalimat baru yang panjang', 'kalimat baru yang panjang');
    const cancel = within(dialog).getByRole('button', { name: text.cancel });
    await waitFor(() => {
      expect(cancel).toBeDisabled();
    });

    // The close button and Escape stay with the dialog; neither may take it away.
    const close = dialog.querySelector('.ant-modal-close');
    if (close === null) {
      throw new Error('the dialog has no close button');
    }
    await user.click(close);
    expectNoQuestion();
    await user.keyboard('{Escape}');
    expectNoQuestion();
    answer.resolve();
    expect(await within(dialog).findByText(text.changed)).toBeInTheDocument();
  });

  it('menarik pertanyaan isian belum disimpan begitu password tersimpan', async () => {
    const answer = deferred();
    server.use(
      signedIn,
      healthy,
      http.put('/api/v1/me/password', async ({ response }) => {
        await answer.promise;
        return response(204).empty();
      }),
    );
    const { router, dialog, fill } = await openDialog();
    await fill('password-lama-saya', 'kalimat baru yang panjang', 'kalimat baru yang panjang');
    // The browser's back button is not held by the dialog.
    leave(router, '/settings/health');
    await unsavedQuestion();

    answer.resolve();

    expect(await within(dialog).findByText(text.changed)).toBeInTheDocument();
    await waitFor(expectNoQuestion);
  });

  it('menampilkan gagal yang bukan penolakan isian di atas form', async () => {
    server.use(
      signedIn,
      healthy,
      http.put('/api/v1/me/password', ({ response }) =>
        response.untyped(new Response(null, { status: 500 })),
      ),
    );
    const { dialog, fill } = await openDialog();

    await fill('password-lama-saya', 'kalimat baru yang panjang', 'kalimat baru yang panjang');

    const failed = await within(dialog).findByText(text.failed);
    await waitFor(() => {
      expect(document.activeElement).toContainElement(failed);
    });
  });
});
