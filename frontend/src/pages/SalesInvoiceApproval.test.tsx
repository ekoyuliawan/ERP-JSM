import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';

import type { Me, SalesInvoice, SalesInvoiceSummary } from '../lib/api/client';
import { formatDate } from '../lib/dates';
import { messages } from '../lib/messages';
import { cycleText, salesInvoices } from '../lib/sourceDocuments';
import { admin, salesInvoiceReader, signedInAs } from '../test/auth';
import { salesInvoice } from '../test/documents';
import { budi, idr, noListSummary } from '../test/fixtures';
import { pagesWithoutData } from '../test/menu';
import { renderApp } from '../test/renderApp';
import { http, server } from '../test/server';
import { trailStep } from '../test/trail';

const cycle = cycleText(salesInvoices);

function userWith(name: string, id: string, permissions: Me['permissions']): Me {
  return {
    ...salesInvoiceReader,
    id: `0190f1d2-7a3b-7c4d-8e5f-6a7b8c9d0${id}`,
    email: `${name.toLowerCase()}@jsm.co.id`,
    name,
    permissions,
  };
}

const head = userWith('Pimpinan', 'a01', ['sales_invoice.read', 'sales_invoice.approve']);
const poster = userWith('Finance', 'a02', ['sales_invoice.read', 'sales_invoice.post']);
const submitter = userWith('Staf', 'a03', [
  'sales_invoice.read',
  'sales_invoice.submit',
  'sales_invoice.approve',
]);

const waiting = salesInvoice.submitted({ approval_state: 'WAITING' }, { submittedBy: submitter });
const approvedAt = '2026-03-11T05:00:00Z';
const approved: SalesInvoice = {
  ...waiting,
  approval_state: 'APPROVED',
  version: waiting.version + 1,
  trail: {
    ...waiting.trail,
    updated_at: approvedAt,
    updated_by: head,
    approved_at: approvedAt,
    approved_by: { id: head.id, email: head.email, name: head.name },
  },
};
const number = waiting.draft_code;

/** Serves the invoice as `viewer` sees it, approving it the way the server does. */
async function openAs(viewer: Me, first: SalesInvoice = waiting) {
  let current = first;
  const sent: unknown[] = [];
  server.use(
    signedInAs(viewer),
    http.get('/api/v1/sales-invoices/{salesInvoiceId}', ({ response }) =>
      response(200).json(current),
    ),
    http.post('/api/v1/sales-invoices/{salesInvoiceId}/approve', async ({ request, response }) => {
      sent.push(await request.json());
      current = approved;
      return response(200).json(current);
    }),
    pagesWithoutData,
  );
  const user = userEvent.setup();
  renderApp(`/sales/invoices/${first.id}`);
  await screen.findByRole('heading', { name: cycle.detailTitle(number) });
  return { user, sent };
}

const button = (name: string) => screen.queryByRole('button', { name });

describe('Persetujuan pada Faktur Penjualan', () => {
  it('memberi penyetuju tombol Setujui yang bertanya dulu, lalu tetap di faktur itu', async () => {
    const { user, sent } = await openAs(head);
    expect(button(cycle.post)).not.toBeInTheDocument();
    expect(button(cycle.returnToDraft)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: cycle.approve }));
    const question = within(await screen.findByRole('tooltip'));
    expect(question.getByText(cycle.approveConfirm(number))).toBeInTheDocument();
    expect(question.getByText(/PT Sinar Jaya/)).toBeInTheDocument();
    expect(question.getByText(formatDate(waiting.invoice_date))).toBeInTheDocument();
    expect(question.getByText(/13\.320\.000/)).toBeInTheDocument();
    expect(sent).toEqual([]);

    await user.click(question.getByRole('button', { name: cycle.confirmApprove }));

    expect(await screen.findByText(cycle.approved)).toBeInTheDocument();
    expect(sent).toEqual([{ version: waiting.version }]);
    expect(screen.getByRole('heading', { name: cycle.detailTitle(number) })).toBeInTheDocument();
    expect(button(cycle.approve)).not.toBeInTheDocument();
    expect(trailStep(cycle.approvedLabel)).toHaveTextContent(head.name);
  });

  it('mengatakan mengapa server menolak Setujui', async () => {
    const reason = 'Faktur Penjualan tidak diwajibkan disetujui di Persetujuan Dokumen';
    const { user } = await openAs(head);
    server.use(
      http.post('/api/v1/sales-invoices/{salesInvoiceId}/approve', ({ response }) =>
        response(422).json({
          type: 'about:blank',
          title: 'Unprocessable Entity',
          status: 422,
          code: 'APPROVAL_NOT_REQUIRED',
          errors: [{ field: 'status', message: reason }],
        }),
      ),
    );

    await user.click(screen.getByRole('button', { name: cycle.approve }));
    const question = within(await screen.findByRole('tooltip'));
    await user.click(question.getByRole('button', { name: cycle.confirmApprove }));

    expect(await screen.findByText(cycle.approveRejected)).toBeInTheDocument();
    expect(screen.getByText(reason)).toBeInTheDocument();
  });

  it('mengatakan kepada pengaju bahwa ajuannya sendiri disetujui orang lain', async () => {
    await openAs(submitter);

    expect(button(cycle.approve)).not.toBeInTheDocument();
    expect(screen.getByText(cycle.ownApprovalNote)).toBeInTheDocument();
    expect(button(cycle.returnToDraft)).toBeInTheDocument();
  });

  it('mengatakan kepada pemosting bahwa faktur masih menunggu persetujuan', async () => {
    await openAs(poster);

    expect(button(cycle.post)).not.toBeInTheDocument();
    expect(screen.getByText(cycle.waitingApprovalNote)).toBeInTheDocument();
    expect(button(cycle.returnToDraft)).toBeInTheDocument();
  });

  it('memberi pemosting tombol Posting sesudah disetujui, dengan status Disetujui', async () => {
    await openAs(poster, approved);

    expect(screen.getByRole('button', { name: cycle.post })).toBeInTheDocument();
    expect(screen.queryByText(cycle.waitingApprovalNote)).not.toBeInTheDocument();
    // In the head and in the Document Trail.
    expect(screen.getAllByText(cycle.approvedLabel)).toHaveLength(2);
    expect(screen.queryByText(messages.documentStatus.SUBMITTED, { selector: 'span' })).toBe(null);
  });

  it('tidak berubah bila faktur tidak wajib disetujui', async () => {
    await openAs(admin, salesInvoice.submitted());

    expect(screen.getByRole('button', { name: cycle.post })).toBeInTheDocument();
    expect(button(cycle.approve)).not.toBeInTheDocument();
    expect(screen.queryByText(cycle.waitingApprovalNote)).not.toBeInTheDocument();
    expect(screen.queryByText(cycle.ownApprovalNote)).not.toBeInTheDocument();
  });

  it('menyebut Disetujui di daftar untuk faktur yang sudah disetujui', async () => {
    const row = (id: string, code: string, state: SalesInvoiceSummary['approval_state']) => ({
      id: `0190f1d2-0000-7000-8000-00000000f${id}`,
      draft_code: code,
      status: 'SUBMITTED' as const,
      customer: budi,
      invoice_date: '2026-03-10',
      due_date: '2026-04-09',
      currency: idr,
      total: '13320000',
      awaiting_tax_invoice: false,
      returned: false,
      provisional: false,
      ...(state !== undefined && { approval_state: state }),
    });
    server.use(
      signedInAs(admin),
      http.get('/api/v1/sales-invoices/filter-options', ({ response }) =>
        response(200).json({ customers: [budi] }),
      ),
      http.get('/api/v1/sales-invoices', ({ response }) =>
        response(200).json({
          items: [row('001', 'DRAFT-0001', 'APPROVED'), row('002', 'DRAFT-0002', 'WAITING')],
          total: 2,
          summary: noListSummary,
        }),
      ),
    );
    renderApp('/sales/invoices');

    const of = (code: string) => screen.getByText(code).closest('tr');
    await waitFor(() => {
      expect(screen.getByText('DRAFT-0001')).toBeInTheDocument();
    });
    expect(of('DRAFT-0001')).toHaveTextContent(cycle.approvedLabel);
    expect(of('DRAFT-0002')).toHaveTextContent(messages.documentStatus.SUBMITTED);
  });
});
