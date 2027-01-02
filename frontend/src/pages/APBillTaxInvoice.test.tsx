import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';

import type { APBill } from '../lib/api/client';
import { formatDate, formatDateTime } from '../lib/dates';
import { messages } from '../lib/messages';
import { apBills, cycleText } from '../lib/sourceDocuments';
import { admin, signedInAs, without } from '../test/auth';
import { chooseAction, moreActions } from '../test/cycle';
import { typeDate } from '../test/date';
import { apBill } from '../test/documents';
import { renderApp } from '../test/renderApp';
import { expectRequired } from '../test/required';
import { http, server } from '../test/server';
import { answer } from '../test/unsavedChanges';

const text = messages.apBills;
const cycle = cycleText(apBills);
const number = '04002600000012345';
const taxInvoice: APBill['tax_invoice'] = {
  number,
  date: '2026-03-12',
  first_date: '2026-03-12',
  recorded_at: '2026-03-12T03:00:00Z',
  recorded_by: { id: admin.id, email: admin.email, name: admin.name },
};

async function openDetail(bill: APBill, me = admin) {
  server.use(
    signedInAs(me),
    http.get('/api/v1/ap-bills/{apBillId}', ({ response }) => response(200).json(bill)),
  );
  renderApp(`/purchasing/bills/${bill.id}`);
  await screen.findByRole('heading', {
    name: cycle.detailTitle(bill.number ?? bill.draft_code),
  });
  return userEvent.setup();
}

/** The row of Dokumen terkait, named by its heading. */
const fact = (label: string) => screen.getByRole('region', { name: label });

// A bill asks for the Uang Muka of its Vendor; most here have none.
beforeEach(() => {
  server.use(
    http.get('/api/v1/ap-bills/open-deposits', ({ response }) => response(200).json({ items: [] })),
  );
});

describe('Catat Faktur Pajak pada Tagihan Vendor', () => {
  it('mencatat nomor dan tanggal dari dialog lalu menampilkannya beserta pencatatnya', async () => {
    const sent: { id: string; body: unknown }[] = [];
    server.use(
      http.put('/api/v1/ap-bills/{apBillId}/tax-invoice', async ({ request, params, response }) => {
        sent.push({ id: params.apBillId, body: await request.json() });
        return response(200).json(apBill.posted({ tax_invoice: taxInvoice }));
      }),
    );
    const user = await openDetail(apBill.posted());
    expect(fact(text.taxInvoiceColumn)).toHaveTextContent(text.taxInvoiceMissing);

    await user.click(screen.getByRole('button', { name: text.recordTaxInvoice }));
    const dialog = await screen.findByRole('dialog', { name: text.recordTaxInvoice });
    expectRequired(dialog, [text.taxInvoiceNumberLabel, text.taxInvoiceDateLabel]);
    await user.type(within(dialog).getByLabelText(text.taxInvoiceNumberLabel), number);
    await typeDate(user, within(dialog).getByLabelText(text.taxInvoiceDateLabel), '12/3/2026');
    await user.click(within(dialog).getByRole('button', { name: text.saveTaxInvoice }));

    await waitFor(() => {
      expect(fact(text.taxInvoiceColumn)).toHaveTextContent(number);
    });
    expect(fact(text.taxInvoiceColumn)).toHaveTextContent(formatDate('2026-03-12'));
    expect(fact(text.taxInvoiceColumn)).toHaveTextContent(
      `${text.taxInvoiceRecordedLabel}: ${text.taxInvoiceRecordedBy(formatDateTime('2026-03-12T03:00:00Z'), admin.name)}`,
    );
    expect(sent).toEqual([{ id: apBill.posted().id, body: { number, date: '2026-03-12' } }]);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('mengganti nomor yang tercatat dari Aksi lain, dengan isian yang sekarang', async () => {
    const user = await openDetail(apBill.posted({ tax_invoice: taxInvoice }));
    expect(screen.queryByRole('button', { name: text.recordTaxInvoice })).not.toBeInTheDocument();

    await chooseAction(user, text.recordTaxInvoice);
    const dialog = await screen.findByRole('dialog', { name: text.recordTaxInvoice });

    expect(within(dialog).getByLabelText(text.taxInvoiceNumberLabel)).toHaveValue(number);
    await user.click(within(dialog).getByRole('button', { name: text.cancelTaxInvoice }));
    await waitFor(() => {
      expect(dialog).not.toBeInTheDocument();
    });
  });

  it('bertanya sebelum nomor yang diketik hilang', async () => {
    const user = await openDetail(apBill.posted());
    await user.click(screen.getByRole('button', { name: text.recordTaxInvoice }));
    const dialog = await screen.findByRole('dialog', { name: text.recordTaxInvoice });
    await user.type(within(dialog).getByLabelText(text.taxInvoiceNumberLabel), '0400');

    await user.click(within(dialog).getByRole('button', { name: text.cancelTaxInvoice }));
    await answer(user, 'stay');

    expect(within(dialog).getByLabelText(text.taxInvoiceNumberLabel)).toHaveValue('0400');
  });

  it.each([
    ['tagihan yang belum diposting', apBill.submitted(), admin],
    ['tanpa izin mencatatnya', apBill.posted(), without(admin, 'vendor_tax_invoice.update')],
  ])('tidak menawarkannya pada %s', async (_, bill, me) => {
    const user = await openDetail(bill, me);

    expect(screen.queryByRole('button', { name: text.recordTaxInvoice })).not.toBeInTheDocument();
    expect(await moreActions(user)).not.toContain(text.recordTaxInvoice);
  });

  it('menawarkannya di Aksi lain, bukan sebagai tombol, pada tagihan tanpa PPN', async () => {
    const user = await openDetail(apBill.posted({ total_ppn: '0' }));

    expect(screen.queryByRole('button', { name: text.recordTaxInvoice })).not.toBeInTheDocument();
    expect(await moreActions(user)).toContain(text.recordTaxInvoice);
  });

  it('tidak menyebut Faktur Pajak pada tagihan tanpa PPN yang tidak mencatatnya', async () => {
    await openDetail(apBill.posted({ total_ppn: '0' }));

    expect(screen.queryByText(text.taxInvoiceColumn)).not.toBeInTheDocument();
  });
});

describe('Faktur Pajak Vendor yang terlambat', () => {
  it('tidak diperingatkan: keterlambatannya milik Vendor', async () => {
    const user = await openDetail(
      apBill.posted({
        tax_invoice: { ...taxInvoice, date: '2026-12-01', first_date: '2026-12-01' },
      }),
    );
    expect(fact(text.taxInvoiceColumn)).not.toHaveTextContent(/denda|tidak dibuat/);

    await chooseAction(user, text.recordTaxInvoice);
    const dialog = await screen.findByRole('dialog', { name: text.recordTaxInvoice });
    expect(dialog).not.toHaveTextContent(/denda|tidak dibuat/);
  });
});
