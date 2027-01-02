import { fireEvent, screen, waitFor, within, act } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HttpResponse } from 'msw';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type {
  ErrorCode,
  LastPrice,
  OpenCustomerDeposit,
  SalesInvoice,
  SalesInvoiceFormOptions,
  SalesInvoiceInput,
} from '../lib/api/client';
import { messages } from '../lib/messages';
import { listenToRegions, pastTypingPause } from '../test/announced';
import { typeDate } from '../test/date';
import { admin, salesInvoiceReader, signedInAs } from '../test/auth';
import { salesInvoice } from '../test/documents';
import { bpo, budi, idr, jasa, net14, net30, ppn12, reimb, sinar } from '../test/fixtures';
import { expectSilentOutputs } from '../test/readValues';
import { reconnectAndSettle } from '../test/reconnect';
import { deferred } from '../test/deferred';
import { reloadApp, renderApp } from '../test/renderApp';
import { expectOneLineCell } from '../test/lineText';
import { chooseOption } from '../test/select';
import { http, server } from '../test/server';
import { unloadPrevented } from '../test/unsavedChanges';
import { cycleText, salesInvoices } from '../lib/sourceDocuments';

// How often each line's Deskripsi has been drawn, by line number.
const drawn = vi.hoisted(() => new Map<number, number>());
vi.mock(import('../components/DocumentFormFields'), async (importOriginal) => {
  const actual = await importOriginal();
  const LineText: typeof actual.LineText = (props) => {
    const line = props.line ?? 0;
    drawn.set(line, (drawn.get(line) ?? 0) + 1);
    return <actual.LineText {...props} />;
  };
  return { ...actual, LineText };
});

const text = messages.salesInvoices;
const shared = messages.documentForm;
const cycle = cycleText(salesInvoices);

const formOptions: SalesInvoiceFormOptions = {
  currency: idr,
  customers: [
    {
      ...budi,
      billing_address: 'Jl. Budi 2, Bandung',
      payment_term: net14,
      withholds_pph23: false,
      vat_collector: 'NONE',
    },
    {
      ...sinar,
      billing_address: 'Jl. Sinar 1, Jakarta',
      payment_term: net30,
      withholds_pph23: true,
      vat_collector: 'NONE',
    },
  ],
  items: [
    { ...jasa, unit: 'Orang', default_tax_code_id: ppn12.id },
    { ...reimb, unit: 'Paket' },
  ],
  tax_codes: [
    { ...ppn12, dpp_numerator: 11, dpp_denominator: 12, ppn_rate: '0.12', pph23_rate: '0.02' },
  ],
  cost_centers: [bpo],
};

const invoiceId = salesInvoice.draft().id;

const serveOptions = http.get('/api/v1/sales-invoices/form-options', ({ response }) =>
  response(200).json(formOptions),
);

function serveInvoice(current: SalesInvoice) {
  return http.get('/api/v1/sales-invoices/{salesInvoiceId}', ({ params, response }) =>
    // The path also matches the open deposits and last prices, which other handlers answer.
    ['open-deposits', 'last-prices'].includes(params.salesInvoiceId)
      ? undefined
      : response(200).json(current),
  );
}

const serveDeposits = (items: OpenCustomerDeposit[]) =>
  http.get('/api/v1/sales-invoices/open-deposits', ({ response }) => response(200).json({ items }));

const serveLastPrices = (items: LastPrice[]) =>
  http.get('/api/v1/sales-invoices/last-prices', ({ response }) => response(200).json({ items }));

// A Pelanggan has neither unless a test says so.
beforeEach(() => {
  server.use(serveDeposits([]), serveLastPrices([]));
});

type User = ReturnType<typeof userEvent.setup>;

function field(label: string, line: number): HTMLElement {
  return screen.getByRole('textbox', { name: shared.inLine(label, line) });
}

async function choose(user: User, label: string, option: string) {
  await user.click(screen.getByRole('combobox', { name: label }));
  // Earlier dropdowns stay in the DOM and a chosen value carries its title too, so the
  // option clicked is the one in the dropdown just opened.
  const options = (await screen.findAllByTitle(option)).filter((element) =>
    element.classList.contains('ant-select-item-option'),
  );
  const target = options.at(-1);
  if (target === undefined) {
    throw new Error(`no option ${option}`);
  }
  await user.click(target);
}

function total(label: string): string | null {
  return screen.getByLabelText(label).textContent;
}

function rejected(errors: { field: string; code: ErrorCode; message: string }[]) {
  return {
    type: 'about:blank',
    title: 'Unprocessable Entity',
    status: 422,
    code: 'VALIDATION_FAILED' as const,
    errors,
  };
}

async function openNew() {
  const user = userEvent.setup();
  renderApp('/sales/invoices/new');
  await screen.findByRole('heading', { name: text.newTitle });
  // The title shows while the form loads; it is in once it can be saved.
  await screen.findByRole('button', { name: shared.save });
  return user;
}

describe('Form Faktur Penjualan', () => {
  it('mengisi jatuh tempo dari termin Pelanggan dan baris dari Barang/Jasa, lalu menyimpan nilai persis', async () => {
    const bodies: SalesInvoiceInput[] = [];
    server.use(
      signedInAs(admin),
      serveOptions,
      http.post('/api/v1/sales-invoices', async ({ request, response }) => {
        bodies.push(await request.json());
        return response(201).json(salesInvoice.draft());
      }),
      serveInvoice(salesInvoice.draft()),
    );
    const user = await openNew();

    await typeDate(user, screen.getByLabelText(text.invoiceDateLabel), '10/3/2026');
    await choose(user, text.customerLabel, shared.refLabel('SINAR', 'PT Sinar Jaya'));
    expect(screen.getByLabelText(text.dueDateLabel)).toHaveTextContent(/^9 Apr 2026$/);
    // Net 14 from the same date once the Customer changes, and again when the date moves.
    await choose(user, text.customerLabel, shared.refLabel('BUDI', 'CV Budi'));
    expect(screen.getByLabelText(text.dueDateLabel)).toHaveTextContent(/^24 Mar 2026$/);
    await typeDate(user, screen.getByLabelText(text.invoiceDateLabel), '20/3/2026');
    expect(screen.getByLabelText(text.dueDateLabel)).toHaveTextContent(/^3 Apr 2026$/);
    await choose(user, text.customerLabel, shared.refLabel('SINAR', 'PT Sinar Jaya'));
    expect(screen.getByLabelText(text.dueDateLabel)).toHaveTextContent(/^19 Apr 2026$/);

    await choose(
      user,
      shared.inLine(text.itemLabel, 1),
      shared.refLabel('JASA', 'Jasa Outsourcing'),
    );
    expect(field(text.descriptionLabel, 1)).toHaveValue('Jasa Outsourcing');
    expect(screen.getByLabelText(shared.inLine(text.unitLabel, 1))).toHaveTextContent('Orang');
    expect(
      screen.getByRole('combobox', { name: shared.inLine(text.taxCodeLabel, 1) }),
    ).toBeVisible();
    expect(screen.getByTitle(shared.refLabel('PPN12', 'PPN 12%'))).toBeInTheDocument();
    await user.clear(field(text.descriptionLabel, 1));
    await user.type(field(text.descriptionLabel, 1), 'Jasa Outsourcing Maret');
    await user.type(field(text.quantityLabel, 1), '1');
    await user.type(field(text.unitPriceLabel, 1), '100001');
    expect(screen.getByLabelText(shared.inLine(text.amountLabel, 1))).toHaveTextContent(
      '100.001,00',
    );

    await user.click(screen.getByRole('button', { name: shared.addLine }));
    await choose(user, shared.inLine(text.itemLabel, 2), shared.refLabel('REIMB', 'Reimbursement'));
    expect(screen.getByLabelText(shared.inLine(text.unitLabel, 2))).toHaveTextContent('Paket');
    await user.type(field(text.quantityLabel, 2), '3');
    await user.type(field(text.unitPriceLabel, 2), '33333,335');

    // 100.001 × 11/12 = 91.667,58, so DPP 91.668 and PPN 11.000 in whole rupiah; the reimbursement bears none.
    expect(total(text.subtotalLabel)).toBe('200.001,01');
    expect(total(text.totalDppLabel)).toBe('91.668,00');
    expect(total(text.totalPpnLabel)).toBe('11.000,00');
    expect(total(text.totalLabel)).toBe('211.001,01');
    expectSilentOutputs();

    await user.click(screen.getByRole('button', { name: shared.save }));

    await screen.findByRole('heading', { name: cycle.detailTitle('DRAFT-0001') });
    expect(bodies).toEqual([
      {
        customer_id: sinar.id,
        invoice_date: '2026-03-20',
        due_date: '2026-04-19',
        ppn_collected_by_customer: false,
        lines: [
          {
            item_id: jasa.id,
            description: 'Jasa Outsourcing Maret',
            quantity: '1',
            unit_price: '100001',
            tax_code_id: ppn12.id,
          },
          {
            item_id: reimb.id,
            description: 'Reimbursement',
            quantity: '3',
            unit_price: '33333.335',
          },
        ],
      },
    ]);
    expect(window.location.pathname).toBe(`/sales/invoices/${invoiceId}`);
  });

  it('menampilkan perkiraan PPh 23 hanya untuk Pelanggan Pemotong PPh 23, tanpa mengubah Total', async () => {
    server.use(signedInAs(admin), serveOptions);
    const user = await openNew();
    await choose(user, text.customerLabel, shared.refLabel('BUDI', 'CV Budi'));
    await choose(
      user,
      shared.inLine(text.itemLabel, 1),
      shared.refLabel('JASA', 'Jasa Outsourcing'),
    );
    await user.type(field(text.quantityLabel, 1), '1');
    await user.type(field(text.unitPriceLabel, 1), '100001');

    expect(total(text.totalLabel)).toBe('111.001,00');
    expect(screen.queryByLabelText(text.estimatedPph23Label)).not.toBeInTheDocument();

    await choose(user, text.customerLabel, shared.refLabel('SINAR', 'PT Sinar Jaya'));

    // 2% of the line's 100.001, never of its DPP; Total is what it was.
    expect(total(text.estimatedPph23Label)).toBe('2.000,00');
    expect(total(text.totalLabel)).toBe('111.001,00');
    expect(screen.getByText(text.estimatedPph23Help)).toBeInTheDocument();
    expectSilentOutputs();

    await choose(user, text.customerLabel, shared.refLabel('BUDI', 'CV Budi'));
    expect(screen.queryByLabelText(text.estimatedPph23Label)).not.toBeInTheDocument();
  });

  it('tidak menandai isian kosong yang ditinggalkan sebelum disimpan, tetapi menandai salah ketik', async () => {
    server.use(signedInAs(admin), serveOptions);
    const user = await openNew();
    const customer = screen.getByRole('combobox', { name: text.customerLabel });
    await waitFor(() => {
      expect(customer).toHaveFocus();
    });

    // The first isian takes the focus and is left empty.
    await user.click(field(text.unitPriceLabel, 1));
    await user.type(field(text.quantityLabel, 1), '0');
    await user.tab();

    await waitFor(() => {
      expect(field(text.quantityLabel, 1)).toBeInvalid();
    });
    expect(customer).toBeValid();
    expect(field(text.unitPriceLabel, 1)).toBeValid();
    expect(screen.queryByText(text.customerRequired)).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: shared.save }));
    expect(await screen.findByText(text.customerRequired)).toBeInTheDocument();
  });

  it('menolak angka yang salah tanpa memanggil server, tetapi tidak isian yang kosong', async () => {
    let posts = 0;
    server.use(
      signedInAs(admin),
      serveOptions,
      http.post('/api/v1/sales-invoices', ({ response }) => {
        posts += 1;
        return response(201).json(salesInvoice.draft());
      }),
    );
    const user = await openNew();

    await typeDate(user, screen.getByLabelText(text.invoiceDateLabel), '10/3/2026');
    await choose(user, text.customerLabel, shared.refLabel('SINAR', 'PT Sinar Jaya'));
    await user.type(field(text.quantityLabel, 1), '0');
    await user.type(field(text.unitPriceLabel, 1), 'seribu');
    await user.click(screen.getByRole('button', { name: shared.save }));

    expect(await screen.findByText(text.quantityPositive)).toBeInTheDocument();
    expect(screen.getByText(text.priceInvalid)).toBeInTheDocument();
    expect(screen.queryByText('Pilih Barang/Jasa')).not.toBeInTheDocument();
    expect(posts).toBe(0);
  });

  it('menahan simpan atas ketikan yang bukan tanggal, memfokuskannya, dan membiarkannya terlihat', async () => {
    let posts = 0;
    server.use(
      signedInAs(admin),
      serveOptions,
      http.post('/api/v1/sales-invoices', ({ response }) => {
        posts += 1;
        return response(201).json(salesInvoice.draft());
      }),
    );
    const user = await openNew();
    await typeDate(user, screen.getByLabelText(text.invoiceDateLabel), '10/3/2026');
    await choose(user, text.customerLabel, shared.refLabel('SINAR', 'PT Sinar Jaya'));

    const date = screen.getByLabelText(text.invoiceDateLabel);
    await typeDate(user, date, '31/2/2026');

    // No date to count from, and what was typed is not dropped.
    expect(screen.getByLabelText(text.dueDateLabel)).toHaveTextContent(/^–$/);
    expect(date).toHaveValue('31/2/2026');
    await user.click(screen.getByRole('button', { name: shared.save }));

    await waitFor(() => {
      expect(date).toHaveFocus();
    });
    expect(date).toHaveAccessibleDescription(messages.date.unreadable);
    expect(date).toHaveValue('31/2/2026');
    expect(posts).toBe(0);
  });

  it('menampilkan galat server pada field dan baris yang disebutnya', async () => {
    server.use(
      signedInAs(admin),
      serveOptions,
      http.post('/api/v1/sales-invoices', ({ response }) =>
        response(422).json(
          rejected([
            {
              field: 'customer_id',
              code: 'VALIDATION_FAILED',
              message: 'harus Pelanggan yang terdaftar',
            },
            {
              field: 'lines.0.item_id',
              code: 'VALIDATION_FAILED',
              message: 'belum punya Akun Pendapatan',
            },
          ]),
        ),
      ),
    );
    const user = await openNew();

    await typeDate(user, screen.getByLabelText(text.invoiceDateLabel), '10/3/2026');
    await choose(user, text.customerLabel, shared.refLabel('SINAR', 'PT Sinar Jaya'));
    await choose(user, shared.inLine(text.itemLabel, 1), shared.refLabel('REIMB', 'Reimbursement'));
    await user.type(field(text.quantityLabel, 1), '1');
    await user.type(field(text.unitPriceLabel, 1), '1000');
    await user.click(screen.getByRole('button', { name: shared.save }));

    await screen.findByText('Belum punya Akun Pendapatan');
    expect(
      screen.getByRole('combobox', { name: shared.inLine(text.itemLabel, 1) }),
    ).toHaveAccessibleDescription(
      `${shared.refLabel('REIMB', 'Reimbursement')} Belum punya Akun Pendapatan`,
    );
    expect(screen.getByText('Harus Pelanggan yang terdaftar')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: text.newTitle })).toBeInTheDocument();
  });

  it('mengubah Draf dari versi yang dibuka dan memuat ulang angka dari server', async () => {
    const updates: { body: SalesInvoiceInput; id: string }[] = [];
    let current = salesInvoice.draft();
    server.use(
      signedInAs(admin),
      serveOptions,
      http.get('/api/v1/sales-invoices/{salesInvoiceId}', ({ response }) =>
        response(200).json(current),
      ),
      http.put('/api/v1/sales-invoices/{salesInvoiceId}', async ({ request, params, response }) => {
        updates.push({ body: await request.json(), id: params.salesInvoiceId });
        current = salesInvoice.draft({ version: 4, subtotal: '24000000', total: '26640000' });
        return response(200).json(current);
      }),
    );
    const user = userEvent.setup();
    renderApp(`/sales/invoices/${invoiceId}/edit`);
    await screen.findByRole('heading', { name: text.editTitle('DRAFT-0001') });
    await screen.findByRole('button', { name: shared.save });

    expect(screen.getByLabelText(text.dueDateLabel)).toHaveTextContent(/^9 Apr 2026$/);
    expect(field(text.descriptionLabel, 1)).toHaveValue('Jasa Outsourcing Maret');
    expect(field(text.unitPriceLabel, 1)).toHaveValue('12.000.000,00');
    expect(total(text.totalLabel)).toBe('13.320.000,00');
    await user.clear(field(text.quantityLabel, 1));
    await user.type(field(text.quantityLabel, 1), '2');
    expect(total(text.totalLabel)).toBe('26.640.000,00');
    await user.click(screen.getByRole('button', { name: shared.save }));

    await screen.findByRole('heading', { name: cycle.detailTitle('DRAFT-0001') });
    expect(updates).toEqual([
      {
        id: invoiceId,
        body: {
          customer_id: sinar.id,
          invoice_date: '2026-03-10',
          due_date: '2026-04-09',
          version: 3,
          ppn_collected_by_customer: false,
          lines: [
            {
              item_id: jasa.id,
              description: 'Jasa Outsourcing Maret',
              quantity: '2',
              unit_price: '12000000',
              tax_code_id: ppn12.id,
              cost_center_id: bpo.id,
            },
          ],
        },
      },
    ]);
  });

  it.each([
    { saved: 'belum disimpan lagi', updatedAt: '2026-04-15T01:20:00Z', unchanged: true },
    { saved: 'sudah disimpan lagi', updatedAt: '2026-04-15T03:00:00Z', unchanged: false },
  ])(
    'menampilkan alasan dikembalikan di atas form Draf yang $saved',
    async ({ updatedAt, unchanged }) => {
      const draft = salesInvoice.draft();
      const returned = salesInvoice.draft({
        trail: {
          ...draft.trail,
          updated_at: updatedAt,
          returned_at: '2026-04-15T01:20:00Z',
          returned_by: { id: admin.id, email: admin.email, name: 'Dewi Anggraini' },
          return_reason: 'Harga baris 1 belum sesuai PO',
        },
      });
      server.use(signedInAs(admin), serveOptions, serveInvoice(returned));
      const user = userEvent.setup();
      renderApp(`/sales/invoices/${invoiceId}/edit`);
      await screen.findByRole('button', { name: shared.save });

      expect(screen.getByRole('note')).toHaveTextContent(
        `${cycle.returnedBy('Dewi Anggraini')} Harga baris 1 belum sesuai PO`,
      );
      const said = () => screen.queryByText(shared.unchangedSinceReturn, { exact: false });
      expect(said() !== null).toBe(unchanged);

      await user.type(field(text.descriptionLabel, 1), ' April');
      expect(said()).not.toBeInTheDocument();
      expect(screen.getByRole('note')).toBeInTheDocument();
    },
  );

  it('tidak membuka form ubah untuk Faktur Penjualan yang bukan Draf', async () => {
    server.use(signedInAs(admin), serveOptions, serveInvoice(salesInvoice.submitted()));
    renderApp(`/sales/invoices/${invoiceId}/edit`);

    expect(await screen.findByText(text.notDraft)).toBeInTheDocument();
  });

  it('menautkan kembali ke daftar Faktur Penjualan bila form tidak dapat dibuka', async () => {
    server.use(signedInAs(admin), serveOptions, serveInvoice(salesInvoice.submitted()));
    renderApp(`/sales/invoices/${invoiceId}/edit`);

    expect(await screen.findByRole('link', { name: cycle.backToList })).toHaveAttribute(
      'href',
      '/sales/invoices',
    );
  });

  it('menampilkan 403 bagi User tanpa sales_invoice.create', async () => {
    server.use(signedInAs(salesInvoiceReader));
    renderApp('/sales/invoices/new');

    expect(await screen.findByText(messages.forbidden.description)).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.queryByRole('heading', { name: text.newTitle })).not.toBeInTheDocument();
    });
  });

  it('tidak menganggap berubah tanggal faktur yang dikembalikan, bersama jatuh tempo yang mengikutinya', async () => {
    server.use(signedInAs(admin), serveOptions, serveInvoice(salesInvoice.draft()));
    const user = userEvent.setup();
    renderApp(`/sales/invoices/${invoiceId}/edit`);
    await screen.findByRole('button', { name: shared.save });

    await typeDate(user, screen.getByLabelText(text.invoiceDateLabel), '12/3/2026');
    expect(screen.getByLabelText(text.dueDateLabel)).toHaveTextContent(/^11 Apr 2026$/);
    expect(unloadPrevented()).toBe(true);
    await typeDate(user, screen.getByLabelText(text.invoiceDateLabel), '10/3/2026');

    expect(screen.getByLabelText(text.dueDateLabel)).toHaveTextContent(/^9 Apr 2026$/);
    expect(unloadPrevented()).toBe(false);
  });

  it('tidak menganggap berubah Item yang dikembalikan, bersama deskripsi dan Kode Pajak yang diisinya', async () => {
    const draft = salesInvoice.draft();
    const lines = draft.lines.map((line) => ({ ...line, description: jasa.name }));
    server.use(signedInAs(admin), serveOptions, serveInvoice({ ...draft, lines }));
    const user = userEvent.setup();
    renderApp(`/sales/invoices/${invoiceId}/edit`);
    await screen.findByRole('button', { name: shared.save });
    const item = shared.inLine(text.itemLabel, 1);

    await choose(user, item, shared.refLabel(reimb.code, reimb.name));
    expect(unloadPrevented()).toBe(true);
    await choose(user, item, shared.refLabel(jasa.code, jasa.name));

    expect(field(text.descriptionLabel, 1)).toHaveValue(jasa.name);
    expect(unloadPrevented()).toBe(false);
  });
});

describe('Form ubah Faktur Penjualan yang Drafnya diubah orang lain', () => {
  const draft = salesInvoice.draft();
  const itemLabel = shared.inLine(text.itemLabel, 1);
  const unit = () => screen.getByLabelText(shared.inLine(text.unitLabel, 1));
  /** The Draf with its one line now selling Reimbursement, by the Paket. */
  const reimbursed = salesInvoice.draft({
    version: 4,
    lines: draft.lines.map((line) => ({ ...line, item: reimb, unit: 'Paket' })),
  });
  const without = (id: string): SalesInvoiceFormOptions => ({
    ...formOptions,
    items: formOptions.items.filter((item) => item.id !== id),
  });

  /** The Draf and the choices as the server holds them, which others may change. */
  function serve(offered: SalesInvoiceFormOptions = formOptions) {
    const held = { document: draft, offered };
    server.use(
      signedInAs(admin),
      http.get('/api/v1/sales-invoices/form-options', ({ response }) =>
        response(200).json(held.offered),
      ),
      http.get('/api/v1/sales-invoices/{salesInvoiceId}', ({ response }) =>
        response(200).json(held.document),
      ),
    );
    return held;
  }

  async function openEdit() {
    const user = userEvent.setup();
    const { queryClient } = renderApp(`/sales/invoices/${invoiceId}/edit`);
    await screen.findByRole('button', { name: shared.save });
    return { user, queryClient };
  }

  it('tetap menampilkan Satuan dan pilihan barang nonaktifnya sesudah dimuat ulang', async () => {
    const held = serve(without(jasa.id));
    const { user, queryClient } = await openEdit();
    expect(unit()).toHaveTextContent('Orang');

    held.document = reimbursed;
    await reconnectAndSettle(queryClient);

    expect(unit()).toHaveTextContent('Orang');
    await chooseOption(user, document.body, itemLabel, shared.refLabel('JASA', 'Jasa Outsourcing'));
    expect(unit()).toHaveTextContent('Orang');
  });

  it('tetap menampilkan barang dan Satuan pilihan yang dinonaktifkan sebelum disimpan', async () => {
    const held = serve();
    const { user, queryClient } = await openEdit();
    await chooseOption(user, document.body, itemLabel, shared.refLabel('REIMB', 'Reimbursement'));
    expect(unit()).toHaveTextContent('Paket');

    held.offered = without(reimb.id);
    await reconnectAndSettle(queryClient);

    expect(unit()).toHaveTextContent('Paket');
    // The narrow column shows its name; the tooltip says the whole choice.
    const chosen = screen.getByRole('combobox', { name: itemLabel }).closest('.ant-select');
    if (!(chosen instanceof HTMLElement)) {
      throw new Error('no select for the item');
    }
    expect(within(chosen).getByTitle(shared.refLabel('REIMB', 'Reimbursement'))).toHaveTextContent(
      reimb.name,
    );
  });

  /** The server saves what the form sends as `reimbursed`, then refuses to submit it. */
  function refuseSubmit(held: ReturnType<typeof serve>) {
    const keep = () => {
      held.document = reimbursed;
    };
    server.use(
      http.post('/api/v1/sales-invoices', ({ response }) => {
        keep();
        return response(201).json(reimbursed);
      }),
      http.put('/api/v1/sales-invoices/{salesInvoiceId}', ({ response }) => {
        keep();
        return response(200).json(reimbursed);
      }),
      http.post('/api/v1/sales-invoices/{salesInvoiceId}/submit', ({ response }) =>
        response(422).json(
          rejected([
            {
              field: 'lines.0.item_id',
              code: 'VALIDATION_FAILED',
              message: 'belum punya Akun Pendapatan',
            },
          ]),
        ),
      ),
    );
  }

  /** Chooses Reimbursement, submits, and waits for the refusal the saved Draf stays open with. */
  async function submitRefused(user: User) {
    await chooseOption(user, document.body, itemLabel, shared.refLabel('REIMB', 'Reimbursement'));
    await user.click(screen.getByRole('button', { name: shared.saveAndSubmit }));
    await screen.findByText('Belum punya Akun Pendapatan');
  }

  it('membaca keterangan dari simpanan form sendiri bila pengajuannya ditolak', async () => {
    const held = serve();
    refuseSubmit(held);
    const { user, queryClient } = await openEdit();
    await submitRefused(user);

    // Reimbursement is deactivated, and someone else puts Jasa back on the line.
    held.document = salesInvoice.draft({ version: 5 });
    held.offered = without(reimb.id);
    await reconnectAndSettle(queryClient);

    expect(unit()).toHaveTextContent('Paket');
  });

  it('membaca keterangan dari simpanan pertama dokumen baru bila pengajuannya ditolak', async () => {
    const held = serve();
    refuseSubmit(held);
    const user = userEvent.setup();
    const { queryClient } = renderApp('/sales/invoices/new');
    await screen.findByRole('button', { name: shared.save });
    await typeDate(user, screen.getByLabelText(text.invoiceDateLabel), '10/3/2026');
    await choose(user, text.customerLabel, shared.refLabel('SINAR', 'PT Sinar Jaya'));
    await user.type(field(text.quantityLabel, 1), '1');
    await user.type(field(text.unitPriceLabel, 1), '1000');
    await submitRefused(user);

    held.offered = without(reimb.id);
    await reconnectAndSettle(queryClient);

    expect(unit()).toHaveTextContent('Paket');
    expect(screen.getByRole('heading', { name: text.newTitle })).toBeInTheDocument();
  });

  // Only the count stood in the bar, and the Draf the first save made was made again (#771).
  it('menyebut Draf yang tersimpan di samping hitungan isian yang salah, dan membacakannya', async () => {
    refuseSubmit(serve());
    const user = userEvent.setup();
    renderApp('/sales/invoices/new');
    const bar = within(await screen.findByRole('group', { name: shared.barLabel }));
    await typeDate(user, screen.getByLabelText(text.invoiceDateLabel), '10/3/2026');
    await choose(user, text.customerLabel, shared.refLabel('SINAR', 'PT Sinar Jaya'));
    await user.type(field(text.quantityLabel, 1), '1');
    await user.type(field(text.unitPriceLabel, 1), '1000');

    await submitRefused(user);

    expect(bar.getByRole('alert')).toHaveTextContent(shared.errorCount(1));
    expect(
      bar.getByText(shared.submitRefused(reimbursed.draft_code)).closest('[role="status"]'),
    ).toBeInTheDocument();
  });
});

describe('Kisi baris dan bilah bawah Faktur Penjualan', () => {
  const bar = () => screen.getByRole('group', { name: shared.barLabel });

  it('menaruh setiap baris dokumen pada satu baris tabel di bawah kepala kolom', async () => {
    server.use(signedInAs(admin), serveOptions);
    await openNew();

    const table = screen.getByRole('table', { name: shared.linesTitle });
    const headers = within(table).getAllByRole('columnheader');
    expect(headers.map((header) => header.textContent)).toEqual([
      shared.lineNumberLabel,
      text.itemLabel,
      text.descriptionLabel,
      text.quantityLabel,
      text.unitLabel,
      text.unitPriceLabel,
      text.taxCodeLabel,
      text.costCenterLabel,
      text.amountLabel,
    ]);
    const [, row] = within(table).getAllByRole('row');
    if (row === undefined) {
      throw new Error('no line row');
    }
    for (const label of [text.itemLabel, text.taxCodeLabel, text.costCenterLabel]) {
      expect(
        within(row).getByRole('combobox', { name: shared.inLine(label, 1) }),
      ).toBeInTheDocument();
    }
    for (const label of [text.descriptionLabel, text.quantityLabel, text.unitPriceLabel]) {
      expect(
        within(row).getByRole('textbox', { name: shared.inLine(label, 1) }),
      ).toBeInTheDocument();
    }
    // The column of a quantity is too narrow for its name as the isian's own hint.
    expect(
      within(row).getByRole('textbox', { name: shared.inLine(text.quantityLabel, 1) }),
    ).toHaveAttribute('placeholder', '0');
  });

  it('tidak membacakan id mentah sesudah memilih Kode Pajak di baris', async () => {
    server.use(signedInAs(admin), serveOptions);
    const user = await openNew();
    const taxCode = shared.inLine(text.taxCodeLabel, 1);

    await choose(user, taxCode, shared.refLabel('PPN12', 'PPN 12%'));

    // AntD announces the choice in a live region of its own, which held the Kode Pajak's id.
    await waitFor(() => {
      const spoken = [...document.querySelectorAll('[aria-live="polite"]')]
        .map((region) => region.textContent)
        .join(' ');
      expect(spoken).toContain('PPN12');
      expect(spoken).not.toMatch(/0190f1d2/);
    });
  });

  it('menjadikan Deskripsi satu isian yang bisa turun baris', async () => {
    server.use(signedInAs(admin), serveOptions);
    const user = await openNew();

    await expectOneLineCell(
      user,
      (line) => field(text.descriptionLabel, line),
      () => field(text.quantityLabel, 1),
    );
  });

  it('menampilkan Deskripsi dari server yang berbaris-baris sebagai satu baris', async () => {
    const draft = salesInvoice.draft();
    server.use(
      signedInAs(admin),
      serveOptions,
      serveInvoice({
        ...draft,
        lines: draft.lines.map((line) => ({ ...line, description: 'Jasa\r\nDesember\n2026' })),
      }),
    );
    renderApp(`/sales/invoices/${invoiceId}/edit`);
    await screen.findByRole('button', { name: shared.save });

    expect(field(text.descriptionLabel, 1)).toHaveValue('Jasa Desember 2026');
  });

  it('menyimpan Deskripsi yang ditempel berbaris-baris sebagai satu baris, kursor tetap di tempatnya', async () => {
    const bodies: SalesInvoiceInput[] = [];
    server.use(
      signedInAs(admin),
      serveOptions,
      serveInvoice(salesInvoice.draft()),
      http.put('/api/v1/sales-invoices/{salesInvoiceId}', async ({ request, response }) => {
        bodies.push(await request.json());
        return response(200).json(salesInvoice.draft({ version: 2 }));
      }),
    );
    const user = userEvent.setup();
    renderApp(`/sales/invoices/${invoiceId}/edit`);
    await screen.findByRole('button', { name: shared.save });
    const description = field(text.descriptionLabel, 1);
    await user.clear(description);
    await user.type(description, 'ac{ArrowLeft}');

    await user.paste('b\n');
    await user.keyboard('x');
    expect(description).toHaveValue('ab xc');
    await user.click(screen.getByRole('button', { name: shared.save }));

    await waitFor(() => {
      expect(bodies.map(({ lines }) => lines[0]?.description)).toEqual(['ab xc']);
    });
  });

  it('menjaga fokus di kisi sesudah sebuah baris dihapus', async () => {
    server.use(signedInAs(admin), serveOptions);
    const user = await openNew();
    const remove = (line: number) => screen.getByRole('button', { name: shared.removeLine(line) });
    const add = screen.getByRole('button', { name: shared.addLine });
    await user.click(add);
    await user.click(add);
    await user.type(field(text.descriptionLabel, 2), 'kedua');

    await user.click(remove(1));
    // The line that took its place.
    expect(remove(1)).toHaveFocus();
    expect(field(text.descriptionLabel, 1)).toHaveValue('kedua');

    await user.click(remove(2));
    // The last line: the one before it.
    expect(remove(1)).toHaveFocus();

    await user.click(remove(1));
    expect(add).toHaveFocus();
  });

  it('menandai isian wajib sejak awal dan membawa aria-required', async () => {
    server.use(signedInAs(admin), serveOptions);
    await openNew();

    for (const label of [text.invoiceDateLabel, text.customerLabel]) {
      expect(screen.getByLabelText(label)).toHaveAttribute('aria-required', 'true');
    }
    for (const label of [text.customerReferenceLabel, text.notesLabel]) {
      expect(screen.getByLabelText(label)).not.toHaveAttribute('aria-required');
    }
    expect(
      screen.getByRole('combobox', { name: shared.inLine(text.itemLabel, 1) }),
    ).toHaveAttribute('aria-required', 'true');
    for (const label of [text.descriptionLabel, text.quantityLabel, text.unitPriceLabel]) {
      expect(field(label, 1)).toHaveAttribute('aria-required', 'true');
    }
    for (const label of [text.taxCodeLabel, text.costCenterLabel]) {
      expect(screen.getByRole('combobox', { name: shared.inLine(label, 1) })).not.toHaveAttribute(
        'aria-required',
      );
    }

    const marked = within(screen.getByRole('table', { name: shared.linesTitle }))
      .getAllByRole('columnheader')
      .filter((header) => header.querySelector('[data-required-mark]') !== null);
    expect(marked.map((header) => header.textContent)).toEqual([
      text.itemLabel,
      text.descriptionLabel,
      text.quantityLabel,
      text.unitPriceLabel,
    ]);
  });

  it('menaruh Total dan tombol simpan bersama di bilah bawah', async () => {
    server.use(signedInAs(admin), serveOptions, serveInvoice(salesInvoice.draft()));
    renderApp(`/sales/invoices/${invoiceId}/edit`);
    await screen.findByRole('button', { name: shared.save });

    expect(within(bar()).getByLabelText(text.totalLabel)).toHaveTextContent('13.320.000,00');
    for (const name of [shared.save, shared.saveAndSubmit]) {
      expect(within(bar()).getByRole('button', { name })).toBeInTheDocument();
    }
    expect(within(bar()).getByRole('link', { name: cycle.cancel })).toBeInTheDocument();
  });

  it('mengingatkan baris tanpa Kode Pajak tanpa menahan Ajukan', async () => {
    server.use(signedInAs(admin), serveOptions);
    const user = await openNew();
    await typeDate(user, screen.getByLabelText(text.invoiceDateLabel), '10/3/2026');
    await choose(user, text.customerLabel, shared.refLabel('SINAR', 'PT Sinar Jaya'));
    expect(screen.queryByText(/^Tanpa Kode Pajak/)).not.toBeInTheDocument();

    await choose(user, shared.inLine(text.itemLabel, 1), shared.refLabel(reimb.code, reimb.name));
    await user.type(field(text.quantityLabel, 1), '1');
    await user.type(field(text.unitPriceLabel, 1), '1000');

    const foot = screen.getByRole('group', { name: shared.barLabel });
    expect(within(foot).getByText(shared.untaxedLines([1]))).toBeInTheDocument();
    expect(within(foot).getByText(shared.readyToSubmit)).toBeInTheDocument();

    await choose(user, shared.inLine(text.taxCodeLabel, 1), shared.refLabel('PPN12', 'PPN 12%'));

    expect(within(foot).queryByText(/^Tanpa Kode Pajak/)).not.toBeInTheDocument();
  });

  /** Customer left out, and the Kuantitas and Harga satuan typed wrong: three isian to put right. */
  async function typeWrongLine(user: User) {
    await user.type(field(text.quantityLabel, 1), '0');
    await user.type(field(text.unitPriceLabel, 1), 'x');
  }
  /** Types over all the isian holds, which an emptied isian, no longer wrong, would not show. */
  async function typeOver(user: User, label: string, typed: string) {
    const isian = field(label, 1);
    const held = isian.getAttribute('value') ?? isian.textContent;
    await user.type(isian, typed, {
      initialSelectionStart: 0,
      initialSelectionEnd: held.length,
    });
  }

  it('menyebut jumlah kesalahan sesudah simpan yang gagal, berkurang saat diperbaiki', async () => {
    server.use(signedInAs(admin), serveOptions);
    const user = await openNew();
    await typeWrongLine(user);
    expect(within(bar()).queryByText(shared.errorCount(3))).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: shared.save }));

    expect(await within(bar()).findByRole('alert')).toHaveTextContent(shared.errorCount(3));
    await waitFor(() => {
      expect(screen.getByLabelText(text.customerLabel)).toHaveFocus();
    });

    await typeOver(user, text.quantityLabel, '1');
    await waitFor(() => {
      expect(within(bar()).getByRole('alert')).toHaveTextContent(shared.errorCount(2));
    });
  });

  it('mengganti jumlah kesalahan sesudah ketikan berhenti, kecuali saat simpan ditolak lagi', async () => {
    server.use(signedInAs(admin), serveOptions);
    const user = await openNew();
    await typeWrongLine(user);
    await user.click(screen.getByRole('button', { name: shared.save }));
    await within(bar()).findByText(shared.errorCount(3));
    const said = listenToRegions();

    // The keys come further apart than the field is put right, and for longer than the pause.
    const typist = userEvent.setup({ delay: 300 });
    await typeOver(typist, text.quantityLabel, '12345');

    expect(said()).not.toContain(shared.errorCount(2));
    expect(within(bar()).getByRole('alert')).toHaveTextContent(shared.errorCount(3));
    await waitFor(() => {
      expect(within(bar()).getByRole('alert')).toHaveTextContent(shared.errorCount(2));
    });
    expect(said().filter((sentence) => sentence === shared.errorCount(2))).toHaveLength(1);

    // A save refused again says its count without waiting.
    await typeOver(user, text.unitPriceLabel, '1');
    await user.click(screen.getByRole('button', { name: shared.save }));
    await waitFor(
      () => {
        expect(within(bar()).getByRole('alert')).toHaveTextContent(shared.errorCount(1));
      },
      { timeout: 500 },
    );
  });

  it('menghapus jumlah kesalahan seketika saat tidak ada lagi yang salah', async () => {
    server.use(signedInAs(admin), serveOptions, serveInvoice(salesInvoice.draft()));
    const user = userEvent.setup();
    renderApp(`/sales/invoices/${invoiceId}/edit`);
    await screen.findByRole('button', { name: shared.save });
    await typeOver(user, text.quantityLabel, '0');
    await user.click(screen.getByRole('button', { name: shared.save }));
    await within(bar()).findByText(shared.errorCount(1));

    await typeOver(user, text.quantityLabel, '2');

    expect(within(bar()).getByRole('alert')).toBeEmptyDOMElement();
  });

  it('tidak menghitung isian yang baru ditinggalkan sebelum ada simpan yang gagal', async () => {
    server.use(signedInAs(admin), serveOptions);
    const user = await openNew();

    await user.type(field(text.quantityLabel, 1), '0');
    await user.tab();

    await screen.findByText(text.quantityPositive);
    expect(within(bar()).queryByRole('alert')).toBeEmptyDOMElement();
  });

  it('menghitung hanya galat server yang menunjuk isian', async () => {
    server.use(
      signedInAs(admin),
      serveOptions,
      serveInvoice(salesInvoice.draft()),
      http.put('/api/v1/sales-invoices/{salesInvoiceId}', ({ response }) =>
        response(422).json(
          rejected([
            { field: 'customer_id', code: 'VALIDATION_FAILED', message: 'tidak terdaftar' },
            { field: 'lines.0.item_id', code: 'VALIDATION_FAILED', message: 'tanpa akun' },
            { field: 'currency_code', code: 'VALIDATION_FAILED', message: 'mata uang salah' },
          ]),
        ),
      ),
    );
    const user = userEvent.setup();
    renderApp(`/sales/invoices/${invoiceId}/edit`);
    await screen.findByRole('button', { name: shared.save });

    await user.click(screen.getByRole('button', { name: shared.save }));

    await waitFor(() => {
      expect(within(bar()).getByRole('alert')).toHaveTextContent(shared.errorCount(2));
    });
    expect(screen.getByLabelText(text.customerLabel)).toHaveFocus();
    // The one without an isian is said above the form, and nothing is there to put right.
    expect(screen.getByText('Mata uang salah')).toBeInTheDocument();
  });

  it('menggambar ulang hanya baris yang diketik', async () => {
    server.use(signedInAs(admin), serveOptions);
    const user = await openNew();
    await user.click(screen.getByRole('button', { name: shared.addLine }));
    // A line without its Barang/Jasa is not counted into the Total.
    await choose(user, shared.inLine(text.itemLabel, 1), shared.refLabel('REIMB', 'Reimbursement'));
    const before = drawn.get(2);
    expect(before).toBeGreaterThan(0);

    // The first change also turns the form changed, which redraws what reads that.
    await user.type(field(text.descriptionLabel, 1), 'Jasa');
    await user.type(field(text.quantityLabel, 1), '12');
    await user.type(field(text.unitPriceLabel, 1), '5000');

    expect(total(text.totalLabel)).toBe('60.000,00');
    expect(drawn.get(2)).toBe(before);
  });
});

describe('Papan ketik di form Faktur Penjualan', () => {
  const focused = (): Element => document.activeElement ?? document.body;
  const list = (label: string, line?: number) =>
    screen.getByRole('combobox', {
      name: line === undefined ? label : shared.inLine(label, line),
    });
  // rc-select reads the key code, which user-event leaves out. False means the key was taken.
  const press = (element: Element, key: 'Enter' | 'Tab' | 'ArrowDown', shiftKey = false) =>
    fireEvent.keyDown(element, {
      key,
      shiftKey,
      keyCode: { Enter: 13, Tab: 9, ArrowDown: 40 }[key],
    });

  it('menampilkan pintasannya di layar form dan di daftar pintasan', async () => {
    server.use(signedInAs(admin), serveOptions);
    const user = await openNew();
    const keys = messages.shortcuts.form;

    for (const hint of [keys.next, keys.moveHint, keys.removeHint]) {
      expect(screen.getByText(hint)).toBeInTheDocument();
    }
    const bar = screen.getByRole('group', { name: shared.barLabel });
    expect(within(bar).getByText(keys.saveHint)).toBeInTheDocument();
    expect(within(bar).getByText(keys.submitHint)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: messages.help.title }));
    const form = await screen.findByRole('region', { name: keys.title });
    for (const does of [
      keys.enter,
      keys.newLineInText,
      keys.move,
      keys.remove,
      keys.undo,
      keys.save,
      keys.submit,
    ]) {
      expect(within(form).getByText(does)).toBeInTheDocument();
    }
  });

  it('tidak menjanjikan Ctrl+Enter kepada yang tidak boleh mengajukan', async () => {
    const permissions = admin.permissions.filter((p) => p !== 'sales_invoice.submit');
    server.use(signedInAs({ ...admin, permissions }), serveOptions);
    await openNew();

    expect(screen.getByText(messages.shortcuts.form.saveHint)).toBeInTheDocument();
    expect(screen.queryByText(messages.shortcuts.form.submitHint)).toBeNull();
  });

  it('pindah dari isian kepala ke baris pertama dengan Enter, tanpa membuka daftar', async () => {
    server.use(signedInAs(admin), serveOptions);
    await openNew();
    list(text.customerLabel).focus();

    for (const next of [
      screen.getByLabelText(text.invoiceDateLabel),
      screen.getByLabelText(text.customerReferenceLabel),
      screen.getByRole('textbox', { name: text.servicePeriodFromLabel }),
      screen.getByRole('textbox', { name: text.servicePeriodToLabel }),
      screen.getByLabelText(text.notesLabel),
      screen.getByLabelText(text.subjectLabel),
      list(text.itemLabel, 1),
      field(text.descriptionLabel, 1),
    ]) {
      press(focused(), 'Enter');
      expect(next).toHaveFocus();
    }
    expect(list(text.customerLabel)).toHaveAttribute('aria-expanded', 'false');
  });

  it('memilih yang diketik lalu pindah dengan satu tekan Tab', async () => {
    server.use(signedInAs(admin), serveOptions);
    const user = await openNew();
    const item = list(text.itemLabel, 1);
    item.focus();
    await user.keyboard(reimb.name);

    press(item, 'Tab');

    expect(field(text.descriptionLabel, 1)).toHaveFocus();
    await waitFor(() => {
      expect(field(text.descriptionLabel, 1)).toHaveValue(reimb.name);
    });
  });

  it('tidak memilih apa pun saat daftar yang terbuka hanya dilewati dengan Tab', async () => {
    server.use(signedInAs(admin), serveOptions);
    await openNew();
    const item = list(text.itemLabel, 1);
    item.focus();
    press(item, 'ArrowDown');
    expect(item).toHaveAttribute('aria-expanded', 'true');

    press(item, 'Tab');

    expect(field(text.descriptionLabel, 1)).toHaveFocus();
    expect(field(text.descriptionLabel, 1)).toHaveValue('');
  });

  it('pindah baris di kolom yang sama dengan Alt+↑ dan Alt+↓', async () => {
    server.use(signedInAs(admin), serveOptions);
    const user = await openNew();
    await user.click(screen.getByRole('button', { name: shared.addLine }));
    field(text.quantityLabel, 2).focus();

    await user.keyboard('{Alt>}{ArrowUp}{/Alt}');
    expect(field(text.quantityLabel, 1)).toHaveFocus();
    await user.keyboard('{Alt>}{ArrowUp}{ArrowDown}{/Alt}');
    expect(field(text.quantityLabel, 2)).toHaveFocus();

    const item = list(text.itemLabel, 2);
    item.focus();
    fireEvent.keyDown(item, { key: 'ArrowUp', altKey: true, keyCode: 38 });
    expect(list(text.itemLabel, 1)).toHaveFocus();
    expect(list(text.itemLabel, 1)).toHaveAttribute('aria-expanded', 'false');
  });

  async function threeLines(user: User) {
    for (const [index, value] of ['satu', 'dua', 'tiga'].entries()) {
      if (index > 0) {
        await user.click(screen.getByRole('button', { name: shared.addLine }));
      }
      await user.type(field(text.descriptionLabel, index + 1), value);
    }
  }
  const descriptions = () =>
    screen
      .getAllByRole('textbox', { name: new RegExp(`^${text.descriptionLabel} baris`) })
      .map((input) => (input instanceof HTMLTextAreaElement ? input.value : null));

  it('menaruh fokus di isian pertama baris yang baru ditambahkan', async () => {
    server.use(signedInAs(admin), serveOptions);
    const user = await openNew();

    await user.click(screen.getByRole('button', { name: shared.addLine }));

    expect(list(text.itemLabel, 2)).toHaveFocus();
  });

  it('menghapus baris dengan Alt+Delete dan tetap di kolom yang sama', async () => {
    server.use(signedInAs(admin), serveOptions);
    const user = await openNew();
    await threeLines(user);
    field(text.descriptionLabel, 2).focus();

    await user.keyboard('{Alt>}{Delete}{/Alt}');
    expect(descriptions()).toEqual(['satu', 'tiga']);
    expect(field(text.descriptionLabel, 2)).toHaveFocus();

    // The last line: the one before it.
    await user.keyboard('{Alt>}{Delete}{/Alt}');
    expect(field(text.descriptionLabel, 1)).toHaveFocus();

    await user.keyboard('{Alt>}{Delete}{/Alt}');
    expect(screen.getByRole('button', { name: shared.addLine })).toHaveFocus();
  });

  it('mengurungkan baris yang dihapus, di tempatnya beserta isinya', async () => {
    server.use(signedInAs(admin), serveOptions);
    const user = await openNew();
    await threeLines(user);
    await user.click(screen.getByRole('button', { name: shared.removeLine(2) }));
    expect(screen.getByText(shared.lineRemoved(2))).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: shared.undo }));

    expect(descriptions()).toEqual(['satu', 'dua', 'tiga']);
    expect(list(text.itemLabel, 2)).toHaveFocus();
    expect(screen.queryByText(shared.lineRemoved(2))).toBeNull();
  });

  it('mengurungkan dengan Ctrl+Z selama belum ada ketikan lain', async () => {
    server.use(signedInAs(admin), serveOptions);
    const user = await openNew();
    await threeLines(user);
    field(text.descriptionLabel, 1).focus();
    await user.keyboard('{Alt>}{Delete}{Delete}{/Alt}');
    expect(descriptions()).toEqual(['tiga']);

    await user.keyboard('{Control>}zz{/Control}');
    expect(descriptions()).toEqual(['satu', 'dua', 'tiga']);

    await user.keyboard('{Alt>}{Delete}{/Alt}');
    await user.type(field(text.descriptionLabel, 1), 'x');
    await user.keyboard('{Control>}z{/Control}');
    expect(descriptions()).toHaveLength(2);
  });

  it('melewati tombol pengosong pilihan yang terisi, ke depan dan ke belakang', async () => {
    server.use(signedInAs(admin), serveOptions);
    const user = await openNew();
    // Choosing the Item fills Kode Pajak, which then has a button that empties it.
    await choose(user, shared.inLine(text.itemLabel, 1), shared.refLabel(jasa.code, jasa.name));
    list(text.taxCodeLabel, 1).focus();

    await user.tab();
    expect(list(text.costCenterLabel, 1)).toHaveFocus();

    await user.tab({ shift: true });
    expect(list(text.taxCodeLabel, 1)).toHaveFocus();
  });

  it('tidak mengurungkan dengan Ctrl+Z sesudah ketikan yang belum diterima isiannya', async () => {
    server.use(signedInAs(admin), serveOptions);
    const user = await openNew();
    await threeLines(user);
    field(text.descriptionLabel, 1).focus();
    await user.keyboard('{Alt>}{Delete}{/Alt}');

    await user.type(screen.getByLabelText(text.invoiceDateLabel), '1/1{Control>}z{/Control}');

    expect(descriptions()).toEqual(['dua', 'tiga']);
  });

  it('melewati tombol Hapus saat Tab dari isian terakhir sebuah baris', async () => {
    server.use(signedInAs(admin), serveOptions);
    const user = await openNew();
    await user.click(screen.getByRole('button', { name: shared.addLine }));
    list(text.costCenterLabel, 1).focus();

    await user.tab();

    expect(list(text.itemLabel, 2)).toHaveFocus();
  });
});

describe('Jatuh tempo dan Termin pembayaran', () => {
  const dueDate = () => screen.getByLabelText(text.dueDateLabel);
  const invoiceDate = () => screen.getByLabelText(text.invoiceDateLabel);

  /**
   * The Draf as the server holds it, keeping what its saves send. The choices come first: the
   * address of the Draf matches theirs too.
   */
  function serveDraft(current: SalesInvoice, options = serveOptions) {
    const bodies: SalesInvoiceInput[] = [];
    server.use(
      signedInAs(admin),
      options,
      serveInvoice(current),
      http.put('/api/v1/sales-invoices/{salesInvoiceId}', async ({ request, response }) => {
        bodies.push(await request.json());
        return response(200).json(current);
      }),
    );
    return bodies;
  }

  async function openDraft() {
    const user = userEvent.setup();
    renderApp(`/sales/invoices/${invoiceId}/edit`);
    await screen.findByRole('button', { name: shared.save });
    return user;
  }

  it('membaca jatuh tempo dari Termin, mengikuti Pelanggan dan tanggal faktur, tanpa bisa diketik', async () => {
    server.use(signedInAs(admin), serveOptions);
    const user = await openNew();

    await typeDate(user, invoiceDate(), '10/3/2026');
    expect(dueDate()).toHaveTextContent(/^–$/);
    await choose(user, text.customerLabel, shared.refLabel('SINAR', 'PT Sinar Jaya'));

    expect(dueDate()).toHaveTextContent(/^9 Apr 2026$/);
    expect(dueDate()).toHaveAccessibleDescription(text.dueFollowsTerm('Net 30'));
    expect(screen.queryByRole('textbox', { name: text.dueDateLabel })).not.toBeInTheDocument();
    await choose(user, text.customerLabel, shared.refLabel('BUDI', 'CV Budi'));
    expect(dueDate()).toHaveTextContent(/^24 Mar 2026$/);
    expect(dueDate()).toHaveAccessibleDescription(text.dueFollowsTerm('Net 14'));
    await typeDate(user, invoiceDate(), '20/3/2026');
    expect(dueDate()).toHaveTextContent(/^3 Apr 2026$/);
    await typeDate(user, invoiceDate(), '');
    expect(dueDate()).toHaveTextContent(/^–$/);
  });

  it('menampilkan dan menyimpan jatuh tempo Draf menurut Termin sekarang, tanpa menganggapnya berubah saat dibuka', async () => {
    const bodies = serveDraft(salesInvoice.draft({ due_date: '2026-05-01' }));
    const user = await openDraft();

    expect(dueDate()).toHaveTextContent(/^9 Apr 2026$/);
    expect(dueDate()).toHaveAccessibleDescription(text.dueFollowsTerm('Net 30'));
    expect(unloadPrevented()).toBe(false);

    await user.click(screen.getByRole('button', { name: shared.save }));

    await waitFor(() => {
      expect(bodies.map((body) => body.due_date)).toEqual(['2026-04-09']);
    });
  });

  const withoutSinar = http.get('/api/v1/sales-invoices/form-options', ({ response }) =>
    response(200).json({
      ...formOptions,
      customers: formOptions.customers.filter((customer) => customer.id !== sinar.id),
    }),
  );

  it('membaca jatuh tempo tersimpan Draf yang Pelanggannya sudah nonaktif, paling awal tanggal fakturnya', async () => {
    const bodies = serveDraft(salesInvoice.draft({ due_date: '2026-05-01' }), withoutSinar);
    const user = await openDraft();

    expect(dueDate()).toHaveTextContent(/^1 Mei 2026$/);
    expect(dueDate()).not.toHaveAccessibleDescription();
    await typeDate(user, invoiceDate(), '1/6/2026');
    expect(dueDate()).toHaveTextContent(/^1 Jun 2026$/);

    await user.click(screen.getByRole('button', { name: shared.save }));

    await waitFor(() => {
      expect(bodies.map((body) => body.due_date)).toEqual(['2026-06-01']);
    });
  });

  it('mengikuti Termin Pelanggan yang dipilih menggantikan Pelanggan Draf yang nonaktif', async () => {
    serveDraft(salesInvoice.draft({ due_date: '2026-05-01' }), withoutSinar);
    const user = await openDraft();

    await choose(user, text.customerLabel, shared.refLabel('BUDI', 'CV Budi'));

    expect(dueDate()).toHaveTextContent(/^24 Mar 2026$/);
  });

  it('menyebut di atas form galat server atas jatuh tempo, yang tidak punya isian', async () => {
    const message = 'tidak boleh lebih awal dari tanggal faktur';
    const said = 'Tidak boleh lebih awal dari tanggal faktur';
    server.use(
      signedInAs(admin),
      serveOptions,
      serveInvoice(salesInvoice.draft()),
      http.put('/api/v1/sales-invoices/{salesInvoiceId}', ({ response }) =>
        response(422).json(rejected([{ field: 'due_date', code: 'VALIDATION_FAILED', message }])),
      ),
    );
    const user = userEvent.setup();
    renderApp(`/sales/invoices/${invoiceId}/edit`);
    await screen.findByRole('button', { name: shared.save });

    await user.click(screen.getByRole('button', { name: shared.save }));

    expect((await screen.findByText(said)).closest('[role="alert"]')).not.toBeNull();
  });

  it('menampilkan Termin pembayaran dan alamat Pelanggan yang dipilih di samping form', async () => {
    server.use(
      signedInAs(admin),
      http.get('/api/v1/sales-invoices/form-options', ({ response }) =>
        response(200).json({
          ...formOptions,
          customers: formOptions.customers.map((customer) =>
            customer.id === budi.id
              ? {
                  ...customer,
                  payment_term: {
                    ...net14,
                    name: '2/7 n/14',
                    discount_percent: '2.5',
                    discount_days: 7,
                  },
                }
              : customer,
          ),
        }),
      ),
    );
    const user = await openNew();
    const panel = within(screen.getByRole('region', { name: text.termTitle }));
    expect(panel.getByText(text.termNoCustomer)).toBeVisible();

    await choose(user, text.customerLabel, shared.refLabel('SINAR', 'PT Sinar Jaya'));
    expect(panel.getByText('Net 30')).toBeVisible();
    expect(panel.getByText(text.termDue(30))).toBeVisible();
    expect(panel.getByText('Jl. Sinar 1, Jakarta')).toBeVisible();

    await choose(user, text.customerLabel, shared.refLabel('BUDI', 'CV Budi'));
    expect(panel.getByText('2/7 n/14')).toBeVisible();
    expect(panel.getByText(text.termDiscount('2,5', 7))).toBeVisible();
    expect(panel.getByText('Jl. Budi 2, Bandung')).toBeVisible();
  });
});

describe('Hasil simpan di halaman Faktur Penjualan', () => {
  const draft = salesInvoice.draft();
  const saved = cycle.draftSaved;

  /** The messages of actions on screen; the totals, `output` elements, share their role. */
  const announcements = () =>
    screen.queryAllByRole('status').filter((element) => element.tagName !== 'OUTPUT');

  /** The server saves the Draf as it is, and submits it. */
  function serve() {
    let current: SalesInvoice = draft;
    server.use(
      signedInAs(admin),
      serveOptions,
      http.get('/api/v1/sales-invoices/{salesInvoiceId}', ({ response }) =>
        response(200).json(current),
      ),
      http.put('/api/v1/sales-invoices/{salesInvoiceId}', ({ response }) =>
        response(200).json(current),
      ),
      http.post('/api/v1/sales-invoices/{salesInvoiceId}/submit', ({ response }) => {
        current = salesInvoice.submitted();
        return response(200).json(current);
      }),
    );
  }

  async function saveWith(button: string) {
    serve();
    const user = userEvent.setup();
    const app = renderApp(`/sales/invoices/${invoiceId}/edit`);
    await user.click(await screen.findByRole('button', { name: button }));
    await screen.findByRole('heading', { name: cycle.detailTitle('DRAFT-0001') });
    return { user, ...app };
  }

  async function expectAnnounced(message: string) {
    await waitFor(() => {
      expect(announcements().map((element) => element.textContent)).toEqual([message]);
      expect(announcements()[0]).toHaveFocus();
    });
  }

  it.each([
    ['Simpan', shared.save, saved],
    ['Simpan & ajukan', shared.saveAndSubmit, cycle.submitted],
  ])('memfokuskan pesan berhasil sesudah %s, sekali saja', async (_, button, message) => {
    const { unmount } = await saveWith(button);

    await expectAnnounced(message);

    // Back to the form and forward to the page again: said once only.
    window.history.back();
    await screen.findByRole('heading', { name: text.editTitle('DRAFT-0001') });
    window.history.forward();
    await screen.findByRole('heading', { name: cycle.detailTitle('DRAFT-0001') });
    expect(screen.queryByText(message)).not.toBeInTheDocument();

    unmount();
    reloadApp();
    const heading = await screen.findByRole('heading', { name: cycle.detailTitle('DRAFT-0001') });
    await waitFor(() => {
      expect(heading).toHaveFocus();
    });
    expect(announcements()).toEqual([]);
    expect(screen.queryByText(message)).not.toBeInTheDocument();
  });

  it('menghapus pesan simpan saat aksi berikutnya dijalankan, juga yang gagal', async () => {
    const { user } = await saveWith(shared.save);
    await expectAnnounced(saved);
    server.use(
      http.post('/api/v1/sales-invoices/{salesInvoiceId}/submit', ({ response }) =>
        response(422).json(rejected([])),
      ),
    );

    await user.click(screen.getByRole('button', { name: cycle.submit }));

    expect(await screen.findByText(cycle.submitRejected)).toBeInTheDocument();
    expect(screen.queryByText(saved)).not.toBeInTheDocument();
  });
});

const deposit: OpenCustomerDeposit = {
  id: '0190f1d2-0000-7000-8000-00000000c401',
  number: 'UMP/2026/03/0001',
  description: 'Uang muka jasa outsourcing',
  invoice_date: '2026-03-01',
  amount: '30000000',
  ppn_amount: '3300000',
  pph23_amount: '600000',
  remaining: '30000000',
  remaining_ppn: '3300000',
  remaining_pph23: '600000',
  paid_on: '2026-03-05',
  ppn_collected_by_customer: false,
};
const unpaid: OpenCustomerDeposit = {
  id: '0190f1d2-0000-7000-8000-00000000c402',
  number: 'UMP/2026/03/0002',
  description: 'Uang muka jasa tambahan',
  invoice_date: '2026-03-02',
  amount: '5000000',
  ppn_amount: '0',
  pph23_amount: '0',
  remaining: '5000000',
  remaining_ppn: '0',
  remaining_pph23: '0',
  ppn_collected_by_customer: false,
};

const deductBox = (number: string) =>
  screen.getByRole('checkbox', { name: text.deductDeposit(number) });
const deductedAmount = () =>
  screen.getByRole('textbox', { name: text.depositAmountOf(deposit.number) });

/** A service of 100.000.000 to the Pelanggan who withholds, dated `date`. */
async function billService(user: User, date: string) {
  await typeDate(user, screen.getByLabelText(text.invoiceDateLabel), date);
  await choose(user, text.customerLabel, shared.refLabel('SINAR', 'PT Sinar Jaya'));
  await choose(user, shared.inLine(text.itemLabel, 1), shared.refLabel('JASA', 'Jasa Outsourcing'));
  await user.type(field(text.quantityLabel, 1), '1');
  await user.type(field(text.unitPriceLabel, 1), '100000000');
}

describe('Potong uang muka di Form Faktur Penjualan', () => {
  it('menawarkan semua uang muka Pelanggan, juga lebih dari 12', async () => {
    const many = Array.from({ length: 13 }, (_, index) => ({
      ...unpaid,
      id: `0190f1d2-0000-7000-8000-00000000c5${String(index).padStart(2, '0')}`,
      number: `UMP/2026/04/${String(index + 100)}`,
    }));
    server.use(signedInAs(admin), serveOptions, serveDeposits(many));
    const user = await openNew();
    await billService(user, '10/3/2026');

    await screen.findByRole('group', { name: text.depositsTitle });
    expect(screen.getByRole('row', { name: /UMP\/2026\/04\/112/ })).toBeInTheDocument();
  });

  it('memilih uang muka Pelanggan, mengubah nilainya, meringkasnya, dan mengirimnya', async () => {
    const bodies: SalesInvoiceInput[] = [];
    server.use(
      signedInAs(admin),
      serveOptions,
      serveDeposits([deposit, unpaid]),
      http.post('/api/v1/sales-invoices', async ({ request, response }) => {
        bodies.push(await request.json());
        return response(201).json(salesInvoice.draft());
      }),
      serveInvoice(salesInvoice.draft()),
    );
    const user = await openNew();
    await billService(user, '10/3/2026');

    // The Pelanggan's deposits show with what is left, and a warning while none is deducted.
    await screen.findByRole('group', { name: text.depositsTitle });
    expect(screen.getByText(text.depositsUndeducted)).toBeInTheDocument();
    expect(deductBox(unpaid.number)).toBeDisabled();
    expect(screen.getByText(text.depositUnpaid)).toBeInTheDocument();
    expect(screen.queryByLabelText(text.netTotalLabel)).not.toBeInTheDocument();

    await user.click(deductBox(deposit.number));
    expect(deductedAmount()).toHaveValue('30.000.000,00');
    expect(screen.queryByText(text.depositsUndeducted)).not.toBeInTheDocument();
    // 111.000.000 − 30.000.000 − 3.300.000
    expect(total(text.netTotalLabel)).toBe('77.700.000,00');
    expect(total(text.estimatedPph23Label)).toBe('1.400.000,00');

    await user.clear(deductedAmount());
    await user.type(deductedAmount(), '10000000');
    await user.tab();
    expect(total(text.totalDepositLabel)).toBe('10.000.000,00');
    expect(total(text.totalDepositPpnLabel)).toBe('1.100.000,00');
    expect(total(text.netTotalLabel)).toBe('99.900.000,00');
    expect(total(text.estimatedPph23Label)).toBe('1.800.000,00');
    expect(total(text.totalLabel)).toBe('111.000.000,00');

    await user.click(screen.getByRole('button', { name: shared.save }));
    await waitFor(() => {
      expect(bodies).toHaveLength(1);
    });
    expect(bodies[0]?.deposits).toEqual([{ customer_deposit_id: deposit.id, amount: '10000000' }]);
  });

  it('melepas uang muka yang dipilih saat Pelanggan diganti', async () => {
    server.use(signedInAs(admin), serveOptions, serveDeposits([deposit]));
    const user = await openNew();
    await billService(user, '10/3/2026');
    await screen.findByRole('group', { name: text.depositsTitle });
    await user.click(deductBox(deposit.number));
    expect(deductedAmount()).toHaveValue('30.000.000,00');

    await choose(user, text.customerLabel, shared.refLabel('BUDI', 'CV Budi'));
    await choose(user, text.customerLabel, shared.refLabel('SINAR', 'PT Sinar Jaya'));

    await screen.findByRole('group', { name: text.depositsTitle });
    expect(deductBox(deposit.number)).not.toBeChecked();
    expect(screen.queryByLabelText(text.netTotalLabel)).not.toBeInTheDocument();
  });

  it('tidak menawarkan yang belum lunas pada tanggal faktur', async () => {
    server.use(signedInAs(admin), serveOptions, serveDeposits([deposit]));
    const user = await openNew();
    await billService(user, '3/3/2026');
    await screen.findByRole('group', { name: text.depositsTitle });
    // Dated 3 March, before the deposit was paid.
    expect(deductBox(deposit.number)).toBeDisabled();
    expect(screen.getByText(text.depositPaidAfter('5 Mar 2026'))).toBeInTheDocument();
    expect(screen.queryByText(text.depositsUndeducted)).not.toBeInTheDocument();
  });
});

describe('Form Faktur Penjualan: pesan atas isian yang diisi form', () => {
  it('menghilangkan pesan penolakan atas Kode Pajak begitu Barang/Jasa lain mengisinya', async () => {
    const message = 'Kode Pajak tidak aktif';
    server.use(
      signedInAs(admin),
      serveOptions,
      http.post('/api/v1/sales-invoices', ({ response }) =>
        response(422).json(
          rejected([{ field: 'lines.0.tax_code_id', code: 'VALIDATION_FAILED', message }]),
        ),
      ),
    );
    const user = await openNew();
    await choose(user, text.customerLabel, shared.refLabel(sinar.code, sinar.name));
    const item = shared.inLine(text.itemLabel, 1);
    await choose(user, item, shared.refLabel(jasa.code, jasa.name));
    await user.type(field(text.quantityLabel, 1), '1');
    await user.type(field(text.unitPriceLabel, 1), '1000');
    await user.click(screen.getByRole('button', { name: shared.save }));
    expect(await screen.findByText(message)).toBeInTheDocument();

    await choose(user, item, shared.refLabel(reimb.code, reimb.name));

    await waitFor(() => {
      expect(screen.queryByText(message)).not.toBeInTheDocument();
    });
  });

  it('menahan pesan penolakan atas Kode Pajak bila Barang/Jasa lain mengisinya dengan yang sama', async () => {
    const message = 'Kode Pajak tidak aktif';
    server.use(
      signedInAs(admin),
      http.get('/api/v1/sales-invoices/form-options', ({ response }) =>
        response(200).json({
          ...formOptions,
          items: formOptions.items.map((item) => ({ ...item, default_tax_code_id: ppn12.id })),
        }),
      ),
      http.post('/api/v1/sales-invoices', ({ response }) =>
        response(422).json(
          rejected([{ field: 'lines.0.tax_code_id', code: 'VALIDATION_FAILED', message }]),
        ),
      ),
    );
    const user = await openNew();
    await choose(user, text.customerLabel, shared.refLabel(sinar.code, sinar.name));
    const item = shared.inLine(text.itemLabel, 1);
    await choose(user, item, shared.refLabel(jasa.code, jasa.name));
    await user.type(field(text.quantityLabel, 1), '1');
    await user.type(field(text.unitPriceLabel, 1), '1000');
    await user.click(screen.getByRole('button', { name: shared.save }));
    expect(await screen.findByText(message)).toBeInTheDocument();

    await choose(user, item, shared.refLabel(reimb.code, reimb.name));

    expect(field(text.descriptionLabel, 1)).toHaveValue(reimb.name);
    // A check of the field would answer later, not while the Barang/Jasa is chosen.
    await pastTypingPause();
    expect(screen.getByText(message)).toBeInTheDocument();
  });
});

describe('Harga terakhir di form Faktur Penjualan', () => {
  // A year gone by, so the date is written whole.
  const billedToSinar: LastPrice = {
    item_id: jasa.id,
    unit: 'Orang',
    unit_price: '6200000',
    invoice_id: '0190f1d2-0000-7000-8000-000000a10001',
    invoice_number: 'INV-2025-12-0042',
    invoice_date: '2025-12-01',
  };
  const use = messages.lastPrice.use('6.200.000,00');

  const from = messages.lastPrice.from('INV-2025-12-0042', '1 Des 2025');
  const offer = (line = 1) => screen.getByRole('group', { name: messages.lastPrice.offer(line) });
  const noOffer = (line = 1) =>
    screen.queryByRole('group', { name: messages.lastPrice.offer(line) });
  const findOffer = () => screen.findByRole('group', { name: messages.lastPrice.offer(1) });

  const itemSelect = () => screen.getByRole('combobox', { name: shared.inLine(text.itemLabel, 1) });

  /** The open choices of the line's Barang/Jasa, each as its cells read. */
  const shownItems = () =>
    [...document.querySelectorAll('.ant-select-item-option')]
      .filter((option) => option.closest('.ant-select-dropdown-hidden') === null)
      .map((option) =>
        [...option.querySelectorAll('.ant-select-item-option-content > div > span')].map(
          (cell) => cell.textContent,
        ),
      )
      .filter((cells) => cells.length > 0);

  async function openItems(user: User) {
    await user.click(itemSelect());
    await waitFor(() => {
      expect(shownItems()).not.toEqual([]);
    });
  }

  async function openForSinar() {
    const user = await openNew();
    await choose(user, text.customerLabel, shared.refLabel(sinar.code, sinar.name));
    return user;
  }

  const chooseJasa = (user: User) =>
    choose(user, shared.inLine(text.itemLabel, 1), shared.refLabel(jasa.code, jasa.name));

  it('menyebut satuan, harga terakhir, dan fakturnya pada setiap pilihan Barang/Jasa', async () => {
    const asked: string[] = [];
    server.use(
      signedInAs(admin),
      serveOptions,
      http.get('/api/v1/sales-invoices/last-prices', ({ request, response }) => {
        asked.push(new URL(request.url).searchParams.get('customer_id') ?? '');
        return response(200).json({ items: [billedToSinar] });
      }),
    );
    const user = await openForSinar();

    await openItems(user);

    await waitFor(() => {
      expect(shownItems()).toEqual([
        [
          shared.refLabel(jasa.code, jasa.name),
          'Orang',
          '6.200.000,00',
          'INV-2025-12-0042, 1 Des 2025',
        ],
        [shared.refLabel(reimb.code, reimb.name), 'Paket', '–', messages.lastPrice.never],
      ]);
    });
    expect(screen.getByText(messages.lastPrice.invoiceColumn)).toBeInTheDocument();
    expect(new Set(asked)).toEqual(new Set([sinar.id]));
  });

  it('tidak mengisi Harga satuan sampai "Pakai" ditekan, dari papan ketik pun', async () => {
    server.use(signedInAs(admin), serveOptions, serveLastPrices([billedToSinar]));
    const user = await openForSinar();
    itemSelect().focus();
    // rc-select reads the key code, which user-event leaves out.
    fireEvent.keyDown(itemSelect(), { key: 'ArrowDown', keyCode: 40 });
    fireEvent.keyDown(itemSelect(), { key: 'Enter', keyCode: 13 });

    expect(within(await findOffer()).getByText(from)).toBeInTheDocument();
    expect(field(text.unitPriceLabel, 1)).toHaveValue('');

    field(text.unitPriceLabel, 1).focus();
    await user.tab();
    expect(within(offer()).getByRole('button', { name: use })).toHaveFocus();
    await user.keyboard('{Enter}');

    expect(field(text.unitPriceLabel, 1)).toHaveValue('6.200.000,00');
    expect(field(text.unitPriceLabel, 1)).toHaveFocus();
    expect(noOffer()).not.toBeInTheDocument();
  });

  it('menarik tawarannya begitu Harga satuan diketik', async () => {
    server.use(signedInAs(admin), serveOptions, serveLastPrices([billedToSinar]));
    const user = await openForSinar();
    await chooseJasa(user);
    await findOffer();

    await user.type(field(text.unitPriceLabel, 1), '5000000');

    expect(noOffer()).not.toBeInTheDocument();
    expect(field(text.unitPriceLabel, 1)).toHaveValue('5000000');
  });

  it('tidak menawarkan harga satuan lain', async () => {
    server.use(
      signedInAs(admin),
      serveOptions,
      serveLastPrices([{ ...billedToSinar, unit: 'Bulan' }]),
    );
    const user = await openForSinar();
    await chooseJasa(user);

    await openItems(user);
    await waitFor(() => {
      expect(shownItems()[0]).toEqual([
        shared.refLabel(jasa.code, jasa.name),
        'Orang',
        '–',
        messages.lastPrice.never,
      ]);
    });
    expect(noOffer()).not.toBeInTheDocument();
  });

  it('mengganti tawarannya, bukan harga baris, saat Pelanggan diganti', async () => {
    server.use(
      signedInAs(admin),
      serveOptions,
      http.get('/api/v1/sales-invoices/last-prices', ({ request, response }) =>
        response(200).json({
          items:
            new URL(request.url).searchParams.get('customer_id') === sinar.id
              ? [billedToSinar]
              : [{ ...billedToSinar, unit_price: '7000000' }],
        }),
      ),
    );
    const user = await openForSinar();
    await chooseJasa(user);
    await user.click(within(await findOffer()).getByRole('button', { name: use }));
    await user.click(screen.getByRole('button', { name: shared.addLine }));
    await choose(user, shared.inLine(text.itemLabel, 2), shared.refLabel(jasa.code, jasa.name));

    await choose(user, text.customerLabel, shared.refLabel(budi.code, budi.name));

    expect(
      await screen.findByRole('button', { name: messages.lastPrice.use('7.000.000,00') }),
    ).toBeInTheDocument();
    expect(noOffer(1)).not.toBeInTheDocument();
    expect(field(text.unitPriceLabel, 1)).toHaveValue('6.200.000,00');
    expect(field(text.unitPriceLabel, 2)).toHaveValue('');
  });

  it('tidak menyebut harga sebelum Pelanggan dipilih', async () => {
    server.use(signedInAs(admin), serveOptions);
    const user = await openNew();

    await openItems(user);

    expect(shownItems()[0]).toEqual([shared.refLabel(jasa.code, jasa.name), 'Orang']);
    expect(screen.queryByText(messages.lastPrice.priceColumn)).not.toBeInTheDocument();
    await chooseJasa(user);
    expect(noOffer()).not.toBeInTheDocument();
  });

  it('tidak meminta atau menyebut harga kepada yang tidak boleh membaca Faktur Penjualan', async () => {
    const asked: string[] = [];
    server.use(
      signedInAs({ ...admin, permissions: ['sales_invoice.create'] }),
      serveOptions,
      http.get('/api/v1/sales-invoices/last-prices', ({ request, response }) => {
        asked.push(request.url);
        return response(200).json({ items: [billedToSinar] });
      }),
    );
    const user = await openForSinar();
    await chooseJasa(user);

    await openItems(user);
    expect(shownItems()[0]).toEqual([shared.refLabel(jasa.code, jasa.name), 'Orang']);
    expect(noOffer()).not.toBeInTheDocument();
    expect(
      screen.queryByRole('link', { name: messages.lastPrice.createItem }),
    ).not.toBeInTheDocument();
    expect(asked).toEqual([]);
  });

  it('menautkan pembuatan Barang/Jasa di tab lain dan memuat pilihannya lagi saat kembali', async () => {
    let asked = 0;
    server.use(
      signedInAs(admin),
      http.get('/api/v1/sales-invoices/form-options', ({ response }) => {
        asked += 1;
        return response(200).json(formOptions);
      }),
    );
    const user = await openNew();
    await openItems(user);
    const link = screen.getByRole('link', { name: messages.lastPrice.createItem });
    expect(link).toHaveAttribute('href', '/sales/items');
    expect(link).toHaveAttribute('target', '_blank');
    const before = asked;

    await user.click(link);
    fireEvent.focus(window);

    await waitFor(() => {
      expect(asked).toBeGreaterThan(before);
    });
  });

  it('menawarkan coba lagi saat harga terakhir gagal dimuat', async () => {
    let failing = true;
    server.use(
      signedInAs(admin),
      serveOptions,
      http.get('/api/v1/sales-invoices/last-prices', ({ response }) =>
        failing
          ? response.untyped(new Response(null, { status: 500 }))
          : response(200).json({ items: [billedToSinar] }),
      ),
    );
    const user = await openForSinar();
    await chooseJasa(user);
    expect(within(await findOffer()).getByText(messages.lastPrice.failed)).toBeInTheDocument();

    await openItems(user);
    expect(screen.getAllByText(messages.lastPrice.failed).length).toBeGreaterThan(1);
    await user.keyboard('{Escape}');

    failing = false;
    await user.click(within(offer()).getByRole('button', { name: messages.lastPrice.retry }));

    expect(await within(offer()).findByRole('button', { name: use })).toBeInTheDocument();
  });
});

/** A Draf saved with its Barang/Jasa chosen on no line yet: one line has only its Kuantitas. */
function incompleteDraft(): SalesInvoice {
  return salesInvoice.draft({
    provisional: true,
    lines: [
      {
        line_no: 1,
        description: '',
        quantity: '2',
        unit: '',
        incomplete: true,
        cancelled: '0',
      },
    ],
    subtotal: '0',
    total_dpp: '0',
    total_ppn: '0',
    total: '0',
    net_total: '0',
  });
}

describe('Draf Faktur Penjualan yang belum lengkap', () => {
  const bar = () => screen.getByRole('group', { name: shared.barLabel });
  const submitButton = () => within(bar()).getByRole('button', { name: shared.saveAndSubmit });

  async function startInvoice() {
    const user = await openNew();
    await typeDate(user, screen.getByLabelText(text.invoiceDateLabel), '10/3/2026');
    await choose(user, text.customerLabel, shared.refLabel('SINAR', 'PT Sinar Jaya'));
    return user;
  }

  it('menyimpan baris yang baru terisi sebagian, tanpa baris yang kosong sama sekali', async () => {
    const bodies: SalesInvoiceInput[] = [];
    server.use(
      signedInAs(admin),
      serveOptions,
      http.post('/api/v1/sales-invoices', async ({ request, response }) => {
        bodies.push(await request.json());
        return response(201).json(incompleteDraft());
      }),
      serveInvoice(incompleteDraft()),
    );
    const user = await startInvoice();
    await user.type(field(text.quantityLabel, 1), '2');
    await user.click(screen.getByRole('button', { name: shared.addLine }));
    await user.click(screen.getByRole('button', { name: shared.addLine }));
    await choose(user, shared.inLine(text.itemLabel, 3), shared.refLabel('REIMB', 'Reimbursement'));
    await user.type(field(text.quantityLabel, 3), '1');
    await user.type(field(text.unitPriceLabel, 3), '1000');

    // Only the complete line counts, under a name that says more is to come.
    expect(total(shared.provisionalTotalLabel)).toBe('1.000,00');
    expect(screen.queryByLabelText(text.totalLabel)).not.toBeInTheDocument();
    expect(screen.getByLabelText(shared.inLine(text.amountLabel, 1))).toHaveTextContent(/^–$/);
    expect(within(bar()).getByText(shared.incompleteLines([1]))).toBeInTheDocument();
    // What the form points out stands where "Draf tetap bisa disimpan" would (#773).
    expect(within(bar()).getByText(shared.untaxedLines([1, 3]))).toBeInTheDocument();
    expect(within(bar()).queryByText(shared.draftStillSaves)).not.toBeInTheDocument();
    expect(submitButton()).not.toHaveClass('ant-btn-primary');

    await user.click(screen.getByRole('button', { name: shared.save }));

    await screen.findByRole('heading', { name: cycle.detailTitle('DRAFT-0001') });
    expect(bodies).toEqual([
      {
        customer_id: sinar.id,
        invoice_date: '2026-03-10',
        due_date: '2026-04-09',
        ppn_collected_by_customer: false,
        lines: [
          { quantity: '2' },
          { item_id: reimb.id, description: 'Reimbursement', quantity: '1', unit_price: '1000' },
        ],
      },
    ]);
  });

  it('menandai isian yang disebut server di baris yang benar sesudah baris kosong dibuang', async () => {
    server.use(
      signedInAs(admin),
      serveOptions,
      http.post('/api/v1/sales-invoices', ({ response }) => response(201).json(incompleteDraft())),
      serveInvoice(incompleteDraft()),
      http.post('/api/v1/sales-invoices/{salesInvoiceId}/submit', ({ response }) =>
        response(422).json(
          rejected([
            {
              field: 'lines.0.unit_price',
              code: 'VALIDATION_FAILED',
              message: 'Harga satuan wajib diisi',
            },
          ]),
        ),
      ),
    );
    const user = await startInvoice();
    await user.click(screen.getByRole('button', { name: shared.addLine }));
    await user.type(field(text.quantityLabel, 2), '2');

    await user.click(submitButton());

    await waitFor(() => {
      expect(field(text.unitPriceLabel, 1)).toHaveAccessibleDescription('Harga satuan wajib diisi');
    });
    expect(field(text.quantityLabel, 1)).toHaveValue('2');
    expect(
      screen.queryByRole('textbox', { name: shared.inLine(text.quantityLabel, 2) }),
    ).not.toBeInTheDocument();
  });

  it('membuka lagi Draf yang belum lengkap dengan isian yang tetap kosong', async () => {
    server.use(signedInAs(admin), serveOptions, serveInvoice(incompleteDraft()));
    renderApp(`/sales/invoices/${invoiceId}/edit`);
    await screen.findByRole('button', { name: shared.save });

    expect(field(text.quantityLabel, 1)).toHaveValue('2');
    expect(field(text.unitPriceLabel, 1)).toHaveValue('');
    expect(field(text.descriptionLabel, 1)).toHaveValue('');
    expect(within(bar()).getByText(shared.incompleteLines([1]))).toBeInTheDocument();
    expect(total(shared.provisionalTotalLabel)).toBe('0,00');
  });
});

describe('Hal dan Periode jasa', () => {
  const month = (name: string) => screen.getByRole('textbox', { name });
  const from = () => month(text.servicePeriodFromLabel);
  const to = () => month(text.servicePeriodToLabel);
  const hal = () => screen.getByRole('textbox', { name: text.subjectLabel });

  async function fill(user: ReturnType<typeof userEvent.setup>) {
    await typeDate(user, screen.getByLabelText(text.invoiceDateLabel), '10/3/2026');
    await choose(user, text.customerLabel, shared.refLabel('SINAR', 'PT Sinar Jaya'));
  }

  function serveSave(bodies: SalesInvoiceInput[]) {
    server.use(
      signedInAs(admin),
      serveOptions,
      http.post('/api/v1/sales-invoices', async ({ request, response }) => {
        bodies.push(await request.json());
        return response(201).json(salesInvoice.draft());
      }),
      serveInvoice(salesInvoice.draft()),
    );
  }

  it('menerima bulan yang diketik, dan menyimpannya sebagai tanggal 1 bulan itu', async () => {
    const bodies: SalesInvoiceInput[] = [];
    serveSave(bodies);
    const user = await openNew();
    await fill(user);

    await user.type(hal(), 'Jasa keamanan gedung');
    await typeDate(user, from(), 'des 2025');
    await typeDate(user, to(), '1/2026');
    expect(from()).toHaveValue('Des 2025');
    expect(to()).toHaveValue('Jan 2026');
    await user.click(screen.getByRole('button', { name: shared.save }));

    await waitFor(() => {
      expect(bodies).toHaveLength(1);
    });
    expect(bodies[0]).toMatchObject({
      subject: 'Jasa keamanan gedung',
      service_period_from: '2025-12-01',
      service_period_to: '2026-01-01',
    });
  });

  it('tidak menandai bulan awal yang belum diisi sebelum disimpan', async () => {
    server.use(signedInAs(admin), serveOptions);
    const user = await openNew();

    await typeDate(user, to(), 'feb 2026');
    // A wrong value typed elsewhere shows the form has checked what was left.
    await user.type(field(text.quantityLabel, 1), '0');
    await user.tab();
    await waitFor(() => {
      expect(field(text.quantityLabel, 1)).toBeInvalid();
    });

    expect(from()).toBeValid();
  });

  it('mengirim bulan awal saja bila bulan akhir kosong, dan tidak mengirim yang kosong', async () => {
    const bodies: SalesInvoiceInput[] = [];
    serveSave(bodies);
    const user = await openNew();
    await fill(user);

    // Without a year, the month nearest today.
    await typeDate(user, from(), 'Oktober');
    expect(from()).toHaveValue('Okt 2026');
    await user.click(screen.getByRole('button', { name: shared.save }));

    await waitFor(() => {
      expect(bodies).toHaveLength(1);
    });
    expect(bodies[0]).toMatchObject({ service_period_from: '2026-10-01' });
    expect(bodies[0]).not.toHaveProperty('service_period_to');
    expect(bodies[0]).not.toHaveProperty('subject');
  });

  it.each([
    ['bulan akhir tanpa bulan awal', '', 'feb 2026', 'servicePeriodFromRequired'],
    ['bulan akhir sebelum bulan awal', 'mar 2026', 'feb 2026', 'servicePeriodOrder'],
    ['ketikan yang bukan bulan', 'besok', '', 'servicePeriodUnreadable'],
  ] as const)('menolak %s dengan pesan di isiannya', async (_, start, end, message) => {
    const bodies: SalesInvoiceInput[] = [];
    serveSave(bodies);
    const user = await openNew();
    await fill(user);

    if (start !== '') {
      await typeDate(user, from(), start);
    }
    if (end !== '') {
      await typeDate(user, to(), end);
    }
    await user.click(screen.getByRole('button', { name: shared.save }));

    expect(await screen.findByText(text[message])).toBeVisible();
    const wrong = message === 'servicePeriodOrder' ? to() : from();
    expect(wrong).toHaveAttribute('aria-invalid', 'true');
    expect(wrong).toHaveAccessibleDescription(text[message]);
    await waitFor(() => {
      expect(wrong).toHaveFocus();
    });
    expect(bodies).toEqual([]);
  });

  it('menghapus penolakan urutan begitu bulan awalnya dibetulkan', async () => {
    serveSave([]);
    const user = await openNew();
    await fill(user);
    await typeDate(user, from(), 'mar 2026');
    await typeDate(user, to(), 'feb 2026');
    await user.click(screen.getByRole('button', { name: shared.save }));
    await screen.findByText(text.servicePeriodOrder);

    await typeDate(user, from(), 'jan 2026');

    await waitFor(() => {
      expect(screen.queryByText(text.servicePeriodOrder)).not.toBeInTheDocument();
    });
  });

  it('memuat isian Draf, dan menyebut penolakan server di isiannya', async () => {
    const draft = salesInvoice.draft({
      subject: 'Jasa keamanan',
      service_period_from: '2026-02-01',
      service_period_to: '2026-02-01',
    });
    server.use(
      signedInAs(admin),
      serveOptions,
      serveInvoice(draft),
      http.put('/api/v1/sales-invoices/{salesInvoiceId}', ({ response }) =>
        response(422).json(
          rejected([{ field: 'subject', code: 'VALIDATION_FAILED', message: 'terlalu panjang' }]),
        ),
      ),
    );
    const user = userEvent.setup();
    renderApp(`/sales/invoices/${draft.id}/edit`);
    await screen.findByRole('button', { name: shared.save });

    expect(hal()).toHaveValue('Jasa keamanan');
    expect(from()).toHaveValue('Feb 2026');
    // One month is its start alone, so that moving the start does not leave an end behind it.
    expect(to()).toHaveValue('');
    await user.type(hal(), ' gedung');
    await user.click(screen.getByRole('button', { name: shared.save }));

    await waitFor(() => {
      expect(hal()).toHaveAccessibleDescription('Terlalu panjang');
    });
  });
});

describe('Fokus sesudah simpan ditolak', () => {
  // Hal stands after Periode jasa on screen, so the focus goes to the earlier of the two (#748).
  it('pergi ke Periode jasa lebih dulu, baru Hal', async () => {
    const draft = salesInvoice.draft({ service_period_from: '2026-02-01' });
    server.use(
      signedInAs(admin),
      serveOptions,
      serveInvoice(draft),
      http.put('/api/v1/sales-invoices/{salesInvoiceId}', ({ response }) =>
        response(422).json(
          rejected([
            { field: 'subject', code: 'VALIDATION_FAILED', message: 'terlalu panjang' },
            { field: 'service_period_from', code: 'VALIDATION_FAILED', message: 'di luar periode' },
          ]),
        ),
      ),
    );
    const user = userEvent.setup();
    renderApp(`/sales/invoices/${draft.id}/edit`);
    await screen.findByRole('button', { name: shared.save });

    await user.click(screen.getByRole('button', { name: shared.save }));

    await waitFor(() => {
      expect(screen.getByRole('textbox', { name: text.servicePeriodFromLabel })).toHaveFocus();
    });
  });
});

describe('Simpan & ajukan Faktur Penjualan tanpa baris', () => {
  it('tidak mengirim apa pun, dan menandai Barang/Jasa baris 1 yang tetap ada', async () => {
    const sent: unknown[] = [];
    server.use(
      signedInAs(admin),
      serveOptions,
      http.post('/api/v1/sales-invoices', async ({ request, response }) => {
        sent.push(await request.json());
        return response(201).json(salesInvoice.draft());
      }),
    );
    const user = await openNew();
    await typeDate(user, screen.getByLabelText(text.invoiceDateLabel), '10/3/2026');
    await choose(user, text.customerLabel, shared.refLabel('SINAR', 'PT Sinar Jaya'));

    await user.click(screen.getByRole('button', { name: shared.saveAndSubmit }));

    const item = screen.getByRole('combobox', { name: shared.inLine(text.itemLabel, 1) });
    await waitFor(() => {
      expect(item).toHaveFocus();
    });
    expect(item).toHaveAttribute('aria-invalid', 'true');
    expect(item).toHaveAccessibleDescription(text.itemRequired);
    expect(screen.getByText(shared.errorOnLine(1, text.itemRequired))).toBeInTheDocument();
    expect(sent).toEqual([]);
  });
});

// Drawn before it is answered, what is worked out from it would move the buttons (#749).
describe('Draf Faktur Penjualan yang menunggu Uang Muka Pelanggan', () => {
  it('tidak menggambar form sebelum Uang Muka Pelanggannya dijawab', async () => {
    const held = deferred();
    let asked = false;
    server.use(
      signedInAs(admin),
      http.get('/api/v1/sales-invoices/open-deposits', async ({ response }) => {
        asked = true;
        await held.promise;
        return response(200).json({ items: [] });
      }),
      serveOptions,
      serveInvoice(salesInvoice.draft()),
    );
    const { queryClient } = renderApp(`/sales/invoices/${invoiceId}/edit`);
    const save = () => screen.queryByRole('button', { name: messages.documentForm.save });

    // Every other answer is in: only the held one is still awaited.
    await waitFor(() => {
      expect(asked).toBe(true);
      expect(queryClient.isFetching()).toBe(1);
    });
    await act(() => new Promise((done) => setTimeout(done, 50)));
    expect(queryClient.isFetching()).toBe(1);
    expect(save()).not.toBeInTheDocument();
    held.resolve();

    await waitFor(() => {
      expect(save()).toBeInTheDocument();
    });
  });

  it('tetap membuka form bila Uang Muka Pelanggannya gagal dimuat', async () => {
    let requests = 0;
    server.use(
      signedInAs(admin),
      http.get('/api/v1/sales-invoices/open-deposits', ({ response }) => {
        requests += 1;
        return response.untyped(new HttpResponse(null, { status: 500 }));
      }),
      serveOptions,
      serveInvoice(salesInvoice.draft()),
    );
    renderApp(`/sales/invoices/${invoiceId}/edit`);

    // With the buttons, not after them, which would move them; and not asked again to say so.
    await screen.findByRole('button', { name: messages.documentForm.save });
    expect(screen.getByText(messages.salesInvoices.depositsFailed)).toBeInTheDocument();
    expect(requests).toBe(1);
  });
});
