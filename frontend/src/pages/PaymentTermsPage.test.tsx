import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';

import type { PaymentTerm } from '../lib/api/client';
import { messages } from '../lib/messages';
import { admin, paymentTermReader, signedInAs, warehouseStaff } from '../test/auth';
import { findMainMenu, menuEntry } from '../test/menu';
import { renderApp } from '../test/renderApp';
import { expectRequired } from '../test/required';
import { http, server } from '../test/server';

const text = messages.paymentTerms;

function paymentTerm(
  fields: Partial<PaymentTerm> & Pick<PaymentTerm, 'id' | 'name' | 'net_days'>,
): PaymentTerm {
  return {
    is_active: true,
    version: 1,
    updated_at: '2026-12-01T03:00:00Z',
    updated_by: { id: admin.id, email: admin.email, name: admin.name },
    ...fields,
  };
}

const net30 = paymentTerm({
  id: '0190f1d2-0000-7000-8000-0000000d0001',
  name: 'Net 30',
  net_days: 30,
  version: 2,
});
const cash = paymentTerm({
  id: '0190f1d2-0000-7000-8000-0000000d0002',
  name: 'COD',
  net_days: 0,
  is_active: false,
});
const early = paymentTerm({
  id: '0190f1d2-0000-7000-8000-0000000d0003',
  name: '2/10 Net 30',
  net_days: 30,
  discount_percent: '2.500000',
  discount_days: 10,
});

function serveList(items: PaymentTerm[]) {
  const queries: URLSearchParams[] = [];
  const handler = http.get('/api/v1/payment-terms', ({ request, response }) => {
    queries.push(new URL(request.url).searchParams);
    return response(200).json({ items, total: items.length });
  });
  return { handler, queries };
}

async function openPaymentTermsAs(me = admin, items = [net30, cash, early]) {
  const list = serveList(items);
  server.use(signedInAs(me), list.handler);
  const user = userEvent.setup();
  renderApp('/sales/payment-terms');
  await screen.findByRole('heading', { name: text.title });
  // The title shows while the list loads; the records are in once it counts them.
  await screen.findByText(items.length === 0 ? text.empty : text.total(items.length));
  return { user, queries: list.queries };
}

const statuses = () =>
  within(screen.getByRole('radiogroup', { name: messages.statusFilter.label }));

// By its label: the radio itself takes no pointer.
const statusTab = (name: string) => statuses().getByText(name);

function row(name: string): HTMLElement {
  const tr = screen.getByText(name, { selector: 'td span' }).closest('tr');
  if (tr === null) {
    throw new Error(`no row for ${name}`);
  }
  return tr;
}

function validationError(field: string, message: string) {
  return {
    type: 'about:blank',
    title: 'Unprocessable Entity',
    status: 422,
    code: 'VALIDATION_FAILED' as const,
    errors: [{ field, message }],
  };
}

describe('Termin pembayaran', () => {
  it('menandai isian wajib di dialog Tambah', async () => {
    const { user } = await openPaymentTermsAs();

    await user.click(screen.getByRole('button', { name: text.add }));
    const dialog = await screen.findByRole('dialog', { name: text.addTitle });

    expectRequired(
      dialog,
      [text.codeLabel, text.netDaysLabel],
      [text.discountPercentLabel, text.discountDaysLabel],
    );
    // The name of a Termin pembayaran may be changed later.
    expect(within(dialog).queryByText(messages.masterRecords.codeLater)).not.toBeInTheDocument();
  });

  it('menampilkan Net dan diskon pelunasan di menu Keuangan', async () => {
    const { queries } = await openPaymentTermsAs();

    expect(await menuEntry(messages.nav.finance, messages.nav.paymentTerms)).toBeInTheDocument();
    expect(
      within(await findMainMenu()).getByRole('button', { name: messages.nav.finance }),
    ).toBeInTheDocument();
    const thirty = within(row('Net 30'));
    expect(thirty.getByText(text.net(30))).toBeInTheDocument();
    expect(thirty.getByText(text.noDiscount)).toBeInTheDocument();
    expect(thirty.getByText(text.active)).toBeInTheDocument();
    const tunai = within(row('COD'));
    expect(tunai.getByText(text.net(0))).toBeInTheDocument();
    expect(tunai.getByText(text.inactive)).toBeInTheDocument();
    expect(within(row('2/10 Net 30')).getByText(text.discount('2,5', 10))).toBeInTheDocument();
    expect(Object.fromEntries(queries.at(-1) ?? [])).toEqual({ page: '1', page_size: '50' });
  });

  it('menyaring menurut status dari halaman pertama', async () => {
    const { user, queries } = await openPaymentTermsAs();

    await user.click(statusTab(messages.statusFilter.inactive));

    await waitFor(() => {
      expect(Object.fromEntries(queries.at(-1) ?? [])).toEqual({
        page: '1',
        page_size: '50',
        is_active: 'false',
      });
    });
  });

  it('tidak tampil bagi User tanpa payment_term.read, dan rutenya menampilkan 403', async () => {
    server.use(signedInAs(warehouseStaff));
    renderApp('/sales/payment-terms');

    expect(await screen.findByText(messages.forbidden.description)).toBeInTheDocument();
    expect(
      await menuEntry(messages.nav.finance, messages.nav.paymentTerms),
    ).not.toBeInTheDocument();
  });

  it('hanya menampilkan tombol tambah dan ubah kepada pemegang Permission-nya', async () => {
    await openPaymentTermsAs(paymentTermReader);

    expect(within(row('Net 30')).getByText(text.net(30))).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: text.add })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Ubah / })).not.toBeInTheDocument();
  });

  it('menambah Termin Net N tanpa diskon, yang dikirim tanpa field diskon', async () => {
    let sent: unknown;
    server.use(
      http.post('/api/v1/payment-terms', async ({ request, response }) => {
        sent = await request.json();
        return response(201).json(net30);
      }),
    );
    const { user } = await openPaymentTermsAs(admin, []);

    await user.click(screen.getByRole('button', { name: text.add }));
    const dialog = await screen.findByRole('dialog', { name: text.addTitle });
    await user.type(within(dialog).getByLabelText(text.codeLabel), 'Net 30');
    await user.type(within(dialog).getByLabelText(text.netDaysLabel), '30');
    await user.click(within(dialog).getByRole('button', { name: text.submit }));

    expect(await screen.findByText(text.saved)).toBeInTheDocument();
    expect(sent).toEqual({ name: 'Net 30', net_days: 30 });
  });

  it('menambah Termin dengan diskon pelunasan, persen dikirim sebagai desimal', async () => {
    let sent: unknown;
    server.use(
      http.post('/api/v1/payment-terms', async ({ request, response }) => {
        sent = await request.json();
        return response(201).json(early);
      }),
    );
    const { user } = await openPaymentTermsAs(admin, []);

    await user.click(screen.getByRole('button', { name: text.add }));
    const dialog = await screen.findByRole('dialog', { name: text.addTitle });
    await user.type(within(dialog).getByLabelText(text.codeLabel), '2/10 Net 30');
    await user.type(within(dialog).getByLabelText(text.netDaysLabel), '30');
    await user.type(within(dialog).getByLabelText(text.discountPercentLabel), '2,5');
    await user.type(within(dialog).getByLabelText(text.discountDaysLabel), '10');
    await user.click(within(dialog).getByRole('button', { name: text.submit }));

    expect(await screen.findByText(text.saved)).toBeInTheDocument();
    expect(sent).toEqual({
      name: '2/10 Net 30',
      net_days: 30,
      discount_percent: '2.5',
      discount_days: 10,
    });
  });

  it('menahan angka yang tidak sah tanpa mengirim request', async () => {
    let requests = 0;
    server.use(
      http.post('/api/v1/payment-terms', ({ response }) => {
        requests += 1;
        return response(201).json(net30);
      }),
    );
    const { user } = await openPaymentTermsAs();

    await user.click(screen.getByRole('button', { name: text.add }));
    const dialog = await screen.findByRole('dialog', { name: text.addTitle });
    await user.type(within(dialog).getByLabelText(text.codeLabel), 'Salah');
    await user.type(within(dialog).getByLabelText(text.netDaysLabel), '366');
    await user.type(within(dialog).getByLabelText(text.discountPercentLabel), '100');
    await user.type(within(dialog).getByLabelText(text.discountDaysLabel), '10');
    await user.click(within(dialog).getByRole('button', { name: text.submit }));

    await waitFor(() => {
      expect(within(dialog).getByLabelText(text.netDaysLabel)).toHaveAccessibleDescription(
        text.netInvalid,
      );
    });
    expect(within(dialog).getByLabelText(text.discountPercentLabel)).toHaveAccessibleDescription(
      text.discountPercentInvalid,
    );

    // A discount deadline past the due date, and a discount without its days, are held too.
    const net = within(dialog).getByLabelText(text.netDaysLabel);
    await user.clear(net);
    await user.type(net, '30');
    const percent = within(dialog).getByLabelText(text.discountPercentLabel);
    await user.clear(percent);
    await user.type(percent, '2');
    const days = within(dialog).getByLabelText(text.discountDaysLabel);
    await user.clear(days);
    await user.type(days, '31');
    await user.click(within(dialog).getByRole('button', { name: text.submit }));
    await waitFor(() => {
      expect(within(dialog).getByLabelText(text.discountDaysLabel)).toHaveAccessibleDescription(
        text.discountDaysInvalid,
      );
    });
    await user.clear(days);
    await user.click(within(dialog).getByRole('button', { name: text.submit }));
    await waitFor(() => {
      expect(within(dialog).getByLabelText(text.discountDaysLabel)).toHaveAccessibleDescription(
        text.discountTogether,
      );
    });
    expect(requests).toBe(0);
  });

  it('menampilkan nama yang sudah dipakai di field nama', async () => {
    server.use(
      http.post('/api/v1/payment-terms', ({ response }) =>
        response(422).json(validationError('name', 'sudah dipakai Termin pembayaran lain')),
      ),
    );
    const { user } = await openPaymentTermsAs();

    await user.click(screen.getByRole('button', { name: text.add }));
    const dialog = await screen.findByRole('dialog', { name: text.addTitle });
    await user.type(within(dialog).getByLabelText(text.codeLabel), 'net 30');
    await user.type(within(dialog).getByLabelText(text.netDaysLabel), '30');
    await user.click(within(dialog).getByRole('button', { name: text.submit }));

    await waitFor(() => {
      expect(within(dialog).getByLabelText(text.codeLabel)).toHaveAccessibleDescription(
        'Sudah dipakai Termin pembayaran lain',
      );
    });
  });

  it('mengubah nama dan status dengan version-nya, angka dikirim apa adanya', async () => {
    let sent: unknown;
    server.use(
      http.put('/api/v1/payment-terms/{paymentTermId}', async ({ request, response }) => {
        sent = await request.json();
        return response(200).json({ ...early, name: '2/10 Net 30 (lama)', is_active: false });
      }),
    );
    const { user } = await openPaymentTermsAs();

    await user.click(within(row('2/10 Net 30')).getByRole('button', { name: /^Ubah / }));
    const dialog = await screen.findByRole('dialog', { name: text.editTitle('2/10 Net 30') });
    expect(within(dialog).getByLabelText(text.netDaysLabel)).toHaveValue('30');
    expect(within(dialog).getByLabelText(text.discountPercentLabel)).toHaveValue('2,5');
    expect(within(dialog).getByLabelText(text.discountDaysLabel)).toHaveValue('10');
    expect(within(dialog).getByText(text.numbersFixed)).toBeInTheDocument();
    const name = within(dialog).getByLabelText(text.codeLabel);
    await user.clear(name);
    await user.type(name, '2/10 Net 30 (lama)');
    await user.click(within(dialog).getByRole('checkbox', { name: text.activeLabel }));
    await user.click(within(dialog).getByRole('button', { name: text.submit }));

    expect(await screen.findByText(text.saved)).toBeInTheDocument();
    expect(sent).toEqual({
      name: '2/10 Net 30 (lama)',
      net_days: 30,
      discount_percent: '2.5',
      discount_days: 10,
      is_active: false,
      version: 1,
    });
  });

  it('menampilkan penolakan server atas angka yang terkunci di field-nya', async () => {
    server.use(
      http.put('/api/v1/payment-terms/{paymentTermId}', ({ response }) =>
        response(422).json(
          validationError(
            'net_days',
            'tidak dapat diubah: sudah dipakai, buat Termin pembayaran baru',
          ),
        ),
      ),
    );
    const { user } = await openPaymentTermsAs();

    await user.click(within(row('Net 30')).getByRole('button', { name: /^Ubah / }));
    const dialog = await screen.findByRole('dialog', { name: text.editTitle('Net 30') });
    const net = within(dialog).getByLabelText(text.netDaysLabel);
    await user.clear(net);
    await user.type(net, '45');
    await user.click(within(dialog).getByRole('button', { name: text.submit }));

    await waitFor(() => {
      expect(within(dialog).getByLabelText(text.netDaysLabel)).toHaveAccessibleDescription(
        'Tidak dapat diubah: sudah dipakai, buat Termin pembayaran baru',
      );
    });
  });

  it('tidak menandai isian dialog yang masih kosong, tetapi menandai yang dikosongkan', async () => {
    const { user } = await openPaymentTermsAs(admin, []);
    await user.click(screen.getByRole('button', { name: text.add }));
    const dialog = await screen.findByRole('dialog', { name: text.addTitle });
    const name = within(dialog).getByLabelText(text.codeLabel);
    const netDays = within(dialog).getByLabelText(text.netDaysLabel);
    await waitFor(() => {
      expect(name).toHaveFocus();
    });

    await user.click(netDays);
    await user.type(netDays, '-1');
    await user.tab();
    await waitFor(() => {
      expect(netDays).toBeInvalid();
    });
    expect(name).toBeValid();

    await user.type(name, 'x');
    await user.clear(name);
    await user.tab();
    await waitFor(() => {
      expect(name).toHaveAccessibleDescription(text.nameRequired);
    });
  });

  it('menyebut batas nama di isiannya sebelum dikirim', async () => {
    const sent: unknown[] = [];
    server.use(
      http.post('/api/v1/payment-terms', async ({ request, response }) => {
        sent.push(await request.json());
        return response(201).json(net30);
      }),
    );
    const { user } = await openPaymentTermsAs(admin, []);

    await user.click(screen.getByRole('button', { name: text.add }));
    const dialog = await screen.findByRole('dialog', { name: text.addTitle });
    const name = within(dialog).getByLabelText(text.codeLabel);
    await user.click(name);
    await user.paste('n'.repeat(101));
    await user.type(within(dialog).getByLabelText(text.netDaysLabel), '30');
    await user.click(within(dialog).getByRole('button', { name: text.submit }));

    await waitFor(() => {
      expect(name).toHaveAccessibleDescription('Paling banyak 100 karakter');
    });

    // The outer spaces are not counted.
    await user.clear(name);
    await user.paste(` ${'n'.repeat(100)} `);
    await user.click(within(dialog).getByRole('button', { name: text.submit }));

    expect(await screen.findByText(text.saved)).toBeInTheDocument();
    // Only the second save reached the server.
    expect(sent).toEqual([{ name: 'n'.repeat(100), net_days: 30 }]);
  });
});

describe('urutan daftar Termin pembayaran', () => {
  it('menurut Nama bawaannya, dan turun dengan menekan kepalanya', async () => {
    const { user, queries } = await openPaymentTermsAs();
    const head = () => screen.getByRole('columnheader', { name: text.codeLabel });
    expect(head()).toHaveAttribute('aria-sort', 'ascending');

    await user.click(head());

    await waitFor(() => {
      expect(queries.at(-1)?.get('sort')).toBe('-name');
    });
    expect(head()).toHaveAttribute('aria-sort', 'descending');
  });
});
