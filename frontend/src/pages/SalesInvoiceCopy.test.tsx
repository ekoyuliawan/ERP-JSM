import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { SalesInvoice, SalesInvoiceFormOptions, SalesInvoiceInput } from '../lib/api/client';
import { messages } from '../lib/messages';
import { cycleText, salesInvoices } from '../lib/sourceDocuments';
import { admin, permissionDenied, signedInAs } from '../test/auth';
import { chooseAction } from '../test/cycle';
import { salesInvoice } from '../test/documents';
import { bpo, budi, idr, jasa, net14, net30, ppn12, reimb, sinar } from '../test/fixtures';
import { renderApp } from '../test/renderApp';
import { chooseOption } from '../test/select';
import { http, server } from '../test/server';
import { answer, expectNoQuestion, unloadPrevented } from '../test/unsavedChanges';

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
      withholds_pph23: false,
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

const draftLine = salesInvoice.draft().lines[0];
if (draftLine === undefined) {
  throw new Error('the fixture has a line');
}

/** December's invoice, posted: what a monthly bill is copied from. */
const december = salesInvoice.posted({
  invoice_date: '2026-12-10',
  due_date: '2026-12-20',
  customer_reference: 'PO-NLP/2026/1204',
  notes: 'Transfer paling lambat akhir bulan',
  lines: [
    { ...draftLine, description: 'Jasa pengamanan, Desember 2026 (SPK/07/2026)' },
    { ...draftLine, line_no: 2, description: 'LEMBUR BULAN DESEMBER' },
    { ...draftLine, line_no: 3, description: 'Kekurangan Desember 2025' },
  ],
});

const serveOptions = (offered: SalesInvoiceFormOptions = formOptions) =>
  http.get('/api/v1/sales-invoices/form-options', ({ response }) => response(200).json(offered));

function serveInvoice(current: SalesInvoice) {
  return http.get('/api/v1/sales-invoices/{salesInvoiceId}', ({ params, response }) =>
    // The path also matches the open deposits, which another handler answers.
    ['open-deposits', 'last-prices'].includes(params.salesInvoiceId)
      ? undefined
      : response(200).json(current),
  );
}

// The Pelanggan copied from has no Uang Muka, and nothing billed before.
const noDeposits = http.get('/api/v1/sales-invoices/open-deposits', ({ response }) =>
  response(200).json({ items: [] }),
);
const noLastPrices = http.get('/api/v1/sales-invoices/last-prices', ({ response }) =>
  response(200).json({ items: [] }),
);

const copyPath = (id: string) => `/sales/invoices/new?copy_of=${id}`;

async function openCopy(source: SalesInvoice = december) {
  const user = userEvent.setup();
  renderApp(copyPath(source.id));
  await screen.findByRole('button', { name: shared.save });
  return user;
}

const description = (line: number) =>
  screen.getByRole('textbox', { name: shared.inLine(text.descriptionLabel, line) });
const notice = () => screen.getByRole('region', { name: text.copiedFrom(december.number ?? '') });

/** Opens what the one line of the notice leaves out. */
async function openDetails(region: HTMLElement) {
  await userEvent.click(within(region).getByRole('button', { name: shared.copyDetails }));
}

// Today is in the January after the invoices copied here were made.
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2027, 0, 5, 10, 0));
  server.use(noDeposits, noLastPrices);
});

afterEach(() => {
  vi.useRealTimers();
});

describe('Salin faktur', () => {
  it('membuka faktur baru dari halaman faktur, bertanggal hari ini, dan menyimpan hanya saat diminta', async () => {
    const bodies: SalesInvoiceInput[] = [];
    server.use(
      signedInAs(admin),
      serveOptions(),
      serveInvoice(december),
      http.post('/api/v1/sales-invoices', async ({ request, response }) => {
        bodies.push(await request.json());
        // The fixtures share one id: from here on it is the Draf just saved that is read.
        server.use(serveInvoice(salesInvoice.draft()));
        return response(201).json(salesInvoice.draft());
      }),
    );
    const user = userEvent.setup();
    renderApp(`/sales/invoices/${december.id}`);
    await screen.findByRole('heading', { name: new RegExp(december.number ?? '') });

    await chooseAction(user, text.copy);

    await screen.findByRole('heading', { name: text.newTitle });
    await screen.findByRole('button', { name: shared.save });
    expect(window.location.pathname + window.location.search).toBe(copyPath(december.id));
    expect(screen.getByLabelText(text.invoiceDateLabel)).toHaveValue('5 Jan 2027');
    expect(screen.getByLabelText(text.dueDateLabel)).toHaveTextContent(/^4 Feb 2027$/);
    expect(screen.getByLabelText(text.customerReferenceLabel)).toHaveValue('');
    expect(screen.getByLabelText(text.notesLabel)).toHaveValue(
      'Transfer paling lambat akhir bulan',
    );
    expect(description(1)).toHaveValue('Jasa pengamanan, Januari 2027 (SPK/07/2026)');
    expect(description(2)).toHaveValue('LEMBUR BULAN JANUARI');
    expect(description(3)).toHaveValue('Kekurangan Desember 2025');
    await openDetails(notice());
    const said = within(notice());
    for (const change of [
      text.copiedDate('5 Jan 2027'),
      text.copiedDueByTerm,
      text.copiedReferenceCleared('PO-NLP/2026/1204'),
      text.copiedMonth('1, 2', [['Desember 2026', 'Januari 2027']]),
    ]) {
      // The panel may still be coming in.
      await waitFor(() => {
        expect(said.getByText(change)).toBeVisible();
      });
    }
    expect(said.queryByText(text.copiedEmptied)).not.toBeInTheDocument();
    expect(bodies).toEqual([]);

    await user.click(screen.getByRole('button', { name: shared.save }));

    await screen.findByRole('heading', { name: cycle.detailTitle('DRAFT-0001') });
    expectNoQuestion();
    const line = {
      item_id: jasa.id,
      quantity: '1',
      unit_price: '12000000',
      tax_code_id: ppn12.id,
      cost_center_id: bpo.id,
    };
    expect(bodies).toEqual([
      {
        customer_id: sinar.id,
        invoice_date: '2027-01-05',
        due_date: '2027-02-04',
        notes: 'Transfer paling lambat akhir bulan',
        ppn_collected_by_customer: false,
        lines: [
          { ...line, description: 'Jasa pengamanan, Januari 2027 (SPK/07/2026)' },
          { ...line, description: 'LEMBUR BULAN JANUARI' },
          { ...line, description: 'Kekurangan Desember 2025' },
        ],
      },
    ]);
  });

  it('mengosongkan yang sudah nonaktif dan menyebutnya', async () => {
    server.use(
      signedInAs(admin),
      serveOptions({
        ...formOptions,
        customers: formOptions.customers.filter((customer) => customer.id !== sinar.id),
        items: [],
        tax_codes: [],
        cost_centers: [],
      }),
      serveInvoice({
        ...december,
        lines: december.lines.map((line) => (line.line_no === 2 ? { ...line, item: reimb } : line)),
      }),
    );
    const user = await openCopy();

    for (const label of [
      text.customerLabel,
      shared.inLine(text.itemLabel, 1),
      shared.inLine(text.taxCodeLabel, 1),
      shared.inLine(text.costCenterLabel, 1),
    ]) {
      const field = screen.getByRole('combobox', { name: label }).closest('.ant-select');
      expect(field).not.toHaveTextContent(/SINAR|JASA|Jasa Outsourcing|PPN12|BPO/);
    }
    expect(screen.getByLabelText(text.dueDateLabel)).toHaveTextContent(/^–$/);
    const said = within(notice());
    expect(said.getByText(text.copiedDueUnset)).toBeVisible();
    // Without its Kode Pajak a line is priced without PPN, which the Total alone would not say.
    expect(said.getByText(text.copiedUntaxed('1, 2, 3'))).toBeVisible();
    // Named by kind, in the order of the form, each with the lines that lose it.
    const lost = (label: string, ref: { code: string; name: string }, lines: string) =>
      text.copiedEmptiedLines(label, shared.refLabel(ref.code, ref.name), lines);
    expect(said.getAllByRole('listitem').map((item) => item.textContent)).toEqual([
      text.copiedEmptiedRef(text.customerLabel, shared.refLabel(sinar.code, sinar.name)),
      lost(text.itemLabel, jasa, '1, 3'),
      lost(text.itemLabel, reimb, '2'),
      lost(text.taxCodeLabel, ppn12, '1, 2, 3'),
      lost(text.costCenterLabel, bpo, '1, 2, 3'),
    ]);

    // A Customer chosen now brings its Termin pembayaran, as on any new invoice.
    await chooseOption(
      user,
      document.body,
      text.customerLabel,
      shared.refLabel(budi.code, budi.name),
    );
    expect(screen.getByLabelText(text.dueDateLabel)).toHaveTextContent(/^19 Jan 2027$/);
  });

  it('memindahkan tahun yang ditulis sesudah koma, kurung, atau dua angka', async () => {
    const written = [
      'Periode Desember, 2026',
      'Jasa bulan Desember (2026)',
      "Retainer Desember '26",
      "Sisa Desember '25",
    ];
    server.use(
      signedInAs(admin),
      serveOptions(),
      serveInvoice({
        ...december,
        lines: written.map((words, index) => ({
          ...draftLine,
          line_no: index + 1,
          description: words,
        })),
      }),
    );
    await openCopy();

    const shown = [1, 2, 3, 4].map((line) => {
      const field = description(line);
      return field instanceof HTMLTextAreaElement ? field.value : null;
    });
    expect(shown).toEqual([
      'Periode Januari, 2027',
      'Jasa bulan Januari (2027)',
      "Retainer Januari '27",
      "Sisa Desember '25",
    ]);
  });

  it('mengatakan bila faktur yang sudah dibuka ternyata tidak ditemukan saat disalin', async () => {
    let gone = false;
    server.use(
      signedInAs(admin),
      serveOptions(),
      http.get('/api/v1/sales-invoices/{salesInvoiceId}', ({ response }) =>
        gone
          ? response(404).json({
              type: 'about:blank',
              title: 'Not Found',
              status: 404,
              code: 'NOT_FOUND',
            })
          : response(200).json(december),
      ),
    );
    const user = userEvent.setup();
    renderApp(`/sales/invoices/${december.id}`);
    await screen.findByRole('heading', { name: new RegExp(december.number ?? '') });

    gone = true;
    await chooseAction(user, text.copy);

    expect(await screen.findByText(text.sourceNotFound)).toBeVisible();
    expect(screen.queryByRole('button', { name: shared.save })).not.toBeInTheDocument();
  });

  it('bertanya sebelum salinan yang belum disimpan ditinggalkan', async () => {
    server.use(signedInAs(admin), serveOptions(), serveInvoice(december));
    const user = await openCopy();
    expect(unloadPrevented()).toBe(true);

    await user.click(screen.getByRole('link', { name: cycle.cancel }));
    await answer(user, 'stay');

    expect(description(1)).toHaveValue('Jasa pengamanan, Januari 2027 (SPK/07/2026)');
  });

  it('mengatakan bila faktur yang akan disalin tidak ditemukan', async () => {
    server.use(
      signedInAs(admin),
      serveOptions(),
      http.get('/api/v1/sales-invoices/{salesInvoiceId}', ({ response }) =>
        response(404).json({
          type: 'about:blank',
          title: 'Not Found',
          status: 404,
          code: 'NOT_FOUND',
        }),
      ),
    );
    renderApp(copyPath(december.id));

    expect(await screen.findByText(text.sourceNotFound)).toBeVisible();
    expect(screen.queryByRole('button', { name: messages.retry })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: cycle.backToList })).toBeVisible();
  });

  it('mengatakan bila faktur yang akan disalin gagal dimuat, dan memuatnya lagi', async () => {
    let failing = true;
    server.use(
      signedInAs(admin),
      serveOptions(),
      http.get('/api/v1/sales-invoices/{salesInvoiceId}', ({ response }) =>
        failing
          ? response.untyped(new HttpResponse(null, { status: 500 }))
          : response(200).json(december),
      ),
    );
    const user = userEvent.setup();
    renderApp(copyPath(december.id));
    expect(await screen.findByText(text.sourceLoadFailed)).toBeVisible();

    failing = false;
    await user.click(screen.getByRole('button', { name: messages.retry }));

    await screen.findByRole('button', { name: shared.save });
    expect(description(1)).toHaveValue('Jasa pengamanan, Januari 2027 (SPK/07/2026)');
  });

  it('mengisi salinan sesudah pilihan form yang gagal dimuat dicoba lagi', async () => {
    let failing = true;
    server.use(
      signedInAs(admin),
      http.get('/api/v1/sales-invoices/form-options', ({ response }) =>
        failing
          ? response.untyped(new HttpResponse(null, { status: 500 }))
          : response(200).json(formOptions),
      ),
      serveInvoice(december),
    );
    const user = userEvent.setup();
    renderApp(copyPath(december.id));
    expect(await screen.findByText(text.optionsFailed)).toBeVisible();

    failing = false;
    await user.click(screen.getByRole('button', { name: messages.retry }));

    await screen.findByRole('button', { name: shared.save });
    expect(description(1)).toHaveValue('Jasa pengamanan, Januari 2027 (SPK/07/2026)');
    expect(notice()).toBeVisible();
  });

  it('menampilkan 403 bila faktur yang akan disalin tidak boleh dibaca', async () => {
    server.use(
      signedInAs(admin),
      serveOptions(),
      http.get('/api/v1/sales-invoices/{salesInvoiceId}', ({ response }) =>
        response.untyped(HttpResponse.json(permissionDenied, { status: 403 })),
      ),
    );
    renderApp(copyPath(december.id));

    expect(await screen.findByText(messages.forbidden.description)).toBeVisible();
  });

  it('tidak membuang isian bila faktur asalnya gagal dimuat ulang sesudah simpan ditolak', async () => {
    let failing = false;
    let reloads = 0;
    server.use(
      signedInAs(admin),
      serveOptions(),
      http.get('/api/v1/sales-invoices/{salesInvoiceId}', ({ params, response }) => {
        if (['open-deposits', 'last-prices'].includes(params.salesInvoiceId)) {
          return undefined;
        }
        if (!failing) {
          return response(200).json(december);
        }
        reloads += 1;
        return response.untyped(new HttpResponse(null, { status: 500 }));
      }),
      http.post('/api/v1/sales-invoices', ({ response }) =>
        response.untyped(new HttpResponse(null, { status: 500 })),
      ),
    );
    const user = userEvent.setup();
    const { queryClient } = renderApp(copyPath(december.id));
    await screen.findByRole('button', { name: shared.save });
    await user.type(screen.getByLabelText(text.customerReferenceLabel), 'PO-BARU');

    failing = true;
    await user.click(screen.getByRole('button', { name: shared.save }));

    expect(await screen.findByText(text.saveFailed)).toBeVisible();
    await waitFor(() => {
      expect(reloads).toBe(1);
      expect(queryClient.isFetching()).toBe(0);
    });
    expect(screen.queryByText(text.sourceLoadFailed)).not.toBeInTheDocument();
    expect(screen.getByLabelText(text.customerReferenceLabel)).toHaveValue('PO-BARU');
  });

  it('menampilkan 403 bila faktur asalnya tidak lagi boleh dibaca sesudah form terbuka', async () => {
    let revoked = false;
    server.use(
      signedInAs(admin),
      serveOptions(),
      http.get('/api/v1/sales-invoices/{salesInvoiceId}', ({ response }) =>
        revoked
          ? response.untyped(HttpResponse.json(permissionDenied, { status: 403 }))
          : response(200).json(december),
      ),
      http.post('/api/v1/sales-invoices', ({ response }) => {
        revoked = true;
        return response.untyped(new HttpResponse(null, { status: 500 }));
      }),
    );
    const user = await openCopy();

    await user.click(screen.getByRole('button', { name: shared.save }));

    expect(await screen.findByText(messages.forbidden.description)).toBeVisible();
  });
});

describe('Salin faktur dengan Periode jasa', () => {
  // November's invoice for October's service, copied on 5 Januari: two months on.
  const billed = salesInvoice.posted({
    invoice_date: '2026-11-10',
    due_date: '2026-12-10',
    subject: 'Jasa keamanan Oktober 2026',
    service_period_from: '2026-10-01',
    service_period_to: '2026-11-01',
    lines: [{ ...draftLine, description: 'Pengamanan Oktober 2026, ditagih November 2026' }],
  });

  it('menggeser periode dan nama bulan awal serta akhirnya sebanyak selisih bulan faktur', async () => {
    const bodies: SalesInvoiceInput[] = [];
    server.use(
      signedInAs(admin),
      serveOptions(),
      serveInvoice(billed),
      http.post('/api/v1/sales-invoices', async ({ request, response }) => {
        bodies.push(await request.json());
        server.use(serveInvoice(salesInvoice.draft()));
        return response(201).json(salesInvoice.draft());
      }),
    );
    const user = await openCopy(billed);

    expect(screen.getByRole('textbox', { name: text.subjectLabel })).toHaveValue(
      'Jasa keamanan Desember 2026',
    );
    // November is the last month of the Periode jasa, so it moves too.
    expect(description(1)).toHaveValue('Pengamanan Desember 2026, ditagih Januari 2027');
    expect(screen.getByRole('textbox', { name: text.servicePeriodFromLabel })).toHaveValue(
      'Des 2026',
    );
    expect(screen.getByRole('textbox', { name: text.servicePeriodToLabel })).toHaveValue(
      'Jan 2027',
    );
    const region = screen.getByRole('region', { name: text.copiedFrom(billed.number ?? '') });
    await openDetails(region);
    const said = within(region);
    for (const change of [
      text.copiedPeriod('Oktober sampai November 2026', 'Desember 2026 sampai Januari 2027'),
      text.copiedMonth('1', [
        ['Oktober 2026', 'Desember 2026'],
        ['November 2026', 'Januari 2027'],
      ]),
      text.copiedSubjectMonth([['Oktober 2026', 'Desember 2026']]),
    ]) {
      // The panel may still be coming in.
      await waitFor(() => {
        expect(said.getByText(change)).toBeVisible();
      });
    }

    await user.click(screen.getByRole('button', { name: shared.save }));
    await waitFor(() => {
      expect(bodies).toHaveLength(1);
    });
    expect(bodies[0]).toMatchObject({
      subject: 'Jasa keamanan Desember 2026',
      service_period_from: '2026-12-01',
      service_period_to: '2027-01-01',
    });
  });

  it('menggeser bulan awal dan akhir sekali saja, juga yang melewati tahun', async () => {
    // December to January, copied one month on: the new January must not move again.
    const overNewYear = salesInvoice.posted({
      invoice_date: '2026-12-10',
      due_date: '2026-12-20',
      subject: 'Jasa keamanan Desember 2026 sampai Januari 2027',
      service_period_from: '2026-12-01',
      service_period_to: '2027-01-01',
      lines: [{ ...draftLine, description: 'DESEMBER - JANUARI 2027, sisa Januari 2026' }],
    });
    server.use(signedInAs(admin), serveOptions(), serveInvoice(overNewYear));
    await openCopy(overNewYear);

    expect(screen.getByRole('textbox', { name: text.subjectLabel })).toHaveValue(
      'Jasa keamanan Januari 2027 sampai Februari 2027',
    );
    expect(description(1)).toHaveValue('JANUARI - FEBRUARI 2027, sisa Januari 2026');
  });

  it('menggeser juga bulan di tengah periode yang disebut satu per satu', async () => {
    const quarter = salesInvoice.posted({
      invoice_date: '2026-12-10',
      due_date: '2026-12-20',
      subject: 'Jasa keamanan Oktober, November, Desember 2026',
      service_period_from: '2026-10-01',
      service_period_to: '2026-12-01',
      lines: [{ ...draftLine, description: 'Lembur NOVEMBER 2026, sisa November 2025' }],
    });
    server.use(signedInAs(admin), serveOptions(), serveInvoice(quarter));
    await openCopy(quarter);

    expect(screen.getByRole('textbox', { name: text.subjectLabel })).toHaveValue(
      'Jasa keamanan November, Desember, Januari 2027',
    );
    expect(description(1)).toHaveValue('Lembur DESEMBER 2026, sisa November 2025');
    const region = screen.getByRole('region', { name: text.copiedFrom(quarter.number ?? '') });
    await openDetails(region);
    const said = within(region);
    await waitFor(() => {
      expect(
        said.getByText(
          text.copiedSubjectMonth([
            ['Oktober 2026', 'November 2026'],
            ['November 2026', 'Desember 2026'],
            ['Desember 2026', 'Januari 2027'],
          ]),
        ),
      ).toBeVisible();
    });
  });

  it('tanpa Periode jasa membiarkan Hal apa adanya', async () => {
    server.use(
      signedInAs(admin),
      serveOptions(),
      serveInvoice({ ...december, subject: 'Jasa bulan Desember' }),
    );
    await openCopy();

    expect(screen.getByRole('textbox', { name: text.subjectLabel })).toHaveValue(
      'Jasa bulan Desember',
    );
    expect(screen.getByRole('textbox', { name: text.servicePeriodFromLabel })).toHaveValue('');
    await openDetails(notice());
    expect(
      within(notice()).queryByText(text.copiedSubjectMonth([['Desember 2026', 'Januari 2027']])),
    ).not.toBeInTheDocument();
  });
});
