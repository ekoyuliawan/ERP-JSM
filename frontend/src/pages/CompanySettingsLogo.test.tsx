import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http as rawHttp, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';

import type { CompanySettings, Me } from '../lib/api/client';
import { messages } from '../lib/messages';
import { admin, company, settingsReader, signedInAs } from '../test/auth';
import { approveByKeyboard, askByKeyboard } from '../test/confirm';
import { renderApp } from '../test/renderApp';
import { http, server } from '../test/server';

const text = messages.companySettings;

const settings: CompanySettings = {
  legal_name: 'PT Jaya Sentosa Makmur',
  npwp: '0123456789012345',
  address: 'Jl. Industri No. 7, Bekasi',
  base_currency_code: 'IDR',
  fiscal_year_start_month: 1,
  fiscal_year_start_month_locked: false,
  version: 3,
  updated_at: '2026-12-01T02:00:00Z',
};

const companySettings = http.get('/api/v1/company-settings', ({ response }) =>
  response(200).json(settings),
);

const pngFile = () => new File(['gambar kecil'], 'logo.png', { type: 'image/png' });

/** The server's logo: what /me says of it, and what was sent to it. */
function logoServer(user: Me, version?: string) {
  const uploads: string[] = [];
  const state = { version, uploads, removals: 0 };
  server.use(
    companySettings,
    http.get('/api/v1/me', ({ response }) =>
      response(200).json({
        ...user,
        company:
          state.version === undefined ? company : { ...company, logo_version: state.version },
      }),
    ),
    // Untyped: the body is the file itself, which the contract leaves without a type.
    rawHttp.put(`${window.location.origin}/api/v1/company-settings/logo`, async ({ request }) => {
      uploads.push(await request.text());
      state.version = `v-${String(uploads.length)}`;
      return new HttpResponse(null, { status: 204 });
    }),
    http.delete('/api/v1/company-settings/logo', ({ response }) => {
      state.removals += 1;
      state.version = undefined;
      return response(204).empty();
    }),
  );
  return state;
}

async function open() {
  renderApp('/settings/company');
  await screen.findByDisplayValue(settings.legal_name);
  return userEvent.setup();
}

function preview() {
  return screen.queryByRole('img', { name: text.logoAlt });
}

function fileInput(): HTMLInputElement {
  const input = document.querySelector('input[type="file"]');
  if (!(input instanceof HTMLInputElement)) {
    throw new Error('no file input');
  }
  return input;
}

describe('Logo di Pengaturan Perusahaan', () => {
  it('mengunggah berkasnya apa adanya lalu menampilkan pratinjaunya', async () => {
    const logo = logoServer(admin);
    const user = await open();
    expect(preview()).not.toBeInTheDocument();
    expect(screen.getByText(text.logoEmpty)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: text.logoRemove })).not.toBeInTheDocument();

    await user.upload(fileInput(), pngFile());

    expect(await screen.findByRole('status')).toHaveTextContent(text.logoSaved);
    expect(logo.uploads).toEqual(['gambar kecil']);
    await waitFor(() => {
      expect(preview()).toHaveAttribute('src', '/api/v1/company-settings/logo?v=v-1');
    });
    expect(screen.getByRole('button', { name: text.logoReplace })).toBeInTheDocument();
  });

  it('menyebut alasan server menolak berkas, dan memindahkan fokus ke sana', async () => {
    logoServer(admin);
    server.use(
      http.put('/api/v1/company-settings/logo', ({ response }) =>
        response(422).json({
          type: 'about:blank',
          title: 'Unprocessable Entity',
          status: 422,
          code: 'VALIDATION_FAILED',
          errors: [{ field: 'logo', message: 'sisi terpanjang paling besar 4.000 piksel' }],
        }),
      ),
    );
    const user = await open();

    await user.upload(fileInput(), pngFile());

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(text.logoRefused('sisi terpanjang paling besar 4.000 piksel'));
    await waitFor(() => {
      expect(alert.parentElement).toHaveFocus();
    });
    expect(preview()).not.toBeInTheDocument();
  });

  it('tidak mengirim berkas di atas 1 MB', async () => {
    const logo = logoServer(admin);
    const user = await open();

    await user.upload(
      fileInput(),
      new File([new Uint8Array(1024 * 1024 + 1)], 'besar.png', { type: 'image/png' }),
    );

    expect(await screen.findByRole('alert')).toHaveTextContent(text.logoTooLarge);
    expect(logo.uploads).toEqual([]);
  });

  it('mengatakan unggahan gagal bila server tidak menjawab', async () => {
    logoServer(admin);
    server.use(
      http.put('/api/v1/company-settings/logo', ({ response }) =>
        response.untyped(new Response(null, { status: 500 })),
      ),
    );
    const user = await open();

    await user.upload(fileInput(), pngFile());

    expect(await screen.findByRole('alert')).toHaveTextContent(text.logoSaveFailed);
  });

  it('mengatakan izinnya sudah tidak ada, bukan menyuruh mencoba lagi', async () => {
    logoServer(admin);
    server.use(
      http.put('/api/v1/company-settings/logo', ({ response }) =>
        response(403).json({
          type: 'about:blank',
          title: 'Forbidden',
          status: 403,
          code: 'PERMISSION_DENIED',
        }),
      ),
    );
    const user = await open();

    await user.upload(fileInput(), pngFile());

    expect(await screen.findByRole('alert')).toHaveTextContent(messages.noPermission);
  });

  it('menghapus logo setelah dikonfirmasi', async () => {
    const logo = logoServer(admin, 'v-7');
    const user = await open();
    expect(preview()).toBeInTheDocument();

    await askByKeyboard(user, screen.getByRole('button', { name: text.logoRemove }));
    expect(logo.removals).toBe(0);
    await approveByKeyboard(user);

    await waitFor(() => {
      expect(screen.getByRole('status')).toHaveTextContent(text.logoRemoved);
    });
    expect(logo.removals).toBe(1);
    expect(preview()).not.toBeInTheDocument();
  });

  it('hanya menampilkan logonya bagi User tanpa company_settings.update', async () => {
    logoServer(settingsReader, 'v-7');
    await open();

    expect(preview()).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: text.logoReplace })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: text.logoRemove })).not.toBeInTheDocument();
    expect(document.querySelector('input[type="file"]')).toBeNull();
  });
});

describe('Kontak dan penanda tangan di Pengaturan Perusahaan', () => {
  const filled = {
    phone: '021-555 0101',
    email: 'keuangan@jsm.co.id',
    signatory_name: 'Budi Santoso',
    signatory_title: 'Manajer Keuangan',
    signing_city: 'Bekasi',
  };
  const labels = {
    phone: text.phoneLabel,
    email: text.emailLabel,
    signatory_name: text.signatoryNameLabel,
    signatory_title: text.signatoryTitleLabel,
    signing_city: text.signingCityLabel,
  };

  it('menyimpan kelima isiannya', async () => {
    let sent: unknown;
    server.use(
      signedInAs(admin),
      companySettings,
      http.put('/api/v1/company-settings', async ({ request, response }) => {
        const body = await request.json();
        sent = body;
        return response(200).json({ ...settings, ...body, version: 4 });
      }),
    );
    const user = await open();
    const form = screen.getByRole('form', { name: text.title });

    for (const field of [
      'phone',
      'email',
      'signatory_name',
      'signatory_title',
      'signing_city',
    ] as const) {
      await user.type(within(form).getByLabelText(labels[field]), filled[field]);
    }
    await user.click(within(form).getByRole('button', { name: text.submit }));

    expect(await screen.findByText(text.saved)).toBeInTheDocument();
    expect(sent).toMatchObject({ ...filled, version: 3 });
  });

  it('menolak email yang bukan alamat email sebelum dikirim', async () => {
    server.use(signedInAs(admin), companySettings);
    const user = await open();

    await user.type(screen.getByLabelText(text.emailLabel), 'bukan email');
    await user.click(screen.getByRole('button', { name: text.submit }));

    expect(await screen.findByText(text.emailInvalid)).toBeInTheDocument();
  });
});
