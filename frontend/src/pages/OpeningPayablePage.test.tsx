import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import type { OpeningPayable } from '../lib/api/client';
import { messages } from '../lib/messages';
import { cycleText, openingPayables } from '../lib/sourceDocuments';
import { admin, openingPayableReader, signedInAs } from '../test/auth';
import { amountText } from '../test/amount';
import { openingPayable } from '../test/documents';
import { renderApp } from '../test/renderApp';
import { http, server } from '../test/server';
import { figure } from '../test/sheet';

const text = messages.openingPayables;
const cycle = cycleText(openingPayables);
const documentId = openingPayable.draft().id;

function lineRow(billNumber: string): HTMLElement {
  const tr = screen.getByText(billNumber).closest('tr');
  if (tr === null) {
    throw new Error(`no line ${billNumber}`);
  }
  return tr;
}

async function open(document: OpeningPayable, me = admin) {
  server.use(
    signedInAs(me),
    http.get('/api/v1/opening-payables/{openingPayableId}', ({ response }) =>
      response(200).json(document),
    ),
  );
  renderApp(`/purchasing/opening-payables/${documentId}`);
  await screen.findByRole('heading', {
    name: cycle.detailTitle(document.number ?? document.draft_code),
  });
}

/** Posted, with its first old bill paid in part and its second in full by one Pembayaran Vendor. */
function paid(): OpeningPayable {
  const posted = openingPayable.posted();
  const payment = {
    vendor_payment_id: '0190f1d2-0000-7000-8000-00000000b101',
    number: 'PV/BCA/2026/01/0001',
    document_date: '2026-01-15',
  };
  return {
    ...posted,
    lines: posted.lines.map((line, index) => ({
      ...line,
      settlement:
        index === 0
          ? {
              outstanding: '3320000',
              status: 'PARTIAL',
              pending_payments: [],
              payments: [{ ...payment, settled: '10000000' }],
            }
          : {
              outstanding: '0',
              status: 'PAID',
              pending_payments: [],
              payments: [{ ...payment, settled: '5000000.5' }],
            },
    })),
  };
}

describe('Detail Saldo Awal Utang', () => {
  it('menampilkan tanggal, setiap tagihan lama dengan Vendornya, dan total', async () => {
    await open(openingPayable.draft({ notes: 'Go-live Januari' }));

    expect(screen.getByText('1 Jan 2026')).toBeInTheDocument();
    expect(screen.getByText('Go-live Januari')).toBeInTheDocument();
    const first = within(lineRow('LAMA-0412'));
    expect(first.getByText('MT-01 — PT Mitra Teknik')).toBeInTheDocument();
    expect(first.getByText(`${text.billDateLabel}: 20 Nov 2025`)).toBeInTheDocument();
    expect(first.getByText('20 Des 2025')).toBeInTheDocument();
    expect(first.getByText(amountText('13.320.000,00'))).toBeInTheDocument();
    expect(figure(text.totalLabel)).toHaveTextContent('18.320.000,50');
    expect(figure(text.lineCountLabel)).toHaveTextContent('2');
    expect(figure(text.currentLabel)).not.toBeInTheDocument();
  });

  it('menampilkan sisa tiap tagihan lama dan Pembayaran Vendor yang melunasinya', async () => {
    await open(paid());

    expect(figure(text.currentLabel)).toHaveTextContent('3.320.000,00');
    const first = within(lineRow('LAMA-0412'));
    expect(first.getByText(amountText('3.320.000,00'))).toBeInTheDocument();
    expect(first.getByText(messages.settlement.status.PARTIAL)).toBeInTheDocument();
    const related = within(screen.getByRole('region', { name: messages.vendorPayments.title }));
    // Each payment once, with what it paid of this document.
    expect(related.getByRole('link', { name: 'PV/BCA/2026/01/0001' })).toHaveAttribute(
      'href',
      '/purchasing/payments/0190f1d2-0000-7000-8000-00000000b101',
    );
    expect(related.getByText(amountText('15.000.000,50'))).toBeInTheDocument();
    expect(
      related.getByText(messages.settlement.paidOf('LAMA-0412', '10.000.000,00')),
    ).toBeInTheDocument();
  });

  it('menyebut Pembayaran Vendor yang diajukan beserta tagihan lama yang akan dibayarnya', async () => {
    const posted = paid();
    const claim = {
      vendor_payment_id: '0190f1d2-0000-7000-8000-00000000b102',
      draft_code: 'DRAFT-0031',
      approved: false,
      settled: '1000000',
    };
    await open({
      ...posted,
      lines: posted.lines.map((line, index) =>
        index === 0 && line.settlement
          ? { ...line, settlement: { ...line.settlement, pending_payments: [claim] } }
          : line,
      ),
    });

    const related = within(screen.getByRole('region', { name: messages.vendorPayments.title }));
    expect(related.getByRole('link', { name: 'DRAFT-0031' })).toHaveAttribute(
      'href',
      '/purchasing/payments/0190f1d2-0000-7000-8000-00000000b102',
    );
    // What it would pay, and of which old bill.
    const item = related
      .getAllByRole('listitem')
      .find((each) => within(each).queryByText('DRAFT-0031'));
    if (item === undefined) {
      throw new Error('no entry DRAFT-0031');
    }
    const entry = within(item);
    expect(entry.getByText(amountText('1.000.000,00'))).toBeInTheDocument();
    expect(entry.getByText('LAMA-0412')).toBeInTheDocument();
  });

  it('tidak menawarkan ubah kepada User tanpa opening_payable.create', async () => {
    await open(openingPayable.draft(), openingPayableReader);

    expect(screen.queryByRole('link', { name: cycle.edit })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: cycle.submit })).not.toBeInTheDocument();
  });
});
