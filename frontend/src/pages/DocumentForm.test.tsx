import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HttpResponse, http } from 'msw';
import { describe, expect, it } from 'vitest';

import type {
  CashMovementFormOptions,
  CostCenterRef,
  ManualJournalFormOptions,
  Permission,
  SalesInvoiceFormOptions,
} from '../lib/api/client';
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
import { renderApp } from '../test/renderApp';
import { server } from '../test/server';

// The form module of every Source Document with lines, driven through each document's edit
// form: the Draf fixture of both holds Pusat Biaya BPO on its first line, since deactivated, so
// neither document's options offer it any more.
const text = messages.documentForm;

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
    draft(fields?: { version?: number }): Draft;
    submitted(fields?: { version?: number }): object;
  };
  /** A money input of each line, shown back in id-ID form once left. */
  amountLabel: string;
  /** A header text the server holds to 100 characters. */
  shortTextLabel: string;
  costCenterLabel: string;
}

const cases: Case[] = [
  {
    document: manualJournals,
    page: '/finance/manual-journals',
    api: '/api/v1/manual-journals',
    options: journalOptions,
    fixtures: manualJournal,
    amountLabel: messages.manualJournals.amountLabel,
    shortTextLabel: messages.manualJournals.referenceLabel,
    costCenterLabel: messages.manualJournals.costCenterLabel,
  },
  {
    document: salesInvoices,
    page: '/sales/invoices',
    api: '/api/v1/sales-invoices',
    options: invoiceOptions,
    fixtures: salesInvoice,
    amountLabel: messages.salesInvoices.unitPriceLabel,
    shortTextLabel: messages.salesInvoices.customerReferenceLabel,
    costCenterLabel: messages.salesInvoices.costCenterLabel,
  },
  {
    document: cashDisbursements,
    page: '/cash-bank/disbursements',
    api: '/api/v1/cash-disbursements',
    options: disbursementOptions,
    fixtures: cashDisbursement,
    amountLabel: messages.cashDisbursements.amountLabel,
    shortTextLabel: messages.cashDisbursements.referenceLabel,
    costCenterLabel: messages.cashDisbursements.costCenterLabel,
  },
  {
    document: cashReceipts,
    page: '/cash-bank/receipts',
    api: '/api/v1/cash-receipts',
    options: receiptOptions,
    fixtures: cashReceipt,
    amountLabel: messages.cashReceipts.amountLabel,
    shortTextLabel: messages.cashReceipts.referenceLabel,
    costCenterLabel: messages.cashReceipts.costCenterLabel,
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
  ({ document, page, api, options, fixtures, amountLabel, shortTextLabel, costCenterLabel }) => {
    const cycle = messages.sourceDocument(document.label);
    const { id, draft_code } = fixtures.draft();
    const url = (path = '') => `${window.location.origin}${api}${path}`;
    const serveOptions = http.get(url('/form-options'), () => HttpResponse.json(options));
    const may = (...actions: string[]) =>
      admin.permissions.filter((permission: Permission) =>
        actions.some((action) => permission === `${document.permissions}.${action}`),
      );

    async function openEdit() {
      const user = userEvent.setup();
      renderApp(`${page}/${id}/edit`);
      await screen.findByRole('button', { name: text.save });
      return user;
    }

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

      await waitFor(() => {
        expect(
          screen.getByRole('combobox', { name: text.inLine(costCenterLabel, 1) }),
        ).toHaveAccessibleDescription('Pusat Biaya BPO sudah nonaktif');
      });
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
