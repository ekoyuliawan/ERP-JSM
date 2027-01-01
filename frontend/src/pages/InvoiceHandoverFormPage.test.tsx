import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';

import type { CreateInvoiceHandoverRequest, InvoiceHandoverFormOptions } from '../lib/api/client';
import { messages } from '../lib/messages';
import { admin, signedInAs } from '../test/auth';
import { idr, sinar } from '../test/fixtures';
import { awaitingHandover, handedInvoice, handoverId } from '../test/invoiceHandover';
import { renderApp } from '../test/renderApp';
import { chooseOption } from '../test/select';
import { http, server } from '../test/server';

const text = messages.invoiceHandovers;

const second = {
  ...handedInvoice,
  id: '0190f1d2-0000-7000-8000-00000000f002',
  number: 'INV/2026/03/0002',
};

const options: InvoiceHandoverFormOptions = {
  currency: idr,
  customers: [sinar],
  invoices: [handedInvoice, second],
};

function serve() {
  server.use(
    signedInAs(admin),
    http.get('/api/v1/invoice-handovers/form-options', ({ request, response }) => {
      const asked = new URL(request.url).searchParams.has('customer_id');
      return response(200).json({ ...options, invoices: asked ? options.invoices : [] });
    }),
    http.get('/api/v1/invoice-handovers/{invoiceHandoverId}', ({ response }) =>
      response(200).json(awaitingHandover()),
    ),
  );
}

function collect(): CreateInvoiceHandoverRequest[] {
  const sent: CreateInvoiceHandoverRequest[] = [];
  server.use(
    http.post('/api/v1/invoice-handovers', async ({ request, response }) => {
      sent.push(await request.json());
      return response(201).json(awaitingHandover());
    }),
  );
  return sent;
}

async function openForm(search = '') {
  renderApp(`/sales/invoice-handovers/new${search}`);
  return screen.findByRole('form', { name: text.newTitle });
}

function save(user: ReturnType<typeof userEvent.setup>) {
  return user.click(screen.getByRole('button', { name: text.save }));
}

describe('Form Tanda Terima Faktur', () => {
  it('dijawab Bantuan dengan pertanyaan tentang formnya', async () => {
    serve();
    await openForm();

    await userEvent.setup().click(screen.getByRole('button', { name: messages.help.title }));

    const panel = screen.getByRole('complementary', { name: messages.help.title });
    for (const { question } of messages.help.handoverForm) {
      expect(within(panel).getByText(question)).toBeInTheDocument();
    }
  });

  it('mencentang dokumen lewat barisnya, tidak hanya kotaknya', async () => {
    const user = userEvent.setup();
    serve();
    await openForm(`?customer_id=${sinar.id}`);
    const box = await screen.findByRole('checkbox', { name: /INV\/2026\/03\/0002/ });

    await user.click(screen.getByRole('cell', { name: 'INV/2026/03/0002' }));
    expect(box).toBeChecked();
    await user.click(box);
    expect(box).not.toBeChecked();
  });

  it('menawarkan Uang Muka Pelanggan dengan jenisnya', async () => {
    const user = userEvent.setup();
    serve();
    server.use(
      http.get('/api/v1/invoice-handovers/form-options', ({ response }) =>
        response(200).json({
          ...options,
          invoices: [
            handedInvoice,
            { ...second, kind: 'CUSTOMER_DEPOSIT', number: 'UMP/2026/03/0001' },
          ],
        }),
      ),
    );
    const form = await openForm();
    await chooseOption(user, form, text.customerLabel, 'SINAR — PT Sinar Jaya');

    expect(
      await screen.findByRole('checkbox', { name: /Uang Muka Pelanggan · UMP\/2026\/03\/0001/ }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('checkbox', { name: /Faktur Penjualan · INV\/2026\/03\/0001/ }),
    ).toBeInTheDocument();
  });

  it('menyimpan faktur dan kelengkapan yang dicentang, lalu membuka rinciannya', async () => {
    const user = userEvent.setup();
    serve();
    const sent = collect();
    const form = await openForm();
    expect(screen.getByText(text.chooseCustomerFirst)).toBeInTheDocument();

    await chooseOption(user, form, text.customerLabel, 'SINAR — PT Sinar Jaya');
    await user.click(await screen.findByRole('checkbox', { name: /INV\/2026\/03\/0002/ }));
    await user.click(screen.getByRole('checkbox', { name: text.enclosure.WORK_REPORT }));
    await user.type(
      screen.getByRole('textbox', { name: text.otherEnclosuresLabel }),
      'Surat jalan',
    );
    await save(user);

    expect(
      await screen.findByRole('heading', { name: text.detailTitle('TTF/2026/03/0001') }),
    ).toBeInTheDocument();
    expect(screen.getByText(text.saved('TTF/2026/03/0001'))).toBeInTheDocument();
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({
      customer_id: sinar.id,
      invoice_ids: [second.id],
      enclosures: ['WORK_REPORT'],
      other_enclosures: 'Surat jalan',
    });
    expect(window.location.pathname).toBe(`/sales/invoice-handovers/${handoverId}`);
  });

  it('terisi dengan Pelanggan dan faktur dari alamatnya', async () => {
    serve();
    await openForm(`?customer_id=${sinar.id}&invoice_id=${handedInvoice.id}`);

    expect(await screen.findByRole('checkbox', { name: /INV\/2026\/03\/0001/ })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: /INV\/2026\/03\/0002/ })).not.toBeChecked();
    expect(screen.getByText(text.chosenCount(1))).toBeInTheDocument();
  });

  it('meminta Pelanggan dan faktur sebelum mengirim', async () => {
    const user = userEvent.setup();
    serve();
    const sent = collect();
    await openForm();

    await save(user);

    expect(await screen.findByText(text.customerRequired)).toBeInTheDocument();
    expect(screen.getByText(text.invoicesRequired)).toBeInTheDocument();
    expect(sent).toEqual([]);
  });

  it('meletakkan penolakan server pada pilihan fakturnya', async () => {
    const user = userEvent.setup();
    serve();
    server.use(
      http.post('/api/v1/invoice-handovers', ({ response }) =>
        response.untyped(
          HttpResponse.json(
            {
              title: 'Unprocessable Entity',
              status: 422,
              code: 'VALIDATION_FAILED',
              errors: [{ field: 'invoice_ids', message: 'sudah ada di Tanda Terima lain' }],
            },
            { status: 422, headers: { 'Content-Type': 'application/problem+json' } },
          ),
        ),
      ),
    );
    const form = await openForm(`?customer_id=${sinar.id}&invoice_id=${handedInvoice.id}`);
    await waitFor(() => {
      expect(within(form).getByRole('checkbox', { name: /INV\/2026\/03\/0001/ })).toBeChecked();
    });

    await save(user);

    expect(await within(form).findByText(/Sudah ada di Tanda Terima lain/)).toBeInTheDocument();
  });

  it('dibuka seperti form dokumen lain: fokus di Pelanggan, dengan petunjuk dan pintasannya', async () => {
    serve();
    const form = await openForm();

    expect(screen.getByRole('heading', { name: 'Tanda Terima Faktur baru' })).toBeInTheDocument();
    const customer = within(form).getByRole('combobox', { name: text.customerLabel });
    await waitFor(() => {
      expect(customer).toHaveFocus();
    });
    expect(
      within(form).getByText(text.customerLabel, { selector: '.ant-select-placeholder' }),
    ).toBeInTheDocument();
    const bar = within(form).getByRole('group', { name: messages.documentForm.barLabel });
    expect(within(bar).getByText('Ctrl S')).toBeInTheDocument();
  });

  it('tidak membuat Tanda Terima dari Enter di isian', async () => {
    const user = userEvent.setup();
    serve();
    const sent = collect();
    await openForm(`?customer_id=${sinar.id}&invoice_id=${handedInvoice.id}`);
    const other = screen.getByRole('textbox', { name: text.otherEnclosuresLabel });

    await user.type(other, 'Surat jalan{Enter}');

    expect(screen.getByRole('textbox', { name: text.notesLabel })).toHaveFocus();
    expect(sent).toEqual([]);
  });

  it.each(['s', 'Enter'])('menyimpan dengan Ctrl+%s', async (key) => {
    const user = userEvent.setup();
    serve();
    const sent = collect();
    await openForm(`?customer_id=${sinar.id}&invoice_id=${handedInvoice.id}`);
    await screen.findByRole('checkbox', { name: /INV\/2026\/03\/0001/ });

    await user.keyboard(key === 's' ? '{Control>}s{/Control}' : '{Control>}{Enter}{/Control}');

    await screen.findByText(text.saved('TTF/2026/03/0001'));
    expect(sent).toHaveLength(1);
  });

  it('baru menyorot Simpan Tanda Terima sesudah isiannya lengkap', async () => {
    const user = userEvent.setup();
    serve();
    await openForm(`?customer_id=${sinar.id}`);
    const button = screen.getByRole('button', { name: text.save });
    expect(button).not.toHaveClass('ant-btn-primary');

    await user.click(await screen.findByRole('checkbox', { name: /INV\/2026\/03\/0002/ }));

    expect(button).toHaveClass('ant-btn-primary');
  });
});
