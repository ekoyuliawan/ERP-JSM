import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HttpResponse, http } from 'msw';
import { describe, expect, it, vi } from 'vitest';

import type {
  CashMovementFormOptions,
  CostCenterRef,
  ManualJournalFormOptions,
  Permission,
  SalesInvoiceFormOptions,
} from '../lib/api/client';
import { documentLimits } from '../lib/documentLimits';
import { messages } from '../lib/messages';
import {
  type SourceDocumentAdapter,
  cashDisbursements,
  cashReceipts,
  manualJournals,
  salesInvoices,
} from '../lib/sourceDocuments';
import { admin, signedInAs } from '../test/auth';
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
import { renderApp } from '../test/renderApp';
import { server } from '../test/server';

// The form module of every Source Document with lines, driven through each document's edit
// form: the Draf fixture of both holds Pusat Biaya BPO on its first line, since deactivated, so
// neither document's options offer it any more.
const text = messages.documentForm;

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
  customers: [{ ...sinar, payment_term: net30, withholds_pph23: false }],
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
  fixtures: {
    draft(fields?: { version?: number }): Draft & { lines: object[] };
    submitted(fields?: { version?: number }): object;
  };
  /** A money input of each line, shown back in id-ID form once left. */
  amountLabel: string;
  /** The line field the server names it by. */
  amountField: string;
  /** A header text the server holds to 100 characters. */
  shortTextLabel: string;
  costCenterLabel: string;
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
    fixtures: manualJournal,
    amountLabel: messages.manualJournals.amountLabel,
    amountField: 'amount',
    shortTextLabel: messages.manualJournals.referenceLabel,
    costCenterLabel: messages.manualJournals.costCenterLabel,
    saveFailed: messages.manualJournals.saveFailed,
    firstRequired: { label: messages.manualJournals.dateLabel, filled: true },
    headerFields: [
      { field: 'external_reference', label: messages.manualJournals.referenceLabel },
      { field: 'description', label: messages.manualJournals.descriptionLabel },
    ],
  },
  {
    document: salesInvoices,
    page: '/sales/invoices',
    api: '/api/v1/sales-invoices',
    options: invoiceOptions,
    fixtures: salesInvoice,
    amountLabel: messages.salesInvoices.unitPriceLabel,
    amountField: 'unit_price',
    shortTextLabel: messages.salesInvoices.customerReferenceLabel,
    costCenterLabel: messages.salesInvoices.costCenterLabel,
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
    fixtures: cashDisbursement,
    amountLabel: messages.cashDisbursements.amountLabel,
    amountField: 'amount',
    shortTextLabel: messages.cashDisbursements.referenceLabel,
    costCenterLabel: messages.cashDisbursements.costCenterLabel,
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
    fixtures: cashReceipt,
    amountLabel: messages.cashReceipts.amountLabel,
    amountField: 'amount',
    shortTextLabel: messages.cashReceipts.referenceLabel,
    costCenterLabel: messages.cashReceipts.costCenterLabel,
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

/** A button that may have been busy before: AntD under jsdom keeps its "loading" icon label. */
function settledButton(name: string): Promise<HTMLElement> {
  return screen.findByRole('button', { name: (accessible) => accessible.endsWith(name) });
}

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
    fixtures,
    amountLabel,
    amountField,
    shortTextLabel,
    costCenterLabel,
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

    const serveDraft = http.get(url('/:id'), () => HttpResponse.json(fixtures.draft()));

    async function openEdit() {
      const user = userEvent.setup();
      renderApp(`${page}/${id}/edit`);
      await screen.findByRole('button', { name: text.save });
      return user;
    }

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
      { status: 409, code: 'VERSION_CONFLICT', message: cycle.conflict },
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
        await user.click(await settledButton(text.save));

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
      const shown = await screen.findByText('nominal ditolak', { selector: '.ant-alert *' });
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

      await expectFocusedMessage('baris tidak bisa disimpan');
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
        screen.getByText(messages.documentStatus.SUBMITTED, { selector: '.ant-tag' }),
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
      expect(costCenter).toHaveAccessibleDescription('Pusat Biaya BPO sudah nonaktif');
      expect(screen.getByText('paling banyak 500 baris')).toBeInTheDocument();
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
      expect(await settledButton(text.save)).toBeEnabled();
      expect(puts).toBe(0);
    });
  },
);
