import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';

import type { SalesInvoice } from '../lib/api/client';
import { formatDate, formatDateTime } from '../lib/dates';
import { messages } from '../lib/messages';
import { cycleText, salesInvoices } from '../lib/sourceDocuments';
import { asSentence } from '../lib/serverErrors';
import { typeDate } from '../test/date';
import { deferred } from '../test/deferred';
import {
  admin,
  permissionDenied,
  revocablePermissions,
  salesInvoiceReader,
  signedInAs,
  without,
} from '../test/auth';
import { chooseAction, moreActions } from '../test/cycle';
import { pagesWithoutData } from '../test/menu';
import { expectRequired } from '../test/required';
import { answer, expectNoQuestion, leave, unsavedQuestion } from '../test/unsavedChanges';
import { salesInvoice } from '../test/documents';
import { renderApp } from '../test/renderApp';
import { http, server } from '../test/server';

const text = messages.salesInvoices;
const cycle = cycleText(salesInvoices);
const invoiceId = salesInvoice.draft().id;
const number = '04002600000012345';
/** The same serial number replaced once: status code 01. */
const replacement = '04012600000012345';
const taxInvoice: SalesInvoice['tax_invoice'] = {
  number,
  date: '2026-03-12',
  first_date: '2026-03-12',
  recorded_at: '2026-03-12T03:00:00Z',
  recorded_by: { id: admin.id, email: admin.email, name: admin.name },
};

function serve(invoice: SalesInvoice) {
  return http.get('/api/v1/sales-invoices/{salesInvoiceId}', ({ response }) =>
    response(200).json(invoice),
  );
}

async function openDetail(invoice: SalesInvoice, me = admin) {
  server.use(signedInAs(me), serve(invoice));
  const { router } = renderApp(`/sales/invoices/${invoiceId}`);
  await screen.findByRole('heading', {
    name: cycle.detailTitle(invoice.number ?? invoice.draft_code),
  });
  return Object.assign(userEvent.setup(), { router });
}

async function openDialog(user: ReturnType<typeof userEvent.setup>) {
  await chooseAction(user, text.recordTaxInvoice);
  return screen.findByRole('dialog', { name: text.recordTaxInvoice });
}

describe('Catat Faktur Pajak', () => {
  it('bertanya sebelum nomor yang diketik hilang, saat ditutup dan saat halaman ditinggalkan', async () => {
    server.use(pagesWithoutData);
    const user = await openDetail(salesInvoice.posted());
    const dialog = await openDialog(user);
    const numberInput = () => within(dialog).getByLabelText(text.taxInvoiceNumberLabel);
    await user.type(numberInput(), '0400');

    await user.click(within(dialog).getByRole('button', { name: text.cancelTaxInvoice }));
    await answer(user, 'stay');
    expect(numberInput()).toHaveValue('0400');
    leave(user.router, '/sales/customers');
    await answer(user, 'stay');
    expect(numberInput()).toHaveValue('0400');
    expect(window.location.pathname).toBe(`/sales/invoices/${invoiceId}`);

    await user.click(within(dialog).getByRole('button', { name: text.cancelTaxInvoice }));
    await answer(user, 'discard');
    await waitFor(() => {
      expect(dialog).not.toBeInTheDocument();
    });
  });

  it('tidak bertanya sesudah Faktur Pajak tersimpan, juga bila perpindahan sempat ditahan', async () => {
    const held = deferred();
    server.use(
      http.put('/api/v1/sales-invoices/{salesInvoiceId}/tax-invoice', async ({ response }) => {
        await held.promise;
        return response(200).json(salesInvoice.posted({ tax_invoice: taxInvoice }));
      }),
      pagesWithoutData,
    );
    const user = await openDetail(salesInvoice.posted());
    const dialog = await openDialog(user);
    expectRequired(dialog, [text.taxInvoiceNumberLabel, text.taxInvoiceDateLabel]);
    await user.type(within(dialog).getByLabelText(text.taxInvoiceNumberLabel), number);
    await typeDate(user, within(dialog).getByLabelText(text.taxInvoiceDateLabel), '12/3/2026');
    await user.click(within(dialog).getByRole('button', { name: text.saveTaxInvoice }));
    leave(user.router, '/sales/customers');
    await unsavedQuestion();

    held.resolve();

    await waitFor(() => {
      expect(window.location.pathname).toBe('/sales/customers');
    });
    await waitFor(expectNoQuestion);
  });

  it('tidak bertanya selama Faktur Pajak yang tercatat belum diubah', async () => {
    const user = await openDetail(salesInvoice.posted({ tax_invoice: taxInvoice }));
    const dialog = await openDialog(user);
    await user.click(within(dialog).getByLabelText(text.taxInvoiceDateLabel));
    await user.tab();

    await user.click(within(dialog).getByRole('button', { name: text.cancelTaxInvoice }));

    expectNoQuestion();
    await waitFor(() => {
      expect(dialog).not.toBeInTheDocument();
    });
  });

  it('mencatat nomor dan tanggal dari dialog lalu menampilkannya beserta pencatatnya di halaman', async () => {
    const sent: { id: string; body: unknown }[] = [];
    server.use(
      http.put(
        '/api/v1/sales-invoices/{salesInvoiceId}/tax-invoice',
        async ({ request, params, response }) => {
          sent.push({ id: params.salesInvoiceId, body: await request.json() });
          return response(200).json(salesInvoice.posted({ tax_invoice: taxInvoice }));
        },
      ),
    );
    const user = await openDetail(salesInvoice.posted());
    const figure = () => screen.getByRole('region', { name: text.taxInvoiceColumn });
    expect(figure()).toHaveTextContent(text.taxInvoiceMissing);

    const dialog = await openDialog(user);
    await user.type(within(dialog).getByLabelText(text.taxInvoiceNumberLabel), number);
    await typeDate(user, within(dialog).getByLabelText(text.taxInvoiceDateLabel), '12/3/2026');
    await user.click(within(dialog).getByRole('button', { name: text.saveTaxInvoice }));

    expect(await screen.findByText(number)).toBeInTheDocument();
    expect(sent).toEqual([{ id: invoiceId, body: { number, date: '2026-03-12' } }]);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(figure()).toHaveTextContent(number);
    expect(figure()).toHaveTextContent(formatDate('2026-03-12'));
    expect(figure()).toHaveTextContent(
      `${text.taxInvoiceRecordedLabel}: ${text.taxInvoiceRecordedBy(formatDateTime(taxInvoice.recorded_at), admin.name)}`,
    );
    // The button that opened the dialog is gone with the first record: the focus stays in the page.
    expect(screen.getByRole('main')).toHaveFocus();
  });

  it('mengganti Faktur Pajak yang tercatat dengan dialog yang sudah berisi nomor dan tanggalnya', async () => {
    const user = await openDetail(salesInvoice.posted({ tax_invoice: taxInvoice }));

    const dialog = await openDialog(user);

    expect(within(dialog).getByLabelText(text.taxInvoiceNumberLabel)).toHaveValue(number);
    expect(within(dialog).getByLabelText(text.taxInvoiceDateLabel)).toHaveValue('12 Mar 2026');
  });

  it('menolak nomor yang bukan 17 angka dan tanggal kosong tanpa memanggil server', async () => {
    let called = false;
    server.use(
      http.put('/api/v1/sales-invoices/{salesInvoiceId}/tax-invoice', ({ response }) => {
        called = true;
        return response(200).json(salesInvoice.posted());
      }),
    );
    const user = await openDetail(salesInvoice.posted());

    const dialog = await openDialog(user);
    await user.type(within(dialog).getByLabelText(text.taxInvoiceNumberLabel), '040.00.26');
    await user.click(within(dialog).getByRole('button', { name: text.saveTaxInvoice }));

    expect(within(dialog).getByLabelText(text.taxInvoiceNumberLabel)).toHaveAccessibleDescription(
      text.taxInvoiceNumberInvalid,
    );
    expect(within(dialog).getByLabelText(text.taxInvoiceDateLabel)).toHaveAccessibleDescription(
      text.taxInvoiceDateRequired,
    );
    expect(called).toBe(false);
  });

  it('memfokuskan tanggal Faktur Pajak bila hanya itu yang kosong', async () => {
    const user = await openDetail(salesInvoice.posted());
    const dialog = await openDialog(user);
    await user.type(within(dialog).getByLabelText(text.taxInvoiceNumberLabel), number);

    await user.click(within(dialog).getByRole('button', { name: text.saveTaxInvoice }));

    await waitFor(() => {
      expect(within(dialog).getByLabelText(text.taxInvoiceDateLabel)).toHaveFocus();
    });
  });

  it.each([
    [
      'nomor yang sudah dipakai faktur lain',
      'sudah dicatat pada Faktur Penjualan atau Uang Muka Pelanggan lain',
    ],
    [
      'kode transaksi yang salah',
      'harus diawali 03 karena PPN Faktur Penjualan ini dipungut BUMN atau pemungut lain. Bila PPN-nya dipungut pihak lain, Void Faktur Penjualan ini lalu buat ulang',
    ],
  ])('menampilkan penolakan server di samping nomor: %s', async (_, message) => {
    server.use(
      http.put('/api/v1/sales-invoices/{salesInvoiceId}/tax-invoice', ({ response }) =>
        response(422).json({
          type: 'about:blank',
          title: 'Unprocessable Entity',
          status: 422,
          code: 'VALIDATION_FAILED',
          errors: [{ field: 'number', message }],
        }),
      ),
    );
    const user = await openDetail(salesInvoice.posted());

    const dialog = await openDialog(user);
    await user.type(within(dialog).getByLabelText(text.taxInvoiceNumberLabel), number);
    await typeDate(user, within(dialog).getByLabelText(text.taxInvoiceDateLabel), '12/3/2026');
    await user.click(within(dialog).getByRole('button', { name: text.saveTaxInvoice }));

    expect(await within(dialog).findByText(asSentence(message))).toBeInTheDocument();
    expect(screen.getByRole('dialog', { name: text.recordTaxInvoice })).toBeInTheDocument();
  });

  it('tetap terbuka dengan isiannya bila pencatatan ditolak karena Izinnya dicabut', async () => {
    const me = revocablePermissions(admin, () => without(admin, 'faktur_pajak.update'));
    server.use(
      me.handler,
      serve(salesInvoice.posted()),
      http.put('/api/v1/sales-invoices/{salesInvoiceId}/tax-invoice', ({ response }) => {
        me.revoke();
        return response.untyped(Response.json(permissionDenied, { status: 403 }));
      }),
    );
    const user = userEvent.setup();
    const { queryClient } = renderApp(`/sales/invoices/${invoiceId}`);
    await screen.findByRole('heading', {
      name: cycle.detailTitle(salesInvoice.posted().number ?? ''),
    });
    const dialog = await openDialog(user);
    await user.type(within(dialog).getByLabelText(text.taxInvoiceNumberLabel), number);
    await typeDate(user, within(dialog).getByLabelText(text.taxInvoiceDateLabel), '2026-03-12');
    await user.click(within(dialog).getByRole('button', { name: text.saveTaxInvoice }));

    expect(await within(dialog).findByText(messages.noPermission)).toBeInTheDocument();
    await waitFor(() => {
      expect(queryClient.isFetching()).toBe(0);
    });
    expect(dialog).toBeInTheDocument();
    expect(within(dialog).getByLabelText(text.taxInvoiceNumberLabel)).toHaveValue(number);
  });

  it('hanya menawarkan aksi untuk Faktur Penjualan Diposting kepada User dengan faktur_pajak.update', async () => {
    await openDetail(salesInvoice.draft());
    expect(screen.queryByRole('button', { name: text.recordTaxInvoice })).not.toBeInTheDocument();
  });

  it('tidak menawarkan aksi pada Faktur Penjualan yang di-void', async () => {
    const user = await openDetail(salesInvoice.voided({ tax_invoice: taxInvoice }));
    expect(screen.getByText(number)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: text.recordTaxInvoice })).not.toBeInTheDocument();
    expect(await moreActions(user)).not.toContain(text.recordTaxInvoice);
  });

  it('menawarkannya di Aksi lain, bukan sebagai tombol, pada faktur tanpa PPN', async () => {
    const user = await openDetail(salesInvoice.posted({ total_ppn: '0' }));

    expect(screen.queryByRole('button', { name: text.recordTaxInvoice })).not.toBeInTheDocument();
    expect(await moreActions(user)).toContain(text.recordTaxInvoice);
  });

  it('tidak menyebut Faktur Pajak belum dicatat pada faktur tanpa PPN', async () => {
    await openDetail(salesInvoice.posted({ total_ppn: '0' }));

    expect(screen.queryByText(text.taxInvoiceColumn)).not.toBeInTheDocument();
    expect(screen.queryByText(text.taxInvoiceMissing)).not.toBeInTheDocument();
  });

  it('tetap menampilkan nomor yang sudah dicatat pada faktur tanpa PPN', async () => {
    await openDetail(salesInvoice.posted({ total_ppn: '0', tax_invoice: taxInvoice }));

    expect(screen.getByRole('region', { name: text.taxInvoiceColumn })).toHaveTextContent(number);
  });

  it('tidak menawarkan aksi kepada User tanpa faktur_pajak.update', async () => {
    await openDetail(salesInvoice.posted(), salesInvoiceReader);
    expect(screen.queryByRole('button', { name: text.recordTaxInvoice })).not.toBeInTheDocument();
  });
});

describe('Faktur Pajak Pengganti', () => {
  const sentBodies = () => {
    const sent: unknown[] = [];
    server.use(
      http.put(
        '/api/v1/sales-invoices/{salesInvoiceId}/tax-invoice',
        async ({ request, response }) => {
          sent.push(await request.json());
          return response(200).json(salesInvoice.posted({ tax_invoice: taxInvoice }));
        },
      ),
    );
    return sent;
  };

  async function record(
    user: ReturnType<typeof userEvent.setup>,
    dialog: HTMLElement,
    typed: string,
    date: string,
  ) {
    const numberInput = within(dialog).getByLabelText(text.taxInvoiceNumberLabel);
    await user.clear(numberInput);
    await user.type(numberInput, typed);
    const dateInput = within(dialog).getByLabelText(text.taxInvoiceDateLabel);
    await user.clear(dateInput);
    await typeDate(user, dateInput, date);
  }

  const firstDate = (dialog: HTMLElement) =>
    within(dialog).queryByLabelText(text.taxInvoiceFirstDateLabel);

  it('meminta tanggal yang diganti bila pendahulunya tidak tercatat, lalu mengirimnya', async () => {
    const sent = sentBodies();
    const user = await openDetail(salesInvoice.posted());
    const dialog = await openDialog(user);
    expect(firstDate(dialog)).not.toBeInTheDocument();
    await record(user, dialog, replacement, '3/4/2026');
    await user.click(within(dialog).getByRole('button', { name: text.saveTaxInvoice }));

    expect(await within(dialog).findByText(text.taxInvoiceFirstDateRequired)).toBeInTheDocument();
    expectRequired(dialog, [text.taxInvoiceFirstDateLabel]);
    const replaced = within(dialog).getByLabelText(text.taxInvoiceFirstDateLabel);
    await typeDate(user, replaced, '4/4/2026');
    await user.click(within(dialog).getByRole('button', { name: text.saveTaxInvoice }));
    expect(await within(dialog).findByText(text.taxInvoiceFirstDateAfter)).toBeInTheDocument();
    expect(sent).toEqual([]);

    await user.clear(replaced);
    await typeDate(user, replaced, '12/3/2026');
    await user.click(within(dialog).getByRole('button', { name: text.saveTaxInvoice }));
    await waitFor(() => {
      expect(sent).toEqual([{ number: replacement, date: '2026-04-03', first_date: '2026-03-12' }]);
    });
  });

  it('tidak meminta tanggal yang diganti bila nomor yang digantikannya tercatat', async () => {
    const sent = sentBodies();
    const user = await openDetail(salesInvoice.posted({ tax_invoice: taxInvoice }));
    const dialog = await openDialog(user);
    await record(user, dialog, replacement, '3/4/2026');
    expect(firstDate(dialog)).not.toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: text.saveTaxInvoice }));

    await waitFor(() => {
      expect(sent).toEqual([{ number: replacement, date: '2026-04-03' }]);
    });
  });

  it('tidak membawa tanggal Faktur Pajak sebelumnya ke nomor seri lain', async () => {
    const sent = sentBodies();
    const user = await openDetail(
      salesInvoice.posted({
        tax_invoice: { ...taxInvoice, number: replacement, date: '2026-04-03' },
      }),
    );
    const dialog = await openDialog(user);
    await record(user, dialog, '04012600000067890', '3/4/2026');
    expect(within(dialog).getByLabelText(text.taxInvoiceFirstDateLabel)).toHaveValue('');
    await user.click(within(dialog).getByRole('button', { name: text.saveTaxInvoice }));

    expect(await within(dialog).findByText(text.taxInvoiceFirstDateRequired)).toBeInTheDocument();
    expect(sent).toEqual([]);
  });

  it('menampilkan tanggal yang diganti, dan membetulkannya saat nomor yang sama dicatat lagi', async () => {
    const sent = sentBodies();
    const recorded = {
      ...taxInvoice,
      number: replacement,
      date: '2026-04-03',
      first_date: '2026-03-12',
    };
    const user = await openDetail(salesInvoice.posted({ tax_invoice: recorded }));
    expect(screen.getByRole('region', { name: text.taxInvoiceColumn })).toHaveTextContent(
      text.taxInvoiceReplaces(formatDate('2026-03-12')),
    );
    const dialog = await openDialog(user);
    const replaced = within(dialog).getByLabelText(text.taxInvoiceFirstDateLabel);
    expect(replaced).toHaveValue('');
    expect(dialog).toHaveTextContent(text.taxInvoiceFirstDateKept(formatDate('2026-03-12')));
    await typeDate(user, replaced, '2/3/2026');
    await user.click(within(dialog).getByRole('button', { name: text.saveTaxInvoice }));

    await waitFor(() => {
      expect(sent).toEqual([{ number: replacement, date: '2026-04-03', first_date: '2026-03-02' }]);
    });
  });
});

describe('Peringatan Faktur Pajak terlambat', () => {
  const recordedOn = (date: string, firstDate = date) => ({
    ...taxInvoice,
    date,
    first_date: firstDate,
  });
  const warnings = (date: string) => [
    text.taxInvoiceLate(formatDate(date)),
    text.taxInvoiceLapsed(formatDate(date)),
  ];
  const region = () => screen.getByRole('region', { name: text.taxInvoiceColumn });

  it.each([
    ['tanggal faktur itu sendiri', '2026-03-10', '2026-03-10', undefined],
    ['lebih awal', '2026-03-10', '2026-02-27', undefined],
    ['hari terakhir bulan itu', '2026-03-10', '2026-03-31', undefined],
    ['tanggal 1 bulan berikutnya', '2026-03-31', '2026-04-01', 0],
    ['tepat 3 bulan', '2026-03-10', '2026-06-10', 0],
    ['3 bulan lebih sehari', '2026-03-10', '2026-06-11', 1],
    ['akhir Februari sesudah 30 November', '2026-11-30', '2027-02-28', 0],
    ['1 Maret sesudah 30 November', '2026-11-30', '2027-03-01', 1],
  ])('di halaman: %s', async (_, invoiceDate, date, level) => {
    await openDetail(
      salesInvoice.posted({ invoice_date: invoiceDate, tax_invoice: recordedOn(date) }),
    );

    warnings(invoiceDate).forEach((warning, i) => {
      if (i === level) {
        expect(region()).toHaveTextContent(warning);
      } else {
        expect(region()).not.toHaveTextContent(warning);
      }
    });
  });

  it('memakai tanggal Faktur Pajak yang diganti, bukan tanggal Penggantinya', async () => {
    await openDetail(
      salesInvoice.posted({
        tax_invoice: { ...recordedOn('2026-07-01', '2026-03-12'), number: replacement },
      }),
    );

    warnings('2026-03-10').forEach((warning) => {
      expect(region()).not.toHaveTextContent(warning);
    });
  });

  it('tidak memperingatkan faktur yang di-void', async () => {
    await openDetail(salesInvoice.voided({ tax_invoice: recordedOn('2026-07-01') }));

    warnings('2026-03-10').forEach((warning) => {
      expect(region()).not.toHaveTextContent(warning);
    });
  });

  it('memperingatkan di dialog tanpa menahan Simpan, lalu tetap menyebutnya di halaman', async () => {
    let sent: unknown;
    server.use(
      http.put(
        '/api/v1/sales-invoices/{salesInvoiceId}/tax-invoice',
        async ({ request, response }) => {
          sent = await request.json();
          return response(200).json(salesInvoice.posted({ tax_invoice: recordedOn('2026-04-01') }));
        },
      ),
    );
    const user = await openDetail(salesInvoice.posted());
    const dialog = await openDialog(user);
    await user.type(within(dialog).getByLabelText(text.taxInvoiceNumberLabel), number);
    await typeDate(user, within(dialog).getByLabelText(text.taxInvoiceDateLabel), '1/4/2026');

    const warning = text.taxInvoiceLate(formatDate('2026-03-10'));
    expect(await within(dialog).findByText(warning, {}, { timeout: 3000 })).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: text.saveTaxInvoice }));

    await waitFor(() => {
      expect(sent).toEqual({ number, date: '2026-04-01' });
    });
    await waitFor(() => {
      expect(region()).toHaveTextContent(warning);
    });
  });

  it('sudah memperingatkan begitu dialog dibuka atas tanggal yang terlambat', async () => {
    const user = await openDetail(salesInvoice.posted({ tax_invoice: recordedOn('2026-07-01') }));

    const dialog = await openDialog(user);

    expect(
      within(dialog).getByText(text.taxInvoiceLapsed(formatDate('2026-03-10'))),
    ).toBeInTheDocument();
  });

  it('di dialog Pengganti menilai tanggal yang diganti, dan diam selama belum diisi', async () => {
    const user = await openDetail(salesInvoice.posted());
    const dialog = await openDialog(user);
    await user.type(within(dialog).getByLabelText(text.taxInvoiceNumberLabel), replacement);
    await typeDate(user, within(dialog).getByLabelText(text.taxInvoiceDateLabel), '1/7/2026');
    const warning = text.taxInvoiceLapsed(formatDate('2026-03-10'));
    const firstDate = within(dialog).getByLabelText(text.taxInvoiceFirstDateLabel);
    expect(within(dialog).queryByText(warning)).not.toBeInTheDocument();

    await typeDate(user, firstDate, '1/7/2026');
    expect(await within(dialog).findByText(warning, {}, { timeout: 3000 })).toBeInTheDocument();

    await user.clear(firstDate);
    await typeDate(user, firstDate, '12/3/2026');
    await waitFor(() => {
      expect(within(dialog).queryByText(warning)).not.toBeInTheDocument();
    });
  });
});
