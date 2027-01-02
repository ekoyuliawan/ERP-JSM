import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';

import type { InvoiceHandover } from '../lib/api/client';
import { formatDateTime } from '../lib/dates';
import { messages } from '../lib/messages';
import { admin, salesInvoiceReader, signedInAs } from '../test/auth';
import { chooseAction } from '../test/cycle';
import { typeDate } from '../test/date';
import {
  awaitingHandover,
  handedInvoice,
  handoverId,
  receivedHandover,
} from '../test/invoiceHandover';
import { renderApp } from '../test/renderApp';
import { http, server } from '../test/server';

const text = messages.invoiceHandovers;

// What the server holds, read again after every change.
let held: InvoiceHandover = awaitingHandover();

function store(handover: InvoiceHandover): InvoiceHandover {
  held = handover;
  return handover;
}

async function open(handover = awaitingHandover(), me = admin) {
  store(handover);
  server.use(
    signedInAs(me),
    http.get('/api/v1/invoice-handovers/{invoiceHandoverId}', ({ response }) =>
      response(200).json(held),
    ),
  );
  renderApp(`/sales/invoice-handovers/${handoverId}`);
  await screen.findByRole('heading', { name: text.detailTitle(handover.number) });
}

describe('Rincian Tanda Terima Faktur', () => {
  it('dijawab Bantuan dengan pertanyaan tentang Tanda Terima', async () => {
    await open();

    await userEvent.setup().keyboard('?');

    const panel = screen.getByRole('complementary', { name: messages.help.title });
    for (const { question } of messages.help.handover) {
      expect(within(panel).getByText(question)).toBeInTheDocument();
    }
  });

  it('menampilkan faktur yang diserahkan, dengan tautan ke fakturnya dan cetakannya', async () => {
    await open();

    expect(screen.getByRole('link', { name: handedInvoice.number })).toHaveAttribute(
      'href',
      `/sales/invoices/${handedInvoice.id}`,
    );
    expect(screen.getByRole('link', { name: messages.reports.print })).toHaveAttribute(
      'href',
      `/print/sales/invoice-handovers/${handoverId}`,
    );
    expect(screen.getAllByText(text.notReceived).length).toBeGreaterThan(0);
  });

  it('menyebut jenis tiap dokumen dan menautkan uang muka ke halamannya', async () => {
    await open(
      awaitingHandover({
        invoices: [
          handedInvoice,
          {
            ...handedInvoice,
            id: '0190f1d2-0000-7000-8000-00000000f003',
            kind: 'CUSTOMER_DEPOSIT',
            number: 'UMP/2026/03/0001',
          },
        ],
      }),
    );

    expect(screen.getByRole('cell', { name: text.kind.CUSTOMER_DEPOSIT })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'UMP/2026/03/0001' })).toHaveAttribute(
      'href',
      '/sales/deposits/0190f1d2-0000-7000-8000-00000000f003',
    );
  });

  it('menandai faktur yang di-Void sebagai Batal', async () => {
    await open(
      awaitingHandover({ invoices: [{ ...handedInvoice, status: 'VOIDED' }], total: '0' }),
    );

    expect(screen.getByText(text.voidedInvoice)).toBeInTheDocument();
  });

  it('menulis Jejak Dokumen sebagai nama langkah, waktunya, lalu nama Usernya', async () => {
    await open(receivedHandover());

    const trail = within(screen.getByRole('region', { name: 'Jejak Dokumen' }));
    expect(trail.getAllByRole('listitem').map((step) => step.textContent)).toEqual([
      `${text.createdLabel}${formatDateTime('2026-03-15T02:00:00Z')}${admin.name}`,
      `${text.receivedLabel}${formatDateTime('2026-03-17T03:00:00Z')}${admin.name}`,
    ]);
  });

  it('menjudulkan dialog koreksi "Koreksi penerimaan <nomor>" dan menutupnya dengan Batal', async () => {
    const user = userEvent.setup();
    await open(receivedHandover());

    await user.click(screen.getByRole('button', { name: text.correctReceipt }));

    const dialog = await screen.findByRole('dialog', {
      name: text.correctTitle('TTF/2026/03/0001'),
    });
    expect(within(dialog).getByRole('button', { name: text.receiptCancel })).toBeInTheDocument();
    expect(within(dialog).queryByText(text.dialogClose)).not.toBeInTheDocument();
  });

  it('menutup dialog Catat penerimaan dengan Batal juga', async () => {
    const user = userEvent.setup();
    await open();

    await user.click(screen.getByRole('button', { name: text.recordReceipt }));

    const dialog = await screen.findByRole('dialog', {
      name: text.receiptTitle('TTF/2026/03/0001'),
    });
    await user.click(within(dialog).getByRole('button', { name: text.receiptCancel }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
  });

  it('mencatat penerimaan dengan nama penerima, tanggal, dan versinya', async () => {
    const user = userEvent.setup();
    const sent: unknown[] = [];
    server.use(
      http.post(
        '/api/v1/invoice-handovers/{invoiceHandoverId}/receipt',
        async ({ request, response }) => {
          sent.push(await request.json());
          return response(200).json(store(receivedHandover()));
        },
      ),
    );
    await open();

    await user.click(screen.getByRole('button', { name: text.recordReceipt }));
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByRole('textbox', { name: text.recipientLabel }), 'Ibu Rina');
    await typeDate(user, within(dialog).getByLabelText(text.receivedDateLabel), '17/03/2026');
    await user.click(within(dialog).getByRole('button', { name: text.receiptSubmit }));

    expect(await screen.findByText(text.received)).toBeInTheDocument();
    expect(sent).toEqual([{ recipient_name: 'Ibu Rina', received_date: '2026-03-17', version: 1 }]);
    expect(screen.getByRole('button', { name: text.correctReceipt })).toBeInTheDocument();
  });

  it('meminta nama penerima sebelum mengirim', async () => {
    const user = userEvent.setup();
    await open();

    await user.click(screen.getByRole('button', { name: text.recordReceipt }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: text.receiptSubmit }));

    expect(await within(dialog).findByText(text.recipientRequired)).toBeInTheDocument();
  });

  it('membatalkan dengan alasan, lalu tidak menawarkan penerimaan lagi', async () => {
    const user = userEvent.setup();
    const sent: unknown[] = [];
    server.use(
      http.post(
        '/api/v1/invoice-handovers/{invoiceHandoverId}/cancel',
        async ({ request, response }) => {
          sent.push(await request.json());
          return response(200).json(
            store(
              awaitingHandover({
                status: 'CANCELLED',
                version: 2,
                cancellation: {
                  reason: 'Salah pelanggan',
                  cancelled_by: { id: admin.id, name: admin.name, email: admin.email },
                  cancelled_at: '2026-03-16T02:00:00Z',
                },
              }),
            ),
          );
        },
      ),
    );
    await open();

    await chooseAction(user, text.cancel);
    const dialog = await screen.findByRole('dialog');
    const reason = within(dialog).getByRole('textbox', { name: text.cancelReasonLabel });
    expect(within(dialog).getByText(text.dialogClose)).toBeInTheDocument();
    // The dialog takes the focus to its first input a moment after it opens.
    await waitFor(() => {
      expect(reason).toHaveFocus();
    });
    await user.type(reason, 'Salah pelanggan');
    expect(reason).toHaveValue('Salah pelanggan');
    await user.click(within(dialog).getByRole('button', { name: text.confirmCancel }));

    expect(await screen.findByText(text.cancelled)).toBeInTheDocument();
    expect(sent).toEqual([{ reason: 'Salah pelanggan', version: 1 }]);
    expect(screen.queryByRole('button', { name: text.recordReceipt })).not.toBeInTheDocument();
  });

  it('memberi tahu bila datanya sudah diubah orang lain', async () => {
    const user = userEvent.setup();
    server.use(
      http.post('/api/v1/invoice-handovers/{invoiceHandoverId}/receipt', ({ response }) =>
        response.untyped(
          HttpResponse.json(
            { title: 'Conflict', status: 409, code: 'VERSION_CONFLICT' },
            { status: 409, headers: { 'Content-Type': 'application/problem+json' } },
          ),
        ),
      ),
    );
    await open(receivedHandover());

    await user.click(screen.getByRole('button', { name: text.correctReceipt }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: text.receiptSubmit }));

    expect(await within(dialog).findByText(text.conflict)).toBeInTheDocument();
  });

  it('tidak menawarkan perubahan kepada yang hanya boleh membaca', async () => {
    await open(awaitingHandover(), {
      ...salesInvoiceReader,
      permissions: ['invoice_handover.read'],
    });

    expect(screen.queryByRole('button', { name: text.recordReceipt })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: text.moreActions })).not.toBeInTheDocument();
    // Without sales_invoice.read the number is not a link.
    await waitFor(() => {
      expect(screen.queryByRole('link', { name: handedInvoice.number })).not.toBeInTheDocument();
    });
  });
});
