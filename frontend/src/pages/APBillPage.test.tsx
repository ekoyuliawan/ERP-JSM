import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import type { APBill } from '../lib/api/client';
import { messages } from '../lib/messages';
import { apBills, cycleText } from '../lib/sourceDocuments';
import { amountText } from '../test/amount';
import { admin, signedInAs } from '../test/auth';
import { apBill } from '../test/documents';
import { renderApp } from '../test/renderApp';
import { http, server } from '../test/server';
import { figure, head } from '../test/sheet';

const text = messages.apBills;
const cycle = cycleText(apBills);

function open(bill: APBill) {
  server.use(
    signedInAs(admin),
    http.get('/api/v1/ap-bills/{apBillId}', ({ response }) => response(200).json(bill)),
  );
  renderApp(`/purchasing/bills/${bill.id}`);
}

describe('Detail Tagihan Vendor', () => {
  it('memimpin dengan Utang ke Vendor dan menampilkan Vendor, baris, dan totalnya', async () => {
    open(apBill.draft());
    await screen.findByRole('heading', { name: cycle.detailTitle('DRAFT-0001') });

    expect(figure(text.netPayableLabel)).toHaveTextContent('10.900.000,00');
    expect(head().getByText('MT-01 — PT Mitra Teknik')).toBeInTheDocument();
    expect(screen.getByText(`${text.billedNpwpLabel} 0098765432101000`)).toBeInTheDocument();
    const row = screen.getByText('Jasa pemeliharaan').closest('tr');
    if (row === null) {
      throw new Error('no line of the bill');
    }
    // The line says what is withheld from it, beside its DPP and PPN.
    expect(within(row).getByText(text.pph23Label)).toBeInTheDocument();
    expect(within(row).getByText(amountText('200.000,00'))).toBeInTheDocument();
    for (const [label, amount] of [
      [text.totalLabel, '11.100.000,00'],
      [text.totalPph23Label, '200.000,00'],
    ] as const) {
      expect(screen.getByRole('status', { name: label })).toHaveTextContent(amount);
    }
    expect(screen.queryByText(text.duplicateTitle)).not.toBeInTheDocument();
  });

  it('memperingatkan nomor tagihan yang sama dengan tautan ke tagihan lainnya', async () => {
    const other = '0190f1d2-0000-7000-8000-00000000b009';
    open(apBill.draft({ duplicates: [{ id: other, draft_code: 'DRAFT-0009', status: 'DRAFT' }] }));

    const alert = await screen.findByRole('alert');

    expect(alert).toHaveTextContent(text.duplicateTitle);
    expect(within(alert).getByRole('link')).toHaveAttribute('href', `/purchasing/bills/${other}`);
  });
});
