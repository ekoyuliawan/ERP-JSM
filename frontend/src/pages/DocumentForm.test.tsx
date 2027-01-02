import { onlineManager } from '@tanstack/react-query';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HttpResponse, http } from 'msw';
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';

import type {
  CashMovementFormOptions,
  CostCenterRef,
  ManualJournalFormOptions,
  Permission,
  SalesInvoiceFormOptions,
} from '../lib/api/client';
import { documentLimits } from '../lib/documentLimits';
import { messages } from '../lib/messages';
import { queryKeys } from '../lib/queryKeys';
import {
  type SourceDocumentAdapter,
  cashDisbursements,
  cashReceipts,
  manualJournals,
  salesInvoices,
} from '../lib/sourceDocuments';
import { admin, signedInAs, accountButton } from '../test/auth';
import { deferred } from '../test/deferred';
import { cashDisbursement, cashReceipt, manualJournal, salesInvoice } from '../test/documents';
import {
  bcaRef,
  cash,
  idr,
  jasa,
  net30,
  ppn12,
  rent,
  revenue,
  salaries,
  sinar,
} from '../test/fixtures';
import { expectFocusedMessage } from '../test/focus';
import { reconnect } from '../test/reconnect';
import { recordDrawn } from '../test/recordDrawn';
import { findMainMenu, openModule, visit } from '../test/menu';
import { renderApp } from '../test/renderApp';
import { typeDate } from '../test/date';
import { findQuestion } from '../test/confirm';
import { server } from '../test/server';
import {
  answer,
  expectNoQuestion,
  unloadPrevented,
  unsavedQuestion,
  visitAmounts,
} from '../test/unsavedChanges';

// The form module of every Source Document with lines, driven through each document's edit
// form: the Draf fixture of both holds Pusat Biaya BPO on its first line, since deactivated, so
// neither document's options offer it any more.
const text = messages.documentForm;

/** What the bar says of a Draf saved at 09.41. */
const savedAt = 'Draf tersimpan pukul 09.41';

// 501 lines are slow under jsdom, so these tests hold a document to 3.
vi.mock('../lib/documentLimits', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib/documentLimits')>();
  return { documentLimits: { ...actual.documentLimits, lines: 3 } };
});

const ops: CostCenterRef = {
  id: '0190f1d2-0000-7000-8000-00000000c002',
  code: 'OPS',
  name: 'Operasional',
};

const journalOptions: ManualJournalFormOptions = {
  currency: idr,
  accounts: [cash, revenue],
  cost_centers: [ops],
};

const invoiceOptions: SalesInvoiceFormOptions = {
  currency: idr,
  customers: [
    {
      ...sinar,
      billing_address: 'Jl. Sinar 1',
      payment_term: net30,
      withholds_pph23: false,
      vat_collector: 'NONE',
    },
  ],
  items: [{ ...jasa, unit: 'Orang', default_tax_code_id: ppn12.id }],
  tax_codes: [
    { ...ppn12, dpp_numerator: 11, dpp_denominator: 12, ppn_rate: '0.12', pph23_rate: '0.02' },
  ],
  cost_centers: [ops],
};

const disbursementOptions: CashMovementFormOptions = {
  currency: idr,
  cash_accounts: [bcaRef],
  accounts: [rent, cash],
  cost_centers: [ops],
};

const receiptOptions: CashMovementFormOptions = {
  currency: idr,
  cash_accounts: [bcaRef],
  accounts: [revenue, salaries, cash],
  cost_centers: [ops],
};

interface Draft {
  id: string;
  draft_code: string;
}

/** One document with lines as these tests drive it. */
interface Case {
  document: SourceDocumentAdapter<unknown>;
  page: string;
  api: string;
  options: object;
  formText: {
    newTitle: string;
    editTitle: (code: string) => string;
    optionsFailed: string;
    notDraft: string;
  };
  fixtures: {
    draft(fields?: {
      version?: number;
    }): Draft & { lines: object[]; version: number; trail: { updated_by: { name: string } } };
    submitted(fields?: { version?: number }): object;
  };
  /** A money input of each line, shown back in id-ID form once left. */
  amountLabel: string;
  /** The line field the server names it by. */
  amountField: string;
  /** A header text the server holds to 100 characters. */
  shortTextLabel: string;
  costCenterLabel: string;
  /** A list of each line with another isian after it, and a choice it offers. */
  list: { label: string; id: string; code: string };
  /** The header date, and the header text that takes more than one row. */
  dateLabel: string;
  /** The name the server gives that date in a refusal. */
  dateField: string;
  multilineLabel: string;
  /** The first required header field on screen; `filled` when a new document starts it filled. */
  firstRequired: { label: string; filled?: boolean };
  /** Two header fields the server may name, by field and label, in the order on screen. */
  headerFields: [ServerField, ServerField];
  saveFailed: string;
}

interface ServerField {
  field: string;
  label: string;
}

const cases: Case[] = [
  {
    document: manualJournals,
    page: '/finance/manual-journals',
    api: '/api/v1/manual-journals',
    options: journalOptions,
    formText: messages.manualJournals,
    fixtures: manualJournal,
    amountLabel: messages.manualJournals.amountLabel,
    amountField: 'amount',
    shortTextLabel: messages.manualJournals.referenceLabel,
    costCenterLabel: messages.manualJournals.costCenterLabel,
    list: { label: messages.manualJournals.costCenterLabel, ...ops },
    dateLabel: messages.manualJournals.dateLabel,
    dateField: 'journal_date',
    multilineLabel: messages.manualJournals.descriptionLabel,
    saveFailed: messages.manualJournals.saveFailed,
    firstRequired: { label: messages.manualJournals.dateLabel, filled: true },
    headerFields: [
      { field: 'description', label: messages.manualJournals.descriptionLabel },
      { field: 'external_reference', label: messages.manualJournals.referenceLabel },
    ],
  },
  {
    document: salesInvoices,
    page: '/sales/invoices',
    api: '/api/v1/sales-invoices',
    options: invoiceOptions,
    formText: messages.salesInvoices,
    fixtures: salesInvoice,
    amountLabel: messages.salesInvoices.unitPriceLabel,
    amountField: 'unit_price',
    shortTextLabel: messages.salesInvoices.customerReferenceLabel,
    costCenterLabel: messages.salesInvoices.costCenterLabel,
    // Pusat Biaya is the last isian of an invoice's line, so an Enter there adds a line.
    list: { label: messages.salesInvoices.taxCodeLabel, ...ppn12 },
    dateLabel: messages.salesInvoices.invoiceDateLabel,
    dateField: 'invoice_date',
    multilineLabel: messages.salesInvoices.notesLabel,
    saveFailed: messages.salesInvoices.saveFailed,
    firstRequired: { label: messages.salesInvoices.customerLabel },
    headerFields: [
      { field: 'customer_id', label: messages.salesInvoices.customerLabel },
      { field: 'invoice_date', label: messages.salesInvoices.invoiceDateLabel },
    ],
  },
  {
    document: cashDisbursements,
    page: '/cash-bank/disbursements',
    api: '/api/v1/cash-disbursements',
    options: disbursementOptions,
    formText: messages.cashDisbursements,
    fixtures: cashDisbursement,
    amountLabel: messages.cashDisbursements.amountLabel,
    amountField: 'amount',
    shortTextLabel: messages.cashDisbursements.referenceLabel,
    costCenterLabel: messages.cashDisbursements.costCenterLabel,
    list: { label: messages.cashDisbursements.costCenterLabel, ...ops },
    dateLabel: messages.cashDisbursements.dateLabel,
    dateField: 'document_date',
    multilineLabel: messages.cashDisbursements.notesLabel,
    saveFailed: messages.cashDisbursements.saveFailed,
    firstRequired: { label: messages.cashDisbursements.cashAccountLabel },
    headerFields: [
      { field: 'cash_account_id', label: messages.cashDisbursements.cashAccountLabel },
      { field: 'document_date', label: messages.cashDisbursements.dateLabel },
    ],
  },
  {
    document: cashReceipts,
    page: '/cash-bank/receipts',
    api: '/api/v1/cash-receipts',
    options: receiptOptions,
    formText: messages.cashReceipts,
    fixtures: cashReceipt,
    amountLabel: messages.cashReceipts.amountLabel,
    amountField: 'amount',
    shortTextLabel: messages.cashReceipts.referenceLabel,
    costCenterLabel: messages.cashReceipts.costCenterLabel,
    list: { label: messages.cashReceipts.costCenterLabel, ...ops },
    dateLabel: messages.cashReceipts.dateLabel,
    dateField: 'document_date',
    multilineLabel: messages.cashReceipts.notesLabel,
    saveFailed: messages.cashReceipts.saveFailed,
    firstRequired: { label: messages.cashReceipts.cashAccountLabel },
    headerFields: [
      { field: 'cash_account_id', label: messages.cashReceipts.cashAccountLabel },
      { field: 'document_date', label: messages.cashReceipts.dateLabel },
    ],
  },
];

const validationFailed = (errors: { field: string; message: string }[]) => ({
  type: 'about:blank',
  title: 'Unprocessable Entity',
  status: 422,
  code: 'VALIDATION_FAILED',
  errors,
});

/** The options of the dropdown last opened, by their label. */
function offered(label: string): HTMLElement[] {
  return screen
    .queryAllByTitle(label)
    .filter((element) => element.classList.contains('ant-select-item-option'));
}

describe.each(cases)(
  'Form $document.label',
  ({
    document,
    page,
    api,
    options,
    formText,
    fixtures,
    amountLabel,
    amountField,
    shortTextLabel,
    costCenterLabel,
    list,
    dateLabel,
    dateField,
    multilineLabel,
    firstRequired,
    headerFields,
    saveFailed,
  }) => {
    const cycle = messages.sourceDocument(document.label);
    const { id, draft_code } = fixtures.draft();
    const url = (path = '') => `${window.location.origin}${api}${path}`;
    const serveOptions = http.get(url('/form-options'), () => HttpResponse.json(options));
    const may = (...actions: string[]) =>
      admin.permissions.filter((permission: Permission) =>
        actions.some((action) => permission === `${document.permissions}.${action}`),
      );

    // A form of a Faktur Penjualan asks for the open Uang Muka and the last prices on paths `/:id`
    // matches too.
    const otherReads = (params: { id?: unknown }) =>
      params.id === 'open-deposits' || params.id === 'last-prices';
    const serveDraft = http.get(url('/:id'), ({ params }) =>
      otherReads(params) ? undefined : HttpResponse.json(fixtures.draft()),
    );

    beforeEach(() => {
      server.use(
        http.get(url('/open-deposits'), () => HttpResponse.json({ items: [] })),
        http.get(url('/last-prices'), () => HttpResponse.json({ items: [] })),
      );
    });

    async function openEdit() {
      const user = userEvent.setup();
      renderApp(`${page}/${id}/edit`);
      await screen.findByRole('button', { name: text.save });
      return user;
    }

    const broken = () => new HttpResponse(null, { status: 500 });
    const retryButton = () => screen.getByRole('button', { name: messages.retry });
    const heading = (name: string) => screen.getByRole('heading', { name });

    /** The Draf and the choices, each failing its first `fails` requests, and counting them. */
    function serveFailing(fails: { draft?: number; options?: number }) {
      const requests = { draft: 0, options: 0 };
      const first = deferred();
      server.use(
        signedInAs(admin),
        http.get(url('/form-options'), async () => {
          requests.options += 1;
          await first.promise;
          return requests.options <= (fails.options ?? 0) ? broken() : HttpResponse.json(options);
        }),
        http.get(url('/:id'), async ({ params }) => {
          if (otherReads(params)) {
            return undefined;
          }
          requests.draft += 1;
          await first.promise;
          return requests.draft <= (fails.draft ?? 0)
            ? broken()
            : HttpResponse.json(fixtures.draft());
        }),
      );
      return { requests, answer: first.resolve };
    }

    it('berjudul selama form baru dimuat dan saat gagal, dan Coba lagi memulihkannya', async () => {
      const { answer } = serveFailing({ options: 1 });
      const user = userEvent.setup();
      renderApp(document.routes.create.to);

      expect(await screen.findByRole('heading', { name: formText.newTitle })).toBeInTheDocument();
      answer();
      expect(await screen.findByText(formText.optionsFailed)).toBeInTheDocument();
      expect(heading(formText.newTitle)).toBeInTheDocument();
      expect(screen.getByRole('link', { name: cycle.backToList })).toBeInTheDocument();

      await user.click(retryButton());

      expect(await screen.findByRole('button', { name: text.save })).toBeInTheDocument();
    });

    it.each([
      { failed: 'Draf', fails: { draft: 1 }, message: cycle.loadFailed },
      { failed: 'pilihan', fails: { options: 1 }, message: formText.optionsFailed },
      { failed: 'Draf dan pilihan', fails: { draft: 1, options: 1 }, message: cycle.loadFailed },
    ])(
      'berjudul selama form ubah dimuat dan saat $failed gagal, dan Coba lagi memuat ulang yang gagal saja',
      async ({ fails, message }) => {
        const { requests, answer } = serveFailing(fails);
        const user = userEvent.setup();
        renderApp(`${page}/${id}/edit`);

        expect(
          await screen.findByRole('heading', { name: cycle.editDocumentTitle }),
        ).toBeInTheDocument();
        answer();
        expect(await screen.findByText(message)).toBeInTheDocument();
        expect(screen.getByRole('link', { name: cycle.backToList })).toBeInTheDocument();

        await user.click(retryButton());

        expect(await screen.findByRole('button', { name: text.save })).toBeInTheDocument();
        expect(heading(formText.editTitle(draft_code))).toBeInTheDocument();
        expect(requests).toEqual({
          draft: 1 + (fails.draft ?? 0),
          options: 1 + (fails.options ?? 0),
        });
      },
    );

    it.each([
      {
        state: 'tidak ditemukan',
        status: 404,
        answer: { type: 'about:blank', title: 'Not Found', status: 404, code: 'NOT_FOUND' },
        title: cycle.editDocumentTitle,
        message: cycle.notFound,
      },
      {
        state: 'sudah tidak berstatus Draf',
        status: 200,
        answer: fixtures.submitted(),
        title: formText.editTitle(draft_code),
        message: formText.notDraft,
      },
    ])(
      'menampilkan form ubah berjudul tanpa Coba lagi bila Draf-nya $state',
      async ({ status, answer, title, message }) => {
        server.use(
          signedInAs(admin),
          serveOptions,
          http.get(url('/:id'), () => HttpResponse.json(answer, { status })),
        );
        renderApp(`${page}/${id}/edit`);

        expect(await screen.findByText(message)).toBeInTheDocument();
        expect(heading(title)).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: messages.retry })).not.toBeInTheDocument();
      },
    );

    it('tidak menawarkan Coba lagi untuk dokumen bukan Draf meski pilihannya gagal', async () => {
      server.use(
        signedInAs(admin),
        http.get(url('/form-options'), broken),
        http.get(url('/:id'), () => HttpResponse.json(fixtures.submitted())),
      );
      renderApp(`${page}/${id}/edit`);

      expect(await screen.findByText(formText.notDraft)).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: messages.retry })).not.toBeInTheDocument();
    });

    it('mempertahankan isian dan pesan konflik bila muat ulang sesudahnya gagal', async () => {
      let failing = false;
      let failed = 0;
      const answered = (body: object) => (info: { params: { id?: unknown } }) => {
        if (otherReads(info.params)) {
          return undefined;
        }
        if (!failing) {
          return HttpResponse.json(body);
        }
        failed += 1;
        return broken();
      };
      server.use(
        signedInAs(admin),
        http.get(url('/form-options'), answered(options)),
        http.get(url('/:id'), answered(fixtures.draft())),
        http.put(url('/:id'), () => {
          failing = true;
          return HttpResponse.json(
            { type: 'about:blank', title: 'Conflict', status: 409, code: 'VERSION_CONFLICT' },
            { status: 409 },
          );
        }),
      );
      const user = userEvent.setup();
      const { queryClient } = renderApp(`${page}/${id}/edit`);
      await screen.findByRole('button', { name: text.save });
      await user.clear(screen.getByLabelText(shortTextLabel));
      await user.type(screen.getByLabelText(shortTextLabel), 'PO-777');

      await user.click(screen.getByRole('button', { name: text.save }));

      expect(await screen.findByText(cycle.changedByOther)).toBeInTheDocument();
      await waitFor(() => {
        expect(failed).toBe(2);
        expect(queryClient.isFetching()).toBe(0);
      });
      expect(screen.getByLabelText(shortTextLabel)).toHaveValue('PO-777');
      expect(screen.getByText(cycle.changedByOther)).toBeInTheDocument();
    });

    it('memberi tahu tanggal periode tertutup saat ditinggalkan, dan Draf tetap tersimpan', async () => {
      let sent = 0;
      server.use(
        signedInAs({ ...admin, open_since: '2026-11-01' }),
        serveOptions,
        serveDraft,
        http.put(url('/:id'), () => {
          sent += 1;
          return HttpResponse.json(fixtures.draft());
        }),
      );
      const user = userEvent.setup();
      renderApp(`${page}/${id}/edit`);
      await screen.findByRole('button', { name: text.save });
      const date = screen.getByLabelText(dateLabel);
      const said = messages.date.periodClosed('Nov 2026');

      await typeDate(user, date, '5/3/2026');

      expect(screen.getByText(said)).toBeInTheDocument();
      expect(date).toHaveAccessibleDescription(said);
      expect(date).not.toHaveAttribute('aria-invalid', 'true');
      await user.click(screen.getByRole('button', { name: text.save }));
      await waitFor(() => {
        expect(sent).toBe(1);
      });
    });

    it('tidak mengatakan apa pun tentang tanggal di periode yang terbuka', async () => {
      server.use(signedInAs({ ...admin, open_since: '2026-11-01' }), serveOptions);
      const user = userEvent.setup();
      renderApp(`${page}/new`);
      await screen.findByRole('button', { name: text.save });

      await typeDate(user, screen.getByLabelText(dateLabel), '1/11/2026');

      await waitFor(() => {
        expect(screen.queryByText(messages.date.periodClosed('Nov 2026'))).not.toBeInTheDocument();
      });
    });

    it('mengganti penolakan periode dari server dengan catatan satu baris', async () => {
      const refusal = 'tanggal 5 Mar 2026 tidak berada di Periode Fiskal yang terbuka';
      server.use(
        signedInAs({ ...admin, open_since: '2026-11-01' }),
        serveOptions,
        serveDraft,
        http.put(url('/:id'), () =>
          HttpResponse.json(validationFailed([{ field: dateField, message: refusal }]), {
            status: 422,
          }),
        ),
      );
      const user = userEvent.setup();
      renderApp(`${page}/${id}/edit`);
      await screen.findByRole('button', { name: text.save });
      const date = screen.getByLabelText(dateLabel);
      await typeDate(user, date, '5/3/2026');

      await user.click(screen.getByRole('button', { name: text.save }));

      await waitFor(() => {
        expect(date).toHaveAttribute('aria-invalid', 'true');
      });
      expect(date).toHaveAccessibleDescription(messages.date.periodClosed('Nov 2026'));
      expect(screen.queryByText(refusal)).not.toBeInTheDocument();
    });

    it('membuka versi terbaru sesudah bentrok, bertanya dulu, dan menyebut pengubahnya', async () => {
      const draft = fixtures.draft();
      const theirs = {
        ...draft,
        version: draft.version + 1,
        trail: {
          ...draft.trail,
          updated_by: {
            id: '0190f1d2-0000-7000-8000-0000000000b1',
            email: 'budi@jsm.co.id',
            name: 'Budi',
          },
        },
      };
      let changed = false;
      server.use(
        signedInAs(admin),
        serveOptions,
        http.get(url('/:id'), ({ params }) =>
          otherReads(params) ? undefined : HttpResponse.json(changed ? theirs : draft),
        ),
        http.put(url('/:id'), () => {
          changed = true;
          return HttpResponse.json(
            { type: 'about:blank', title: 'Conflict', status: 409, code: 'VERSION_CONFLICT' },
            { status: 409 },
          );
        }),
      );
      const user = userEvent.setup();
      renderApp(`${page}/${id}/edit`);
      await screen.findByRole('button', { name: text.save });
      const reference = () => screen.getByLabelText(shortTextLabel);
      const before = String(reference().getAttribute('value'));
      await user.clear(reference());
      await user.type(reference(), 'PO-777');

      await user.click(screen.getByRole('button', { name: text.save }));

      expect(
        await screen.findByText(messages.changedBy(cycle.changedByOther, 'Budi')),
      ).toBeInTheDocument();
      expect(screen.getByText(messages.losesInput)).toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: messages.openLatest }));
      const question = await findQuestion(messages.openLatestQuestion);
      await user.click(
        within(question).getByRole('button', { name: messages.unsavedChanges.stay }),
      );
      expect(reference()).toHaveValue('PO-777');

      await user.click(screen.getByRole('button', { name: messages.openLatest }));
      await user.click(
        within(await findQuestion(messages.openLatestQuestion)).getByRole('button', {
          name: messages.openLatest,
        }),
      );

      await waitFor(() => {
        expect(reference()).toHaveValue(before);
      });
      expect(
        screen.queryByText(messages.changedBy(cycle.changedByOther, 'Budi')),
      ).not.toBeInTheDocument();
    });

    it('memfokuskan isian wajib pertama yang kosong saat disimpan', async () => {
      server.use(signedInAs(admin), serveOptions);
      const user = userEvent.setup();
      renderApp(`${page}/new`);
      const save = await screen.findByRole('button', { name: text.save });
      const first = screen.getByLabelText(firstRequired.label);
      if (firstRequired.filled === true) {
        await user.clear(first);
      }

      await user.click(save);

      await waitFor(() => {
        expect(first).toHaveFocus();
      });
    });

    it('memfokuskan satu-satunya isian baris yang salah saat disimpan', async () => {
      server.use(signedInAs(admin), serveOptions, serveDraft);
      const user = await openEdit();
      const lines = screen.getAllByRole('button', { name: /^Hapus baris/ }).length;
      const amount = screen.getByRole('textbox', { name: text.inLine(amountLabel, lines) });
      await user.clear(amount);
      // Wrong rather than empty, which some documents may save.
      await user.type(amount, 'x');

      await user.click(screen.getByRole('button', { name: text.save }));

      await waitFor(() => {
        expect(amount).toHaveFocus();
      });
    });

    const [upper, lower] = headerFields;
    const reversed = [
      { field: lower.field, message: 'Isian kedua ditolak' },
      { field: upper.field, message: 'Isian pertama ditolak' },
    ];

    it.each([
      { action: text.save, path: '/:id', method: 'put' as const },
      { action: text.saveAndSubmit, path: '/:id/submit', method: 'post' as const },
    ])(
      '$action yang ditolak server memfokuskan isian disebut yang paling atas di layar',
      async ({ action, path, method }) => {
        server.use(
          signedInAs(admin),
          serveOptions,
          serveDraft,
          http.put(url('/:id'), () => HttpResponse.json(fixtures.draft({ version: 4 }))),
        );
        server.use(
          http[method](url(path), () =>
            HttpResponse.json(validationFailed(reversed), { status: 422 }),
          ),
        );
        const user = await openEdit();

        await user.click(screen.getByRole('button', { name: action }));

        await waitFor(() => {
          expect(screen.getByLabelText(upper.label)).toHaveFocus();
        });
        expect(screen.getByLabelText(lower.label)).toHaveAccessibleDescription(
          'Isian kedua ditolak',
        );
      },
    );

    it.each([
      { status: 409, code: 'VERSION_CONFLICT', message: cycle.changedByOther },
      { status: 500, code: 'INTERNAL_ERROR', message: saveFailed },
    ])(
      'memfokuskan pesan gagal simpan $status, juga saat simpan diulang',
      async ({ status, code, message }) => {
        let puts = 0;
        server.use(
          signedInAs(admin),
          serveOptions,
          serveDraft,
          http.put(url('/:id'), () => {
            puts += 1;
            return HttpResponse.json(
              { type: 'about:blank', title: 'Gagal', status, code },
              { status },
            );
          }),
        );
        const user = await openEdit();
        const reference = screen.getByLabelText(shortTextLabel);
        await user.clear(reference);
        await user.type(reference, 'REF-1');
        const save = screen.getByRole('button', { name: text.save });

        await user.click(save);
        await expectFocusedMessage(message);
        await user.click(await screen.findByRole('button', { name: text.save }));

        await expectFocusedMessage(message);
        expect(puts).toBe(2);
        expect(reference).toHaveValue('REF-1');
      },
    );

    it('tidak memindahkan fokus ke pesan saat baris yang ditolak dihapus', async () => {
      // The last line: removing it takes its fields out of the form.
      const count = fixtures.draft().lines.length;
      server.use(
        signedInAs(admin),
        serveOptions,
        serveDraft,
        http.put(url('/:id'), () =>
          HttpResponse.json(
            validationFailed([
              { field: `lines.${String(count - 1)}.${amountField}`, message: 'nominal ditolak' },
            ]),
            { status: 422 },
          ),
        ),
      );
      const user = await openEdit();
      const amount = screen.getByRole('textbox', { name: text.inLine(amountLabel, count) });
      await user.click(screen.getByRole('button', { name: text.save }));
      await waitFor(() => {
        expect(amount).toHaveFocus();
      });

      await user.click(screen.getByRole('button', { name: text.removeLine(count) }));

      // With its line gone the error has no input left, so it shows above the form.
      const shown = await screen.findByText('Nominal ditolak', { selector: '.ant-alert *' });
      expect(shown.closest('[tabindex="-1"]')).not.toHaveFocus();
    });

    it('memfokuskan pesan kesalahan seluruh baris dari server', async () => {
      server.use(
        signedInAs(admin),
        serveOptions,
        serveDraft,
        http.put(url('/:id'), () =>
          HttpResponse.json(
            validationFailed([{ field: 'lines', message: 'baris tidak bisa disimpan' }]),
            { status: 422 },
          ),
        ),
      );
      const user = await openEdit();

      await user.click(screen.getByRole('button', { name: text.save }));

      await expectFocusedMessage('Baris tidak bisa disimpan');
    });

    it('menampilkan dan memfokuskan batas jumlah baris saat disimpan', async () => {
      const draft = fixtures.draft();
      const [line] = draft.lines;
      const lines = Array.from({ length: documentLimits.lines + 1 }, () => line);
      server.use(
        signedInAs(admin),
        serveOptions,
        http.get(url('/:id'), () => HttpResponse.json({ ...draft, lines })),
      );
      const user = await openEdit();
      const save = screen.getByRole('button', { name: text.save });

      await user.click(save);
      await expectFocusedMessage(text.tooManyLines(documentLimits.lines));
      await user.click(save);

      await expectFocusedMessage(text.tooManyLines(documentLimits.lines));
    });

    it('menyimpan Draf lalu mengajukannya dengan versi masing-masing dalam satu langkah', async () => {
      const puts: { version?: number }[] = [];
      const submits: unknown[] = [];
      let current: object = fixtures.draft();
      server.use(
        signedInAs(admin),
        serveOptions,
        http.get(url('/:id'), () => HttpResponse.json(current)),
        http.put(url('/:id'), async ({ request }) => {
          const body: unknown = await request.json();
          puts.push(typeof body === 'object' && body !== null ? body : {});
          current = fixtures.draft({ version: 4 });
          return HttpResponse.json(current);
        }),
        http.post(url('/:id/submit'), async ({ request }) => {
          submits.push(await request.json());
          current = fixtures.submitted({ version: 5 });
          return HttpResponse.json(current);
        }),
      );
      const user = await openEdit();

      await user.click(screen.getByRole('button', { name: text.saveAndSubmit }));

      await screen.findByRole('heading', { name: cycle.detailTitle(draft_code) });
      expect(puts.map(({ version }) => version)).toEqual([3]);
      expect(submits).toEqual([{ version: 4 }]);
      expect(window.location.pathname).toBe(`${page}/${id}`);
      expect(
        screen.getByText(messages.documentStatus.SUBMITTED, { selector: '[data-status]' }),
      ).toBeInTheDocument();
    });

    it('hanya menawarkan Simpan & ajukan kepada yang boleh mengajukan', async () => {
      server.use(
        signedInAs({ ...admin, permissions: may('read', 'create') }),
        serveOptions,
        http.get(url('/:id'), () => HttpResponse.json(fixtures.draft())),
      );
      await openEdit();

      expect(screen.queryByRole('button', { name: text.saveAndSubmit })).not.toBeInTheDocument();
    });

    it('menempatkan error server per baris pada field barisnya, dan error seluruh baris di atas form', async () => {
      server.use(
        signedInAs(admin),
        serveOptions,
        http.get(url('/:id'), () => HttpResponse.json(fixtures.draft())),
        http.put(url('/:id'), () =>
          HttpResponse.json(
            validationFailed([
              { field: 'lines.0.cost_center_id', message: 'Pusat Biaya BPO sudah nonaktif' },
              { field: 'lines', message: 'paling banyak 500 baris' },
            ]),
            { status: 422 },
          ),
        ),
      );
      const user = await openEdit();

      await user.click(screen.getByRole('button', { name: text.save }));

      const costCenter = screen.getByRole('combobox', { name: text.inLine(costCenterLabel, 1) });
      await waitFor(() => {
        expect(costCenter).toHaveFocus();
      });
      expect(costCenter).toHaveAccessibleDescription(
        'BPO — Business Process Pusat Biaya BPO sudah nonaktif',
      );
      expect(screen.getByText('Paling banyak 500 baris')).toBeInTheDocument();
    });

    it('tetap menampilkan referensi nonaktif yang dipakai Draf tanpa menawarkannya ke baris lain', async () => {
      server.use(
        signedInAs(admin),
        serveOptions,
        http.get(url('/:id'), () => HttpResponse.json(fixtures.draft())),
      );
      const user = await openEdit();
      const bpo = text.refLabel('BPO', 'Business Process');

      expect(screen.getByTitle(bpo)).toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: text.addLine }));
      const lines = screen.getAllByRole('button', { name: /^Hapus baris/ }).length;
      await user.click(screen.getByRole('combobox', { name: text.inLine(costCenterLabel, lines) }));

      expect(await screen.findByTitle(text.refLabel('OPS', 'Operasional'))).toBeInTheDocument();
      expect(offered(bpo)).toHaveLength(0);
    });

    it('menambah dan menghapus baris', async () => {
      server.use(
        signedInAs(admin),
        serveOptions,
        http.get(url('/:id'), () => HttpResponse.json(fixtures.draft())),
      );
      const user = await openEdit();
      const lines = screen.getAllByRole('button', { name: /^Hapus baris/ }).length;

      await user.click(screen.getByRole('button', { name: text.addLine }));
      expect(screen.getByRole('button', { name: text.removeLine(lines + 1) })).toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: text.removeLine(1) }));

      expect(screen.getAllByRole('button', { name: /^Hapus baris/ })).toHaveLength(lines);
      // The first line held BPO; with it gone, so is the only use of that Pusat Biaya.
      expect(screen.queryByTitle(text.refLabel('BPO', 'Business Process'))).toBeNull();
    });

    it('memformat nominal baris saat meninggalkan field', async () => {
      server.use(
        signedInAs(admin),
        serveOptions,
        http.get(url('/:id'), () => HttpResponse.json(fixtures.draft())),
      );
      const user = await openEdit();
      const amount = screen.getByRole('textbox', { name: text.inLine(amountLabel, 1) });

      await user.clear(amount);
      await user.type(amount, '2500000,5');
      await user.tab();

      expect(amount).toHaveValue('2.500.000,50');
      // Its own label shows in it while empty; the line number is only in its accessible name.
      await user.clear(amount);
      expect(amount).toHaveAttribute('placeholder', amountLabel);
    });

    const cancel = () => screen.getByRole('link', { name: cycle.cancel });
    const atDetail = () => screen.findByRole('heading', { name: cycle.detailTitle(draft_code) });

    async function openChanged() {
      const user = await openEdit();
      const reference = screen.getByLabelText(shortTextLabel);
      await user.clear(reference);
      await user.type(reference, 'PO-777');
      return { user, reference };
    }

    it('bertanya sebelum Batal membuang isian yang sudah diubah', async () => {
      server.use(signedInAs(admin), serveOptions, serveDraft);
      const { user, reference } = await openChanged();

      await user.click(cancel());
      const dialog = await unsavedQuestion();
      expect(dialog).toHaveTextContent(messages.unsavedChanges.body);
      await user.click(within(dialog).getByRole('button', { name: messages.unsavedChanges.stay }));

      await waitFor(expectNoQuestion);
      expect(window.location.pathname).toBe(`${page}/${id}/edit`);
      expect(reference).toHaveValue('PO-777');

      await user.click(cancel());
      await answer(user, 'discard');

      expect(await atDetail()).toBeInTheDocument();
      expect(window.location.pathname).toBe(`${page}/${id}`);
    });

    it('tidak bertanya untuk isian yang tidak diubah atau dikembalikan', async () => {
      server.use(signedInAs(admin), serveOptions, serveDraft);
      const user = await openEdit();
      await visitAmounts(user);
      const reference = screen.getByLabelText<HTMLInputElement>(shortTextLabel);
      const original = reference.value;
      await user.type(reference, 'x');
      await user.clear(reference);
      if (original !== '') {
        await user.type(reference, original);
      }
      expect(unloadPrevented()).toBe(false);

      await user.click(cancel());

      expect(await atDetail()).toBeInTheDocument();
      expectNoQuestion();
    });

    it('meminta peramban bertanya saat tab ditutup sesudah isian diubah', async () => {
      server.use(signedInAs(admin), serveOptions, serveDraft);
      await openEdit();
      expect(unloadPrevented()).toBe(false);

      await userEvent.setup().type(screen.getByLabelText(shortTextLabel), 'x');

      await waitFor(() => {
        expect(unloadPrevented()).toBe(true);
      });
    });

    it('tidak bertanya pada form baru yang belum diisi', async () => {
      server.use(signedInAs(admin), serveOptions);
      const user = userEvent.setup();
      renderApp(`${page}/new`);
      await screen.findByRole('button', { name: text.save });

      await user.click(cancel());

      await waitFor(() => {
        expect(window.location.pathname).toBe(page);
      });
      expectNoQuestion();
    });

    it.each([text.save, text.saveAndSubmit])(
      '%s yang berhasil pindah halaman tanpa bertanya',
      async (action) => {
        let current: object = fixtures.draft();
        server.use(
          signedInAs(admin),
          serveOptions,
          http.get(url('/:id'), () => HttpResponse.json(current)),
          http.put(url('/:id'), () => {
            current = fixtures.draft({ version: 4 });
            return HttpResponse.json(current);
          }),
          http.post(url('/:id/submit'), () => {
            current = fixtures.submitted({ version: 5 });
            return HttpResponse.json(current);
          }),
        );
        const { user } = await openChanged();

        await user.click(screen.getByRole('button', { name: action }));

        expect(await atDetail()).toBeInTheDocument();
        expectNoQuestion();
      },
    );

    it('tidak bertanya untuk isian yang sudah tersimpan meski pengajuannya ditolak', async () => {
      server.use(
        signedInAs(admin),
        serveOptions,
        serveDraft,
        http.put(url('/:id'), () => HttpResponse.json(fixtures.draft({ version: 4 }))),
        http.post(url('/:id/submit'), () =>
          HttpResponse.json(
            validationFailed([{ field: headerFields[0].field, message: 'ditolak saat diajukan' }]),
            { status: 422 },
          ),
        ),
      );
      const { user, reference } = await openChanged();

      await user.click(screen.getByRole('button', { name: text.saveAndSubmit }));
      expect(await screen.findByText('Ditolak saat diajukan')).toBeInTheDocument();
      expect(unloadPrevented()).toBe(false);
      // What is typed after that save is not saved yet.
      await user.type(reference, '8');
      await waitFor(() => {
        expect(unloadPrevented()).toBe(true);
      });
      await user.type(reference, '{Backspace}');
      expect(screen.getByText('Ditolak saat diajukan')).toBeInTheDocument();

      await user.click(cancel());

      expect(await atDetail()).toBeInTheDocument();
      expectNoQuestion();
    });

    it('tetap bertanya sesudah simpan yang gagal', async () => {
      server.use(
        signedInAs(admin),
        serveOptions,
        serveDraft,
        http.put(url('/:id'), () => new HttpResponse(null, { status: 500 })),
      );
      const { user } = await openChanged();
      await user.click(screen.getByRole('button', { name: text.save }));
      await expectFocusedMessage(saveFailed);

      await user.click(cancel());

      expect(await unsavedQuestion()).toBeInTheDocument();
    });

    it('meminta masuk lagi di atas formnya bila sesi habis saat menyimpan', async () => {
      server.use(
        signedInAs(admin),
        serveOptions,
        serveDraft,
        http.put(url('/:id'), () =>
          HttpResponse.json(
            { type: 'about:blank', title: 'Unauthorized', status: 401, code: 'UNAUTHENTICATED' },
            { status: 401 },
          ),
        ),
      );
      const { user, reference } = await openChanged();

      await user.click(screen.getByRole('button', { name: text.save }));

      // By its words: AntD's ids repeat under test, so a dialog's name is not to be relied on here.
      expect(await screen.findByText(messages.sessionExpired.title)).toBeInTheDocument();
      expect(reference).toHaveValue('PO-777');
      expectNoQuestion();
    });

    it('menolak teks yang melebihi batas server tanpa memanggil server', async () => {
      let puts = 0;
      server.use(
        signedInAs(admin),
        serveOptions,
        http.get(url('/:id'), () => HttpResponse.json(fixtures.draft())),
        http.put(url('/:id'), () => {
          puts += 1;
          return HttpResponse.json(fixtures.draft({ version: 4 }));
        }),
      );
      const user = await openEdit();
      const reference = screen.getByLabelText(shortTextLabel);

      await user.click(reference);
      await user.paste('x'.repeat(101));
      await user.click(screen.getByRole('button', { name: text.save }));

      await waitFor(() => {
        expect(reference).toHaveAccessibleDescription(text.tooLong(100));
      });
      expect(await screen.findByRole('button', { name: text.save })).toBeEnabled();
      expect(puts).toBe(0);
    });

    describe('Enter di form', () => {
      const amount = () => screen.getByRole('textbox', { name: text.inLine(amountLabel, 1) });
      const reference = () => screen.getByLabelText(shortTextLabel);
      const date = () => screen.getByLabelText(dateLabel);
      const removeButtons = () => screen.getAllByRole('button', { name: /^Hapus baris/ });

      /** Serves a save and a submit, keeping what each write sent. */
      function serveWrites() {
        const writes: { method: string; path: string; body: unknown }[] = [];
        let current: object = fixtures.draft();
        const taking =
          (next: () => object) =>
          async ({ request }: { request: Request }) => {
            const { method } = request;
            const path = new URL(request.url).pathname.slice(api.length);
            writes.push({ method, path, body: await request.json() });
            current = next();
            return HttpResponse.json(current);
          };
        server.use(
          signedInAs(admin),
          serveOptions,
          http.get(url('/:id'), () => HttpResponse.json(current)),
          http.post(
            url(),
            taking(() => fixtures.draft()),
          ),
          http.put(
            url('/:id'),
            taking(() => fixtures.draft({ version: 4 })),
          ),
          http.post(
            url('/:id/submit'),
            taking(() => fixtures.submitted({ version: 5 })),
          ),
        );
        return writes;
      }

      /**
       * Saves by the button and waits for it, then expects that one save, holding `typed`. A save
       * started before it would be counted beside it, or keep the button busy and hold the form
       * as it was before `typed`. So nothing here depends on how soon a write is recorded.
       */
      async function expectOnlySave(
        user: ReturnType<typeof userEvent.setup>,
        writes: ReturnType<typeof serveWrites>,
        typed: string,
      ) {
        await user.click(screen.getByRole('button', { name: text.save }));
        expect(await atDetail()).toBeInTheDocument();
        expect(writes).toHaveLength(1);
        expect(JSON.stringify(writes[0]?.body)).toContain(JSON.stringify(typed));
      }

      it.each([
        { where: 'nominal baris', field: amount, typed: '77', shown: '77,00', sent: '77' },
        {
          where: 'isian teks kepala',
          field: reference,
          typed: 'PO-77',
          shown: 'PO-77',
          sent: 'PO-77',
        },
      ])(
        'tidak menyimpan di $where; alamat dan isian tetap',
        async ({ field, typed, shown, sent }) => {
          const writes = serveWrites();
          const user = await openEdit();
          const input = field();
          await user.clear(input);

          await user.type(input, `${typed}{Enter}`);

          expect(input).not.toHaveFocus();
          expect(input).toHaveValue(shown);
          expect(window.location.pathname).toBe(`${page}/${id}/edit`);
          await expectOnlySave(user, writes, sent);
        },
      );

      it.each([
        { where: 'isian teks kepala', field: reference },
        { where: 'tanggal kepala', field: date },
        { where: 'nominal baris', field: amount },
      ])('tidak memeriksa seluruh form dari $where form baru yang kosong', async ({ field }) => {
        server.use(signedInAs(admin), serveOptions);
        const user = userEvent.setup();
        renderApp(`${page}/new`);
        await screen.findByRole('button', { name: text.save });
        const input = field();
        // The form opened with the focus on an isian, which typing elsewhere leaves behind.
        const opened = window.document.activeElement;

        await user.type(input, '{Enter}');
        // Validation is asynchronous: one that Enter started gets time to show.
        await new Promise((resolve) => setTimeout(resolve, 50));

        // An isian left behind may say what it needs, as after Tab; no other one does.
        const flagged = [...window.document.querySelectorAll('[aria-invalid="true"]')];
        expect(flagged.filter((element) => element !== input && element !== opened)).toEqual([]);
        expect(window.location.pathname).toBe(`${page}/new`);
      });

      it('tidak menyimpan dari peristiwa submit formnya', async () => {
        const writes = serveWrites();
        const user = await openEdit();

        // What a browser raises for Enter in a form with a single text input and no submit button.
        fireEvent.submit(screen.getByRole('form', { name: formText.editTitle(draft_code) }));
        await user.clear(reference());
        await user.type(reference(), 'PO-8');

        await expectOnlySave(user, writes, 'PO-8');
      });

      it.each([
        { action: text.save, sent: ['PUT /' + id] },
        { action: text.saveAndSubmit, sent: ['PUT /' + id, `POST /${id}/submit`] },
      ])('menyimpan tepat sekali saat fokus di $action', async ({ action, sent }) => {
        const writes = serveWrites();
        const user = await openEdit();

        screen.getByRole('button', { name: action }).focus();
        await user.keyboard('{Enter}');

        expect(await atDetail()).toBeInTheDocument();
        expect(writes.map(({ method, path }) => `${method} ${path}`)).toEqual(sent);
      });

      it('tetap membuka dan memilih di pilihan', async () => {
        const writes = serveWrites();
        const user = await openEdit();
        const select = screen.getByRole('combobox', { name: text.inLine(list.label, 1) });
        // rc-select reads the key code, which user-event leaves out.
        const pressEnter = () => {
          fireEvent.keyDown(select, { key: 'Enter', keyCode: 13 });
          fireEvent.keyUp(select, { key: 'Enter', keyCode: 13 });
        };

        select.focus();
        fireEvent.keyDown(select, { key: 'ArrowDown', keyCode: 40 });
        expect(select).toHaveAttribute('aria-expanded', 'true');
        await user.keyboard(list.code);
        pressEnter();

        // Chosen, and on to the next isian.
        await waitFor(() => {
          expect(select).not.toHaveFocus();
        });
        expect(select).toHaveAttribute('aria-expanded', 'false');
        await expectOnlySave(user, writes, list.id);
      });

      it('membuat baris baru di isian beberapa baris dengan Shift+Enter', async () => {
        const writes = serveWrites();
        const user = await openEdit();
        const notes = screen.getByLabelText(multilineLabel);
        await user.clear(notes);

        await user.type(notes, 'satu{Shift>}{Enter}{/Shift}dua');

        expect(notes).toHaveValue('satu\ndua');
        await expectOnlySave(user, writes, 'satu\ndua');
      });

      it('menerima isian dengan Enter lalu pindah ke isian berikutnya', async () => {
        server.use(signedInAs(admin), serveOptions, serveDraft);
        const user = await openEdit();

        await user.type(reference(), '{Enter}');

        expect(reference()).not.toHaveFocus();
        expect(window.document.activeElement?.matches('input, textarea')).toBe(true);
      });

      it.each([
        { where: 'tanggal kepala', field: date, typed: '05/01/2026', shown: '5 Jan 2026' },
        { where: 'nominal baris', field: amount, typed: '77', shown: '77,00' },
      ])('mengganti isi $where yang dicapai dengan papan ketik', async (reached) => {
        server.use(signedInAs(admin), serveOptions, serveDraft);
        const user = await openEdit();

        await user.type(reached.field(), '{Enter}');
        await user.keyboard('{Shift>}{Tab}{/Shift}');
        expect(reached.field()).toHaveFocus();
        await user.keyboard(`${reached.typed}{Enter}`);

        expect(reached.field()).toHaveValue(reached.shown);
      });

      it('membuka baris baru sesudah isian terakhir', async () => {
        server.use(signedInAs(admin), serveOptions, serveDraft);
        const user = await openEdit();
        const count = removeButtons().length;
        // The row of a grid, or the flex line of a form not yet drawn as one.
        const lineOf = (line: number) => {
          const remove = screen.getByRole('button', { name: text.removeLine(line) });
          return remove.closest('tr') ?? remove.parentElement;
        };
        const last = [
          ...(lineOf(count)?.querySelectorAll<HTMLElement>('input, textarea') ?? []),
        ].at(-1);

        last?.focus();
        await user.keyboard('{Enter}');

        expect(removeButtons()).toHaveLength(count + 1);
        expect(lineOf(count + 1)?.querySelector('input')).toHaveFocus();
      });
      it('menjalankan Simpan & ajukan dengan {Control>}{Enter} dari sebuah isian', async () => {
        const writes = serveWrites();
        const user = await openEdit();
        await user.clear(reference());

        await user.type(reference(), 'PO-9{Control>}{Enter}{/Control}');

        expect(await atDetail()).toBeInTheDocument();
        expect(writes.map(({ method, path }) => `${method} ${path}`)).toEqual([
          'PUT /' + id,
          `POST /${id}/submit`,
        ]);
        expect(JSON.stringify(writes[0]?.body)).toContain('"PO-9"');
      });

      it('menyimpan Draf dengan Ctrl+S dan tetap di isian yang sama', async () => {
        const writes = serveWrites();
        const user = await openEdit();
        await user.clear(amount());

        vi.useFakeTimers({ toFake: ['Date'] });
        vi.setSystemTime(new Date(2026, 2, 10, 9, 41));
        await user.type(amount(), '77{Control>}s{/Control}');

        expect(await screen.findByText(savedAt)).toHaveAttribute('role', 'status');
        expect(amount()).toHaveFocus();
        expect(window.location.pathname).toBe(`${page}/${id}/edit`);
        expect(writes.map(({ method, path }) => `${method} ${path}`)).toEqual(['PUT /' + id]);
        expect(JSON.stringify(writes[0]?.body)).toContain('"77"');
        expect(unloadPrevented()).toBe(false);

        // Typed again: it is no longer all saved.
        await user.clear(amount());
        await user.type(amount(), '78');
        expect(screen.queryByText(savedAt)).not.toBeInTheDocument();
        expect(unloadPrevented()).toBe(true);

        // And the next save updates the version the last one answered.
        await user.keyboard('{Control>}s{/Control}');
        expect(await screen.findByText(savedAt)).toBeInTheDocument();
        expect(writes.map(({ method }) => method)).toEqual(['PUT', 'PUT']);
        expect(writes[1]?.body).toMatchObject({ version: 4 });
      });

      it('menyimpan tanggal yang masih diketik dengan Ctrl+S', async () => {
        const writes = serveWrites();
        const user = await openEdit();
        await user.clear(date());

        await user.type(date(), '2/3/2026{Control>}s{/Control}');

        await waitFor(() => {
          expect(writes).toHaveLength(1);
        });
        expect(JSON.stringify(writes[0]?.body)).toContain('"2026-03-02"');
        expect(date()).toHaveFocus();
      });

      it('tidak mengajukan dengan Ctrl+Enter bagi yang tidak boleh mengajukan', async () => {
        const writes = serveWrites();
        server.use(signedInAs({ ...admin, permissions: may('read', 'create') }));
        const user = await openEdit();

        await user.type(reference(), '{Control>}{Enter}{/Control}');
        await new Promise((resolve) => setTimeout(resolve, 50));

        expect(writes).toEqual([]);
        expect(reference()).toHaveFocus();
      });

      it('menyimpan sekali saja bila Ctrl+S ditekan dua kali berturut-turut', async () => {
        const writes = serveWrites();
        const user = await openEdit();

        await user.type(reference(), '8');

        // The second before the first has been checked and sent.
        fireEvent.keyDown(reference(), { key: 's', ctrlKey: true });
        fireEvent.keyDown(reference(), { key: 's', ctrlKey: true });

        await waitFor(() => {
          expect(writes).not.toHaveLength(0);
        });
        await new Promise((resolve) => setTimeout(resolve, 50));
        expect(writes).toHaveLength(1);
      });

      it('menyebut pintasan simpannya', async () => {
        server.use(signedInAs(admin), serveOptions, serveDraft);
        await openEdit();

        expect(screen.getByText(messages.shortcuts.form.saveHint)).toBeInTheDocument();
        expect(screen.getByText(messages.shortcuts.form.submitHint)).toBeInTheDocument();
      });

      it('menaruh fokus di baris yang wajar sesudah sebuah baris dihapus', async () => {
        server.use(signedInAs(admin), serveOptions, serveDraft);
        const user = await openEdit();
        await user.click(screen.getByRole('button', { name: text.addLine }));
        const count = removeButtons().length;

        await user.click(screen.getByRole('button', { name: text.removeLine(1) }));
        expect(screen.getByRole('button', { name: text.removeLine(1) })).toHaveFocus();

        for (let line = count - 1; line > 0; line -= 1) {
          await user.click(screen.getByRole('button', { name: text.removeLine(line) }));
        }
        expect(screen.getByRole('button', { name: text.addLine })).toHaveFocus();
      });

      it('tetap menjalankan Tambah baris, Hapus baris, dan Batal', async () => {
        const writes = serveWrites();
        const user = await openEdit();
        const count = removeButtons().length;

        screen.getByRole('button', { name: text.addLine }).focus();
        await user.keyboard('{Enter}');
        expect(removeButtons()).toHaveLength(count + 1);
        screen.getByRole('button', { name: text.removeLine(count + 1) }).focus();
        await user.keyboard('{Enter}');
        expect(removeButtons()).toHaveLength(count);
        cancel().focus();
        await user.keyboard('{Enter}');

        expect(await atDetail()).toBeInTheDocument();
        expect(writes).toEqual([]);
      });
    });
  },
);

describe('Fokus form dokumen yang selesai dimuat', () => {
  const nav = messages.nav;
  const journal = messages.manualJournals;
  // The first isian of a new Jurnal Umum with nothing in it: its date starts filled.
  const firstEmpty = () => screen.getByLabelText(journal.descriptionLabel);

  /** A new Jurnal Umum whose choices are held back until `resolve`. */
  function serveHeld() {
    const choices = deferred();
    server.use(
      signedInAs(admin),
      http.get('/api/v1/manual-journals', () => HttpResponse.json({ items: [], total: 0 })),
      http.get('/api/v1/manual-journals/form-options', async () => {
        await choices.promise;
        return HttpResponse.json(journalOptions);
      }),
    );
    return choices;
  }

  async function arrive(choices: ReturnType<typeof deferred>) {
    choices.resolve();
    await screen.findByRole('button', { name: text.save });
  }

  async function followCreateLink(user: ReturnType<typeof userEvent.setup>) {
    renderApp('/finance/manual-journals');
    (await screen.findByRole('link', { name: journal.create })).focus();
    await user.keyboard('{Enter}');
    await screen.findByRole('heading', { name: journal.newTitle });
  }

  it('tidak mengambil fokus dari User yang selagi menunggu sudah pindah ke menu', async () => {
    const choices = serveHeld();
    const user = userEvent.setup();
    await followCreateLink(user);
    const module = within(await findMainMenu()).getByRole('button', { name: nav.finance });
    module.focus();

    await arrive(choices);

    expect(module).toHaveFocus();
  });

  // A timer between the look at where the User is and the focus took it back from Bantuan (#839).
  it('tidak merebut fokus dari Bantuan yang dibuka begitu form tampil', async () => {
    const choices = serveHeld();
    const user = userEvent.setup();
    await followCreateLink(user);
    const start = setTimeout.bind(window);
    const waiting: (() => void)[] = [];
    vi.stubGlobal('setTimeout', (run: () => void, wait?: number) => {
      if (wait === undefined) {
        waiting.push(run);
        return 0;
      }
      return start(run, wait);
    });
    onTestFinished(() => {
      vi.unstubAllGlobals();
    });

    await arrive(choices);
    await user.click(screen.getByRole('button', { name: messages.help.title }));
    const help = screen.getByRole('complementary', { name: messages.help.title });
    expect(help).toHaveFocus();
    act(() => {
      waiting.forEach((run) => {
        run();
      });
    });

    expect(help).toHaveFocus();
  });

  it('memulai di isian kosong pertama pada form yang dibuka lewat tautan dengan Enter', async () => {
    const choices = serveHeld();
    await followCreateLink(userEvent.setup());

    await arrive(choices);

    expect(firstEmpty()).toHaveFocus();
  });

  it('memulai di isian kosong pertama juga bila fokus masih di tombol yang memegangnya saat pindah halaman', async () => {
    const choices = serveHeld();
    const { router } = renderApp('/finance/manual-journals');
    await findMainMenu();
    // A button of the frame stays on the page, as it does under the browser's back button.
    const search = screen.getByRole('button', { name: new RegExp(messages.search.button) });
    search.focus();
    await act(() => router.navigate({ to: '/finance/manual-journals/new' }));
    await screen.findByRole('heading', { name: journal.newTitle });
    expect(search).toHaveFocus();

    await arrive(choices);

    expect(firstEmpty()).toHaveFocus();
  });

  it('memulai di isian kosong pertama pada form yang dibuka lewat Cari', async () => {
    const choices = serveHeld();
    const user = userEvent.setup();
    renderApp('/finance/manual-journals');
    await findMainMenu();
    await user.keyboard('{Control>}k{/Control}');
    await user.type(
      screen.getByRole('combobox', { name: messages.search.title }),
      `${journal.create}{Enter}`,
    );
    await screen.findByRole('heading', { name: journal.newTitle });

    await arrive(choices);

    expect(firstEmpty()).toHaveFocus();
  });

  it('memulai di isian kosong pertama juga bila pilihannya sudah dimuat saat dibuka lewat Cari', async () => {
    serveHeld().resolve();
    const user = userEvent.setup();
    const { router } = renderApp('/finance/manual-journals/new');
    await screen.findByRole('button', { name: text.save });
    await act(() => router.navigate({ to: '/finance/manual-journals' }));
    await screen.findByRole('link', { name: journal.create });
    await user.keyboard('{Control>}k{/Control}');
    await user.type(
      screen.getByRole('combobox', { name: messages.search.title }),
      `${journal.create}{Enter}`,
    );
    await screen.findByRole('heading', { name: journal.newTitle });
    await act(() => new Promise((done) => setTimeout(done, 50)));

    expect(firstEmpty()).toHaveFocus();
  });
});

describe('Meninggalkan form dokumen yang sudah diubah', () => {
  const list = '/finance/manual-journals';
  const savedNote = /^Draf tersimpan pukul \d{2}\.\d{2}$/;
  const reference = () => screen.getByLabelText(messages.manualJournals.referenceLabel);
  const serve = [
    signedInAs(admin),
    http.get('/api/v1/manual-journals', () => HttpResponse.json({ items: [], total: 0 })),
    http.get('/api/v1/manual-journals/form-options', () => HttpResponse.json(journalOptions)),
  ];

  /** A new Jurnal Umum, reached from its list, with a reference typed. */
  async function openChanged() {
    server.use(...serve);
    const user = userEvent.setup();
    renderApp(list);
    await user.click(await screen.findByRole('link', { name: messages.manualJournals.create }));
    await screen.findByRole('button', { name: text.save });
    await user.type(reference(), 'REF-1');
    return user;
  }

  it('bertanya pada tautan menu, dan Escape berarti lanjut mengisi', async () => {
    const user = await openChanged();

    await visit(user, messages.nav.sales, messages.nav.customers);
    const stay = within(await unsavedQuestion()).getByRole('button', {
      name: messages.unsavedChanges.stay,
    });
    await waitFor(() => {
      expect(stay).toHaveFocus();
    });
    await user.keyboard('{Escape}');

    await waitFor(expectNoQuestion);
    expect(window.location.pathname).toBe(`${list}/new`);
    expect(reference()).toHaveValue('REF-1');
    expect(document.body).not.toHaveFocus();

    server.use(http.get('/api/v1/customers', () => HttpResponse.json({ items: [], total: 0 })));
    await visit(user, messages.nav.sales, messages.nav.customers);
    await answer(user, 'discard');

    expect(
      await screen.findByRole('heading', { name: messages.customers.title }),
    ).toBeInTheDocument();
    expect(window.location.pathname).toBe('/sales/customers');
  });

  // The answers of the question: the close button at its top has no words.
  const askedButtons = async () =>
    within(await unsavedQuestion())
      .getAllByRole('button')
      .map((button) => button.textContent)
      .filter((words) => words !== '');

  it('menyebut Draf baru dan menawarkan Simpan draf, lalu meneruskan perpindahannya', async () => {
    let sent = 0;
    server.use(
      http.post('/api/v1/manual-journals', () => {
        sent += 1;
        return HttpResponse.json(manualJournal.draft(), { status: 201 });
      }),
      http.get('/api/v1/customers', () => HttpResponse.json({ items: [], total: 0 })),
    );
    const user = await openChanged();

    await visit(user, messages.nav.sales, messages.nav.customers);
    expect(await unsavedQuestion()).toHaveTextContent(
      messages.unsavedChanges.saveNewTitle(messages.nav.manualJournals),
    );
    expect(await askedButtons()).toEqual([
      messages.unsavedChanges.discard,
      messages.unsavedChanges.stay,
      text.save,
    ]);
    await answer(user, 'save');

    expect(
      await screen.findByRole('heading', { name: messages.customers.title }),
    ).toBeInTheDocument();
    expect(window.location.pathname).toBe('/sales/customers');
    expect(sent).toBe(1);
  });

  it('menyebut kode Draf yang diubah', async () => {
    const draft = manualJournal.draft();
    server.use(
      ...serve,
      http.get('/api/v1/manual-journals/:id', () => HttpResponse.json(draft)),
    );
    const user = userEvent.setup();
    renderApp(`${list}/${draft.id}/edit`);
    await screen.findByRole('button', { name: text.save });
    await user.type(reference(), '8');

    await visit(user, messages.nav.finance, messages.nav.manualJournals);

    expect(await unsavedQuestion()).toHaveTextContent(
      messages.unsavedChanges.saveTitle(draft.draft_code),
    );
  });

  it('tetap di form dengan pesannya bila Simpan draf dari pertanyaan itu ditolak', async () => {
    server.use(http.post('/api/v1/manual-journals', () => new HttpResponse(null, { status: 500 })));
    const user = await openChanged();

    await visit(user, messages.nav.sales, messages.nav.customers);
    await answer(user, 'save');

    expect(await screen.findByText(messages.manualJournals.saveFailed)).toBeInTheDocument();
    expectNoQuestion();
    expect(window.location.pathname).toBe(`${list}/new`);
    expect(reference()).toHaveValue('REF-1');

    // The leaving it held is let go: the next one is asked about again.
    await visit(user, messages.nav.sales, messages.nav.customers);
    expect(await unsavedQuestion()).toBeInTheDocument();
  });

  /** Keeps each write of a new Jurnal Umum, answering it as saved. */
  function serveNewSaves() {
    const writes: { method: string; body: unknown }[] = [];
    const taking =
      (status: number, version: number) =>
      async ({ request }: { request: Request }) => {
        writes.push({ method: request.method, body: await request.json() });
        return HttpResponse.json(manualJournal.draft({ version }), { status });
      };
    server.use(
      http.post('/api/v1/manual-journals', taking(201, 3)),
      http.put('/api/v1/manual-journals/:id', taking(200, 4)),
      http.get('/api/v1/customers', () => HttpResponse.json({ items: [], total: 0 })),
    );
    return writes;
  }

  it('membuat satu Draf dengan dua versi dari dua Ctrl+S di form baru', async () => {
    const user = await openChanged();
    const writes = serveNewSaves();

    await user.keyboard('{Control>}s{/Control}');
    expect(await screen.findByText(savedNote)).toBeInTheDocument();
    expect(window.location.pathname).toBe(`${list}/new`);
    await user.keyboard('{Control>}s{/Control}');

    await waitFor(() => {
      expect(writes.map(({ method }) => method)).toEqual(['POST', 'PUT']);
    });
    expect(writes[1]?.body).toMatchObject({ version: 3 });
    expect(reference()).toHaveFocus();
  });

  describe('diminta lagi di alamatnya sendiri (#660)', () => {
    const ways = {
      'Ctrl K': async (user: ReturnType<typeof userEvent.setup>) => {
        await user.keyboard('{Control>}k{/Control}');
        await user.type(
          screen.getByRole('combobox', { name: messages.search.title }),
          `${messages.manualJournals.create}{Enter}`,
        );
      },
      'tombol + di menu': async (user: ReturnType<typeof userEvent.setup>) => {
        const panel = await openModule(user, messages.nav.finance);
        await user.click(within(panel).getByRole('link', { name: messages.manualJournals.create }));
      },
    };

    describe.each(Object.entries(ways))('lewat %s', (_, askAgain) => {
      it('membuka form kosong sesudah Ctrl+S, dan simpan berikutnya membuat Draf baru', async () => {
        const user = await openChanged();
        const writes = serveNewSaves();
        await user.keyboard('{Control>}s{/Control}');
        await screen.findByText(savedNote);

        await askAgain(user);

        await waitFor(() => {
          expect(reference()).toHaveValue('');
        });
        expectNoQuestion();
        expect(screen.queryByText(savedNote)).not.toBeInTheDocument();
        await waitFor(() => {
          expect(screen.getByLabelText(messages.manualJournals.descriptionLabel)).toHaveFocus();
        });
        expect(window.location.pathname).toBe(`${list}/new`);
        await user.type(reference(), 'REF-2');
        await user.keyboard('{Control>}s{/Control}');
        await waitFor(() => {
          expect(writes.map(({ method }) => method)).toEqual(['POST', 'POST']);
        });
      });

      it('bertanya dulu bila belum disimpan, dan baru mengosongkan sesudah Buang', async () => {
        const user = await openChanged();

        await askAgain(user);
        await answer(user, 'stay');

        await waitFor(expectNoQuestion);
        expect(reference()).toHaveValue('REF-1');

        await askAgain(user);
        await answer(user, 'discard');

        await waitFor(() => {
          expect(reference()).toHaveValue('');
        });
      });
    });

    it('membiarkan halaman bukan form baru yang dipilih lagi, dengan fokusnya', async () => {
      server.use(...serve);
      const user = userEvent.setup();
      renderApp(list);
      const create = await screen.findByRole('link', { name: messages.manualJournals.create });
      create.focus();

      await user.keyboard('{Control>}k{/Control}');
      await user.type(
        screen.getByRole('combobox', { name: messages.search.title }),
        `${messages.nav.manualJournals}{Enter}`,
      );

      await waitFor(() => {
        expect(create).toHaveFocus();
      });
    });

    it('tidak memasang ulang halaman yang ditinggalkan saat kembali ke form lama', async () => {
      server.use(...serve);
      const user = userEvent.setup();
      const { router } = renderApp(list);
      // Twice a form asked for again, so the entry of the first carries an older mark.
      for (let asked = 0; asked < 2; asked += 1) {
        await user.click(await screen.findByRole('link', { name: messages.manualJournals.create }));
        await screen.findByRole('button', { name: text.save });
        await ways['Ctrl K'](user);
        await screen.findByRole('button', { name: text.save });
        await visit(user, messages.nav.finance, messages.nav.manualJournals);
      }
      act(() => {
        router.history.back();
      });
      await screen.findByRole('button', { name: text.save });
      act(() => {
        router.history.back();
      });
      const left = await screen.findByRole('link', { name: messages.manualJournals.create });
      let mountedAgain = false;
      const watch = new MutationObserver((changes) => {
        mountedAgain ||= changes.some(({ addedNodes }) =>
          [...addedNodes].some(
            (node) =>
              node instanceof Element &&
              within(document.body)
                .queryAllByRole('link', { name: messages.manualJournals.create })
                .some((link) => link !== left && node.contains(link)),
          ),
        );
      });
      watch.observe(document.body, { childList: true, subtree: true });

      act(() => {
        router.history.back();
      });
      await screen.findByRole('button', { name: text.save });
      watch.disconnect();

      expect(mountedAgain).toBe(false);
    });

    it('menyimpan Draf dari pertanyaannya, lalu membuka form kosong', async () => {
      const user = await openChanged();
      const writes = serveNewSaves();

      await ways['Ctrl K'](user);
      await answer(user, 'save');

      await waitFor(() => {
        expect(reference()).toHaveValue('');
      });
      expect(writes.map(({ method }) => method)).toEqual(['POST']);
    });
  });

  it('tidak bertanya sesudah Ctrl+S, dan bertanya lagi sesudah diketik lagi', async () => {
    const user = await openChanged();
    serveNewSaves();

    await user.keyboard('{Control>}s{/Control}');
    await screen.findByText(savedNote);
    await user.type(reference(), '2');
    await visit(user, messages.nav.sales, messages.nav.customers);
    await answer(user, 'stay');
    await waitFor(expectNoQuestion);

    await user.click(reference());
    await user.keyboard('{Control>}s{/Control}');
    await screen.findByText(savedNote);
    await visit(user, messages.nav.sales, messages.nav.customers);

    expect(
      await screen.findByRole('heading', { name: messages.customers.title }),
    ).toBeInTheDocument();
    expectNoQuestion();
  });

  it('meneruskan perpindahan yang diminta selagi Ctrl+S masih berjalan', async () => {
    const held = deferred();
    server.use(
      http.post('/api/v1/manual-journals', async () => {
        await held.promise;
        return HttpResponse.json(manualJournal.draft(), { status: 201 });
      }),
      http.get('/api/v1/customers', () => HttpResponse.json({ items: [], total: 0 })),
    );
    const user = await openChanged();

    await user.keyboard('{Control>}s{/Control}');
    await visit(user, messages.nav.sales, messages.nav.customers);
    await unsavedQuestion();
    held.resolve();

    expect(
      await screen.findByRole('heading', { name: messages.customers.title }),
    ).toBeInTheDocument();
    expect(window.location.pathname).toBe('/sales/customers');
  });

  it('tetap di form dengan pesan konfliknya bila Draf diubah orang lain', async () => {
    const user = await openChanged();
    serveNewSaves();
    await user.keyboard('{Control>}s{/Control}');
    await screen.findByText(savedNote);
    server.use(
      http.put('/api/v1/manual-journals/:id', () =>
        HttpResponse.json(
          { type: 'about:blank', title: 'Conflict', status: 409, code: 'VERSION_CONFLICT' },
          { status: 409 },
        ),
      ),
    );

    await user.keyboard('{Control>}s{/Control}');

    expect(
      await screen.findByText(messages.sourceDocument(messages.nav.manualJournals).changedByOther),
    ).toBeInTheDocument();
    expect(screen.queryByText(savedNote)).not.toBeInTheDocument();
    expect(window.location.pathname).toBe(`${list}/new`);
    expect(reference()).toHaveValue('REF-1');
  });

  it('membiarkan baris kosong yang berfokus saat Ctrl+S, tanpa mengirimnya', async () => {
    const user = await openChanged();
    const writes = serveNewSaves();
    await user.click(screen.getByRole('button', { name: text.addLine }));
    const blank = window.document.activeElement;

    await user.keyboard('{Control>}s{/Control}');

    await screen.findByText(savedNote);
    expect(blank).toHaveFocus();
    expect(screen.getAllByRole('button', { name: /^Hapus baris/ })).toHaveLength(3);
    expect(writes[0]?.body).toMatchObject({ lines: [] });
    expect(unloadPrevented()).toBe(false);
  });

  it('menunjuk baris yang benar saat Ctrl+S ditolak, dengan baris kosong di atasnya', async () => {
    const user = await openChanged();
    serveNewSaves();
    server.use(
      http.post('/api/v1/manual-journals', () =>
        HttpResponse.json(
          {
            type: 'about:blank',
            title: 'Unprocessable Entity',
            status: 422,
            code: 'VALIDATION_FAILED',
            errors: [{ field: 'lines.0.amount', message: 'Akun tidak aktif.' }],
          },
          { status: 422 },
        ),
      ),
    );
    const nominal = (line: number) =>
      screen.getByRole('textbox', {
        name: text.inLine(messages.manualJournals.amountLabel, line),
      });
    await user.type(nominal(2), '5000');

    await user.keyboard('{Control>}s{/Control}');

    await waitFor(() => {
      expect(screen.getByText(text.errorOnLine(2, 'Akun tidak aktif.'))).toBeInTheDocument();
    });
    expect(nominal(2)).toHaveFocus();
    expect(nominal(2)).toHaveValue('5.000,00');
  });

  it('bertanya pada tombol kembali peramban', async () => {
    const user = await openChanged();

    window.history.back();
    await answer(user, 'stay');
    await waitFor(() => {
      expect(window.location.pathname).toBe(`${list}/new`);
    });
    expect(reference()).toHaveValue('REF-1');

    window.history.back();
    await answer(user, 'discard');

    await waitFor(() => {
      expect(screen.queryByLabelText(messages.manualJournals.referenceLabel)).toBeNull();
    });
    expect(window.location.pathname).toBe(list);
  });

  /** A changed Draf sent to a server that has yet to answer, then left for the list by the menu. */
  async function leaveWhileSaving() {
    const held = deferred();
    const draft = manualJournal.draft();
    server.use(
      ...serve,
      http.get('/api/v1/manual-journals/:id', () => HttpResponse.json(draft)),
      http.put('/api/v1/manual-journals/:id', async () => {
        await held.promise;
        return HttpResponse.json(manualJournal.draft({ version: 4 }));
      }),
    );
    const user = userEvent.setup();
    const { queryClient } = renderApp(`${list}/${draft.id}/edit`);
    await screen.findByRole('button', { name: text.save });
    await user.type(reference(), '8');
    await user.click(screen.getByRole('button', { name: text.save }));
    await visit(user, messages.nav.finance, messages.nav.manualJournals);
    await unsavedQuestion();
    const finish = async () => {
      held.resolve();
      await waitFor(() => {
        expect(queryClient.isMutating()).toBe(0);
      });
      // What follows a save, such as a redirect, runs after the mutation is done.
      await new Promise((done) => setTimeout(done, 100));
    };
    return { user, finish };
  }

  it('tetap di tujuan bila isian dibuang selagi disimpan', async () => {
    const { user, finish } = await leaveWhileSaving();
    await answer(user, 'discard');
    await waitFor(() => {
      expect(window.location.pathname).toBe(list);
    });

    await finish();

    expect(window.location.pathname).toBe(list);
  });

  it('meneruskan perpindahan yang ditanyakan bila simpanannya lalu berhasil', async () => {
    const { finish } = await leaveWhileSaving();

    await finish();

    expect(window.location.pathname).toBe(list);
    expectNoQuestion();
  });

  it('tidak bertanya saat Keluar', async () => {
    server.use(http.post('/api/v1/auth/logout', () => new HttpResponse(null, { status: 204 })));
    const user = await openChanged();

    await user.click(screen.getByRole('button', { name: accountButton }));
    await user.click(await screen.findByText(messages.auth.logout));

    expect(await screen.findByRole('button', { name: messages.auth.submit })).toBeInTheDocument();
    expectNoQuestion();
  });
});

describe('Status dokumen yang berubah saat formnya diubah', () => {
  const draft = cashDisbursement.draft();
  const api = '/api/v1/cash-disbursements';
  const detail = `/cash-bank/disbursements/${draft.id}`;
  const cycle = messages.sourceDocument(cashDisbursements.label);
  const reference = () => screen.getByLabelText(messages.cashDisbursements.referenceLabel);
  const button = (name: string) =>
    screen.getByRole('button', { name: (accessible) => accessible.endsWith(name) });

  afterEach(() => {
    onlineManager.setOnline(true);
  });

  /** The Draf as the server holds it, which someone else or this form may change. */
  function serve() {
    const held: { document: object; gets: number; puts: unknown[] } = {
      document: draft,
      gets: 0,
      puts: [],
    };
    server.use(
      signedInAs(admin),
      http.get(`${api}/form-options`, () => HttpResponse.json(disbursementOptions)),
      http.get(`${api}/:id`, () => {
        held.gets += 1;
        return HttpResponse.json(held.document);
      }),
      http.put(`${api}/:id`, async ({ request }) => {
        held.puts.push(await request.json());
        return HttpResponse.json(
          { type: 'about:blank', title: 'Conflict', status: 409, code: 'VERSION_CONFLICT' },
          { status: 409 },
        );
      }),
    );
    return held;
  }

  async function openChanged() {
    const user = userEvent.setup();
    const { queryClient } = renderApp(`${detail}/edit`);
    await screen.findByRole('button', { name: text.save });
    await user.clear(reference());
    await user.type(reference(), 'PO-777');
    return { user, queryClient };
  }

  async function expectKeptButUnsavable() {
    await expectFocusedMessage(text.statusChanged);
    // The only alert with something to say: the bar's count of mistakes stands empty.
    const said = screen.getAllByRole('alert').filter((alert) => alert.textContent !== '');
    expect(said).toHaveLength(1);
    expect(said[0]).toHaveTextContent(text.statusChanged);
    expect(reference()).toHaveValue('PO-777');
    expect(reference()).toBeEnabled();
    expect(button(text.save)).toBeDisabled();
    expect(button(text.saveAndSubmit)).toBeDisabled();
    expect(screen.queryByRole('button', { name: messages.openLatest })).not.toBeInTheDocument();
    expect(screen.queryByText(messages.cashDisbursements.notDraft)).not.toBeInTheDocument();
  }

  it('mempertahankan isian bila simpanan dijawab konflik lalu dokumennya sudah Diajukan', async () => {
    const held = serve();
    const { user } = await openChanged();
    held.document = cashDisbursement.submitted({ version: 4 });

    await user.click(button(text.save));

    await expectKeptButUnsavable();

    await user.click(screen.getByRole('link', { name: text.openChangedDocument }));
    await answer(user, 'discard');

    expect(
      await screen.findByRole('heading', { name: cycle.detailTitle(draft.draft_code) }),
    ).toBeInTheDocument();
    expect(window.location.pathname).toBe(detail);
  });

  it('berlaku juga tanpa menyimpan, dan versi awal tetap dipakai sesudah kembali Draf', async () => {
    const held = serve();
    const { user } = await openChanged();
    held.document = cashDisbursement.submitted({ version: 4 });

    reconnect();

    await expectKeptButUnsavable();

    held.document = cashDisbursement.draft({ version: 5 });
    reconnect();
    await waitFor(() => {
      expect(screen.queryByText(text.statusChanged)).not.toBeInTheDocument();
    });
    await user.click(button(text.save));

    // Saved by someone else since this edit began, so the message names who.
    const changer = admin.name;
    expect(
      await screen.findByText(messages.changedBy(cycle.changedByOther, changer)),
    ).toBeInTheDocument();
    expect(held.puts).toEqual([expect.objectContaining({ version: draft.version })]);
    expect(reference()).toHaveValue('PO-777');
  });

  it('tidak membuka form dari salinan Draf lama di cache', async () => {
    const held = serve();
    const user = userEvent.setup();
    const { queryClient } = renderApp(detail);
    const edit = await screen.findByRole('link', { name: cycle.edit });
    held.document = cashDisbursement.submitted({ version: 4 });
    // The reload is answered after the choices are in, so the cached Draf is all there is to open.
    const reload = deferred();
    server.use(
      http.get(`${api}/${draft.id}`, async () => {
        await reload.promise;
        return HttpResponse.json(held.document);
      }),
    );

    await user.click(edit);
    await waitFor(() => {
      expect(queryClient.getQueryData(queryKeys.cashDisbursements.formOptions)).not.toBeUndefined();
    });
    await act(() => new Promise((done) => setTimeout(done, 50)));
    expect(screen.queryByRole('button', { name: text.save })).not.toBeInTheDocument();
    reload.resolve();

    expect(await screen.findByText(messages.cashDisbursements.notDraft)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: text.save })).not.toBeInTheDocument();
    expect(screen.queryByText(text.statusChanged)).not.toBeInTheDocument();
  });

  it('tidak muncul untuk Simpan & ajukan oleh pengguna sendiri', async () => {
    const held = serve();
    // The server has submitted it, but its answer is still on the way.
    const answered = deferred();
    server.use(
      http.put(`${api}/:id`, () => {
        held.document = cashDisbursement.draft({ version: 4 });
        return HttpResponse.json(cashDisbursement.draft({ version: 4 }));
      }),
      http.post(`${api}/:id/submit`, async () => {
        held.document = cashDisbursement.submitted({ version: 5 });
        await answered.promise;
        return HttpResponse.json(cashDisbursement.submitted({ version: 5 }));
      }),
    );
    const { user, queryClient } = await openChanged();
    // Every node ever added: the warning would be on screen only until the page is left.
    let warned = false;
    const observer = new MutationObserver((records) => {
      warned ||= records.some((record) =>
        [...record.addedNodes].some((node) => node.textContent?.includes(text.statusChanged)),
      );
    });
    observer.observe(document.body, { childList: true, subtree: true });

    await user.click(button(text.saveAndSubmit));
    await waitFor(() => {
      expect(held.document).toHaveProperty('status', 'SUBMITTED');
    });
    const loaded = held.gets;
    reconnect();
    await waitFor(() => {
      expect(held.gets).toBeGreaterThan(loaded);
      expect(queryClient.isFetching()).toBe(0);
    });
    // The cache is ahead of the screen by a tick.
    await act(() => new Promise((done) => setTimeout(done, 50)));
    expect(reference()).toHaveValue('PO-777');
    answered.resolve();

    expect(
      await screen.findByRole('heading', { name: cycle.detailTitle(draft.draft_code) }),
    ).toBeInTheDocument();
    observer.disconnect();
    expect(warned).toBe(false);
  });
});

// The bar's state is worked out before the form is first drawn (#749): react-hook-form's own
// comes a drawing later, which would move the buttons.
describe('Keadaan form di bilah saat dibuka', () => {
  const draft = cashDisbursement.draft();
  const api = `${window.location.origin}/api/v1/cash-disbursements`;
  /** A Penerima longer than the server takes, which the schema holds against the Draf. */
  const tooLong = { ...draft, payee: 'x'.repeat(101) };

  function open(current = draft) {
    server.use(
      signedInAs(admin),
      http.get(`${api}/form-options`, () => HttpResponse.json(disbursementOptions)),
      http.get(`${api}/:id`, () => HttpResponse.json(current)),
      http.put(`${api}/:id`, () =>
        HttpResponse.json(cashDisbursement.draft({ version: 4, payee: 'PT Graha Sewa' })),
      ),
    );
    const user = userEvent.setup();
    renderApp(`/cash-bank/disbursements/${draft.id}/edit`);
    return user;
  }

  const bar = () => screen.findByRole('group', { name: text.barLabel });
  const opened = () => screen.findByRole('button', { name: text.save });

  it('menulis "Siap diajukan" sejak gambar pertama untuk Draf yang lengkap', async () => {
    const drawn = recordDrawn();
    open();
    await opened();

    expect(await bar()).toHaveTextContent(text.readyToSubmit);
    expect(drawn()).not.toContain(text.incomplete);
  });

  it('tidak menulis keadaan lain lebih dulu untuk Draf yang belum lengkap', async () => {
    const drawn = recordDrawn();
    open(tooLong);
    await opened();

    expect(await bar()).toHaveTextContent(text.incomplete);
    const all = drawn();
    expect(all).not.toContain(text.readyToSubmit);
    expect(all).not.toContain(text.notSubmittable);
  });

  it('tetap benar sesudah isian dibetulkan lalu disimpan', async () => {
    const user = open(tooLong);
    await opened();
    const payee = screen.getByLabelText(messages.cashDisbursements.payeeLabel);
    expect(await bar()).toHaveTextContent(text.incomplete);

    await user.clear(payee);
    await user.type(payee, 'PT Graha Sewa');
    await waitFor(async () => {
      expect(await bar()).toHaveTextContent(text.readyToSubmit);
    });
    await user.keyboard('{Control>}s{/Control}');

    expect(await screen.findByText(/Draf tersimpan/)).toBeInTheDocument();
    expect(await bar()).toHaveTextContent(text.readyToSubmit);
    expect(await bar()).not.toHaveTextContent(text.incomplete);
  });
});
