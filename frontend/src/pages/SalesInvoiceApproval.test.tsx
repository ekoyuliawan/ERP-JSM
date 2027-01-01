import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HttpResponse, http as anyRequest } from 'msw';
import { describe, expect, it } from 'vitest';

import type { Me, SalesInvoice, SalesInvoiceSummary } from '../lib/api/client';
import { formatDate } from '../lib/dates';
import { messages } from '../lib/messages';
import { cycleText, salesInvoices } from '../lib/sourceDocuments';
import { admin, salesInvoiceReader, signedInAs } from '../test/auth';
import { deferred } from '../test/deferred';
import { salesInvoice } from '../test/documents';
import { budi, idr, noListSummary } from '../test/fixtures';
import { pagesWithoutData } from '../test/menu';
import { renderApp } from '../test/renderApp';
import { http, server } from '../test/server';
import { sheetArrived } from '../test/sheet';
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
  await sheetArrived();
  return { user, sent };
}

const button = (name: string) => screen.queryByRole('button', { name });

describe('Persetujuan pada Faktur Penjualan', () => {
  it('memberi penyetuju tombol Setujui yang bertanya dulu, lalu tetap di faktur itu', async () => {
    const { user, sent } = await openAs(head);
    expect(button(cycle.post)).not.toBeInTheDocument();
    expect(button(cycle.returnToDraft)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: cycle.approve }));
    const question = within(
      await screen.findByRole('dialog', { name: cycle.approveConfirm(number) }),
    );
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
    const question = within(
      await screen.findByRole('dialog', { name: cycle.approveConfirm(number) }),
    );
    await user.click(question.getByRole('button', { name: cycle.confirmApprove }));

    expect(await screen.findByText(cycle.approveRejected)).toBeInTheDocument();
    expect(screen.getByText(reason)).toBeInTheDocument();
  });

  // Two approve at the same time: the one refused already sees what the other did (#710).
  it('mengatakan yang tampil sudah versi terbaru bila keburu disetujui orang lain', async () => {
    let current = waiting;
    const { user } = await openAs(head);
    server.use(
      http.get('/api/v1/sales-invoices/{salesInvoiceId}', ({ response }) =>
        response(200).json(current),
      ),
      http.post('/api/v1/sales-invoices/{salesInvoiceId}/approve', ({ response }) => {
        current = approved;
        return response(409).json({
          type: 'about:blank',
          title: 'Conflict',
          status: 409,
          code: 'VERSION_CONFLICT',
        });
      }),
    );

    await user.click(screen.getByRole('button', { name: cycle.approve }));
    const question = within(
      await screen.findByRole('dialog', { name: cycle.approveConfirm(number) }),
    );
    await user.click(question.getByRole('button', { name: cycle.confirmApprove }));

    expect(await screen.findByText(cycle.conflictReloaded)).toBeInTheDocument();
    expect(screen.queryByText(cycle.conflict)).not.toBeInTheDocument();
    expect(trailStep(cycle.approvedLabel)).toHaveTextContent(head.name);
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

describe('Antrean menunggu persetujuan', () => {
  const queue = messages.documentQueue;
  const another = (no: number, date: string): SalesInvoice => ({
    ...waiting,
    id: `0190f1d2-0000-7000-8000-00000000e0${String(no).padStart(2, '0')}`,
    draft_code: `DRAFT-${String(no).padStart(4, '0')}`,
    invoice_date: date,
  });
  const first = another(11, '2026-03-05');
  const second = another(12, '2026-03-12');

  /** Both queues of the invoices, shared out as the server does, and approval of each. */
  function serveQueues(viewer: Me, invoices: SalesInvoice[]) {
    const documents = new Map(invoices.map((invoice) => [invoice.id, invoice]));
    const asked: string[] = [];
    server.use(
      signedInAs(viewer),
      anyRequest.get('*/api/v1/sales-invoices/:id', ({ params }) => {
        const found = documents.get(String(params.id));
        return found === undefined ? undefined : HttpResponse.json(found);
      }),
      anyRequest.post('*/api/v1/sales-invoices/:id/approve', ({ params }) => {
        const before = documents.get(String(params.id)) ?? first;
        const after: SalesInvoice = {
          ...approved,
          id: before.id,
          draft_code: before.draft_code,
          invoice_date: before.invoice_date,
        };
        documents.set(after.id, after);
        return HttpResponse.json(after);
      }),
      anyRequest.post('*/api/v1/sales-invoices/:id/return-to-draft', ({ params }) => {
        const before = documents.get(String(params.id)) ?? first;
        const after: SalesInvoice = {
          ...salesInvoice.draft(),
          id: before.id,
          draft_code: before.draft_code,
          invoice_date: before.invoice_date,
          version: before.version + 1,
        };
        documents.set(after.id, after);
        return HttpResponse.json(after);
      }),
      anyRequest.get('*/api/v1/sales-invoices', ({ request }) => {
        const wanted = new URL(request.url).searchParams.get('queue') ?? '';
        asked.push(wanted);
        const items = [...documents.values()].filter(
          ({ status, approval_state: state }) =>
            status === 'SUBMITTED' &&
            state === (wanted === 'AWAITING_APPROVAL' ? 'WAITING' : 'APPROVED'),
        );
        return HttpResponse.json({ items, total: items.length });
      }),
      pagesWithoutData,
    );
    return asked;
  }

  const open = async (invoice: SalesInvoice) => {
    renderApp(`/sales/invoices/${invoice.id}`);
    await screen.findByRole('heading', { name: cycle.detailTitle(invoice.draft_code) });
  };

  async function approve(user: ReturnType<typeof userEvent.setup>) {
    await user.click(screen.getByRole('button', { name: cycle.approve }));
    const question = within(await screen.findByRole('dialog', { name: /^Setujui / }));
    await user.click(question.getByRole('button', { name: cycle.confirmApprove }));
  }

  it('membuka yang menunggu berikutnya sesudah Setujui, lalu menyatakan antrean selesai', async () => {
    const asked = serveQueues(head, [second, first]);
    const user = userEvent.setup();
    await open(first);
    expect(await screen.findByText(queue.position(1, 2))).toBeInTheDocument();
    expect(screen.getByRole('group', { name: queue.approvalLabel })).toBeInTheDocument();

    await approve(user);

    expect(
      await screen.findByText(queue.approvedOpening(first.draft_code, second.draft_code)),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: cycle.detailTitle(second.draft_code) }),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: queue.see('faktur') })).toHaveAttribute(
      'href',
      `/sales/invoices/${first.id}`,
    );
    expect(await screen.findByText(queue.position(1, 1))).toBeInTheDocument();

    await approve(user);

    expect(await screen.findByText(queue.approvedDone(second.draft_code))).toBeInTheDocument();
    expect(screen.getByRole('link', { name: queue.toList })).toBeInTheDocument();
    expect(new Set(asked)).toEqual(new Set(['AWAITING_APPROVAL']));
  });

  async function returnWithReason(user: ReturnType<typeof userEvent.setup>) {
    await user.click(screen.getByRole('button', { name: cycle.returnToDraft }));
    const dialog = within(await screen.findByRole('dialog'));
    await user.type(
      dialog.getByRole('textbox', { name: messages.returnForm.reasonLabel }),
      'Harga belum sesuai PO',
    );
    await user.click(dialog.getByRole('button', { name: cycle.returnToDraft }));
  }

  // One queue, some approved and some sent back, without going back to Beranda (#710).
  it('membuka yang menunggu berikutnya juga sesudah Kembalikan, lalu menyatakan antrean selesai', async () => {
    const third = another(13, '2026-03-20');
    serveQueues(head, [third, second, first]);
    const user = userEvent.setup();
    await open(first);
    expect(await screen.findByText(queue.position(1, 3))).toBeInTheDocument();

    await returnWithReason(user);

    expect(
      await screen.findByText(queue.returnedOpening(first.draft_code, second.draft_code)),
    ).toBeInTheDocument();
    const title = screen.getByRole('heading', { name: cycle.detailTitle(second.draft_code) });
    await waitFor(() => {
      expect(title).toHaveFocus();
    });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: queue.see('faktur') })).toHaveAttribute(
      'href',
      `/sales/invoices/${first.id}`,
    );
    expect(await screen.findByText(queue.position(1, 2))).toBeInTheDocument();

    await approve(user);
    expect(
      await screen.findByText(queue.approvedOpening(second.draft_code, third.draft_code)),
    ).toBeInTheDocument();
    expect(await screen.findByText(queue.position(1, 1))).toBeInTheDocument();

    await returnWithReason(user);

    expect(await screen.findByText(queue.returnedDone(third.draft_code))).toBeInTheDocument();
    expect(screen.getByRole('link', { name: queue.toList })).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  // The reason is sent by then: asking to throw it away would say nothing was returned.
  it('tidak bertanya membuang alasan yang sedang dikirim', async () => {
    serveQueues(head, [first, second]);
    const held = deferred();
    server.use(
      anyRequest.post('*/api/v1/sales-invoices/:id/return-to-draft', async () => {
        await held.promise;
        return HttpResponse.json(salesInvoice.draft());
      }),
    );
    const user = userEvent.setup();
    await open(first);

    await returnWithReason(user);
    await user.keyboard('{Escape}');

    expect(
      screen.getByRole('dialog', { name: cycle.returnTitle(first.draft_code) }),
    ).toBeInTheDocument();
    expect(
      screen.queryByText(messages.unsavedChanges.discardTitle(cycle.returnTitle(first.draft_code))),
    ).not.toBeInTheDocument();
    held.resolve();
    // Seen through to the next one, which would otherwise be opened under the test after this.
    expect(
      await screen.findByText(queue.returnedOpening(first.draft_code, second.draft_code)),
    ).toBeInTheDocument();
  });

  it('tetap di fakturnya bila yang mengembalikan tidak boleh menyetujuinya', async () => {
    serveQueues(poster, [first, second]);
    const user = userEvent.setup();
    await open(first);

    await returnWithReason(user);

    expect(await screen.findByText(cycle.returned)).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: cycle.detailTitle(first.draft_code) }),
    ).toBeInTheDocument();
  });

  it('tetap di fakturnya bila yang dikembalikan sudah disetujui', async () => {
    const ready = { ...approved, id: first.id, draft_code: first.draft_code };
    serveQueues(head, [ready, second]);
    const user = userEvent.setup();
    await open(ready);

    await returnWithReason(user);

    expect(await screen.findByText(cycle.returned)).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: cycle.detailTitle(first.draft_code) }),
    ).toBeInTheDocument();
  });

  it('membawa pemosting hanya di antara yang sudah boleh diposting', async () => {
    const ready = { ...approved, id: first.id, draft_code: first.draft_code };
    const asked = serveQueues(poster, [ready, second]);
    await open(ready);

    expect(await screen.findByText(queue.position(1, 1))).toBeInTheDocument();
    expect(screen.getByRole('group', { name: queue.label })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: queue.next })).toBeDisabled();
    expect(asked).toEqual(['SUBMITTED']);
  });
});
