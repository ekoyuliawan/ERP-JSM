import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HttpResponse, http } from 'msw';
import { describe, expect, it } from 'vitest';

import { messages } from '../lib/messages';
import {
  type SourceDocumentAdapter,
  cashDisbursements,
  creditNotes,
  customerRefunds,
  manualJournals,
  openingReceivables,
  salesInvoices,
} from '../lib/sourceDocuments';
import { admin, signedInAs } from '../test/auth';
import {
  cashDisbursement,
  creditNote,
  customerRefund,
  manualJournal,
  openingReceivable,
  salesInvoice,
} from '../test/documents';
import { renderApp } from '../test/renderApp';
import { server } from '../test/server';

const conflict = {
  type: 'about:blank',
  title: 'Conflict',
  status: 409,
  code: 'VERSION_CONFLICT',
};

/** The Posting Engine refusing the document, as the cycle answers on Ajukan and Posting. */
const postingRejected = {
  type: 'about:blank',
  title: 'Unprocessable Entity',
  status: 422,
  code: 'FISCAL_PERIOD_CLOSED',
  errors: [
    {
      field: 'date',
      code: 'FISCAL_PERIOD_CLOSED',
      message: 'tanggal tidak berada di Periode Fiskal yang terbuka',
    },
  ],
};

interface Draft {
  id: string;
  draft_code: string;
}

/** One Source Document as the cycle tests drive it: its adapter, page, and fixtures. */
interface Case {
  document: SourceDocumentAdapter<unknown>;
  page: string;
  api: string;
  fixtures: { draft(): Draft; submitted(): object };
}

const cases: Case[] = [
  {
    document: manualJournals,
    page: '/finance/manual-journals',
    api: '/api/v1/manual-journals',
    fixtures: manualJournal,
  },
  {
    document: salesInvoices,
    page: '/sales/invoices',
    api: '/api/v1/sales-invoices',
    fixtures: salesInvoice,
  },
  {
    document: openingReceivables,
    page: '/sales/opening-receivables',
    api: '/api/v1/opening-receivables',
    fixtures: openingReceivable,
  },
  {
    document: cashDisbursements,
    page: '/cash-bank/disbursements',
    api: '/api/v1/cash-disbursements',
    fixtures: cashDisbursement,
  },
  {
    document: creditNotes,
    page: '/sales/credit-notes',
    api: '/api/v1/credit-notes',
    fixtures: creditNote,
  },
  {
    document: customerRefunds,
    page: '/sales/customer-refunds',
    api: '/api/v1/customer-refunds',
    fixtures: customerRefund,
  },
];

// Untyped on purpose: one handler serves the same cycle endpoint of every Source Document.
function serve(api: string, current: () => object) {
  return http.get(`${window.location.origin}${api}/:id`, () => HttpResponse.json(current()));
}

function answer(api: string, action: string, status: number, body: object) {
  return http.post(`${window.location.origin}${api}/:id/${action}`, () =>
    HttpResponse.json(body, { status }),
  );
}

/** A button that may have been busy before: AntD under jsdom keeps its "loading" icon label. */
function settledButton(name: string): Promise<HTMLElement> {
  return screen.findByRole('button', { name: (accessible) => accessible.endsWith(name) });
}

describe.each(cases)('Siklus $document.label', ({ document, page, api, fixtures }) => {
  const text = messages.sourceDocument(document.label);
  const { id } = fixtures.draft();

  it('memulai aksi siklus mana pun menghapus error aksi lain', async () => {
    // Someone else submits the Draf first: the conflict reloads it as Diajukan.
    let current: object = fixtures.draft();
    server.use(
      signedInAs(admin),
      serve(api, () => current),
      http.post(`${window.location.origin}${api}/:id/submit`, () => {
        current = fixtures.submitted();
        return HttpResponse.json(conflict, { status: 409 });
      }),
      answer(api, 'post', 422, postingRejected),
      answer(api, 'return-to-draft', 409, conflict),
    );
    const user = userEvent.setup();
    renderApp(`${page}/${id}`);

    await user.click(await screen.findByRole('button', { name: text.submit }));
    expect(await screen.findByText(text.conflict)).toBeInTheDocument();

    await user.click(await settledButton(text.post));
    expect(await screen.findByText(text.postRejected)).toBeInTheDocument();
    expect(screen.queryByText(text.conflict)).not.toBeInTheDocument();

    await user.click(await settledButton(text.returnToDraft));
    expect(await screen.findByText(text.conflict)).toBeInTheDocument();
    expect(screen.queryByText(text.postRejected)).not.toBeInTheDocument();
  });
});

describe('Siklus Source Document', () => {
  const { page, api, fixtures, document } = cases[0] ?? {};
  if (page === undefined || api === undefined || fixtures === undefined || document === undefined) {
    throw new Error('no Source Document to test the cycle with');
  }
  const text = messages.sourceDocument(document.label);
  const { id, draft_code } = fixtures.draft();

  it('menawarkan Ubah pada Draf sebagai tautan, bukan tombol utama', async () => {
    server.use(
      signedInAs(admin),
      serve(api, () => fixtures.draft()),
    );
    renderApp(`${page}/${id}`);

    const edit = await screen.findByRole('link', { name: text.edit });
    expect(edit).toHaveAttribute('href', `${page}/${id}/edit`);
    expect(edit).not.toHaveClass('ant-btn-primary');
  });

  it.each([
    { action: 'submit', label: text.submit, at: () => fixtures.draft() },
    { action: 'return-to-draft', label: text.returnToDraft, at: () => fixtures.submitted() },
    { action: 'post', label: text.post, at: () => fixtures.submitted() },
  ])('melaporkan konflik versi pada $label', async ({ action, label, at }) => {
    server.use(signedInAs(admin), serve(api, at), answer(api, action, 409, conflict));
    const user = userEvent.setup();
    renderApp(`${page}/${id}`);

    await user.click(await screen.findByRole('button', { name: label }));

    expect(await screen.findByText(text.conflict)).toBeInTheDocument();
    expect(await settledButton(label)).toBeInTheDocument();
  });

  it.each([
    { status: 409, body: conflict, shown: text.conflict },
    {
      status: 500,
      body: { type: 'about:blank', title: 'Internal', status: 500, code: 'INTERNAL_ERROR' },
      shown: text.deleteFailed,
    },
  ])('membiarkan Draf di layar dan menjelaskan hapus yang gagal ($status)', async (failure) => {
    const deletes: string[] = [];
    server.use(
      signedInAs(admin),
      serve(api, () => fixtures.draft()),
      http.delete(`${window.location.origin}${api}/:id`, ({ request }) => {
        deletes.push(new URL(request.url).search);
        return HttpResponse.json(failure.body, { status: failure.status });
      }),
    );
    const user = userEvent.setup();
    renderApp(`${page}/${id}`);

    await user.click(await screen.findByRole('button', { name: text.delete }));
    await user.click(await screen.findByRole('button', { name: text.confirmDelete }));

    expect(await screen.findByText(failure.shown)).toBeInTheDocument();
    expect(deletes).toEqual(['?version=3']);
    expect(screen.getByRole('heading', { name: text.detailTitle(draft_code) })).toBeInTheDocument();
    await waitFor(() => {
      expect(window.location.pathname).toBe(`${page}/${id}`);
    });
  });
});
