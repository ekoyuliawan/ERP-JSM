import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';

import type { CompanySettings } from '../lib/api/client';
import { messages } from '../lib/messages';
import { takeLatest } from '../test/confirm';
import { admin, settingsReader, signedInAs } from '../test/auth';
import { deferred } from '../test/deferred';
import { expectFocusedMessage } from '../test/focus';
import { pagesWithoutData } from '../test/menu';
import { reconnectAndSettle } from '../test/reconnect';
import { renderApp } from '../test/renderApp';
import { http, server } from '../test/server';
import {
  answer,
  expectNoQuestion,
  leave,
  unloadPrevented,
  unsavedQuestion,
} from '../test/unsavedChanges';

const text = messages.companySettings;

const current: CompanySettings = {
  legal_name: 'PT Jaya Sentosa Makmur',
  npwp: '0123456789012345',
  address: 'Jl. Industri No. 7, Bekasi',
  base_currency_code: 'IDR',
  fiscal_year_start_month: 1,
  fiscal_year_start_month_locked: false,
  version: 3,
  updated_at: '2026-12-01T02:00:00Z',
};

function serving(settings: CompanySettings) {
  return http.get('/api/v1/company-settings', ({ response }) => response(200).json(settings));
}

async function openAsEditor(settings = current) {
  server.use(signedInAs(admin), serving(settings), pagesWithoutData);
  const { router, queryClient } = renderApp('/settings/company');
  const user = userEvent.setup();
  const address = await screen.findByLabelText(text.addressLabel);
  return { user, address, router, queryClient };
}

describe('Pengaturan Perusahaan: mengubah', () => {
  it('menyimpan Simpan di bilah bawah, menonjol hanya saat ada perubahan', async () => {
    const { user, address } = await openAsEditor();
    const bar = within(screen.getByRole('group', { name: messages.documentForm.barLabel }));
    const save = bar.getByRole('button', { name: text.submit });
    expect(bar.getByText(messages.masterPage.unchanged)).toBeInTheDocument();
    expect(save).not.toHaveClass('ant-btn-primary');

    await user.type(address, ' Blok B');

    expect(bar.getByText(messages.masterPage.changed)).toBeInTheDocument();
    expect(save).toHaveClass('ant-btn-primary');
  });

  it('bertanya sebelum isian yang diubah hilang karena pindah halaman atau tab ditutup', async () => {
    const { user, address, router } = await openAsEditor();
    await user.type(address, ' Blok B');

    await waitFor(() => {
      expect(unloadPrevented()).toBe(true);
    });
    leave(router, '/sales/customers');
    await answer(user, 'stay');
    expect(screen.getByLabelText(text.addressLabel)).toHaveValue(`${current.address} Blok B`);
    expect(window.location.pathname).toBe('/settings/company');

    leave(router, '/sales/customers');
    await answer(user, 'discard');
    await waitFor(() => {
      expect(window.location.pathname).toBe('/sales/customers');
    });
  });

  it('tidak bertanya selama isian hanya dimasuki lalu ditinggalkan', async () => {
    const { user, address, router } = await openAsEditor();
    await user.click(address);
    await user.tab();

    leave(router, '/sales/customers');

    await waitFor(() => {
      expect(window.location.pathname).toBe('/sales/customers');
    });
    expectNoQuestion();
  });

  it('tidak bertanya sesudah simpan berhasil, juga bila perpindahan sempat ditahan', async () => {
    const held = deferred();
    server.use(
      http.put('/api/v1/company-settings', async ({ response }) => {
        await held.promise;
        return response(200).json({ ...current, address: 'Jl. Baru', version: 4 });
      }),
    );
    const { user, address, router } = await openAsEditor();
    await user.clear(address);
    await user.type(address, 'Jl. Baru');
    await user.click(screen.getByRole('button', { name: text.submit }));
    leave(router, '/sales/customers');
    await unsavedQuestion();

    held.resolve();

    await waitFor(() => {
      expect(window.location.pathname).toBe('/sales/customers');
    });
    await waitFor(expectNoQuestion);
  });

  it('User dengan update menyimpan perubahan dan melihat nilai barunya', async () => {
    const sent: unknown[] = [];
    server.use(
      http.put('/api/v1/company-settings', async ({ request, response }) => {
        const body = await request.json();
        sent.push(body);
        return response(200).json({
          ...current,
          address: body.address,
          version: current.version + 1,
          updated_by: { id: admin.id, email: admin.email, name: admin.name },
        });
      }),
    );
    const { user, address } = await openAsEditor();

    await user.clear(address);
    await user.type(address, 'Jl. Raya Cikarang No. 1');
    await user.click(screen.getByRole('button', { name: text.submit }));

    expect(await screen.findByText(text.saved)).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveFocus();
    expect(screen.getByLabelText(text.addressLabel)).toHaveValue('Jl. Raya Cikarang No. 1');
    expect(sent).toEqual([
      {
        legal_name: current.legal_name,
        npwp: current.npwp,
        nitku: '',
        address: 'Jl. Raya Cikarang No. 1',
        payment_instructions: '',
        phone: '',
        email: '',
        signatory_name: '',
        signatory_title: '',
        signing_city: '',
        fiscal_year_start_month: 1,
        version: current.version,
      },
    ]);
  });

  it('menyimpan Instruksi pembayaran multi-baris untuk Faktur Penjualan', async () => {
    const sent: unknown[] = [];
    server.use(
      http.put('/api/v1/company-settings', async ({ request, response }) => {
        const body = await request.json();
        sent.push(body.payment_instructions);
        return response(200).json({
          ...current,
          payment_instructions: body.payment_instructions ?? '',
          version: current.version + 1,
        });
      }),
    );
    const { user } = await openAsEditor();
    const instructions = screen.getByLabelText(text.paymentInstructionsLabel);

    await user.type(instructions, 'Transfer ke BCA 123-456-7890{Enter}a.n. PT Jaya Sentosa Makmur');
    await user.click(screen.getByRole('button', { name: text.submit }));

    expect(await screen.findByText(text.saved)).toBeInTheDocument();
    expect(sent).toEqual(['Transfer ke BCA 123-456-7890\na.n. PT Jaya Sentosa Makmur']);
    expect(screen.getByLabelText(text.paymentInstructionsLabel)).toHaveValue(
      'Transfer ke BCA 123-456-7890\na.n. PT Jaya Sentosa Makmur',
    );
  });

  it('menahan Instruksi pembayaran lebih dari 1.000 karakter tanpa mengirim request', async () => {
    let requests = 0;
    server.use(
      http.put('/api/v1/company-settings', ({ response }) => {
        requests += 1;
        return response(200).json(current);
      }),
    );
    const { user } = await openAsEditor({ ...current, payment_instructions: 'x'.repeat(1001) });

    await user.click(screen.getByRole('button', { name: text.submit }));

    await waitFor(() => {
      expect(screen.getByLabelText(text.paymentInstructionsLabel)).toHaveAccessibleDescription(
        text.paymentInstructionsTooLong,
      );
    });
    expect(requests).toBe(0);
  });

  it('validasi langsung menahan input tidak valid tanpa mengirim request', async () => {
    let requests = 0;
    server.use(
      http.put('/api/v1/company-settings', ({ response }) => {
        requests += 1;
        return response(200).json(current);
      }),
    );
    const { user } = await openAsEditor();

    await user.clear(screen.getByLabelText(text.legalNameLabel));
    await user.clear(screen.getByLabelText(text.npwpLabel));
    await user.type(screen.getByLabelText(text.npwpLabel), '012345678901234');
    await user.type(screen.getByLabelText(text.nitkuLabel), '123');
    await user.tab();

    // Shown as soon as the field is left, before anything is saved. The resolver
    // validates asynchronously, so wait for the message instead of asserting at once.
    await waitFor(() => {
      expect(screen.getByLabelText(text.nitkuLabel)).toHaveAccessibleDescription(text.nitkuInvalid);
    });

    await user.click(screen.getByRole('button', { name: text.submit }));

    await waitFor(() => {
      expect(screen.getByLabelText(text.npwpLabel)).toHaveAccessibleDescription(text.npwpInvalid);
    });
    expect(screen.getByLabelText(text.nitkuLabel)).toHaveAccessibleDescription(text.nitkuInvalid);
    expect(screen.getByLabelText(text.legalNameLabel)).toHaveAccessibleDescription(
      text.legalNameRequired,
    );
    expect(requests).toBe(0);
  });

  it('error VALIDATION_FAILED dari server muncul di field yang bersangkutan', async () => {
    server.use(
      http.put('/api/v1/company-settings', ({ response }) =>
        response(422).json({
          type: 'about:blank',
          title: 'Unprocessable Entity',
          status: 422,
          code: 'VALIDATION_FAILED',
          errors: [{ field: 'npwp', message: 'NPWP tidak terdaftar di DJP' }],
        }),
      ),
    );
    const { user } = await openAsEditor();

    await user.click(screen.getByRole('button', { name: text.submit }));

    await waitFor(() => {
      expect(screen.getByLabelText(text.npwpLabel)).toHaveAccessibleDescription(
        'NPWP tidak terdaftar di DJP',
      );
    });
    expect(screen.getByLabelText(text.addressLabel)).not.toHaveAccessibleDescription(
      'NPWP tidak terdaftar di DJP',
    );
  });

  it('error server tanpa field di form tetap ditampilkan', async () => {
    server.use(
      http.put('/api/v1/company-settings', ({ response }) =>
        response(422).json({
          type: 'about:blank',
          title: 'Unprocessable Entity',
          status: 422,
          code: 'VALIDATION_FAILED',
          errors: [{ field: 'version', message: 'wajib diisi dengan version yang sedang diubah' }],
        }),
      ),
    );
    const { user } = await openAsEditor();

    await user.click(screen.getByRole('button', { name: text.submit }));

    expect(
      await screen.findByText('wajib diisi dengan version yang sedang diubah', { exact: false }),
    ).toBeInTheDocument();
  });

  it('menandai isian yang wajib', async () => {
    const { address } = await openAsEditor();

    expect(screen.getByLabelText(text.legalNameLabel)).toBeRequired();
    expect(screen.getByLabelText(text.npwpLabel)).toBeRequired();
    expect(address).not.toBeRequired();
  });

  it('simpan yang ditolak memfokuskan isian salah yang paling atas di layar', async () => {
    server.use(
      http.put('/api/v1/company-settings', ({ response }) =>
        response(422).json({
          type: 'about:blank',
          title: 'Unprocessable Entity',
          status: 422,
          code: 'VALIDATION_FAILED',
          // The server's order is not the screen's.
          errors: [
            { field: 'fiscal_year_start_month', message: 'Bulan ditolak' },
            { field: 'npwp', message: 'NPWP tidak terdaftar di DJP' },
          ],
        }),
      ),
    );
    const { user } = await openAsEditor();

    await user.click(screen.getByRole('button', { name: text.submit }));

    await waitFor(() => {
      expect(screen.getByLabelText(text.npwpLabel)).toHaveFocus();
    });
  });

  it('simpan yang ditolak di bulan awal Tahun Fiskal memfokuskan pilihannya', async () => {
    server.use(
      http.put('/api/v1/company-settings', ({ response }) =>
        response(422).json({
          type: 'about:blank',
          title: 'Unprocessable Entity',
          status: 422,
          code: 'VALIDATION_FAILED',
          errors: [{ field: 'fiscal_year_start_month', message: 'Bulan ditolak' }],
        }),
      ),
    );
    const { user } = await openAsEditor();

    await user.click(screen.getByRole('button', { name: text.submit }));

    const month = screen.getByRole('combobox', { name: text.fiscalYearStartMonthLabel });
    await waitFor(() => {
      expect(month).toHaveFocus();
    });
    expect(month).toHaveAccessibleDescription('Januari Bulan ditolak');
    expect(month).toHaveAttribute('aria-invalid', 'true');
  });

  it.each([
    {
      name: 'isian yang tidak ada di form',
      status: 422,
      code: 'VALIDATION_FAILED',
      errors: [{ field: 'version', message: 'wajib diisi dengan version yang sedang diubah' }],
      message: 'Wajib diisi dengan version yang sedang diubah',
    },
    {
      name: 'data yang sudah diubah orang lain',
      status: 409,
      code: 'COMPANY_SETTINGS_VERSION_CONFLICT',
      errors: undefined,
      message: text.conflict,
    },
    {
      name: 'server yang gagal',
      status: 500,
      code: 'INTERNAL_ERROR',
      errors: undefined,
      message: text.saveFailed,
    },
  ])('simpan yang ditolak karena $name memfokuskan pesannya', async (rejected) => {
    server.use(
      http.put('/api/v1/company-settings', ({ response }) =>
        response.untyped(
          Response.json(
            {
              type: 'about:blank',
              title: 'Ditolak',
              status: rejected.status,
              code: rejected.code,
              errors: rejected.errors,
            },
            { status: rejected.status, headers: { 'Content-Type': 'application/problem+json' } },
          ),
        ),
      ),
    );
    const { user, address } = await openAsEditor();
    await user.clear(address);
    await user.type(address, 'Perubahan saya');

    await user.click(screen.getByRole('button', { name: text.submit }));

    await expectFocusedMessage(rejected.message);
    expect(address).toHaveValue('Perubahan saya');
  });

  it('409 menampilkan pesan konflik dan muat ulang mengambil data terbaru', async () => {
    server.use(
      http.put('/api/v1/company-settings', ({ response }) =>
        response(409).json({
          type: 'about:blank',
          title: 'Conflict',
          status: 409,
          code: 'COMPANY_SETTINGS_VERSION_CONFLICT',
        }),
      ),
    );
    const { user, address } = await openAsEditor();
    await user.clear(address);
    await user.type(address, 'Perubahan saya');

    await user.click(screen.getByRole('button', { name: text.submit }));
    expect(await screen.findByText(text.conflict)).toBeInTheDocument();

    server.use(serving({ ...current, address: 'Alamat dari rekan kerja', version: 4 }));
    await takeLatest(user);

    await waitFor(() => {
      expect(screen.getByLabelText(text.addressLabel)).toHaveValue('Alamat dari rekan kerja');
    });
    expect(screen.queryByText(text.conflict)).not.toBeInTheDocument();
    // Muat ulang has left the page with the message.
    expect(screen.getByRole('main')).toHaveFocus();
  });

  it('409 atas isian yang tidak diubah memuat versi terbaru tanpa bertanya', async () => {
    server.use(
      http.put('/api/v1/company-settings', ({ response }) =>
        response(409).json({
          type: 'about:blank',
          title: 'Conflict',
          status: 409,
          code: 'COMPANY_SETTINGS_VERSION_CONFLICT',
        }),
      ),
    );
    const { user } = await openAsEditor();
    await user.click(screen.getByRole('button', { name: text.submit }));
    expect(await screen.findByText(text.conflict)).toBeInTheDocument();
    expect(screen.queryByText(messages.losesInput)).not.toBeInTheDocument();

    server.use(serving({ ...current, address: 'Alamat dari rekan kerja', version: 4 }));
    await user.click(screen.getByRole('button', { name: messages.openLatest }));

    await waitFor(() => {
      expect(screen.getByLabelText(text.addressLabel)).toHaveValue('Alamat dari rekan kerja');
    });
  });

  /** Someone else saves version 4, and every save of ours is refused as a conflict. */
  function savedByAnother() {
    const sent: unknown[] = [];
    server.use(
      serving({ ...current, address: 'Alamat dari rekan kerja', version: 4 }),
      http.put('/api/v1/company-settings', async ({ request, response }) => {
        sent.push(await request.json());
        return response(409).json({
          type: 'about:blank',
          title: 'Conflict',
          status: 409,
          code: 'COMPANY_SETTINGS_VERSION_CONFLICT',
        });
      }),
    );
    return sent;
  }

  it('isian yang diubah bertahan saat versi baru datang, dan Simpan mengirim versi awalnya', async () => {
    const { user, address, router, queryClient } = await openAsEditor();
    await user.clear(address);
    await user.type(address, 'Perubahan saya');
    const sent = savedByAnother();

    await reconnectAndSettle(queryClient);
    expect(screen.getByLabelText(text.addressLabel)).toHaveValue('Perubahan saya');

    await user.click(screen.getByRole('button', { name: text.submit }));

    await expectFocusedMessage(text.conflict);
    expect(sent).toEqual([expect.objectContaining({ version: current.version })]);
    expect(screen.getByLabelText(text.addressLabel)).toHaveValue('Perubahan saya');
    expect(screen.getByRole('button', { name: messages.openLatest })).toBeInTheDocument();
    leave(router, '/sales/customers');
    await unsavedQuestion();
  });

  it('Muat ulang membuang isian yang bentrok, dan Simpan sesudahnya mengirim versi terbaru', async () => {
    const { user, address, router } = await openAsEditor();
    await user.clear(address);
    await user.type(address, 'Perubahan saya');
    const sent = savedByAnother();
    await user.click(screen.getByRole('button', { name: text.submit }));
    await expectFocusedMessage(text.conflict);

    await takeLatest(user);

    await waitFor(() => {
      expect(screen.getByLabelText(text.addressLabel)).toHaveValue('Alamat dari rekan kerja');
    });
    expect(screen.queryByText(text.conflict)).not.toBeInTheDocument();
    leave(router, '/sales/customers');
    await waitFor(() => {
      expect(window.location.pathname).toBe('/sales/customers');
    });
    expectNoQuestion();
    leave(router, '/settings/company');
    await user.click(await screen.findByRole('button', { name: text.submit }));
    await waitFor(() => {
      expect(sent).toHaveLength(2);
    });
    expect(sent[1]).toEqual(expect.objectContaining({ version: 4 }));
  });

  it('Muat ulang yang gagal membiarkan isiannya dan pesannya', async () => {
    const { user, address } = await openAsEditor();
    await user.clear(address);
    await user.type(address, 'Perubahan saya');
    savedByAnother();
    await user.click(screen.getByRole('button', { name: text.submit }));
    await expectFocusedMessage(text.conflict);
    server.use(
      http.get('/api/v1/company-settings', ({ response }) =>
        response.untyped(new Response(null, { status: 500 })),
      ),
    );

    await takeLatest(user);

    expect(await screen.findByText(text.loadFailed)).toBeInTheDocument();
    expect(screen.getByLabelText(text.addressLabel)).toHaveValue('Perubahan saya');
    expect(screen.getByText(text.conflict)).toBeInTheDocument();
  });

  it('tanpa isian yang belum disimpan, data terbaru langsung tampil dan versinya yang dikirim', async () => {
    const { user, address, queryClient } = await openAsEditor();
    await user.type(address, 'x');
    await user.type(address, '{Backspace}');
    const sent = savedByAnother();

    await reconnectAndSettle(queryClient);

    expect(screen.getByLabelText(text.addressLabel)).toHaveValue('Alamat dari rekan kerja');
    await user.click(screen.getByRole('button', { name: text.submit }));
    await waitFor(() => {
      expect(sent).toEqual([expect.objectContaining({ version: 4 })]);
    });
  });

  it('yang diketik selama menyimpan tetap ada dan berangkat dari versi hasil simpan itu', async () => {
    const held = deferred();
    const sent: unknown[] = [];
    server.use(
      http.put('/api/v1/company-settings', async ({ request, response }) => {
        const body = await request.json();
        sent.push(body);
        await held.promise;
        return response(200).json({ ...current, address: body.address, version: 4 });
      }),
    );
    const { user, address, router } = await openAsEditor();
    await user.clear(address);
    await user.type(address, 'Jl. Baru');
    await user.click(screen.getByRole('button', { name: text.submit }));
    await user.type(address, ' Blok C');

    held.resolve();
    expect(await screen.findByText(text.saved)).toBeInTheDocument();

    expect(screen.getByLabelText(text.addressLabel)).toHaveValue('Jl. Baru Blok C');
    leave(router, '/sales/customers');
    await answer(user, 'stay');
    // The spinner of the first save never finishes leaving in jsdom, so it stays in the name.
    await user.click(await screen.findByRole('button', { name: new RegExp(`${text.submit}$`) }));
    await waitFor(() => {
      expect(sent).toHaveLength(2);
    });
    expect(sent[1]).toEqual(expect.objectContaining({ address: 'Jl. Baru Blok C', version: 4 }));
  });

  it('spasi di ujung isian yang tersimpan tidak dianggap belum disimpan', async () => {
    server.use(
      http.put('/api/v1/company-settings', async ({ request, response }) => {
        const body = await request.json();
        return response(200).json({ ...current, address: body.address, version: 4 });
      }),
    );
    const { user, address, router } = await openAsEditor();
    await user.clear(address);
    await user.type(address, 'Jl. Baru   ');
    await user.click(screen.getByRole('button', { name: text.submit }));
    expect(await screen.findByText(text.saved)).toBeInTheDocument();

    expect(screen.getByLabelText(text.addressLabel)).toHaveValue('Jl. Baru');
    leave(router, '/sales/customers');
    await waitFor(() => {
      expect(window.location.pathname).toBe('/sales/customers');
    });
    expectNoQuestion();
  });

  it('Base Currency tetap read-only saat form dapat diubah', async () => {
    await openAsEditor();

    expect(screen.getByLabelText(text.addressLabel)).toBeEnabled();
    expect(screen.getByLabelText(text.baseCurrencyLabel)).toHaveAttribute('readonly');
    expect(screen.getByLabelText(text.baseCurrencyLabel)).toBeDisabled();
  });

  it('bulan awal Tahun Fiskal dapat diubah selama belum terkunci', async () => {
    const sent: unknown[] = [];
    server.use(
      http.put('/api/v1/company-settings', async ({ request, response }) => {
        const body = await request.json();
        sent.push(body);
        return response(200).json({ ...current, ...body, version: current.version + 1 });
      }),
    );
    const { user } = await openAsEditor();

    const month = screen.getByRole('combobox', { name: text.fiscalYearStartMonthLabel });
    expect(month).toBeEnabled();
    await user.click(month);
    await user.click(await screen.findByTitle('Juli'));
    await user.click(screen.getByRole('button', { name: text.submit }));

    expect(await screen.findByText(text.saved)).toBeInTheDocument();
    expect(sent).toEqual([expect.objectContaining({ fiscal_year_start_month: 7 })]);
  });

  it('bulan awal Tahun Fiskal tampil baca-saja setelah Periode Fiskal dibuat', async () => {
    const sent: unknown[] = [];
    server.use(
      signedInAs(admin),
      serving({ ...current, fiscal_year_start_month: 4, fiscal_year_start_month_locked: true }),
      http.put('/api/v1/company-settings', async ({ request, response }) => {
        const body = await request.json();
        sent.push(body);
        return response(200).json({ ...current, version: current.version + 1 });
      }),
    );
    renderApp('/settings/company');
    const user = userEvent.setup();

    const month = await screen.findByRole('combobox', { name: text.fiscalYearStartMonthLabel });
    expect(month).toBeDisabled();
    expect(month).toHaveAccessibleDescription(`April ${text.fiscalYearStartMonthLocked}`);
    expect(screen.getByTitle('April')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: text.submit }));

    expect(await screen.findByText(text.saved)).toBeInTheDocument();
    expect(sent).toEqual([expect.objectContaining({ fiscal_year_start_month: 4 })]);
  });

  it('User dengan read saja tidak melihat tombol Simpan', async () => {
    server.use(signedInAs(settingsReader), serving(current));
    renderApp('/settings/company');

    expect(await screen.findByLabelText(text.addressLabel)).toBeDisabled();
    expect(screen.queryByRole('button', { name: text.submit })).not.toBeInTheDocument();
  });
});
