import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent, { type UserEvent } from '@testing-library/user-event';
import { HttpResponse, http } from 'msw';
import { describe, expect, it } from 'vitest';

import { messages } from '../lib/messages';
import {
  type SourceDocumentAdapter,
  cashDisbursements,
  cashReceipts,
  cashTransfers,
  creditNotes,
  customerPayments,
  customerRefunds,
  manualJournals,
  openingPayables,
  openingReceivables,
  salesInvoices,
  apBills,
  vendorDeposits,
  vendorPayments,
} from '../lib/sourceDocuments';
import { admin, permissionDenied, revocablePermissions, signedInAs, without } from '../test/auth';
import { approveByKeyboard, askByKeyboard } from '../test/confirm';
import { chooseAction, confirmPosting, confirmReturn } from '../test/cycle';
import { deferred } from '../test/deferred';
import { expectFocusedMessage } from '../test/focus';
import {
  cashDisbursement,
  cashReceipt,
  cashTransfer,
  creditNote,
  customerPayment,
  customerRefund,
  apBill,
  vendorDeposit,
  manualJournal,
  openingPayable,
  openingReceivable,
  salesInvoice,
  vendorPayment,
} from '../test/documents';
import { reconnectAndSettle } from '../test/reconnect';
import { reloadApp, renderApp } from '../test/renderApp';
import { server } from '../test/server';
import { openFilters } from '../test/filters';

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

interface Numbered {
  number?: string;
}

/** One Source Document as the cycle tests drive it: its adapter, page, and fixtures. */
interface Case {
  document: SourceDocumentAdapter<unknown>;
  page: string;
  api: string;
  fixtures: { draft(): Draft; submitted(): object; posted(): Numbered; voided(): object };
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
    document: openingPayables,
    page: '/purchasing/opening-payables',
    api: '/api/v1/opening-payables',
    fixtures: openingPayable,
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
    document: cashReceipts,
    page: '/cash-bank/receipts',
    api: '/api/v1/cash-receipts',
    fixtures: cashReceipt,
  },
  {
    document: cashTransfers,
    page: '/cash-bank/transfers',
    api: '/api/v1/cash-transfers',
    fixtures: cashTransfer,
  },
  {
    document: customerPayments,
    page: '/sales/customer-payments',
    api: '/api/v1/customer-payments',
    fixtures: customerPayment,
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
  {
    document: apBills,
    page: '/purchasing/bills',
    api: '/api/v1/ap-bills',
    fixtures: apBill,
  },
  {
    document: vendorDeposits,
    page: '/purchasing/deposits',
    api: '/api/v1/vendor-deposits',
    fixtures: vendorDeposit,
  },
  {
    document: vendorPayments,
    page: '/purchasing/payments',
    api: '/api/v1/vendor-payments',
    fixtures: vendorPayment,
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

/** A cycle endpoint that moves the document to what it answers, counting its requests. */
function accepting(api: string, action: string, requests: string[], next: () => object) {
  return http.post(`${window.location.origin}${api}/:id/${action}`, () => {
    requests.push(action);
    return HttpResponse.json(next());
  });
}

/** The messages of cycle actions on screen; the totals, `output` elements, share their role. */
function announcements(): HTMLElement[] {
  return screen.queryAllByRole('status').filter((element) => element.tagName !== 'OUTPUT');
}

/** The one success message on screen, holding the focus its action's button left behind. */
async function expectAnnounced(message: string) {
  await waitFor(() => {
    expect(announcements().map((element) => element.textContent)).toEqual([message]);
    expect(announcements()[0]).toHaveFocus();
  });
}

/** Starts one cycle action from its button, confirming the ones that ask first. */
async function startAction(user: UserEvent, action: string, label: string): Promise<void> {
  if (action === 'post') {
    await confirmPosting(user);
  } else if (action === 'return-to-draft') {
    await confirmReturn(user);
  } else {
    await user.click(await screen.findByRole('button', { name: label }));
  }
}

describe.each(cases)('Siklus $document.label', ({ document, page, api, fixtures }) => {
  const text = messages.sourceDocument(document.label);
  const { id } = fixtures.draft();

  it('berjudul selama dimuat dan saat gagal, dan Coba lagi memulihkannya', async () => {
    const held = deferred();
    let requests = 0;
    server.use(
      signedInAs(admin),
      http.get(`${window.location.origin}${api}/:id`, async () => {
        requests += 1;
        if (requests > 1) {
          return HttpResponse.json(fixtures.draft());
        }
        await held.promise;
        return new HttpResponse(null, { status: 500 });
      }),
    );
    const user = userEvent.setup();
    renderApp(`${page}/${id}`);

    expect(await screen.findByRole('heading', { name: document.label })).toBeInTheDocument();
    held.resolve();
    expect(await screen.findByText(text.loadFailed)).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: document.label })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: text.backToList })).toBeInTheDocument();
    // The failure's own icon says nothing either.
    expect(within(screen.getByRole('main')).queryAllByRole('img')).toEqual([]);

    await user.click(screen.getByRole('button', { name: messages.retry }));

    expect(
      await screen.findByRole('heading', { name: text.detailTitle(fixtures.draft().draft_code) }),
    ).toBeInTheDocument();
    expect(screen.queryByText(text.loadFailed)).not.toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: text.detailTitle(fixtures.draft().draft_code) }),
    ).toHaveFocus();
  });

  it('memfokuskan judul bernomor sesudah dokumennya dimuat', async () => {
    server.use(
      signedInAs(admin),
      serve(api, () => fixtures.posted()),
    );
    renderApp(`${page}/${id}`);

    const { number = '' } = fixtures.posted();
    const heading = await screen.findByRole('heading', { name: text.detailTitle(number) });
    await waitFor(() => {
      expect(heading).toHaveFocus();
    });
  });

  it('berjudul tanpa Coba lagi bila dokumennya tidak ditemukan', async () => {
    server.use(
      signedInAs(admin),
      http.get(`${window.location.origin}${api}/:id`, () =>
        HttpResponse.json(
          { type: 'about:blank', title: 'Not Found', status: 404, code: 'NOT_FOUND' },
          { status: 404 },
        ),
      ),
    );
    renderApp(`${page}/${id}`);

    expect(
      await screen.findByText(
        `${document.label} tidak ditemukan. Bila masih Draf, mungkin sudah dihapus.`,
      ),
    ).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: document.label })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: messages.retry })).not.toBeInTheDocument();
  });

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
    expect(await screen.findByText(text.conflictReloaded)).toBeInTheDocument();

    await confirmPosting(user);
    expect(await screen.findByText(text.postRejected)).toBeInTheDocument();
    expect(screen.queryByText(text.conflictReloaded)).not.toBeInTheDocument();

    await confirmReturn(user);
    expect(await screen.findByText(text.conflict)).toBeInTheDocument();
    expect(screen.queryByText(text.postRejected)).not.toBeInTheDocument();
  });

  it('meminta konfirmasi sebelum Posting, lalu mengirimnya tepat satu kali', async () => {
    let current: object = fixtures.draft();
    const requests: string[] = [];
    const move = (next: object) => () => (current = next);
    server.use(
      signedInAs(admin),
      serve(api, () => current),
      accepting(api, 'submit', requests, move(fixtures.submitted())),
      accepting(api, 'post', requests, move(fixtures.posted())),
    );
    const user = userEvent.setup();
    renderApp(`${page}/${id}`);

    await user.click(await screen.findByRole('button', { name: text.submit }));
    await user.click(await screen.findByRole('button', { name: text.post }));

    const { draft_code } = fixtures.draft();
    expect(await screen.findByText(text.postConfirm(draft_code))).toBeInTheDocument();
    expect(screen.getByText(text.postHelp)).toBeInTheDocument();
    expect(screen.getByText(/hanya bisa dibatalkan lewat Void\.$/)).toBeInTheDocument();
    expect(requests).toEqual(['submit']);
    // One yellow at a time: the button that asked gives it up to the answer.
    expect(screen.getByRole('button', { name: text.post })).not.toHaveClass('ant-btn-primary');
    expect(screen.getByRole('button', { name: text.confirmPost })).toHaveClass('ant-btn-primary');

    await user.click(screen.getByRole('button', { name: text.confirmPost }));

    const { number = '' } = fixtures.posted();
    expect(
      await screen.findByRole('heading', { name: text.detailTitle(number) }),
    ).toBeInTheDocument();
    expect(requests).toEqual(['submit', 'post']);
  });

  it('memfokuskan pesan Posting satu kali, dengan nomor resminya', async () => {
    let current: object = fixtures.submitted();
    server.use(
      signedInAs(admin),
      serve(api, () => current),
      accepting(api, 'post', [], () => (current = fixtures.posted())),
    );
    const user = userEvent.setup();
    renderApp(`${page}/${id}`);
    await screen.findByRole('button', { name: text.post });
    // What a screen reader is handed as the focus arrives, not what is left standing later.
    const heard: string[] = [];
    const hear = ({ target }: FocusEvent) => {
      if (target instanceof HTMLElement && target.getAttribute('role') === 'status') {
        heard.push(target.textContent);
      }
    };
    window.document.addEventListener('focusin', hear);

    await confirmPosting(user);

    const { number = '' } = fixtures.posted();
    await expectAnnounced(text.posted(number));
    window.document.removeEventListener('focusin', hear);
    expect(heard).toEqual([text.posted(number)]);
  });

  it('menamai tombol jawaban konfirmasi Hapus dan Posting dengan kerjanya', async () => {
    let current: object = fixtures.draft();
    server.use(
      signedInAs(admin),
      serve(api, () => current),
    );
    const user = userEvent.setup();
    const names = () =>
      within(screen.getByRole('dialog'))
        .getAllByRole('button')
        // The close button of the dialog has an icon and no text.
        .flatMap((button) => (button.textContent === '' ? [] : [button.textContent]));
    const { unmount } = renderApp(`${page}/${id}`);

    await user.click(await screen.findByRole('button', { name: text.delete }));
    expect(names()).toEqual(['Batal', 'Hapus Draf']);
    unmount();

    current = fixtures.submitted();
    renderApp(`${page}/${id}`);
    await user.click(await screen.findByRole('button', { name: text.post }));
    expect(names()).toEqual(['Batal', `Posting ${document.label}`]);
  });

  it('tidak membacakan ikon pada konfirmasi Posting dan pesan berhasilnya', async () => {
    let current: object = fixtures.submitted();
    server.use(
      signedInAs(admin),
      serve(api, () => current),
      accepting(api, 'post', [], () => (current = fixtures.posted())),
    );
    const user = userEvent.setup();
    renderApp(`${page}/${id}`);

    await user.click(await screen.findByRole('button', { name: text.post }));
    const question = await screen.findByRole('dialog');
    expect(within(question).queryAllByRole('img')).toEqual([]);
    await user.click(within(question).getByRole('button', { name: text.confirmPost }));

    const { number = '' } = fixtures.posted();
    await expectAnnounced(text.posted(number));
    expect(within(announcements()[0] ?? window.document.body).queryAllByRole('img')).toEqual([]);
  });

  it('mengatakan Draf sudah dihapus di daftar, sekali saja', async () => {
    server.use(
      signedInAs(admin),
      serve(api, () => fixtures.draft()),
      http.delete(
        `${window.location.origin}${api}/:id`,
        () => new HttpResponse(null, { status: 204 }),
      ),
      http.get(`${window.location.origin}${api}`, () => HttpResponse.json({ items: [], total: 0 })),
    );
    const user = userEvent.setup();
    const { unmount } = renderApp(`${page}/${id}`);

    await user.click(await screen.findByRole('button', { name: text.delete }));
    await user.click(await screen.findByRole('button', { name: text.confirmDelete }));

    const said = `${document.label} ${fixtures.draft().draft_code} sudah dihapus.`;
    const message = await screen.findByText(said);
    const region = message.closest('[role="status"]');
    await waitFor(() => {
      expect(region).toHaveFocus();
    });
    expect(window.location.pathname).toBe(page);

    unmount();
    reloadApp();
    await screen.findByRole('table');
    expect(screen.queryByText(said)).not.toBeInTheDocument();
  });

  it('mengumumkan setiap aksi yang berhasil dan memindahkan fokus ke pesannya', async () => {
    let current: object = fixtures.draft();
    const requests: string[] = [];
    const move = (next: object) => () => (current = next);
    server.use(
      signedInAs(admin),
      serve(api, () => current),
      accepting(api, 'submit', requests, move(fixtures.submitted())),
      accepting(api, 'return-to-draft', requests, move(fixtures.draft())),
      accepting(api, 'post', requests, move(fixtures.posted())),
      accepting(api, 'void', requests, move(fixtures.voided())),
    );
    const user = userEvent.setup();
    renderApp(`${page}/${id}`);
    const submit = await screen.findByRole('button', { name: text.submit });
    expect(announcements()).toEqual([]);

    await user.click(submit);
    await expectAnnounced(text.submitted);

    await confirmReturn(user);
    await expectAnnounced(text.returned);

    await user.click(await screen.findByRole('button', { name: text.submit }));
    await expectAnnounced(text.submitted);

    await confirmPosting(user);
    const { number = '' } = fixtures.posted();
    await expectAnnounced(text.posted(number));

    // Opening the dialog starts the next action, so the last message goes.
    await chooseAction(user, text.void);
    const dialog = within(await screen.findByRole('dialog'));
    expect(announcements()).toEqual([]);
    expect(
      dialog.getByText(new RegExp(`${document.label} hanya dapat dibatalkan sekali\\.$`)),
    ).toBeInTheDocument();
    await user.type(dialog.getByLabelText(messages.voidForm.reasonLabel), 'salah catat');
    await user.click(dialog.getByRole('button', { name: text.confirmVoid }));
    await expectAnnounced(`${document.label} sudah dibatalkan.`);
  });
});

describe('Siklus Source Document', () => {
  const { page, api, fixtures, document } = cases[0] ?? {};
  if (page === undefined || api === undefined || fixtures === undefined || document === undefined) {
    throw new Error('no Source Document to test the cycle with');
  }
  const text = messages.sourceDocument(document.label);
  const { id, draft_code } = fixtures.draft();
  const heading = () => screen.findByRole('heading', { name: text.detailTitle(draft_code) });

  /** The list with the one Draf on it, and that Draf, held back until `held` when given. */
  function serveListAndDraft(held?: Promise<void>) {
    const listed = { ...manualJournal.draft(), total_debit: '0' };
    const url = `${window.location.origin}/api/v1/manual-journals`;
    server.use(
      signedInAs(admin),
      http.get(url, () => HttpResponse.json({ items: [listed], total: 1 })),
      http.get(`${url}/:id`, async () => {
        await held;
        return HttpResponse.json(manualJournal.draft());
      }),
    );
  }

  it('memfokuskan judul bernomor dokumen yang dibuka dari daftar dengan Enter', async () => {
    serveListAndDraft();
    const user = userEvent.setup();
    renderApp(page);
    (await screen.findByRole('link', { name: draft_code })).focus();

    await user.keyboard('{Enter}');

    const title = await heading();
    await waitFor(() => {
      expect(title).toHaveFocus();
    });
  });

  it('tidak mengambil fokus yang sudah dipindahkan User selagi dokumen dimuat', async () => {
    const held = deferred();
    serveListAndDraft(held.promise);
    renderApp(`${page}/${id}`);
    const search = await screen.findByRole('button', {
      name: new RegExp(`^${messages.search.button}`),
    });
    search.focus();

    held.resolve();

    await heading();
    expect(search).toHaveFocus();
  });

  it('tidak memfokuskan judul lagi saat dokumennya dimuat ulang', async () => {
    server.use(
      signedInAs(admin),
      serve(api, () => fixtures.draft()),
    );
    const { queryClient } = renderApp(`${page}/${id}`);
    const title = await heading();
    await waitFor(() => {
      expect(title).toHaveFocus();
    });
    title.blur();

    await reconnectAndSettle(queryClient);

    expect(window.document.body).toHaveFocus();
  });

  it('memuat ulang dokumen yang tadi tidak ditemukan tanpa mengaku gagal dimuat', async () => {
    const held = deferred();
    let requests = 0;
    server.use(
      signedInAs(admin),
      http.get(`${window.location.origin}${api}`, () => HttpResponse.json({ items: [], total: 0 })),
      http.get(`${window.location.origin}${api}/filter-options`, () =>
        HttpResponse.json({ customers: [], cash_accounts: [] }),
      ),
      http.get(`${window.location.origin}${api}/:id`, async () => {
        requests += 1;
        if (requests > 1) {
          await held.promise;
        }
        return HttpResponse.json(
          { type: 'about:blank', title: 'Not Found', status: 404, code: 'NOT_FOUND' },
          { status: 404 },
        );
      }),
    );
    const user = userEvent.setup();
    const { router } = renderApp(`${page}/${id}`);
    await user.click(await screen.findByRole('link', { name: text.backToList }));
    await screen.findByRole('button', { name: messages.documentList.filter });

    await router.navigate(document.routes.detail(id));

    await waitFor(() => {
      expect(requests).toBe(2);
    });
    expect(screen.getByRole('heading', { name: document.label })).toBeInTheDocument();
    expect(screen.queryByText(text.loadFailed)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Coba lagi/ })).not.toBeInTheDocument();
    held.resolve();
    expect(await screen.findByText(text.notFound)).toBeInTheDocument();
  });

  it('mempertahankan dokumen di layar bila muat ulang di latarnya gagal', async () => {
    let failing = false;
    server.use(
      signedInAs(admin),
      http.get(`${window.location.origin}${api}/:id`, () =>
        failing ? new HttpResponse(null, { status: 500 }) : HttpResponse.json(fixtures.draft()),
      ),
      http.post(`${window.location.origin}${api}/:id/submit`, () => {
        failing = true;
        return HttpResponse.json(conflict, { status: 409 });
      }),
    );
    const user = userEvent.setup();
    renderApp(`${page}/${id}`);

    await user.click(await screen.findByRole('button', { name: text.submit }));

    expect(await screen.findByText(text.loadFailed)).toBeInTheDocument();
    expect(screen.getByText(text.conflict)).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: text.detailTitle(draft_code) })).toBeInTheDocument();
    failing = false;
    await user.click(screen.getByRole('button', { name: messages.retry }));
    await waitFor(() => {
      expect(screen.queryByText(text.loadFailed)).not.toBeInTheDocument();
    });
    expect(screen.getByRole('main')).toHaveFocus();
  });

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

  it('menyebut Void yang gagal sebagai pembatalan yang gagal', async () => {
    server.use(
      signedInAs(admin),
      serve(api, () => fixtures.posted()),
      http.post(
        `${window.location.origin}${api}/:id/void`,
        () => new HttpResponse(null, { status: 500 }),
      ),
    );
    const user = userEvent.setup();
    renderApp(`${page}/${id}`);

    const { number = '' } = fixtures.posted();
    await screen.findByRole('heading', { name: text.detailTitle(number) });
    await chooseAction(user, text.void);
    const dialog = within(await screen.findByRole('dialog'));
    await user.type(dialog.getByLabelText(messages.voidForm.reasonLabel), 'salah catat');
    await user.click(dialog.getByRole('button', { name: text.confirmVoid }));

    expect(
      await screen.findByText(`${document.label} gagal dibatalkan. Coba lagi beberapa saat lagi.`),
    ).toBeInTheDocument();
  });

  it.each([
    { action: 'return-to-draft', failure: text.returnFailed, label: text.returnToDraft },
    { action: 'post', failure: text.postFailed, label: text.post },
  ])(
    'menghapus pesan berhasil saat aksi berikutnya ($action) gagal',
    async ({ action, failure, label }) => {
      let current: object = fixtures.draft();
      server.use(
        signedInAs(admin),
        serve(api, () => current),
        accepting(api, 'submit', [], () => (current = fixtures.submitted())),
        answer(api, action, 500, {
          type: 'about:blank',
          title: 'Internal',
          status: 500,
          code: 'INTERNAL_ERROR',
        }),
      );
      const user = userEvent.setup();
      renderApp(`${page}/${id}`);
      await user.click(await screen.findByRole('button', { name: text.submit }));
      await expectAnnounced(text.submitted);

      await startAction(user, action, label);

      expect(await screen.findByText(failure)).toBeInTheDocument();
      expect(announcements()).toEqual([]);
    },
  );

  it.each([
    { action: 'submit', label: text.submit, at: () => fixtures.draft() },
    { action: 'return-to-draft', label: text.returnToDraft, at: () => fixtures.submitted() },
    { action: 'post', label: text.post, at: () => fixtures.submitted() },
  ])('melaporkan konflik versi pada $label', async ({ action, label, at }) => {
    server.use(signedInAs(admin), serve(api, at), answer(api, action, 409, conflict));
    const user = userEvent.setup();
    renderApp(`${page}/${id}`);

    await startAction(user, action, label);

    expect(await screen.findByText(text.conflict)).toBeInTheDocument();
    // A refused return keeps its dialog open over the button that opened it: both carry the name.
    expect(await screen.findAllByRole('button', { name: label })).toHaveLength(
      action === 'return-to-draft' ? 2 : 1,
    );
  });

  it.each([
    {
      way: 'Batal',
      cancel: async (user: UserEvent) => {
        await user.click(screen.getByRole('button', { name: text.cancel }));
      },
    },
    {
      way: 'Escape',
      cancel: async (user: UserEvent) => {
        await user.keyboard('{Escape}');
      },
    },
    {
      way: 'klik di luar',
      cancel: async (user: UserEvent) => {
        // The mask of the dialog, which covers all that is outside it.
        const mask = screen.getByRole('dialog').closest('.ant-modal-wrap');
        await user.click(mask ?? window.document.body);
      },
    },
  ])('tidak mengirim apa pun bila konfirmasi Posting ditutup dengan $way', async ({ cancel }) => {
    const requests: string[] = [];
    server.use(
      signedInAs(admin),
      serve(api, () => fixtures.submitted()),
      accepting(api, 'post', requests, () => fixtures.posted()),
    );
    const user = userEvent.setup();
    renderApp(`${page}/${id}`);

    await user.click(await screen.findByRole('button', { name: text.post }));
    await screen.findByText(text.postConfirm(draft_code));
    await cancel(user);

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(requests).toEqual([]);
    // Only a Diajukan document offers Posting.
    expect(screen.getByRole('button', { name: text.post })).toBeInTheDocument();
  });

  it('memfokuskan Batal saat konfirmasi Posting dibuka dari keyboard, setiap kali', async () => {
    const requests: string[] = [];
    server.use(
      signedInAs(admin),
      serve(api, () => fixtures.submitted()),
      accepting(api, 'post', requests, () => fixtures.posted()),
    );
    const user = userEvent.setup();
    renderApp(`${page}/${id}`);
    const post = await screen.findByRole('button', { name: text.post });
    post.focus();

    // Twice: the popup of a second opening takes the focus too.
    for (let opening = 0; opening < 2; opening++) {
      await user.keyboard('{Enter}');
      await waitFor(() => {
        expect(screen.getByRole('button', { name: text.cancel })).toHaveFocus();
      });
      // A second Enter cancels, so it cannot post by being pressed twice.
      await user.keyboard('{Enter}');
      await waitFor(() => {
        expect(post).toHaveFocus();
      });
    }
    expect(requests).toEqual([]);
  });

  it.each([
    {
      way: 'Escape',
      close: async (user: UserEvent) => {
        await user.keyboard('{Escape}');
      },
    },
    {
      way: 'Batal',
      close: async (user: UserEvent) => {
        await user.click(screen.getByRole('button', { name: text.cancel }));
      },
    },
  ])(
    'mengembalikan fokus ke Posting sesudah konfirmasinya ditutup oleh $way',
    async ({ close }) => {
      server.use(
        signedInAs(admin),
        serve(api, () => fixtures.submitted()),
      );
      const user = userEvent.setup();
      renderApp(`${page}/${id}`);
      await user.click(await screen.findByRole('button', { name: text.post }));
      await screen.findByText(text.postConfirm(draft_code));

      await close(user);

      await waitFor(() => {
        expect(screen.getByRole('button', { name: text.post })).toHaveFocus();
      });
    },
  );

  it('tidak membawa pesan berhasil ke dokumen lain yang sudah dimuat', async () => {
    const other = manualJournal.draft({
      id: '00000000-0000-4000-8000-0000000000ff',
      draft_code: 'DRAFT-0099',
    });
    let current: object = fixtures.draft();
    server.use(
      signedInAs(admin),
      http.get(`${window.location.origin}${api}/:id`, ({ params }) =>
        HttpResponse.json(params.id === other.id ? other : current),
      ),
      accepting(api, 'submit', [], () => (current = fixtures.submitted())),
    );
    const user = userEvent.setup();
    const { router } = renderApp(`${page}/${other.id}`, { staleTime: 60_000 });
    await screen.findByRole('heading', { name: text.detailTitle(other.draft_code) });
    await router.navigate(document.routes.detail(id));
    await user.click(await screen.findByRole('button', { name: text.submit }));
    await expectAnnounced(text.submitted);

    // As a jump through the browser history would: straight from one document to another.
    await router.navigate(document.routes.detail(other.id));

    await screen.findByRole('heading', { name: text.detailTitle(other.draft_code) });
    expect(announcements()).toEqual([]);
  });

  it('menahan konfirmasi Posting terbuka dan sibuk selama permintaannya berjalan', async () => {
    let current: object = fixtures.submitted();
    let requests = 0;
    const answered = deferred();
    server.use(
      signedInAs(admin),
      serve(api, () => current),
      http.post(`${window.location.origin}${api}/:id/post`, async () => {
        requests += 1;
        await answered.promise;
        current = fixtures.posted();
        return HttpResponse.json(current);
      }),
    );
    const user = userEvent.setup();
    renderApp(`${page}/${id}`);

    await askByKeyboard(user, await screen.findByRole('button', { name: text.post }));
    await approveByKeyboard(user);
    const busy = await screen.findByRole('button', {
      name: `${messages.busy} ${text.confirmPost}`,
    });
    expect(busy).toHaveClass('ant-btn-loading');
    // The focus does not jump back to Batal while the request runs.
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(busy).toHaveFocus();
    await user.click(busy);
    answered.resolve();

    const { number = '' } = fixtures.posted();
    await expectAnnounced(text.posted(number));
    expect(requests).toBe(1);
  });

  it('mengembalikan nama tombol sesudah permintaannya selesai', async () => {
    const answered = deferred();
    server.use(
      signedInAs(admin),
      serve(api, () => fixtures.draft()),
      http.post(`${window.location.origin}${api}/:id/submit`, async () => {
        await answered.promise;
        return new HttpResponse(null, { status: 500 });
      }),
    );
    const user = userEvent.setup();
    renderApp(`${page}/${id}`);

    await user.click(await screen.findByRole('button', { name: text.submit }));
    expect(
      await screen.findByRole('button', { name: `${messages.busy} ${text.submit}` }),
    ).toBeInTheDocument();
    answered.resolve();

    await screen.findByText(text.submitFailed);
    expect(screen.getByRole('button', { name: text.submit })).toBeInTheDocument();
    expect(
      screen.queryByRole('img', { name: new RegExp(`${messages.busy}|loading`) }),
    ).not.toBeInTheDocument();
  });

  it('menghapus Draf hanya dengan papan ketik, dan fokus kembali ke Hapus sesudah batal', async () => {
    const deletes: string[] = [];
    server.use(
      signedInAs(admin),
      serve(api, () => fixtures.draft()),
      http.delete(`${window.location.origin}${api}/:id`, () => {
        deletes.push(id);
        return new HttpResponse(null, { status: 204 });
      }),
      http.get(`${window.location.origin}${api}`, () => HttpResponse.json({ items: [], total: 0 })),
    );
    const user = userEvent.setup();
    renderApp(`${page}/${id}`);
    const remove = await screen.findByRole('button', { name: text.delete });

    // Twice: Batal is focused on every opening.
    for (const cancel of ['{Enter}', '{Escape}']) {
      await askByKeyboard(user, remove);
      await user.keyboard(cancel);
      await waitFor(() => {
        expect(remove).toHaveFocus();
      });
    }
    expect(deletes).toEqual([]);

    await askByKeyboard(user, remove);
    await approveByKeyboard(user);

    // The button left with its document: the focus is on what the list says about it.
    await waitFor(() => {
      expect(window.location.pathname).toBe(page);
      expect(
        screen
          .getByText(`${document.label} ${draft_code} sudah dihapus.`)
          .closest('[role="status"]'),
      ).toHaveFocus();
    });
    expect(deletes).toEqual([id]);
  });

  it.each([
    {
      way: 'filter diganti',
      change: async (user: UserEvent) => {
        await openFilters(user);
        await user.click(
          screen.getByRole('combobox', {
            name: messages.sourceDocument(document.label).statusLabel,
          }),
        );
        await user.click(await screen.findByTitle(messages.documentStatus.POSTED));
      },
    },
    {
      way: 'halaman daftar diganti',
      change: async (user: UserEvent) => {
        await user.click(within(screen.getByTitle('2')).getByRole('button'));
      },
    },
  ])('membuang pesan Draf dihapus begitu $way', async ({ change }) => {
    server.use(
      signedInAs(admin),
      serve(api, () => fixtures.draft()),
      http.delete(
        `${window.location.origin}${api}/:id`,
        () => new HttpResponse(null, { status: 204 }),
      ),
      http.get(`${window.location.origin}${api}`, () =>
        HttpResponse.json({
          items: [{ ...manualJournal.draft(), total_debit: '0' }],
          total: 60,
        }),
      ),
    );
    const user = userEvent.setup();
    renderApp(`${page}/${id}`);
    await user.click(await screen.findByRole('button', { name: text.delete }));
    await user.click(await screen.findByRole('button', { name: text.confirmDelete }));
    const said = `${document.label} ${draft_code} sudah dihapus.`;
    await screen.findByText(said);
    await screen.findByRole('link', { name: draft_code });

    await change(user);

    await waitFor(() => {
      expect(screen.queryByText(said)).not.toBeInTheDocument();
    });
  });

  it('memindahkan fokus ke pesan gagal bila tombolnya hilang sesudah Hapus Draf ditolak', async () => {
    // Someone else submits the Draf first: the conflict reloads it as Diajukan, without Hapus.
    let current: object = fixtures.draft();
    server.use(
      signedInAs(admin),
      serve(api, () => current),
      http.delete(`${window.location.origin}${api}/:id`, () => {
        current = fixtures.submitted();
        return HttpResponse.json(conflict, { status: 409 });
      }),
    );
    const user = userEvent.setup();
    renderApp(`${page}/${id}`);

    await askByKeyboard(user, await screen.findByRole('button', { name: text.delete }));
    await approveByKeyboard(user);

    expect(await screen.findByRole('button', { name: text.post })).toBeInTheDocument();
    await expectFocusedMessage(text.conflictReloaded);
  });

  it('memposting hanya dengan papan ketik', async () => {
    let current: object = fixtures.submitted();
    const requests: string[] = [];
    server.use(
      signedInAs(admin),
      serve(api, () => current),
      accepting(api, 'post', requests, () => (current = fixtures.posted())),
    );
    const user = userEvent.setup();
    renderApp(`${page}/${id}`);

    await askByKeyboard(user, await screen.findByRole('button', { name: text.post }));
    await approveByKeyboard(user);

    const { number = '' } = fixtures.posted();
    await expectAnnounced(text.posted(number));
    expect(requests).toEqual(['post']);
  });

  /** Sends Hapus Draf from the Draft's page and holds its answer until `answer` is resolved. */
  const deleteHeld = async () => {
    const answered = deferred();
    server.use(
      signedInAs(admin),
      serve(api, () => fixtures.draft()),
      http.delete(`${window.location.origin}${api}/:id`, async () => {
        await answered.promise;
        return new HttpResponse(null, { status: 204 });
      }),
      http.get(`${window.location.origin}${api}`, () => HttpResponse.json({ items: [], total: 0 })),
      http.get(`${window.location.origin}/api/v1/customers`, () =>
        HttpResponse.json({ items: [], total: 0 }),
      ),
    );
    const user = userEvent.setup();
    const app = renderApp(`${page}/${id}`);
    await user.click(await screen.findByRole('button', { name: text.delete }));
    await user.click(await screen.findByRole('button', { name: text.confirmDelete }));

    const answer = async () => {
      answered.resolve();
      await waitFor(() => {
        expect(app.queryClient.isMutating()).toBe(0);
      });
    };
    return { ...app, answer };
  };

  it('tidak menarik User yang sudah pindah halaman saat Hapus Draf selesai', async () => {
    const { router, answer } = await deleteHeld();
    await act(() => router.navigate({ to: '/sales/customers' }));
    const chosen = await screen.findByRole('button', {
      name: new RegExp(`^${messages.search.button}`),
    });
    chosen.focus();

    await answer();

    expect(router.state.location.pathname).toBe('/sales/customers');
    expect(chosen).toHaveFocus();
    expect(screen.queryByText(/sudah dihapus/)).not.toBeInTheDocument();
  });

  it('tetap membawa User yang pergi lalu kembali ke dokumennya ke daftar', async () => {
    const { router, answer } = await deleteHeld();
    await act(() => router.navigate({ to: '/sales/customers' }));
    act(() => {
      router.history.back();
    });
    await screen.findByRole('heading', { name: text.detailTitle(draft_code) });

    await answer();

    expect(await screen.findByText(/sudah dihapus/)).toBeInTheDocument();
    expect(router.state.location.pathname).toBe(page);
  });

  it('tidak mengirim Hapus kedua bila konfirmasinya ditutup selagi permintaan berjalan', async () => {
    let requests = 0;
    const answered = deferred();
    server.use(
      signedInAs(admin),
      serve(api, () => fixtures.draft()),
      http.delete(`${window.location.origin}${api}/:id`, async () => {
        requests += 1;
        await answered.promise;
        return HttpResponse.json(conflict, { status: 409 });
      }),
    );
    const user = userEvent.setup();
    renderApp(`${page}/${id}`);
    const remove = await screen.findByRole('button', { name: text.delete });
    await askByKeyboard(user, remove);
    await approveByKeyboard(user);

    await user.keyboard('{Escape}');
    expect(remove).toHaveFocus();
    await user.keyboard('{Enter}');
    // The busy button does not ask again: a second opening would put the focus on Batal.
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(remove).toHaveFocus();
    answered.resolve();

    expect(await screen.findByText(text.conflict)).toBeInTheDocument();
    expect(requests).toBe(1);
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
    await expectFocusedMessage(failure.shown);
    expect(
      screen.getByRole('button', { name: (name) => name.endsWith(text.delete) }),
    ).toBeInTheDocument();
    expect(deletes).toEqual(['?version=3']);
    expect(screen.getByRole('heading', { name: text.detailTitle(draft_code) })).toBeInTheDocument();
    await waitFor(() => {
      expect(window.location.pathname).toBe(`${page}/${id}`);
    });
  });
});

// Every Source Document shares one detail page, so what a refusal does with the focus is held on one.
describe('Aksi dokumen yang ditolak', () => {
  const api = '/api/v1/sales-invoices';
  const page = '/sales/invoices';
  const text = messages.sourceDocument(salesInvoices.label);
  const { id } = salesInvoice.draft();

  const failed = {
    type: 'about:blank',
    title: 'Internal',
    status: 500,
    code: 'INTERNAL_ERROR',
  };

  /** Presses a button by keyboard: it asks first for the two that cannot be taken back. */
  async function press(user: UserEvent, label: string, asks: boolean) {
    const button = await screen.findByRole('button', { name: label });
    if (asks) {
      await askByKeyboard(user, button);
      await approveByKeyboard(user);
      return;
    }
    button.focus();
    await user.keyboard('{Enter}');
  }

  const refusals = [
    {
      action: 'Ajukan',
      current: () => salesInvoice.draft(),
      handler: answer(api, 'submit', 422, postingRejected),
      label: text.submit,
      asks: false,
      shown: text.submitRejected,
    },
    {
      action: 'Posting',
      current: () => salesInvoice.submitted(),
      handler: answer(api, 'post', 422, postingRejected),
      label: text.post,
      asks: true,
      shown: text.postRejected,
    },
    {
      action: 'Hapus Draf',
      current: () => salesInvoice.draft(),
      handler: http.delete(`${window.location.origin}${api}/:id`, () =>
        HttpResponse.json(failed, { status: 500 }),
      ),
      label: text.delete,
      asks: true,
      shown: text.deleteFailed,
    },
  ];

  it.each(refusals)(
    'memindahkan fokus ke pesan gagal sesudah $action ditolak, juga saat ditolak lagi',
    async ({ current, handler, label, asks, shown }) => {
      server.use(signedInAs(admin), serve(api, current), handler);
      const user = userEvent.setup();
      renderApp(`${page}/${id}`);

      await press(user, label, asks);
      await expectFocusedMessage(shown);

      // The same refusal again, after the User went back to the button.
      await press(user, label, asks);
      await expectFocusedMessage(shown);
    },
  );

  it.each(refusals)(
    'tidak merebut fokus dari yang dituju User selagi $action berjalan',
    async ({ current, handler, label, asks, shown }) => {
      const answered = deferred();
      server.use(
        signedInAs(admin),
        serve(api, current),
        // Held until the User has moved on, then answered by the handler after it.
        http.all(`${window.location.origin}${api}/:id/:action`, async () => {
          await answered.promise;
          return undefined;
        }),
        http.delete(`${window.location.origin}${api}/:id`, async () => {
          await answered.promise;
          return undefined;
        }),
        handler,
      );
      const user = userEvent.setup();
      renderApp(`${page}/${id}`);
      await press(user, label, asks);

      const elsewhere = within(
        screen.getByRole('navigation', { name: messages.nav.breadcrumb }),
      ).getByRole('link');
      elsewhere.focus();
      answered.resolve();

      expect(await screen.findByText(shown)).toBeInTheDocument();
      expect(elsewhere).toHaveFocus();
    },
  );

  it('tetap ke pesan gagal bila User pindah ke Batal selagi Posting berjalan', async () => {
    const answered = deferred();
    server.use(
      signedInAs(admin),
      serve(api, () => salesInvoice.submitted()),
      http.post(`${window.location.origin}${api}/:id/post`, async () => {
        await answered.promise;
        return HttpResponse.json(postingRejected, { status: 422 });
      }),
    );
    const user = userEvent.setup();
    renderApp(`${page}/${id}`);
    await press(user, text.post, true);

    screen.getByRole('button', { name: text.cancel }).focus();
    answered.resolve();

    await expectFocusedMessage(text.postRejected);
  });
});

describe('Aksi dokumen yang Izinnya dicabut', () => {
  const text = messages.sourceDocument(salesInvoices.label);
  const api = '/api/v1/sales-invoices';
  const { id } = salesInvoice.draft();

  it('menjelaskan Posting yang ditolak dan menghilangkan tombolnya', async () => {
    const me = revocablePermissions(admin, () => without(admin, 'sales_invoice.post'));
    server.use(
      me.handler,
      serve(api, () => salesInvoice.submitted()),
      http.post(`${window.location.origin}${api}/:id/post`, () => {
        me.revoke();
        return HttpResponse.json(permissionDenied, { status: 403 });
      }),
    );
    const user = userEvent.setup();
    renderApp(`/sales/invoices/${id}`);

    await confirmPosting(user);

    await expectFocusedMessage(messages.noPermission);
    expect(screen.queryByText(text.postFailed)).not.toBeInTheDocument();
    await waitFor(() => {
      expect(
        screen.queryByRole('button', { name: (name) => name.endsWith(text.post) }),
      ).not.toBeInTheDocument();
    });
  });

  it('tidak meninggalkan fokus di awal halaman bila Izin bacanya ikut hilang', async () => {
    const me = revocablePermissions(admin, () =>
      without(admin, 'sales_invoice.read', 'sales_invoice.post'),
    );
    server.use(
      me.handler,
      serve(api, () => salesInvoice.submitted()),
      http.post(`${window.location.origin}${api}/:id/post`, () => {
        me.revoke();
        return HttpResponse.json(permissionDenied, { status: 403 });
      }),
    );
    const user = userEvent.setup();
    renderApp(`/sales/invoices/${id}`);

    await confirmPosting(user);

    expect(await screen.findByText(messages.forbidden.description)).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByRole('main')).toHaveFocus();
    });
  });

  it('menampilkan alasan server bila Hapus Draf ditolaknya', async () => {
    server.use(
      signedInAs(admin),
      serve(api, () => salesInvoice.draft()),
      http.delete(`${window.location.origin}${api}/:id`, () =>
        HttpResponse.json(
          { type: 'about:blank', title: 'Conflict', status: 409, detail: 'Draf sedang dipakai' },
          { status: 409 },
        ),
      ),
    );
    const user = userEvent.setup();
    renderApp(`/sales/invoices/${id}`);

    await user.click(await screen.findByRole('button', { name: text.delete }));
    await user.click(await screen.findByRole('button', { name: text.confirmDelete }));

    await expectFocusedMessage(messages.rejected);
    expect(screen.getByText('Draf sedang dipakai')).toBeInTheDocument();
  });

  it('menjelaskan Hapus Draf yang ditolak', async () => {
    server.use(
      signedInAs(admin),
      serve(api, () => salesInvoice.draft()),
      http.delete(`${window.location.origin}${api}/:id`, () =>
        HttpResponse.json(permissionDenied, { status: 403 }),
      ),
    );
    const user = userEvent.setup();
    renderApp(`/sales/invoices/${id}`);

    await user.click(await screen.findByRole('button', { name: text.delete }));
    await user.click(await screen.findByRole('button', { name: text.confirmDelete }));

    await expectFocusedMessage(messages.noPermission);
    expect(screen.queryByText(text.deleteFailed)).not.toBeInTheDocument();
  });
});
