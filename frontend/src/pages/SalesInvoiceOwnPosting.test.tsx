import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import type { Me, SalesInvoice } from '../lib/api/client';
import { cycleText, salesInvoices } from '../lib/sourceDocuments';
import { admin, signedInAs } from '../test/auth';
import { salesInvoice } from '../test/documents';
import { pagesWithoutData } from '../test/menu';
import { renderApp } from '../test/renderApp';
import { http, server } from '../test/server';

const cycle = cycleText(salesInvoices);

/** The invoice `admin` submitted, and one somebody else did. */
const own = salesInvoice.submitted({}, { submittedBy: admin });
const someoneElse = { ...admin, id: '0190f1d2-7a3b-7c4d-8e5f-6a7b8c9d0b01', name: 'Rina' };
const theirs = salesInvoice.submitted({}, { submittedBy: someoneElse });

const forbidding: Me = { ...admin, forbid_posting_own_submission: true };

async function openAs(viewer: Me, invoice: SalesInvoice) {
  server.use(
    signedInAs(viewer),
    http.get('/api/v1/sales-invoices/{salesInvoiceId}', ({ response }) =>
      response(200).json(invoice),
    ),
    pagesWithoutData,
  );
  renderApp(`/sales/invoices/${invoice.id}`);
  await screen.findByRole('heading', { name: cycle.detailTitle(invoice.draft_code) });
}

const button = (name: string) => screen.queryByRole('button', { name });

describe('Posting ajuan sendiri pada Faktur Penjualan', () => {
  it('tidak menawarkan Posting kepada pengajunya, dan mengatakan sebabnya', async () => {
    await openAs(forbidding, own);

    expect(button(cycle.post)).not.toBeInTheDocument();
    expect(screen.getByText(cycle.ownPostingNote)).toBeInTheDocument();
    expect(button(cycle.returnToDraft)).toBeInTheDocument();
  });

  it('menawarkan Posting atas ajuan orang lain', async () => {
    await openAs(forbidding, theirs);

    expect(button(cycle.post)).toBeInTheDocument();
    expect(screen.queryByText(cycle.ownPostingNote)).not.toBeInTheDocument();
  });

  it('tidak berubah selama pengaturannya mati', async () => {
    await openAs(admin, own);

    expect(button(cycle.post)).toBeInTheDocument();
    expect(screen.queryByText(cycle.ownPostingNote)).not.toBeInTheDocument();
  });

  it('mengatakan keduanya bila ajuan sendiri juga masih menunggu persetujuan', async () => {
    await openAs(
      forbidding,
      salesInvoice.submitted({ approval_state: 'WAITING' }, { submittedBy: admin }),
    );

    expect(button(cycle.post)).not.toBeInTheDocument();
    expect(button(cycle.approve)).not.toBeInTheDocument();
    expect(screen.getByText(cycle.ownApprovalNote)).toBeInTheDocument();
    expect(screen.getByText(cycle.ownPostingNote)).toBeInTheDocument();
  });
});
