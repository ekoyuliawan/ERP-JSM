import { screen, waitFor, within } from '@testing-library/react';
import userEvent, { type UserEvent } from '@testing-library/user-event';
import { HttpResponse } from 'msw';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { UnreceivedWithholdingCertificates, WithholdingCertificate } from '../lib/api/client';
import { formatDate } from '../lib/dates';
import { messages } from '../lib/messages';
import {
  admin,
  company,
  signedInAs,
  warehouseStaff,
  withholdingCertificateReader,
} from '../test/auth';
import { amountText } from '../test/amount';
import { approveByKeyboard, askByKeyboard } from '../test/confirm';
import { typeDate } from '../test/date';
import { deferred } from '../test/deferred';
import { captureDownloads, xlsxResponse } from '../test/downloads';
import { openDates, openFilters } from '../test/filters';
import { expectFocusedMessage } from '../test/focus';
import { kopLines, linkSearch, pageRule } from '../test/print';
import { menuEntry, pagesWithoutData } from '../test/menu';
import { renderApp } from '../test/renderApp';
import { resultAnnouncement } from '../test/resultCount';
import { chooseOption } from '../test/select';
import { http, server } from '../test/server';
import { expectRequired } from '../test/required';
import { answer, expectNoQuestion, leave, unsavedQuestion } from '../test/unsavedChanges';

const text = messages.withholdingCertificates;
const { refLabel } = messages.documentForm;

const sinar = { id: '0190f1d2-0000-7000-8000-0000000c0001', code: 'SINAR', name: 'PT Sinar Jaya' };
const budi = { id: '0190f1d2-0000-7000-8000-0000000c0002', code: 'BUDI', name: 'CV Budi' };

function certificate(
  fields: Partial<WithholdingCertificate> & Pick<WithholdingCertificate, 'id'>,
): WithholdingCertificate {
  return {
    customer: sinar,
    customer_payment: { id: '0190f1d2-0000-7000-8000-0000000d0001', number: 'PP/BCA/2026/03/0001' },
    invoice: {
      kind: 'SALES_INVOICE',
      id: '0190f1d2-0000-7000-8000-0000000e0001',
      number: 'INV/2026/03/0001',
    },
    amount: '200000',
    withheld_date: '2026-03-31',
    status: 'PENDING',
    number: null,
    received_date: null,
    received_at: null,
    previous_numbers: [],
    ...fields,
  };
}

const first = certificate({ id: '0190f1d2-0000-7000-8000-0000000f0001' });
const second = certificate({
  id: '0190f1d2-0000-7000-8000-0000000f0002',
  invoice: {
    kind: 'SALES_INVOICE',
    id: '0190f1d2-0000-7000-8000-0000000e0002',
    number: 'INV/2026/03/0002',
  },
  amount: '35000.5',
});
const other = certificate({
  id: '0190f1d2-0000-7000-8000-0000000f0003',
  customer: budi,
  invoice: {
    kind: 'OPENING_RECEIVABLE',
    id: '0190f1d2-0000-7000-8000-0000000e0003',
    number: 'FP/2025/0117',
  },
  amount: '60000',
  withheld_date: '2026-01-15',
});
const received = certificate({
  id: '0190f1d2-0000-7000-8000-0000000f0004',
  invoice: {
    kind: 'SALES_INVOICE',
    id: '0190f1d2-0000-7000-8000-0000000e0004',
    number: 'INV/2026/02/0009',
  },
  withheld_date: '2026-02-10',
  status: 'RECEIVED',
  number: '0001234-26',
  received_date: '2026-03-05',
  received_at: '2026-03-05T03:00:00Z',
});

/** Half of what was withheld was cancelled by a Nota Kredit: the Bukti Potong the Pelanggan handed over awaits a corrected one. */
const waiting = certificate({
  id: '0190f1d2-0000-7000-8000-0000000f0005',
  invoice: {
    kind: 'SALES_INVOICE',
    id: '0190f1d2-0000-7000-8000-0000000e0005',
    number: 'INV/2026/03/0005',
  },
  amount: '100000',
  status: 'CORRECTION_PENDING',
  number: 'BP-001',
  received_date: '2026-03-20',
  received_at: '2026-03-20T03:00:00Z',
});

const aging = (count: number, total: string, ages: [string, string, string, string]) => ({
  count,
  total,
  age_0_30: ages[0],
  age_31_60: ages[1],
  age_61_90: ages[2],
  age_over_90: ages[3],
});

const report: UnreceivedWithholdingCertificates = {
  as_of: '2026-04-15',
  currency: { code: 'IDR', minor_unit: 2 },
  rows: [
    { customer: budi, aging: aging(1, '60000', ['0', '0', '0', '60000']) },
    { customer: sinar, aging: aging(2, '235000.5', ['200000', '35000.5', '0', '0']) },
  ],
  totals: aging(3, '295000.5', ['200000', '35000.5', '0', '60000']),
};

interface Served {
  lists: URLSearchParams[];
  reports: URLSearchParams[];
  received: unknown[];
  corrected: unknown[];
  cancelled: unknown[];
}

/** The Bukti Potong the server holds; receiving or cancelling changes them as the server would. */
function serve(initial: WithholdingCertificate[]): {
  served: Served;
  handlers: ReturnType<typeof http.get>[];
} {
  let held = [...initial];
  const served: Served = { lists: [], reports: [], received: [], corrected: [], cancelled: [] };
  const handlers = [
    http.get('/api/v1/withholding-certificates', ({ request, response }) => {
      const query = new URL(request.url).searchParams;
      served.lists.push(query);
      const status = query.get('status');
      const items = held.filter((c) => status === null || c.status === status);
      return response(200).json({
        items,
        total: items.length,
        // Of every page, which the rows of this one do not add up to.
        total_amount: '9000000.5',
        currency: { code: 'IDR', minor_unit: 2 },
      });
    }),
    http.get('/api/v1/withholding-certificates/filter-options', ({ response }) =>
      response(200).json({ customers: [sinar, budi] }),
    ),
    http.get('/api/v1/reports/unreceived-withholding-certificates', ({ request, response }) => {
      served.reports.push(new URL(request.url).searchParams);
      return response(200).json(report);
    }),
    http.post('/api/v1/withholding-certificates/receive', async ({ request, response }) => {
      const body = await request.json();
      served.received.push(body);
      held = held.map((c) =>
        body.certificate_ids.includes(c.id)
          ? { ...c, status: 'RECEIVED', number: body.number, received_date: body.received_date }
          : c,
      );
      return response(200).json({ items: held.filter((c) => body.certificate_ids.includes(c.id)) });
    }),
    http.post(
      '/api/v1/withholding-certificates/receive-correction',
      async ({ request, response }) => {
        const body = await request.json();
        served.corrected.push(body);
        held = held.map((c) =>
          body.certificate_ids.includes(c.id)
            ? {
                ...c,
                status: 'RECEIVED',
                number: body.number,
                received_date: body.received_date,
                previous_numbers: [
                  ...c.previous_numbers,
                  ...(c.number === null || c.received_date === null
                    ? []
                    : [{ number: c.number, received_date: c.received_date }]),
                ],
              }
            : c,
        );
        return response(200).json({
          items: held.filter((c) => body.certificate_ids.includes(c.id)),
        });
      },
    ),
    http.post('/api/v1/withholding-certificates/cancel-receipt', async ({ request, response }) => {
      const body = await request.json();
      served.cancelled.push(body);
      held = held.map((c) =>
        body.certificate_ids.includes(c.id)
          ? { ...c, status: 'PENDING', number: null, received_date: null, received_at: null }
          : c,
      );
      return response(200).json({ items: held.filter((c) => body.certificate_ids.includes(c.id)) });
    }),
  ];
  return { served, handlers };
}

async function openAs(me = admin, items = [first, second, other, received]) {
  const { served, handlers } = serve(items);
  server.use(signedInAs(me), ...handlers);
  const user = userEvent.setup();
  const { router, queryClient } = renderApp('/sales/withholding-certificates');
  await screen.findByRole('heading', { name: text.title });
  return { user, served, router, queryClient };
}

function row(invoiceNumber: string): HTMLElement {
  const tr = screen.getByText(invoiceNumber).closest('tr');
  if (tr === null) {
    throw new Error(`no row for ${invoiceNumber}`);
  }
  return tr;
}

/** The status that says a cancelled receipt went through, beside the one with the result count. */
function successMessage(): HTMLElement {
  const region = screen.getByText(text.cancelled(1)).closest<HTMLElement>('[role="status"]');
  if (region === null) {
    throw new Error('the success message is in no status region');
  }
  return region;
}

const refusal = (field: string, message: string) =>
  http.post(
    field === 'cancel'
      ? '/api/v1/withholding-certificates/cancel-receipt'
      : '/api/v1/withholding-certificates/receive',
    ({ response }) =>
      response(422).json({
        type: 'about:blank',
        title: 'Unprocessable Entity',
        status: 422,
        code: 'VALIDATION_FAILED',
        errors: [{ field: 'certificate_ids', message }],
      }),
  );

describe('Bukti Potong', () => {
  it('menampilkan setiap Bukti Potong dengan Pelanggan, penerimaan, faktur, nilai, dan statusnya', async () => {
    const { served } = await openAs();

    expect(
      await menuEntry(messages.nav.sales, messages.nav.withholdingCertificates),
    ).toBeInTheDocument();
    await screen.findByText(text.total(4));
    const pending = within(row('INV/2026/03/0002'));
    // By its name in the row, as in the lists of documents; the code is read out with it (#751).
    expect(pending.getByText('PT Sinar Jaya')).toBeInTheDocument();
    expect(pending.getByText(refLabel('SINAR', 'PT Sinar Jaya'))).toBeInTheDocument();
    expect(pending.getByText('PP/BCA/2026/03/0001')).toBeInTheDocument();
    expect(pending.getByText(amountText('35.000,50'))).toBeInTheDocument();
    expect(pending.getByText(text.statuses.PENDING)).toBeInTheDocument();
    const done = within(row('INV/2026/02/0009'));
    expect(done.getByText(text.statuses.RECEIVED)).toBeInTheDocument();
    expect(done.getByText('0001234-26')).toBeInTheDocument();
    expect(Object.fromEntries(served.lists.at(-1) ?? [])).toEqual({ page: '1', page_size: '50' });
  });

  it('menjumlahkan PPh 23 semua halaman di kaki daftar, seperti dihitung server', async () => {
    await openAs();
    await screen.findByText(text.total(4));

    // The one sum and the box that holds the sums read alike.
    expect(
      screen.getAllByText(
        amountText(`${messages.documentList.totals} ${text.amountLabel} 9.000.000,50`),
      ),
    ).not.toHaveLength(0);
  });

  it('menyebut Bukti Potongnya pada kotak centang tiap baris', async () => {
    // Two of one Penerimaan from one Pelanggan: only the Faktur tells them apart.
    await openAs(admin, [first, second]);
    await screen.findByText(text.total(2));

    expect(
      within(row('INV/2026/03/0001')).getByRole('checkbox', {
        name: 'Pilih Bukti Potong PP/BCA/2026/03/0001, INV/2026/03/0001, PT Sinar Jaya',
      }),
    ).toBeInTheDocument();
    expect(
      within(row('INV/2026/03/0002')).getByRole('checkbox', {
        name: 'Pilih Bukti Potong PP/BCA/2026/03/0001, INV/2026/03/0002, PT Sinar Jaya',
      }),
    ).toBeInTheDocument();
    // The box that takes the whole page keeps its own name.
    expect(
      screen.getByRole('checkbox', { name: messages.documentList.selectPage }),
    ).toBeInTheDocument();
  });

  it('menampilkan Bukti Potong yang Menunggu pembetulan dengan nomor lamanya, dan menyaringnya', async () => {
    const { user, served } = await openAs(admin, [first, waiting]);
    await screen.findByText(text.total(2));

    const waits = within(row('INV/2026/03/0005'));
    expect(waits.getByText(text.statuses.CORRECTION_PENDING)).toBeInTheDocument();
    expect(waits.getByText('BP-001')).toBeInTheDocument();
    expect(waits.getByText(amountText('100.000,00'))).toBeInTheDocument();

    await openFilters(user);
    await chooseOption(user, document.body, text.statusLabel, text.statuses.CORRECTION_PENDING);
    await waitFor(() => {
      expect(served.lists.at(-1)?.get('status')).toBe('CORRECTION_PENDING');
    });
  });

  it('mencatat Bukti Potong pembetulan untuk yang Menunggu pembetulan, dan menyimpan nomor lamanya sebagai riwayat', async () => {
    const { user, served } = await openAs(admin, [first, waiting]);
    await screen.findByText(text.total(2));

    // Only what waits for a correction takes a corrected Bukti Potong, and only what is Belum diterima takes a first one.
    await user.click(within(row('INV/2026/03/0001')).getByRole('checkbox'));
    expect(screen.queryByRole('button', { name: text.receiveCorrection })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: text.receive })).toBeEnabled();
    await user.click(within(row('INV/2026/03/0001')).getByRole('checkbox'));
    await user.click(within(row('INV/2026/03/0005')).getByRole('checkbox'));
    // The ticked row shows its Pelanggan whole after a rest. The dialog opened next is still named
    // by its own title, with that tooltip in the page (#785).
    await screen.findByRole('tooltip');
    expect(screen.queryByRole('button', { name: text.receive })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: text.receiveCorrection }));

    const dialog = await screen.findByRole('dialog', { name: text.receiveCorrectionTitle });
    await user.type(within(dialog).getByLabelText(text.numberFieldLabel), 'BP-002');
    await typeDate(user, within(dialog).getByLabelText(text.receivedDateFieldLabel), '12/4/2026');
    await user.click(within(dialog).getByRole('button', { name: text.submit }));

    await waitFor(() => {
      expect(served.corrected).toEqual([
        { certificate_ids: [waiting.id], number: 'BP-002', received_date: '2026-04-12' },
      ]);
    });
    expect(served.received).toEqual([]);
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    const now = within(await screen.findByText('BP-002').then(() => row('INV/2026/03/0005')));
    expect(now.getByText(text.statuses.RECEIVED)).toBeInTheDocument();
    expect(
      now.getByText(text.previousNumber('BP-001', formatDate('2026-03-20'))),
    ).toBeInTheDocument();
  });

  it('menyaring per status, Pelanggan, dan rentang tanggal, dan menolak rentang terbalik', async () => {
    const { user, served } = await openAs();

    await openFilters(user);
    await chooseOption(user, document.body, text.statusLabel, text.statuses.RECEIVED);
    await chooseOption(user, document.body, text.customerLabel, refLabel('SINAR', 'PT Sinar Jaya'));
    await openDates(user, text.dateRangeLabel);
    await typeDate(user, screen.getByLabelText(text.dateFromLabel), '1/2/2026');
    await typeDate(user, screen.getByLabelText(text.dateToLabel), '1/3/2026');

    await waitFor(() => {
      const query = served.lists.at(-1);
      expect(query?.get('status')).toBe('RECEIVED');
      expect(query?.get('customer_id')).toBe(sinar.id);
      expect(query?.get('date_from')).toBe('2026-02-01');
      expect(query?.get('date_to')).toBe('2026-03-01');
    });

    const asked = served.lists.length;
    await typeDate(user, screen.getByLabelText(text.dateToLabel), '1/1/2026');
    expect(await screen.findByText(text.invalidRange)).toBeInTheDocument();
    expect(served.lists.at(-1)?.get('date_to')).not.toBe('2026-01-01');
    expect(served.lists.length).toBeGreaterThanOrEqual(asked);
  });

  it('menyaring tanggal uang diterima dengan satu isian rentang, seperti halaman lain', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 3, 16, 14, 30));
    const { user, served } = await openAs();

    await openDates(user, text.dateRangeLabel);
    await user.click(
      within(screen.getByRole('group', { name: text.dateRangeLabel })).getByRole('button', {
        name: messages.documentForm.thisMonth,
      }),
    );

    await waitFor(() => {
      const query = served.lists.at(-1);
      expect(query?.get('date_from')).toBe('2026-04-01');
      expect(query?.get('date_to')).toBe('2026-04-30');
    });
  });

  it('mengumumkan jumlah hasil sesudah disaring, juga bila nol, dan diam saat rentang terbalik', async () => {
    const { user } = await openAs();
    const region = resultAnnouncement();
    await waitFor(() => {
      expect(region).toHaveTextContent(text.total(4));
    });

    await openFilters(user);
    await chooseOption(user, document.body, text.statusLabel, text.statuses.RECEIVED);
    await waitFor(() => {
      expect(region).toHaveTextContent(text.total(1));
    });

    await openFilters(user);
    await chooseOption(user, document.body, text.statusLabel, text.statuses.CORRECTION_PENDING);
    await waitFor(() => {
      expect(region).toHaveTextContent(text.emptyFiltered);
    });

    await openDates(user, text.dateRangeLabel);
    await typeDate(user, screen.getByLabelText(text.dateFromLabel), '1/2/2026');
    await typeDate(user, screen.getByLabelText(text.dateToLabel), '1/1/2026');
    expect(await screen.findByText(text.invalidRange)).toBeInTheDocument();
    expect(region).toBeEmptyDOMElement();
    expect(resultAnnouncement()).toBe(region);
  });

  it('mencatat satu nomor dan tanggal untuk beberapa Bukti Potong terpilih, lalu menampilkannya Diterima', async () => {
    const { user, served } = await openAs(admin, [first, second, received]);
    await screen.findByText(text.total(3));

    // The actions come with the rows they act on, as in the other lists.
    expect(screen.queryByRole('button', { name: text.receive })).not.toBeInTheDocument();
    await user.click(within(row('INV/2026/03/0001')).getByRole('checkbox'));
    await user.click(within(row('INV/2026/03/0002')).getByRole('checkbox'));
    expect(screen.getByText(messages.documentList.chosen(2, text.noun))).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: text.receive }));

    const dialog = await screen.findByRole('dialog', { name: text.receiveTitle });
    await user.clear(within(dialog).getByLabelText(text.receivedDateFieldLabel));
    await user.click(within(dialog).getByRole('button', { name: text.submit }));
    expect(await within(dialog).findByText(text.numberRequired)).toBeInTheDocument();
    expect(within(dialog).getByText(text.dateRequired)).toBeInTheDocument();
    expect(served.received).toEqual([]);

    await user.type(within(dialog).getByLabelText(text.numberFieldLabel), '0009876-26');
    await typeDate(user, within(dialog).getByLabelText(text.receivedDateFieldLabel), '10/4/2026');
    await user.click(within(dialog).getByRole('button', { name: text.submit }));

    await waitFor(() => {
      expect(served.received).toEqual([
        {
          certificate_ids: [first.id, second.id],
          number: '0009876-26',
          received_date: '2026-04-10',
        },
      ]);
    });
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    const now = within(
      await screen.findByText('INV/2026/03/0002').then(() => row('INV/2026/03/0002')),
    );
    expect(await now.findAllByText('0009876-26')).toHaveLength(1);
    expect(now.getByText(text.statuses.RECEIVED)).toBeInTheDocument();
    expect(screen.queryByText(messages.documentList.chosen(2, text.noun))).not.toBeInTheDocument();
  });

  it('tidak menawarkan penerimaan untuk Bukti Potong beberapa Pelanggan', async () => {
    const { user } = await openAs();
    await screen.findByText(text.total(4));

    await user.click(within(row('INV/2026/03/0001')).getByRole('checkbox'));
    await user.click(within(row('FP/2025/0117')).getByRole('checkbox'));

    expect(screen.getByText(text.oneCustomer)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: text.receive })).not.toBeInTheDocument();
  });

  it('menampilkan alasan server di dialog bila penerimaan ditolak', async () => {
    const { user } = await openAs();
    server.use(refusal('receive', 'semua Bukti Potong harus dipotong oleh satu Pelanggan'));
    await screen.findByText(text.total(4));

    await user.click(within(row('INV/2026/03/0001')).getByRole('checkbox'));
    await user.click(screen.getByRole('button', { name: text.receive }));
    const dialog = await screen.findByRole('dialog', { name: text.receiveTitle });
    await user.type(within(dialog).getByLabelText(text.numberFieldLabel), '0009876-26');
    await user.click(within(dialog).getByRole('button', { name: text.submit }));

    expect(
      await within(dialog).findByText('Semua Bukti Potong harus dipotong oleh satu Pelanggan'),
    ).toBeInTheDocument();
    expect(screen.getByRole('dialog', { name: text.receiveTitle })).toBeInTheDocument();
  });

  it.each([
    { kind: 'pertama', item: first, button: text.receive, title: text.receiveTitle },
    {
      kind: 'pembetulan',
      item: waiting,
      button: text.receiveCorrection,
      title: text.receiveCorrectionTitle,
    },
  ])(
    'bertanya sebelum nomor Bukti Potong $kind yang diketik hilang',
    async ({ item, button, title }) => {
      server.use(pagesWithoutData);
      const { user, router } = await openAs(admin, [item]);
      await screen.findByText(text.total(1));
      await user.click(within(row(item.invoice.number)).getByRole('checkbox'));
      await user.click(screen.getByRole('button', { name: button }));
      const dialog = await screen.findByRole('dialog', { name: title });
      const numberInput = () => within(dialog).getByLabelText(text.numberFieldLabel);
      await user.type(numberInput(), 'BP-9');

      await user.click(within(dialog).getByRole('button', { name: text.cancel }));
      await answer(user, 'stay');
      expect(numberInput()).toHaveValue('BP-9');
      leave(router, '/sales/customers');
      await answer(user, 'stay');
      expect(numberInput()).toHaveValue('BP-9');
      expect(window.location.pathname).toBe('/sales/withholding-certificates');

      leave(router, '/sales/customers');
      await answer(user, 'discard');
      await waitFor(() => {
        expect(window.location.pathname).toBe('/sales/customers');
      });
    },
  );

  it('langsung menutup dialog terima yang hanya berisi tanggal hari ini', async () => {
    const { user } = await openAs(admin, [first]);
    await screen.findByText(text.total(1));
    await user.click(within(row('INV/2026/03/0001')).getByRole('checkbox'));
    await user.click(screen.getByRole('button', { name: text.receive }));
    const dialog = await screen.findByRole('dialog', { name: text.receiveTitle });

    await user.click(within(dialog).getByRole('button', { name: text.cancel }));

    expectNoQuestion();
    await waitFor(() => {
      expect(dialog).not.toBeInTheDocument();
    });
  });

  /** Catat pressed with the number filled in, sent to a server that has yet to answer. */
  async function receiveHeld() {
    const held = deferred();
    server.use(pagesWithoutData);
    const app = await openAs(admin, [first]);
    await screen.findByText(text.total(1));
    server.use(
      http.post('/api/v1/withholding-certificates/receive', async ({ response }) => {
        await held.promise;
        return response(200).json({ items: [] });
      }),
    );
    await app.user.click(within(row('INV/2026/03/0001')).getByRole('checkbox'));
    await app.user.click(screen.getByRole('button', { name: text.receive }));
    const dialog = await screen.findByRole('dialog', { name: text.receiveTitle });
    expectRequired(dialog, [text.numberFieldLabel, text.receivedDateFieldLabel]);
    await app.user.type(within(dialog).getByLabelText(text.numberFieldLabel), '0009876-26');
    await app.user.click(within(dialog).getByRole('button', { name: text.submit }));
    const finish = async () => {
      held.resolve();
      await waitFor(() => {
        expect(app.queryClient.isMutating()).toBe(0);
      });
    };
    return { ...app, dialog, finish };
  }

  it('tidak bertanya sesudah Bukti Potong tercatat, juga bila perpindahan sempat ditahan', async () => {
    const { router, finish } = await receiveHeld();
    leave(router, '/sales/customers');
    await unsavedQuestion();

    await finish();

    await waitFor(() => {
      expect(window.location.pathname).toBe('/sales/customers');
    });
    await waitFor(expectNoQuestion);
  });

  it('melepas centang yang sudah tercatat juga bila dialognya dibuang selagi menyimpan', async () => {
    const { user, dialog, finish } = await receiveHeld();
    await user.click(within(dialog).getByRole('button', { name: text.cancel }));
    await answer(user, 'discard');

    await finish();

    await waitFor(() => {
      expect(
        screen.queryByText(messages.documentList.chosen(1, text.noun)),
      ).not.toBeInTheDocument();
    });
  });

  it('memfokuskan tanggal terima bila hanya itu yang kosong', async () => {
    const { user } = await openAs(admin, [first]);
    await screen.findByText(text.total(1));
    await user.click(within(row('INV/2026/03/0001')).getByRole('checkbox'));
    await user.click(screen.getByRole('button', { name: text.receive }));
    const dialog = await screen.findByRole('dialog', { name: text.receiveTitle });
    await user.type(within(dialog).getByLabelText(text.numberFieldLabel), '0009876-26');
    await user.clear(within(dialog).getByLabelText(text.receivedDateFieldLabel));

    await user.click(within(dialog).getByRole('button', { name: text.submit }));

    await waitFor(() => {
      expect(within(dialog).getByLabelText(text.receivedDateFieldLabel)).toHaveFocus();
    });
  });

  it('membatalkan penerimaan setelah dikonfirmasi, dan Bukti Potong kembali Belum diterima', async () => {
    const { user, served } = await openAs(admin, [first, received]);
    await screen.findByText(text.total(2));

    await user.click(within(row('INV/2026/02/0009')).getByRole('checkbox'));
    await user.click(screen.getByRole('button', { name: text.cancelReceipt }));
    expect(served.cancelled).toEqual([]);
    const confirm = await screen.findByRole('dialog');
    // A step back is not the next step's yellow.
    expect(within(confirm).getByRole('button', { name: text.cancelReceipt })).toHaveClass(
      'ant-btn-dangerous',
    );
    await user.click(within(confirm).getByRole('button', { name: text.cancelReceipt }));

    await waitFor(() => {
      expect(served.cancelled).toEqual([{ certificate_ids: [received.id] }]);
    });
    await waitFor(() => {
      expect(within(row('INV/2026/02/0009')).getByText(text.statuses.PENDING)).toBeInTheDocument();
    });
    expect(screen.queryByText('0001234-26')).not.toBeInTheDocument();
  });

  it('membatalkan penerimaan hanya dengan papan ketik, dan fokus pindah ke pesan berhasilnya', async () => {
    const { user, served } = await openAs(admin, [first, received]);
    await screen.findByText(text.total(2));
    await user.click(within(row('INV/2026/02/0009')).getByRole('checkbox'));
    const trigger = screen.getByRole('button', { name: text.cancelReceipt });

    for (const cancel of ['{Enter}', '{Escape}']) {
      await askByKeyboard(user, trigger);
      await user.keyboard(cancel);
      await waitFor(() => {
        expect(trigger).toHaveFocus();
      });
    }
    expect(served.cancelled).toEqual([]);

    await askByKeyboard(user, trigger);
    await approveByKeyboard(user);

    // The button is off once nothing is ticked any more: the message takes the focus.
    await waitFor(() => {
      expect(successMessage()).toHaveFocus();
    });
    expect(served.cancelled).toEqual([{ certificate_ids: [received.id] }]);
  });

  it.each([
    {
      way: 'membuka dialog Terima',
      moveOn: async (user: UserEvent) => {
        await user.click(within(row('INV/2026/03/0001')).getByRole('checkbox'));
        await user.click(screen.getByRole('button', { name: text.receive }));
      },
    },
    {
      way: 'mengganti saringan',
      moveOn: async (user: UserEvent) => {
        await openFilters(user);
        await chooseOption(user, document.body, text.statusLabel, text.statuses.PENDING);
      },
    },
  ])('menghapus pesan batal penerimaan saat User $way', async ({ moveOn }) => {
    const { user } = await openAs(admin, [first, received]);
    await screen.findByText(text.total(2));
    await user.click(within(row('INV/2026/02/0009')).getByRole('checkbox'));
    await user.click(screen.getByRole('button', { name: text.cancelReceipt }));
    const confirm = await screen.findByRole('dialog');
    await user.click(within(confirm).getByRole('button', { name: text.cancelReceipt }));
    await screen.findByText(text.cancelled(1));
    expect(successMessage()).toBeInTheDocument();

    await moveOn(user);

    await waitFor(() => {
      expect(screen.queryByText(text.cancelled(1))).not.toBeInTheDocument();
    });
  });

  it('tidak merebut fokus dari yang dituju User selagi pembatalannya berjalan', async () => {
    const answered = deferred();
    const { user } = await openAs(admin, [first, received]);
    server.use(
      http.post('/api/v1/withholding-certificates/cancel-receipt', async () => {
        await answered.promise;
        return undefined;
      }),
      refusal('cancel', 'semua Bukti Potong harus Diterima'),
    );
    await screen.findByText(text.total(2));
    await user.click(within(row('INV/2026/02/0009')).getByRole('checkbox'));
    await askByKeyboard(user, screen.getByRole('button', { name: text.cancelReceipt }));
    await approveByKeyboard(user);

    const elsewhere = within(row('INV/2026/03/0001')).getByRole('checkbox');
    elsewhere.focus();
    answered.resolve();

    expect(await screen.findByText('Semua Bukti Potong harus Diterima')).toBeInTheDocument();
    expect(elsewhere).toHaveFocus();
  });

  it('menampilkan alasan server bila penerimaan yang dibatalkan ditolak', async () => {
    const { user } = await openAs(admin, [first, received]);
    server.use(refusal('cancel', 'semua Bukti Potong harus Diterima'));
    await screen.findByText(text.total(2));

    await user.click(within(row('INV/2026/02/0009')).getByRole('checkbox'));
    await user.click(screen.getByRole('button', { name: text.cancelReceipt }));
    const confirm = await screen.findByRole('dialog');
    await user.click(within(confirm).getByRole('button', { name: text.cancelReceipt }));

    expect(await screen.findByText('Semua Bukti Potong harus Diterima')).toBeInTheDocument();
    // The reason holds the focus, though the confirmation first gave it back to its button.
    await expectFocusedMessage('Semua Bukti Potong harus Diterima');
  });

  it('hanya menawarkan aksi yang diterima untuk yang dicentang', async () => {
    const { user } = await openAs(admin, [first, waiting, received]);
    await screen.findByText(text.total(3));
    const tick = (invoice: string) => user.click(within(row(invoice)).getByRole('checkbox'));
    const offered = () =>
      [text.cancelReceipt, text.receiveCorrection, text.receive].filter(
        (name) => screen.queryByRole('button', { name }) !== null,
      );

    await tick('INV/2026/03/0001');
    expect(offered()).toEqual([text.receive]);
    expect(screen.queryByText(text.mixedState)).not.toBeInTheDocument();

    // Mixed, there is nothing the server takes, and why is said.
    await tick('INV/2026/02/0009');
    expect(offered()).toEqual([]);
    expect(screen.getByText(text.mixedState)).toBeInTheDocument();

    await tick('INV/2026/03/0001');
    expect(offered()).toEqual([text.cancelReceipt]);
    expect(screen.queryByText(text.mixedState)).not.toBeInTheDocument();

    await tick('INV/2026/02/0009');
    await tick('INV/2026/03/0005');
    expect(offered()).toEqual([text.receiveCorrection]);
  });

  /** The three writes of the page, each with the Bukti Potong it takes and what the User does. */
  const writes = [
    { kind: 'catat', path: 'receive', item: first, button: text.receive, status: 'PENDING' },
    {
      kind: 'pembetulan',
      path: 'receive-correction',
      item: waiting,
      button: text.receiveCorrection,
      status: 'CORRECTION_PENDING',
    },
    {
      kind: 'batalkan',
      path: 'cancel-receipt',
      item: received,
      button: text.cancelReceipt,
      status: 'RECEIVED',
    },
  ] as const;

  async function send(user: UserEvent, { kind, item, button }: (typeof writes)[number]) {
    await user.click(within(row(item.invoice.number)).getByRole('checkbox'));
    await user.click(screen.getByRole('button', { name: button }));
    if (kind === 'batalkan') {
      const confirm = await screen.findByRole('dialog');
      await user.click(within(confirm).getByRole('button', { name: button }));
      return;
    }
    const dialog = within(await screen.findByRole('dialog'));
    await user.type(dialog.getByLabelText(text.numberFieldLabel), 'BP-9');
    await user.click(dialog.getByRole('button', { name: text.submit }));
  }

  it.each(writes)('memuat ulang daftar sesudah server menolak $kind', async (write) => {
    const { user, served } = await openAs(admin, [write.item]);
    server.use(
      http.post(`/api/v1/withholding-certificates/${write.path}`, ({ response }) =>
        response(422).json({
          type: 'about:blank',
          title: 'Unprocessable Entity',
          status: 422,
          code: 'VALIDATION_FAILED',
          errors: [{ field: 'certificate_ids', message: 'Bukti Potong sudah berubah' }],
        }),
      ),
    );
    await screen.findByText(text.total(1));
    const asked = served.lists.length;

    await send(user, write);

    await waitFor(() => {
      expect(served.lists.length).toBeGreaterThan(asked);
    });
  });

  it('mempertahankan pilihan dialog yang terbuka saat muat ulang mengeluarkan barisnya', async () => {
    const { user, served } = await openAs(admin, [first, second]);
    let refused = false;
    server.use(
      http.get('/api/v1/withholding-certificates', ({ request, response }) => {
        served.lists.push(new URL(request.url).searchParams);
        const items = refused ? [second] : [first, second];
        return response(200).json({
          items,
          total: items.length,
          total_amount: '0',
          currency: { code: 'IDR', minor_unit: 2 },
        });
      }),
      http.post('/api/v1/withholding-certificates/receive', ({ response }) => {
        refused = true;
        return response(422).json({
          type: 'about:blank',
          title: 'Unprocessable Entity',
          status: 422,
          code: 'VALIDATION_FAILED',
          errors: [{ field: 'certificate_ids', message: 'Bukti Potong sudah berubah' }],
        });
      }),
    );
    await screen.findByText(text.total(2));

    await send(user, writes[0]);

    await screen.findByText(text.total(1));
    const dialog = within(screen.getByRole('dialog', { name: text.receiveTitle }));
    expect(dialog.getByText(text.receiveIntro(1))).toBeInTheDocument();
  });

  it.each(writes)(
    'mundur satu halaman saat $kind mengosongkan halaman terakhir dari saringan status',
    async (write) => {
      const { served, handlers } = serve([write.item]);
      const written = () =>
        served.received.length + served.corrected.length + served.cancelled.length;
      server.use(signedInAs(admin), ...handlers);
      server.use(
        http.get('/api/v1/withholding-certificates', ({ request, response }) => {
          served.lists.push(new URL(request.url).searchParams);
          return response(200).json({
            items: written() === 0 ? [write.item] : [],
            total: written() === 0 ? 51 : 50,
            total_amount: '0',
            currency: { code: 'IDR', minor_unit: 2 },
          });
        }),
      );
      const user = userEvent.setup();
      renderApp(`/sales/withholding-certificates?status=${write.status}&page=2`);
      await screen.findByText(text.total(51));

      await send(user, write);

      await waitFor(() => {
        expect(served.lists.at(-1)?.get('page')).toBe('1');
      });
    },
  );

  it('mencari di semua tanggal, dan mengatakan rentangnya tidak dipakai', async () => {
    const { user, served } = await openAs();
    await screen.findByText(text.total(4));
    await openDates(user, text.dateRangeLabel);
    await typeDate(user, screen.getByLabelText(text.dateFromLabel), '1/2/2026');
    await waitFor(() => {
      expect(served.lists.at(-1)?.get('date_from')).toBe('2026-02-01');
    });

    await user.type(
      screen.getByRole('searchbox', { name: messages.documentList.searchLabel(text.title) }),
      ' INV/2026/03 {Enter}',
    );

    await waitFor(() => {
      expect(Object.fromEntries(served.lists.at(-1) ?? [])).toEqual({
        page: '1',
        page_size: '50',
        search: 'INV/2026/03',
      });
    });
    expect(screen.getByText(messages.documentList.datesIgnored)).toBeInTheDocument();
  });

  it('membuka Penerimaan dari nomornya hanya bagi yang boleh melihatnya', async () => {
    const { router } = await openAs(admin, [first]);
    await screen.findByText(text.total(1));
    expect(screen.getByRole('link', { name: 'PP/BCA/2026/03/0001' })).toHaveAttribute(
      'href',
      `/sales/customer-payments/${first.customer_payment.id}`,
    );
    expect(router.state.location.pathname).toBe('/sales/withholding-certificates');
  });

  it('hanya menampilkan daftar kepada pembaca tanpa izin ubah: tanpa pilihan dan aksi', async () => {
    await openAs(withholdingCertificateReader);
    await screen.findByText(text.total(4));

    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
    // Without the permission to read a Penerimaan its number is not a link to a 403.
    expect(screen.queryByRole('link', { name: 'PP/BCA/2026/03/0001' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: text.receive })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: text.cancelReceipt })).not.toBeInTheDocument();
  });

  it('tidak tampil bagi User tanpa withholding_certificate.read, dan rutenya menampilkan 403', async () => {
    server.use(signedInAs(warehouseStaff));
    renderApp('/sales/withholding-certificates');

    expect(await screen.findByText(messages.forbidden.description)).toBeInTheDocument();
    expect(
      await menuEntry(messages.nav.sales, messages.nav.withholdingCertificates),
    ).not.toBeInTheDocument();
  });
});

describe('Bukti Potong belum diterima', () => {
  it('berdiri di tabnya sendiri, yang alamatnya dipakai tautan Beranda', async () => {
    const { user, router } = await openAs();
    // Each view draws the tabs anew.
    const tabs = () => within(screen.getByRole('radiogroup', { name: text.views }));
    expect(screen.queryByRole('region', { name: text.reportTitle })).not.toBeInTheDocument();

    await user.click(tabs().getByText(text.reportView));

    expect(await screen.findByRole('region', { name: text.reportTitle })).toBeInTheDocument();
    expect(router.state.location.hash).toBe('belum-diterima');
    expect(screen.queryByRole('button', { name: text.receive })).not.toBeInTheDocument();
    expect(screen.getByRole('radio', { name: text.reportView })).toHaveFocus();

    // Another date keeps the tab.
    await typeDate(user, screen.getByLabelText(text.reportAsOfLabel), '15/4/2026');
    await waitFor(() => {
      expect(router.state.location.search).toMatchObject({ as_of: '2026-04-15' });
    });
    expect(router.state.location.hash).toBe('belum-diterima');

    await user.click(tabs().getByText(text.listView));

    expect(screen.queryByRole('region', { name: text.reportTitle })).not.toBeInTheDocument();
    expect(await screen.findByRole('table', { name: text.title })).toBeInTheDocument();
    // The tabs of the report left with it; the focus is on the one chosen.
    expect(screen.getByRole('radio', { name: text.listView })).toHaveFocus();
  });

  it('menampilkan umur per Pelanggan dengan total, dan menghitung ulang untuk tanggal lain', async () => {
    const { user, served } = await openAs();
    await user.click(screen.getByText(text.reportView));
    const section = within(await screen.findByRole('region', { name: text.reportTitle }));
    const customerCell = await section.findByText(refLabel('SINAR', 'PT Sinar Jaya'));
    const customerRow = customerCell.closest<HTMLElement>('tr');
    if (customerRow === null) {
      throw new Error('no row for the Pelanggan');
    }
    const sinarRow = within(customerRow);
    expect(sinarRow.getByText('2')).toBeInTheDocument();
    expect(sinarRow.getByText('200.000,00')).toBeInTheDocument();
    expect(sinarRow.getByText('35.000,50')).toBeInTheDocument();
    expect(sinarRow.getByText('235.000,50')).toBeInTheDocument();
    for (const label of Object.values(text.reportBuckets)) {
      expect(section.getByRole('columnheader', { name: label })).toBeInTheDocument();
    }
    expect(section.getByText(text.reportTotals)).toBeInTheDocument();
    expect(section.getByText('295.000,50')).toBeInTheDocument();
    expect(served.reports.at(-1)?.get('as_of')).toMatch(/^\d{4}-\d{2}-\d{2}$/);

    const asOf = screen.getByLabelText(text.reportAsOfLabel);
    await typeDate(user, asOf, '15/4/2026');
    await waitFor(() => {
      expect(served.reports.at(-1)?.get('as_of')).toBe('2026-04-15');
    });
  });
});

describe('Laporan Bukti Potong belum diterima yang gagal dimuat', () => {
  const broken = http.get('/api/v1/reports/unreceived-withholding-certificates', ({ response }) =>
    response.untyped(new HttpResponse(null, { status: 500 })),
  );

  it('menawarkan Coba lagi tanpa mengaku kosong, lalu menampilkan laporannya', async () => {
    const { handlers } = serve([first]);
    server.use(signedInAs(admin), broken, ...handlers);
    const user = userEvent.setup();
    renderApp('/sales/withholding-certificates#belum-diterima');

    expect(await screen.findByText(text.reportLoadFailed)).toBeInTheDocument();
    expect(screen.queryByText(text.reportEmpty)).not.toBeInTheDocument();

    server.use(...handlers);
    await user.click(screen.getByRole('button', { name: messages.retry }));

    expect(await screen.findByText(text.reportTotals)).toBeInTheDocument();
    expect(screen.queryByText(text.reportLoadFailed)).not.toBeInTheDocument();
  });
});

describe('Bukti Potong belum diterima diekspor dan dicetak', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('mengunduh laporan per tanggal yang tampil sebagai Excel', async () => {
    const exports: Record<string, string>[] = [];
    const { handlers } = serve([first]);
    server.use(
      signedInAs(withholdingCertificateReader),
      ...handlers,
      http.get(
        '/api/v1/reports/unreceived-withholding-certificates/export',
        ({ request, response }) => {
          exports.push(Object.fromEntries(new URL(request.url).searchParams.entries()));
          return response.untyped(xlsxResponse('Bukti-Potong-Belum-Diterima_2026-04-15.xlsx'));
        },
      ),
    );
    const saved = captureDownloads();
    const user = userEvent.setup();
    renderApp('/sales/withholding-certificates?as_of=2026-04-15#belum-diterima');
    await screen.findByText(text.reportTotals);

    await user.click(screen.getByRole('button', { name: messages.reports.exportExcel }));

    await waitFor(() => {
      expect(saved).toEqual(['Bukti-Potong-Belum-Diterima_2026-04-15.xlsx']);
    });
    expect(exports).toEqual([{ as_of: '2026-04-15' }]);
  });

  it('dibuka dari tombol Cetak dengan tanggal yang tampil, tanpa filter daftar', async () => {
    const { handlers } = serve([first]);
    server.use(signedInAs(admin), ...handlers);
    renderApp('/sales/withholding-certificates?as_of=2026-04-15&status=PENDING#belum-diterima');
    await screen.findByText(text.reportTotals);

    expect(linkSearch(screen.getByRole('link', { name: messages.reports.print }))).toEqual({
      path: '/print/sales/unreceived-withholding-certificates',
      as_of: '2026-04-15',
    });
  });

  it('mencetak kop per tanggal dengan baris dan total yang sama dengan layar di A4 mendatar', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 3, 16, 14, 30));
    const { served, handlers } = serve([first]);
    server.use(signedInAs(withholdingCertificateReader), ...handlers);
    renderApp('/print/sales/unreceived-withholding-certificates?as_of=2026-04-15');
    await screen.findByText(text.reportTotals);

    expect(kopLines()).toEqual([
      company.legal_name,
      `NPWP ${company.npwp}`,
      text.reportTitle,
      'Per 15 April 2026',
      '(Dinyatakan dalam Rupiah)',
      `Dicetak 16 April 2026 14:30 oleh ${withholdingCertificateReader.name}`,
    ]);
    const lines = screen
      .getAllByRole('row')
      .filter((row) => within(row).queryAllByRole('columnheader').length === 0)
      .map((row) =>
        within(row)
          .getAllByRole('cell')
          .map((cell) => cell.textContent)
          .join(' | '),
      );
    expect(lines).toEqual([
      `${refLabel('BUDI', 'CV Budi')} | 1 | 0,00 | 0,00 | 0,00 | 60.000,00 | 60.000,00`,
      `${refLabel('SINAR', 'PT Sinar Jaya')} | 2 | 200.000,00 | 35.000,50 | 0,00 | 0,00 | 235.000,50`,
      `${text.reportTotals} | 3 | 200.000,00 | 35.000,50 | 0,00 | 60.000,00 | 295.000,50`,
    ]);
    expect(served.reports.map((query) => query.get('as_of'))).toEqual(['2026-04-15']);
    expect(pageRule()).toContain('size: A4 landscape');
  });

  it('tidak mengaku kosong saat cetakannya gagal dimuat', async () => {
    server.use(
      signedInAs(admin),
      http.get('/api/v1/reports/unreceived-withholding-certificates', ({ response }) =>
        response.untyped(new HttpResponse(null, { status: 500 })),
      ),
    );
    renderApp('/print/sales/unreceived-withholding-certificates');

    expect(await screen.findByText(text.reportLoadFailed)).toBeInTheDocument();
    expect(screen.queryByText(text.reportEmpty)).not.toBeInTheDocument();
  });

  it('tidak dapat dicetak tanpa withholding_certificate.read', async () => {
    server.use(signedInAs(warehouseStaff));
    renderApp('/print/sales/unreceived-withholding-certificates?as_of=2026-04-15');

    expect(await screen.findByText(messages.forbidden.description)).toBeInTheDocument();
  });
});

describe('Daftar Bukti Potong yang sedang atau gagal dimuat', () => {
  const broken = http.get('/api/v1/withholding-certificates', ({ response }) =>
    response.untyped(new HttpResponse(null, { status: 500 })),
  );

  function expectHeaderAndFilters() {
    const list = messages.documentList;
    expect(screen.getByRole('heading', { name: text.title })).toBeInTheDocument();
    expect(
      screen.getByRole('searchbox', { name: list.searchLabel(text.title) }),
    ).toBeInTheDocument();
    for (const name of [list.filter, list.view]) {
      expect(screen.getByRole('button', { name })).toBeInTheDocument();
    }
    expect(
      screen.getByRole('button', { name: new RegExp(`^${text.dateRangeLabel}: `) }),
    ).toBeInTheDocument();
  }

  it('tidak mengaku kosong selama muat pertama', async () => {
    const held = deferred();
    server.use(
      signedInAs(admin),
      http.get('/api/v1/withholding-certificates', async ({ response }) => {
        await held.promise;
        return response(200).json({
          items: [],
          total: 0,
          total_amount: '0',
          currency: { code: 'IDR', minor_unit: 2 },
        });
      }),
      ...serve([]).handlers,
    );
    renderApp('/sales/withholding-certificates');

    expect(await screen.findByRole('heading', { name: text.title })).toBeInTheDocument();
    expectHeaderAndFilters();
    expect(screen.queryByText(text.empty)).not.toBeInTheDocument();
    held.resolve();
    expect(await screen.findByText(text.empty)).toBeInTheDocument();
  });

  it('tidak mengaku kosong saat gagal, dan Coba lagi menampilkan barisnya', async () => {
    const { handlers } = serve([first]);
    server.use(signedInAs(admin), broken, ...handlers);
    const user = userEvent.setup();
    renderApp('/sales/withholding-certificates');

    expect(await screen.findByText(text.loadFailed)).toBeInTheDocument();
    expectHeaderAndFilters();
    expect(screen.queryByRole('columnheader', { name: text.amountLabel })).not.toBeInTheDocument();
    expect(screen.queryByText(text.empty)).not.toBeInTheDocument();

    server.use(...handlers);
    await user.click(screen.getByRole('button', { name: messages.retry }));

    expect(await screen.findByText(text.total(1))).toBeInTheDocument();
    expect(screen.queryByText(text.loadFailed)).not.toBeInTheDocument();
  });

  it('mempertahankan baris yang sudah tampil bersama pesan gagal saat muat ulang gagal', async () => {
    const { user } = await openAs(admin, [first]);
    await screen.findByText(text.total(1));

    server.use(broken);
    await openFilters(user);
    await chooseOption(user, document.body, text.statusLabel, text.statuses.PENDING);
    await screen.findByText(text.loadFailed);
    // Back to a filter already loaded: its rows show at once, and reloading them fails.
    await openFilters(user);
    await chooseOption(user, document.body, text.statusLabel, text.allStatuses);

    await waitFor(() => {
      expect(screen.getByText('INV/2026/03/0001')).toBeInTheDocument();
      expect(screen.getByText(text.loadFailed)).toBeInTheDocument();
    });
    expect(
      screen.getByRole('button', { name: (name) => name.endsWith(messages.retry) }),
    ).toBeInTheDocument();
  });
});
