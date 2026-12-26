import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';

import type { TaxCode } from '../lib/api/client';
import { messages } from '../lib/messages';
import { admin, signedInAs, taxCodeReader, warehouseStaff } from '../test/auth';
import { menuEntry } from '../test/menu';
import { renderApp } from '../test/renderApp';
import { expectRequired } from '../test/required';
import { http, server } from '../test/server';

const text = messages.taxCodes;

function taxCode(fields: Partial<TaxCode> & Pick<TaxCode, 'id' | 'code' | 'name'>): TaxCode {
  return {
    dpp_numerator: 1,
    dpp_denominator: 1,
    ppn_rate: '0.000000',
    pph23_rate: '0.000000',
    is_active: true,
    version: 1,
    updated_at: '2026-12-01T03:00:00Z',
    updated_by: { id: admin.id, email: admin.email, name: admin.name },
    ...fields,
  };
}

const ppn12 = taxCode({
  id: '0190f1d2-0000-7000-8000-0000000071c1',
  code: 'PPN12',
  name: 'PPN 12% DPP 11/12',
  dpp_numerator: 11,
  dpp_denominator: 12,
  ppn_rate: '0.120000',
  pph23_rate: '0.020000',
});
const ppn11 = taxCode({
  id: '0190f1d2-0000-7000-8000-0000000071c2',
  code: 'PPN11',
  name: 'PPN 11% (2022-2024)',
  ppn_rate: '0.110000',
  is_active: false,
  version: 2,
});

function serveList(items: TaxCode[]) {
  const queries: URLSearchParams[] = [];
  const handler = http.get('/api/v1/tax-codes', ({ request, response }) => {
    queries.push(new URL(request.url).searchParams);
    return response(200).json({ items, total: items.length });
  });
  return { handler, queries };
}

async function openTaxCodesAs(me = admin, items = [ppn11, ppn12]) {
  const list = serveList(items);
  server.use(signedInAs(me), list.handler);
  const user = userEvent.setup();
  renderApp('/finance/tax-codes');
  await screen.findByRole('heading', { name: text.title });
  // The title shows while the list loads; the records are in once it counts them.
  await screen.findByText(items.length === 0 ? text.empty : text.total(items.length));
  return { user, queries: list.queries };
}

function row(code: string): HTMLElement {
  const tr = screen.getByText(code, { selector: 'td > span' }).closest('tr');
  if (tr === null) {
    throw new Error(`no row for ${code}`);
  }
  return tr;
}

describe('Kode Pajak', () => {
  it('menandai isian wajib di dialog Tambah', async () => {
    const { user } = await openTaxCodesAs();

    await user.click(screen.getByRole('button', { name: text.add }));
    const dialog = await screen.findByRole('dialog', { name: text.addTitle });

    expectRequired(dialog, [
      text.codeLabel,
      text.nameLabel,
      text.dppNumeratorLabel,
      text.dppDenominatorLabel,
      text.ppnRateLabel,
      text.pph23RateLabel,
    ]);
  });

  it('mengatakan di dialog Tambah bahwa rasio DPP dan tarif tidak dapat diubah nanti', async () => {
    const { user } = await openTaxCodesAs();

    await user.click(screen.getByRole('button', { name: text.add }));
    const dialog = await screen.findByRole('dialog', { name: text.addTitle });

    expect(within(dialog).getByText(text.ruleLater)).toBeInTheDocument();
  });

  it('menampilkan rasio DPP dan tarif sebagai persen di menu Keuangan', async () => {
    const { queries } = await openTaxCodesAs();

    expect(await menuEntry(messages.nav.finance, messages.nav.taxCodes)).toBeInTheDocument();
    const ppn = within(row('PPN12'));
    expect(ppn.getByText('11/12')).toBeInTheDocument();
    expect(ppn.getByText('12%')).toBeInTheDocument();
    expect(ppn.getByText('2%')).toBeInTheDocument();
    expect(ppn.getByText(text.active)).toBeInTheDocument();
    expect(within(row('PPN11')).getByText(text.inactive)).toBeInTheDocument();
    expect(Object.fromEntries(queries.at(-1) ?? [])).toEqual({ page: '1', page_size: '50' });
  });

  it('tidak tampil bagi User tanpa tax_code.read, dan rutenya menampilkan 403', async () => {
    server.use(signedInAs(warehouseStaff));
    renderApp('/finance/tax-codes');

    expect(await screen.findByText(messages.forbidden.description)).toBeInTheDocument();
    expect(await menuEntry(messages.nav.finance, messages.nav.taxCodes)).not.toBeInTheDocument();
  });

  it('hanya menampilkan tombol tambah dan ubah kepada pemegang Permission-nya', async () => {
    await openTaxCodesAs(taxCodeReader);

    expect(within(row('PPN12')).getByText('11/12')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: text.add })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Ubah / })).not.toBeInTheDocument();
  });

  it('menambah Kode Pajak dengan persen yang dikirim sebagai pecahan desimal', async () => {
    let sent: unknown;
    server.use(
      http.post('/api/v1/tax-codes', async ({ request, response }) => {
        sent = await request.json();
        return response(201).json(ppn12);
      }),
    );
    const { user } = await openTaxCodesAs(admin, []);

    await user.click(screen.getByRole('button', { name: text.add }));
    const dialog = await screen.findByRole('dialog', { name: text.addTitle });
    await user.type(within(dialog).getByLabelText(text.codeLabel), 'PPN12');
    await user.type(within(dialog).getByLabelText(text.nameLabel), 'PPN 12% DPP 11/12');
    const numerator = within(dialog).getByLabelText(text.dppNumeratorLabel);
    await user.clear(numerator);
    await user.type(numerator, '11');
    const denominator = within(dialog).getByLabelText(text.dppDenominatorLabel);
    await user.clear(denominator);
    await user.type(denominator, '12');
    await user.type(within(dialog).getByLabelText(text.ppnRateLabel), '12');
    await user.type(within(dialog).getByLabelText(text.pph23RateLabel), '2');
    await user.click(within(dialog).getByRole('button', { name: text.submit }));

    expect(await screen.findByText(text.saved)).toBeInTheDocument();
    expect(sent).toEqual({
      code: 'PPN12',
      name: 'PPN 12% DPP 11/12',
      dpp_numerator: 11,
      dpp_denominator: 12,
      ppn_rate: '0.12',
      pph23_rate: '0.02',
    });
  });

  it('menahan rasio DPP di atas 1 dan persen yang tidak sah tanpa mengirim request', async () => {
    let requests = 0;
    server.use(
      http.post('/api/v1/tax-codes', ({ response }) => {
        requests += 1;
        return response(201).json(ppn12);
      }),
    );
    const { user } = await openTaxCodesAs();

    await user.click(screen.getByRole('button', { name: text.add }));
    const dialog = await screen.findByRole('dialog', { name: text.addTitle });
    await user.type(within(dialog).getByLabelText(text.codeLabel), 'X');
    await user.type(within(dialog).getByLabelText(text.nameLabel), 'Salah');
    const numerator = within(dialog).getByLabelText(text.dppNumeratorLabel);
    await user.clear(numerator);
    await user.type(numerator, '13');
    const denominator = within(dialog).getByLabelText(text.dppDenominatorLabel);
    await user.clear(denominator);
    await user.type(denominator, '12');
    await user.type(within(dialog).getByLabelText(text.ppnRateLabel), '100');
    await user.type(within(dialog).getByLabelText(text.pph23RateLabel), '2');
    await user.click(within(dialog).getByRole('button', { name: text.submit }));

    await waitFor(() => {
      expect(within(dialog).getByLabelText(text.dppDenominatorLabel)).toHaveAccessibleDescription(
        text.denominatorBelowNumerator,
      );
    });
    expect(within(dialog).getByLabelText(text.ppnRateLabel)).toHaveAccessibleDescription(
      text.percentInvalid,
    );
    expect(requests).toBe(0);
  });

  it('menampilkan kesalahan server di field-nya', async () => {
    server.use(
      http.post('/api/v1/tax-codes', ({ response }) =>
        response(422).json({
          type: 'about:blank',
          title: 'Unprocessable Entity',
          status: 422,
          code: 'VALIDATION_FAILED',
          errors: [{ field: 'code', message: 'sudah dipakai Kode Pajak lain' }],
        }),
      ),
    );
    const { user } = await openTaxCodesAs();

    await user.click(screen.getByRole('button', { name: text.add }));
    const dialog = await screen.findByRole('dialog', { name: text.addTitle });
    await user.type(within(dialog).getByLabelText(text.codeLabel), 'ppn12');
    await user.type(within(dialog).getByLabelText(text.nameLabel), 'PPN Kedua');
    await user.type(within(dialog).getByLabelText(text.ppnRateLabel), '12');
    await user.type(within(dialog).getByLabelText(text.pph23RateLabel), '0');
    await user.click(within(dialog).getByRole('button', { name: text.submit }));

    await waitFor(() => {
      expect(within(dialog).getByLabelText(text.codeLabel)).toHaveAccessibleDescription(
        'sudah dipakai Kode Pajak lain',
      );
    });
  });

  it('mengubah nama dan status saja, dengan rasio dan tarif terkunci', async () => {
    let sent: unknown;
    server.use(
      http.put('/api/v1/tax-codes/{taxCodeId}', async ({ request, response }) => {
        sent = await request.json();
        return response(200).json({ ...ppn11, name: 'PPN 11% lama', is_active: true, version: 3 });
      }),
    );
    const { user } = await openTaxCodesAs();

    await user.click(within(row('PPN11')).getByRole('button', { name: /^Ubah / }));
    const dialog = await screen.findByRole('dialog', { name: text.editTitle('PPN11') });
    expect(within(dialog).getByLabelText(text.codeLabel)).toBeDisabled();
    expect(within(dialog).getByLabelText(text.dppLabel)).toHaveValue('1/1');
    expect(within(dialog).getByLabelText(text.dppLabel)).toBeDisabled();
    expect(within(dialog).getByLabelText(text.ppnRateLabel)).toHaveValue('11');
    expect(within(dialog).getByLabelText(text.ppnRateLabel)).toBeDisabled();
    expect(within(dialog).getByText(text.ruleFixed)).toBeInTheDocument();
    const name = within(dialog).getByLabelText(text.nameLabel);
    await user.clear(name);
    await user.type(name, 'PPN 11% lama');
    await user.click(within(dialog).getByRole('checkbox', { name: text.activeLabel }));
    await user.click(within(dialog).getByRole('button', { name: text.submit }));

    expect(await screen.findByText(text.saved)).toBeInTheDocument();
    expect(sent).toEqual({ name: 'PPN 11% lama', is_active: true, version: 2 });
  });

  it('menyebut batas 100 karakter di isian nama sebelum dikirim', async () => {
    const sent: unknown[] = [];
    server.use(
      http.post('/api/v1/tax-codes', async ({ request, response }) => {
        sent.push(await request.json());
        return response(201).json(ppn12);
      }),
    );
    const { user } = await openTaxCodesAs();

    await user.click(screen.getByRole('button', { name: text.add }));
    const dialog = await screen.findByRole('dialog', { name: text.addTitle });
    await user.type(within(dialog).getByLabelText(text.codeLabel), 'PPN13');
    await user.type(within(dialog).getByLabelText(text.ppnRateLabel), '12');
    await user.type(within(dialog).getByLabelText(text.pph23RateLabel), '0');
    const name = within(dialog).getByLabelText(text.nameLabel);
    await user.click(name);
    await user.paste('n'.repeat(101));
    await user.tab();
    await waitFor(() => {
      expect(name).toHaveAccessibleDescription('Paling banyak 100 karakter');
    });
    await user.click(within(dialog).getByRole('button', { name: text.submit }));
    await user.clear(name);
    await user.paste('n'.repeat(100));
    await user.click(within(dialog).getByRole('button', { name: text.submit }));

    expect(await screen.findByText(text.saved)).toBeInTheDocument();
    // Only the second save reached the server.
    expect(sent).toEqual([expect.objectContaining({ name: 'n'.repeat(100) })]);
  });

  it('menampilkan nama lama di atas 100 karakter, dan menahannya baru saat diubah', async () => {
    let requests = 0;
    const longName = 'n'.repeat(101);
    server.use(
      http.put('/api/v1/tax-codes/{taxCodeId}', ({ response }) => {
        requests += 1;
        return response(200).json(ppn11);
      }),
    );
    const { user } = await openTaxCodesAs(admin, [{ ...ppn11, name: longName }]);
    expect(within(row('PPN11')).getByText(longName)).toBeInTheDocument();

    await user.click(within(row('PPN11')).getByRole('button', { name: /^Ubah / }));
    const dialog = await screen.findByRole('dialog', { name: text.editTitle('PPN11') });
    await user.click(within(dialog).getByRole('checkbox', { name: text.activeLabel }));
    await user.click(within(dialog).getByRole('button', { name: text.submit }));

    await waitFor(() => {
      expect(within(dialog).getByLabelText(text.nameLabel)).toHaveAccessibleDescription(
        'Paling banyak 100 karakter',
      );
    });
    expect(requests).toBe(0);
  });
});
