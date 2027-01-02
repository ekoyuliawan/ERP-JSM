import { screen, waitFor, within, act } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';

import type {
  CancellableLine,
  CreditNote,
  CreditNoteFormOptions,
  CreditNoteInput,
  CreditNoteInvoiceTax,
  ErrorCode,
} from '../lib/api/client';
import { formatDate } from '../lib/dates';
import { messages } from '../lib/messages';
import { creditNotes, cycleText } from '../lib/sourceDocuments';
import { listenToRegions } from '../test/announced';
import { typeDate } from '../test/date';
import { admin, signedInAs } from '../test/auth';
import { deferred } from '../test/deferred';
import { creditNote } from '../test/documents';
import { bpo, idr, jasa, ppn12, revenue, sinar } from '../test/fixtures';
import { reconnectAndSettle } from '../test/reconnect';
import { renderApp } from '../test/renderApp';
import { retryButton } from '../test/retryButton';
import { vectors } from '../test/taxVectors';
import { http, server } from '../test/server';
import { unloadPrevented, visitAmounts } from '../test/unsavedChanges';

const text = messages.creditNotes;
const shared = messages.documentForm;
const cycle = cycleText(creditNotes);
const documentId = creditNote.draft().id;
const invoiceId = creditNote.draft().sales_invoice.id;
const otherInvoiceId = '0190f1d2-0000-7000-8000-00000000f002';

/** The invoice's tax as the form options give it: PPN 1.440.000 with its Faktur Pajak recorded, or not yet. */
const recorded: CreditNoteInvoiceTax = {
  total_ppn: '1440000',
  tax_invoice_number: '04002600000012345',
};
const notRecorded: CreditNoteInvoiceTax = { total_ppn: '1440000' };

function optionsOf(
  outstanding: string,
  tax: CreditNoteInvoiceTax,
  pph23WithheldLeft = '0',
  depositPph23 = '0',
): CreditNoteFormOptions {
  return {
    currency: idr,
    invoices: [
      {
        id: invoiceId,
        number: 'INV/2026/03/0001',
        invoice_date: '2026-03-10',
        customer: sinar,
        total: '13000000',
        ppn_collected_by_customer: false,
        outstanding,
        pph23_withheld_left: pph23WithheldLeft,
        deposit_pph23_withheld_left: depositPph23,
        tax,
      },
    ],
  };
}

/** The invoice's lines: Jasa with PPN 12% (DPP 11/12) of which 2.000.000 is cancelled already, and a plain one. */
const taxedLine: CancellableLine = {
  invoice_line_no: 1,
  item: jasa,
  description: 'Jasa Outsourcing Maret',
  tax_code: {
    ...ppn12,
    dpp_numerator: 11,
    dpp_denominator: 12,
    ppn_rate: '0.12',
    pph23_rate: '0',
  },
  amount: '12000000',
  cancelled: '2000000',
  dpp_left: '9166667',
  ppn_left: '1100000',
  revenue_account: revenue,
  cost_center: bpo,
};
const plainLine: CancellableLine = {
  invoice_line_no: 2,
  item: jasa,
  description: 'Biaya administrasi',
  amount: '1000000',
  cancelled: '0',
  dpp_left: '0',
  ppn_left: '0',
  revenue_account: revenue,
};

const serveOptions = (
  outstanding = '13000000',
  tax: CreditNoteInvoiceTax = recorded,
  pph23WithheldLeft = '0',
) =>
  http.get('/api/v1/credit-notes/form-options', ({ response }) =>
    response(200).json(optionsOf(outstanding, tax, pph23WithheldLeft)),
  );

const serveInvoiceLines = http.get('/api/v1/credit-notes/invoice-lines', ({ response }) =>
  response(200).json({ items: [taxedLine, plainLine] }),
);

/**
 * The worked example of the shared tax vectors, a service of 12.000.000 under PPN 12% with 2% PPh 23: the amounts the
 * form must price as the server does (PPN 1.320.000, PPh 23 240.000).
 */
const vector = (() => {
  const line = vectors.lines.find(({ rule }) => rule === 'PPN12');
  const rule = vectors.rules.PPN12;
  if (line === undefined || rule === undefined) {
    throw new Error('the tax vectors hold no PPN12 line');
  }
  return { line, rule };
})();
const serviceWithPph23: CancellableLine = {
  invoice_line_no: 1,
  item: jasa,
  description: 'Jasa Outsourcing Maret',
  tax_code: { ...ppn12, ...vector.rule },
  amount: vector.line.amount,
  cancelled: '0',
  dpp_left: vector.line.dpp,
  ppn_left: vector.line.ppn,
  revenue_account: revenue,
};

type User = ReturnType<typeof userEvent.setup>;

const summaryLabels = [
  text.subtotalLabel,
  text.dppLabel,
  text.ppnLabel,
  text.totalLabel,
  text.pph23CorrectionLabel,
  text.outstandingLabel,
  text.reductionLabel,
  text.creditMadeLabel,
];

/** Every figure the summary under the lines shows, by its label. */
function summary(): Record<string, string | null> {
  return Object.fromEntries(
    summaryLabels.flatMap((label) => {
      const shown = screen.queryByLabelText(label);
      return shown === null ? [] : [[label, shown.textContent]];
    }),
  );
}

/** The summary while the invoice's lines are not here: what the form options already give. */
const onlyOutstanding = { [text.outstandingLabel]: '13.000.000,00' };

/** The summary of 5.000.000 cancelled of a 12.000.000 service, 240.000 of PPh 23 withheld on it. */
const wholeSummary = {
  [text.subtotalLabel]: '5.000.000,00',
  [text.dppLabel]: '4.583.333,00',
  [text.ppnLabel]: '550.000,00',
  [text.totalLabel]: '5.550.000,00',
  [text.pph23CorrectionLabel]: '100.000,00',
  [text.outstandingLabel]: '13.000.000,00',
  [text.reductionLabel]: '5.450.000,00',
  [text.creditMadeLabel]: '0,00',
};

function amountOf(line: number): HTMLElement {
  return screen.getByRole('textbox', { name: shared.inLine(text.amountLabel, line) });
}

function checkOf(name: string): HTMLElement {
  return screen.getByRole('checkbox', { name: text.pickLabel(name) });
}

function allBox(): HTMLElement {
  return screen.getByRole('checkbox', { name: text.pickAllLabel });
}

/** Checks every invoice line with something left, once the invoice's lines are listed. */
async function checkAll(user: User): Promise<void> {
  await waitFor(() => {
    expect(allBox()).toBeEnabled();
  });
  await user.click(allBox());
}

const first = text.invoiceLineText(1, 'Jasa Outsourcing Maret');
const second = text.invoiceLineText(2, 'Biaya administrasi');

function figure(label: string): string | null {
  return screen.getByLabelText(label).textContent;
}

async function openNew() {
  const user = userEvent.setup();
  renderApp('/sales/credit-notes/new');
  // The title shows while the choices load; the form is in once it can be saved.
  await screen.findByRole('heading', { name: text.newTitle });
  await screen.findByRole('button', { name: shared.save });
  return user;
}

/** Chooses the invoice, 20 Maret 2026 and a reason, as every Nota Kredit here starts. */
async function startNote(user: User) {
  await user.click(screen.getByRole('combobox', { name: text.invoiceLabel }));
  await user.click(await screen.findByTitle(/INV\/2026\/03\/0001/));
  await typeDate(user, screen.getByLabelText(text.dateLabel), '20/3/2026');
  await user.type(screen.getByLabelText(text.reasonLabel), 'Jasa dibatalkan sebagian');
}

/** What is said under the head of a nota pembatalan that is not whole, beside its warning mark. */
function buyerWarning(): HTMLElement | null {
  const mark = screen.queryByRole('img', { name: text.buyerNoteIncomplete });
  return mark?.closest<HTMLElement>('[data-header-note]') ?? null;
}

async function findBuyerWarning(): Promise<HTMLElement> {
  await screen.findByRole('img', { name: text.buyerNoteIncomplete });
  const warning = buyerWarning();
  expect(warning).not.toBeNull();
  return warning ?? document.body;
}

function rejected(errors: { field: string; code: ErrorCode; message: string }[]) {
  return {
    type: 'about:blank',
    title: 'Unprocessable Entity',
    status: 422,
    code: 'VALIDATION_FAILED' as const,
    errors,
  };
}

describe('Form Nota Kredit', () => {
  it('menyimpan baris yang Nilai dibatalkannya belum diisi, tanpa Alasan, dan menyebut yang kurang di bilah', async () => {
    const bodies: CreditNoteInput[] = [];
    server.use(
      signedInAs(admin),
      serveOptions(),
      serveInvoiceLines,
      http.post('/api/v1/credit-notes', async ({ request, response }) => {
        bodies.push(await request.json());
        return response(201).json(creditNote.draft());
      }),
      http.get('/api/v1/credit-notes/{creditNoteId}', ({ response }) =>
        response(200).json(creditNote.draft()),
      ),
    );
    const user = await openNew();
    await user.click(screen.getByRole('combobox', { name: text.invoiceLabel }));
    await user.click(await screen.findByTitle(/INV\/2026\/03\/0001/));
    await typeDate(user, screen.getByLabelText(text.dateLabel), '20/3/2026');
    await checkAll(user);
    await user.clear(amountOf(2));

    const bar = screen.getByRole('group', { name: shared.barLabel });
    expect(
      within(bar).getByText(`${text.reasonMissing}; ${shared.incompleteLines([2])}`),
    ).toBeInTheDocument();
    expect(within(bar).getByText(shared.draftStillSaves)).toBeInTheDocument();
    expect(within(bar).getByLabelText(shared.provisionalTotalLabel)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: shared.save }));

    await screen.findByRole('heading', { name: cycle.detailTitle('DRAFT-0001') });
    expect(bodies.map(({ reason, lines }) => ({ reason, lines }))).toEqual([
      {
        reason: '',
        lines: [{ invoice_line_no: 1, amount: '10000000' }, { invoice_line_no: 2 }],
      },
    ]);
  });

  it('berjudul selama form dari faktur menunggu baris fakturnya', async () => {
    const held = deferred();
    server.use(
      signedInAs(admin),
      serveOptions(),
      http.get('/api/v1/credit-notes/invoice-lines', async ({ response }) => {
        await held.promise;
        return response(200).json({ items: [taxedLine] });
      }),
    );
    renderApp(`/sales/credit-notes/new?sales_invoice_id=${invoiceId}`);

    expect(await screen.findByRole('heading', { name: text.newTitle })).toBeInTheDocument();
    held.resolve();
    expect(await screen.findByRole('button', { name: shared.save })).toBeInTheDocument();
  });

  it('memuat sisa setiap baris faktur, menghitung DPP dan PPN seperti server, dan menyimpan Nilai dibatalkan', async () => {
    const bodies: CreditNoteInput[] = [];
    server.use(
      signedInAs(admin),
      serveOptions(),
      serveInvoiceLines,
      http.post('/api/v1/credit-notes', async ({ request, response }) => {
        bodies.push(await request.json());
        return response(201).json(creditNote.draft());
      }),
      http.get('/api/v1/credit-notes/{creditNoteId}', ({ response }) =>
        response(200).json(creditNote.draft()),
      ),
    );
    const user = await openNew();
    await startNote(user);

    await checkAll(user);

    await waitFor(() => {
      expect(amountOf(2)).toHaveValue('1.000.000,00');
    });
    // 12.000.000 less the 2.000.000 cancelled before: 10.000.000 is left of line 1.
    expect(amountOf(1)).toHaveValue('10.000.000,00');
    expect(figure(text.subtotalLabel)).toBe('11.000.000,00');
    expect(figure(text.dppLabel)).toBe('9.166.667,00');
    expect(figure(text.ppnLabel)).toBe('1.100.000,00');
    expect(figure(text.totalLabel)).toBe('12.100.000,00');
    expect(figure(text.outstandingLabel)).toBe('13.000.000,00');
    // The invoice owes more than the Nota Kredit: all of it reduces the invoice and none is Kredit Pelanggan.
    expect(figure(text.reductionLabel)).toBe('12.100.000,00');
    expect(figure(text.creditMadeLabel)).toBe('0,00');

    await user.click(screen.getByRole('button', { name: shared.save }));

    await screen.findByRole('heading', { name: cycle.detailTitle('DRAFT-0001') });
    expect(bodies).toEqual([
      {
        sales_invoice_id: invoiceId,
        document_date: '2026-03-20',
        reason: 'Jasa dibatalkan sebagian',
        lines: [
          { invoice_line_no: 1, amount: '10000000' },
          { invoice_line_no: 2, amount: '1000000' },
        ],
      },
    ]);
    expect(window.location.pathname).toBe(`/sales/credit-notes/${documentId}`);
  });

  it('mencentang satu baris faktur mengisi sisanya, dan menghitung ulang ringkasan saat Nilai dibatalkan diubah', async () => {
    server.use(signedInAs(admin), serveOptions(), serveInvoiceLines);
    const user = await openNew();
    await startNote(user);

    await user.click(await screen.findByRole('checkbox', { name: text.pickLabel(first) }));

    expect(amountOf(1)).toHaveValue('10.000.000,00');
    expect(checkOf(second)).not.toBeChecked();
    await user.clear(amountOf(1));
    await user.type(amountOf(1), '5000000');
    expect(figure(text.subtotalLabel)).toBe('5.000.000,00');
    expect(figure(text.dppLabel)).toBe('4.583.333,00');
    expect(figure(text.ppnLabel)).toBe('550.000,00');
    expect(figure(text.totalLabel)).toBe('5.550.000,00');
    expect(figure(shared.inLine(text.dppLabel, 1))).toBe('4.583.333,00');
    expect(figure(shared.inLine(text.ppnLabel, 1))).toBe('550.000,00');
    expect(figure(shared.inLine(text.lineLeftLabel, 1))).toBe('10.000.000,00');
    expect(figure(text.leftTotalLabel)).toBe('11.000.000,00');
  });

  it('menampilkan baris faktur yang sudah dibatalkan seluruhnya tanpa bisa dicentang', async () => {
    const bodies: CreditNoteInput[] = [];
    server.use(
      signedInAs(admin),
      serveOptions(),
      http.get('/api/v1/credit-notes/invoice-lines', ({ response }) =>
        response(200).json({ items: [{ ...taxedLine, cancelled: '12000000' }, plainLine] }),
      ),
      http.post('/api/v1/credit-notes', async ({ request, response }) => {
        bodies.push(await request.json());
        return response(201).json(creditNote.draft());
      }),
      http.get('/api/v1/credit-notes/{creditNoteId}', ({ response }) =>
        response(200).json(creditNote.draft()),
      ),
    );
    const user = await openNew();
    await startNote(user);

    await checkAll(user);

    expect(checkOf(first)).toBeDisabled();
    expect(checkOf(first)).not.toBeChecked();
    expect(amountOf(1)).toBeDisabled();
    expect(figure(shared.inLine(text.lineLeftLabel, 1))).toBe('0,00');
    await user.click(screen.getByRole('button', { name: shared.save }));
    await screen.findByRole('heading', { name: cycle.detailTitle('DRAFT-0001') });
    expect(bodies.at(0)?.lines).toEqual([{ invoice_line_no: 2, amount: '1000000' }]);
  });

  it('melewati baris yang tidak bisa dicentang saat pindah baris dengan Alt+panah', async () => {
    server.use(
      signedInAs(admin),
      serveOptions(),
      http.get('/api/v1/credit-notes/invoice-lines', ({ response }) =>
        response(200).json({
          items: [
            taxedLine,
            { ...plainLine, cancelled: plainLine.amount },
            { ...plainLine, invoice_line_no: 3 },
          ],
        }),
      ),
    );
    const user = await openNew();
    await startNote(user);
    await screen.findByRole('checkbox', { name: text.pickAllLabel });
    await waitFor(() => {
      expect(screen.getAllByRole('checkbox')).toHaveLength(4);
    });
    const [, one, two, three] = screen.getAllByRole('checkbox');
    one?.focus();

    await user.keyboard('{Alt>}{ArrowDown}{/Alt}');

    expect(two).toBeDisabled();
    expect(three).toHaveFocus();
  });

  // Priced alone, 50 carries DPP 46 and PPN 6, and 45 carries DPP 41 and PPN 5 (api/tax-vectors.json's PPN12).
  it.each([
    {
      case: 'mengambil seluruh sisa DPP dan PPN baris faktur saat membatalkan sisa nilainya',
      typed: '50',
      dpp: '47,00',
      ppn: '7,00',
    },
    {
      case: 'tidak melebihi sisa DPP dan PPN baris faktur saat membatalkan sebagian',
      typed: '45',
      dpp: '40,00',
      ppn: '4,00',
    },
  ])('$case', async ({ typed, dpp, ppn }) => {
    const partly = { ...taxedLine, amount: '100', cancelled: '50', dpp_left: '47', ppn_left: '7' };
    server.use(
      signedInAs(admin),
      serveOptions(),
      http.get('/api/v1/credit-notes/invoice-lines', ({ response }) =>
        response(200).json({
          items: [typed === '45' ? { ...partly, dpp_left: '40', ppn_left: '4' } : partly],
        }),
      ),
    );
    const user = await openNew();
    await startNote(user);
    await checkAll(user);
    await waitFor(() => {
      expect(amountOf(1)).toHaveValue('50,00');
    });

    await user.clear(amountOf(1));
    await user.type(amountOf(1), typed);

    expect(figure(text.dppLabel)).toBe(dpp);
    expect(figure(text.ppnLabel)).toBe(ppn);
  });

  it('menaruh baris di kisi berkepala kolom dengan sisa baris di selnya sendiri, dan Total di bilah', async () => {
    server.use(signedInAs(admin), serveOptions(), serveInvoiceLines);
    const user = await openNew();
    await startNote(user);
    await checkAll(user);
    await waitFor(() => {
      expect(amountOf(2)).toHaveValue('1.000.000,00');
    });

    const grid = screen.getByRole('table', { name: shared.linesTitle });
    expect(
      within(grid)
        .getAllByRole('columnheader')
        .map((header) => header.textContent),
    ).toEqual([
      '',
      text.invoiceLineLabel,
      text.lineLeftLabel,
      text.amountLabel,
      text.dppLabel,
      text.ppnLabel,
    ]);
    // The head, one row per invoice line and the sums: the rows kept for the warnings are not rows
    // of the table.
    expect(within(grid).getAllByRole('row')).toHaveLength(4);
    const chosen = screen.getByLabelText(shared.inLine(text.invoiceLineLabel, 1));
    expect(chosen).toHaveTextContent(text.invoiceLineText(1, 'Jasa Outsourcing Maret'));
    expect(chosen).toHaveAttribute('title', first);
    const bar = screen.getByRole('group', { name: shared.barLabel });
    expect(within(bar).getByLabelText(text.totalLabel)).toHaveTextContent('12.100.000,00');

    await user.click(amountOf(1));
    await user.keyboard('{Alt>}{ArrowDown}{/Alt}');
    expect(amountOf(2)).toHaveFocus();
    await user.clear(amountOf(2));
    await user.type(amountOf(2), '1500000');
    expect(await within(grid).findByText(text.exceedsLine('1.000.000,00'))).toHaveAttribute(
      'role',
      'status',
    );
    expect(within(grid).getAllByRole('row')).toHaveLength(4);
  });

  it('mencentang baris dengan mengetik nilainya, dan melepasnya dengan Alt+Delete', async () => {
    server.use(signedInAs(admin), serveOptions(), serveInvoiceLines);
    const user = await openNew();
    await startNote(user);
    await screen.findByRole('checkbox', { name: text.pickLabel(second) });
    expect(screen.queryByRole('button', { name: shared.addLine })).not.toBeInTheDocument();

    await user.type(amountOf(2), '250000');

    expect(checkOf(second)).toBeChecked();
    expect(amountOf(2)).toHaveFocus();
    expect(figure(text.totalLabel)).toBe('250.000,00');

    await user.keyboard('{Alt>}{Delete}{/Alt}');

    expect(checkOf(second)).not.toBeChecked();
    expect(screen.getByText(shared.unpicked(text.lineName('2')))).toBeInTheDocument();
  });

  it('mencentang dengan Spasi lalu pindah ke Nilai dibatalkan dengan Enter', async () => {
    server.use(signedInAs(admin), serveOptions(), serveInvoiceLines);
    const user = await openNew();
    await startNote(user);
    (await screen.findByRole('checkbox', { name: text.pickLabel(first) })).focus();

    await user.keyboard(' ');
    await user.keyboard('{Enter}');

    expect(amountOf(1)).toHaveFocus();
    expect(amountOf(1)).toHaveValue('10.000.000,00');
  });

  it('tidak lagi menawarkan Urungkan sesudah baris dicentang lagi atau faktur diganti', async () => {
    server.use(
      signedInAs(admin),
      http.get('/api/v1/credit-notes/form-options', ({ response }) => {
        const offered = optionsOf('13000000', recorded);
        const [first] = offered.invoices;
        return response(200).json({
          ...offered,
          invoices: [
            ...offered.invoices,
            ...(first === undefined
              ? []
              : [{ ...first, id: otherInvoiceId, number: 'INV/2026/03/0009' }]),
          ],
        });
      }),
      serveInvoiceLines,
    );
    const user = await openNew();
    await startNote(user);
    const load = async () => {
      await checkAll(user);
      await waitFor(() => {
        expect(amountOf(2)).toHaveValue('1.000.000,00');
      });
    };
    const removeFirst = () => user.click(checkOf(first));
    const offer = () => screen.queryByRole('button', { name: shared.undo });
    await load();
    await removeFirst();
    expect(offer()).toBeInTheDocument();

    await load();
    expect(offer()).not.toBeInTheDocument();

    await removeFirst();
    await user.click(screen.getByRole('combobox', { name: text.invoiceLabel }));
    await user.click(await screen.findByTitle(/INV\/2026\/03\/0009/));
    expect(offer()).not.toBeInTheDocument();
  });

  it('memperingatkan Nilai dibatalkan yang melebihi sisa baris, dan menunjukkan Total yang melebihi sisa faktur sebagai Kredit Pelanggan', async () => {
    server.use(signedInAs(admin), serveOptions('9000000'), serveInvoiceLines);
    const user = await openNew();
    await startNote(user);
    await checkAll(user);
    await waitFor(() => {
      expect(amountOf(2)).toHaveValue('1.000.000,00');
    });

    // The full 12.100.000 is more than the 9.000.000 the invoice still has: 9.000.000 reduces it, the rest is credit.
    expect(figure(text.reductionLabel)).toBe('9.000.000,00');
    expect(figure(text.creditMadeLabel)).toBe('3.100.000,00');
    const said = listenToRegions();
    await user.clear(amountOf(2));
    await user.type(amountOf(2), '1500000');
    expect(said().filter((sentence) => sentence === text.exceedsLine('1.000.000,00'))).toEqual([]);
    expect(await screen.findByText(text.exceedsLine('1.000.000,00'))).toBeInTheDocument();
    expect(said().filter((sentence) => sentence === text.exceedsLine('1.000.000,00'))).toHaveLength(
      1,
    );
    expect(screen.getByText(shared.notSubmittable)).toBeInTheDocument();

    await user.clear(amountOf(2));
    expect(screen.queryByText(text.exceedsLine('1.000.000,00'))).not.toBeInTheDocument();
  });

  it.each([
    {
      case: 'mengoreksi PPh 23 yang dipotong Pelanggan seluruhnya bila seluruh jasa dibatalkan (contoh story 22 untuk satu jasa)',
      withheld: '200000',
      correction: '200.000,00',
      credit: '13.120.000,00',
    },
    {
      case: 'mengoreksi seluruh PPh 23 yang dipotong bila tidak ada jasa yang tersisa, juga di atas taksiran',
      withheld: '1000000',
      correction: '1.000.000,00',
      credit: '12.320.000,00',
    },
  ])('$case', async ({ withheld, correction, credit }) => {
    server.use(
      signedInAs(admin),
      serveOptions('0', recorded, withheld),
      http.get('/api/v1/credit-notes/invoice-lines', ({ response }) =>
        response(200).json({ items: [serviceWithPph23] }),
      ),
    );
    const user = await openNew();
    await startNote(user);

    await checkAll(user);

    await waitFor(() => {
      expect(amountOf(1)).toHaveValue('12.000.000,00');
    });
    expect(figure(text.ppnLabel)).toBe('1.320.000,00');
    expect(figure(text.totalLabel)).toBe('13.320.000,00');
    expect(vector.line.pph23).toBe('240000');
    // The Customer withheld on this service: the correction takes off the receivable, so only the rest is credit.
    expect(figure(text.pph23CorrectionLabel)).toBe(correction);
    expect(figure(text.reductionLabel)).toBe('0,00');
    expect(figure(text.creditMadeLabel)).toBe(credit);
  });

  it.each([
    {
      case: 'mengoreksi hanya PPh 23 dipotong di atas taksiran jasa yang tersisa',
      withheld: '200000',
      correction: '80.000,00',
      credit: '6.580.000,00',
    },
    {
      case: 'tidak mengoreksi bila PPh 23 dipotong tidak melebihi taksiran jasa yang tersisa',
      withheld: '100000',
      correction: null,
      credit: '6.660.000,00',
    },
    {
      case: 'tidak mengoreksi sen yang dipotong sebelum taksiran dibulatkan ke rupiah penuh',
      withheld: '120000.40',
      correction: null,
      credit: '6.660.000,00',
    },
  ])('membatalkan separuh jasa: $case', async ({ withheld, correction, credit }) => {
    server.use(
      signedInAs(admin),
      serveOptions('0', recorded, withheld),
      http.get('/api/v1/credit-notes/invoice-lines', ({ response }) =>
        response(200).json({ items: [serviceWithPph23] }),
      ),
    );
    const user = await openNew();
    await startNote(user);
    await checkAll(user);
    await waitFor(() => {
      expect(amountOf(1)).toHaveValue('12.000.000,00');
    });

    await user.clear(amountOf(1));
    await user.type(amountOf(1), '6000000');

    // The other half stays and is estimated at 120.000: the Bukti Potong keeps that much of what was withheld.
    await waitFor(() => {
      expect(figure(text.totalLabel)).toBe('6.660.000,00');
    });
    if (correction === null) {
      expect(screen.queryByLabelText(text.pph23CorrectionLabel)).not.toBeInTheDocument();
    } else {
      expect(figure(text.pph23CorrectionLabel)).toBe(correction);
    }
    expect(figure(text.creditMadeLabel)).toBe(credit);
  });

  it.each([
    { withheld: '140000', deposit: '100000' },
    { withheld: '0', deposit: '240000' },
  ])(
    'mengoreksi juga PPh 23 yang dipotong atas uang muka: $withheld di faktur dan $deposit di uang muka',
    async ({ withheld, deposit }) => {
      server.use(
        signedInAs(admin),
        http.get('/api/v1/credit-notes/form-options', ({ response }) =>
          response(200).json(optionsOf('0', recorded, withheld, deposit)),
        ),
        http.get('/api/v1/credit-notes/invoice-lines', ({ response }) =>
          response(200).json({ items: [serviceWithPph23] }),
        ),
      );
      const user = await openNew();
      await startNote(user);
      await checkAll(user);
      await waitFor(() => {
        expect(amountOf(1)).toHaveValue('12.000.000,00');
      });
      await user.clear(amountOf(1));
      await user.type(amountOf(1), '6000000');

      // 240.000 was withheld in all, and what stays is estimated at 120.000.
      await waitFor(() => {
        expect(figure(text.pph23CorrectionLabel)).toBe('120.000,00');
      });
    },
  );

  it('mengoreksi sisa PPh 23 dipotong atas separuh jasa yang tersisa sesudah Nota Kredit lain diposting', async () => {
    // A first Nota Kredit posted for 6.000.000 corrected 120.000 of the 240.000 withheld; this one cancels the rest.
    server.use(
      signedInAs(admin),
      serveOptions('0', recorded, '120000'),
      http.get('/api/v1/credit-notes/invoice-lines', ({ response }) =>
        response(200).json({
          items: [
            { ...serviceWithPph23, cancelled: '6000000', dpp_left: '5500000', ppn_left: '660000' },
          ],
        }),
      ),
    );
    const user = await openNew();
    await startNote(user);

    await checkAll(user);

    await waitFor(() => {
      expect(amountOf(1)).toHaveValue('6.000.000,00');
    });
    expect(figure(text.totalLabel)).toBe('6.660.000,00');
    expect(figure(text.pph23CorrectionLabel)).toBe('120.000,00');
    expect(figure(text.creditMadeLabel)).toBe('6.540.000,00');
  });

  it('tidak menampilkan koreksi PPh 23 atas faktur yang PPh 23-nya tidak dipotong', async () => {
    server.use(
      signedInAs(admin),
      serveOptions('0'),
      http.get('/api/v1/credit-notes/invoice-lines', ({ response }) =>
        response(200).json({ items: [serviceWithPph23] }),
      ),
    );
    const user = await openNew();
    await startNote(user);
    await checkAll(user);
    await waitFor(() => {
      expect(amountOf(1)).toHaveValue('12.000.000,00');
    });

    expect(screen.queryByLabelText(text.pph23CorrectionLabel)).not.toBeInTheDocument();
    expect(figure(text.creditMadeLabel)).toBe('13.320.000,00');
  });

  it.each([
    {
      case: 'Total Nota Kredit',
      collected: false,
      withheld: '1000000',
      typed: '100000',
      said: text.pph23OverNote('762.000,00', '111.000,00', false),
    },
    {
      case: 'Nilai ke piutang bila PPN dipungut Pelanggan, walau Total-nya lebih besar',
      collected: true,
      withheld: '1290000',
      typed: '1000000',
      said: text.pph23OverNote('1.070.000,00', '1.000.000,00', true),
    },
  ])(
    'menyebut di bilah bahwa Koreksi PPh 23 lebih besar dari $case, sebelum diajukan',
    async ({ collected, withheld, typed, said }) => {
      const options = optionsOf('0', recorded, withheld);
      server.use(
        signedInAs(admin),
        http.get('/api/v1/credit-notes/form-options', ({ response }) =>
          response(200).json({
            ...options,
            invoices: options.invoices.map((invoice) => ({
              ...invoice,
              ppn_collected_by_customer: collected,
            })),
          }),
        ),
        http.get('/api/v1/credit-notes/invoice-lines', ({ response }) =>
          response(200).json({ items: [serviceWithPph23] }),
        ),
      );
      const user = await openNew();
      await startNote(user);
      await checkAll(user);
      await waitFor(() => {
        expect(amountOf(1)).toHaveValue('12.000.000,00');
      });
      // All of the service cancelled corrects less than the value of the note.
      expect(await screen.findByText(shared.readyToSubmit)).toBeInTheDocument();

      await user.clear(amountOf(1));
      await user.type(amountOf(1), typed);

      expect(await screen.findByText(said)).toBeInTheDocument();
      expect(screen.queryByText(shared.readyToSubmit)).not.toBeInTheDocument();
      // Such a note splits into nothing, so no split of it is shown: it would be below zero.
      expect(screen.queryByLabelText(text.reductionLabel)).not.toBeInTheDocument();
      expect(screen.queryByLabelText(text.creditMadeLabel)).not.toBeInTheDocument();

      // A line without its value is told that, not of a correction worked from nothing: nor is one of 0.
      await user.type(amountOf(1), '{Control>}a{/Control}0');
      await waitFor(() => {
        expect(screen.queryByText(/lebih besar dari/)).not.toBeInTheDocument();
      });
      await user.clear(amountOf(1));
      expect(
        await screen.findByText(shared.incompleteLines([1]), { exact: false }),
      ).toBeInTheDocument();
      expect(screen.queryByText(/lebih besar dari/)).not.toBeInTheDocument();
    },
  );

  it('menampilkan total nol sebelum faktur dipilih dan atas faktur yang dijawab tanpa baris', async () => {
    server.use(
      signedInAs(admin),
      serveOptions(),
      http.get('/api/v1/credit-notes/invoice-lines', ({ response }) =>
        response(200).json({ items: [] }),
      ),
    );
    const user = await openNew();
    const zeroTotals = { [text.totalLabel]: '0,00' };
    expect(summary()).toEqual(zeroTotals);

    await startNote(user);
    await screen.findByText(text.noInvoiceLines);

    expect(summary()).toEqual({
      ...zeroTotals,
      [text.outstandingLabel]: '13.000.000,00',
      [text.reductionLabel]: '0,00',
      [text.creditMadeLabel]: '0,00',
    });
  });

  it('menolak nomor nota pembatalan tanpa tanggal sebelum mengirim, sedangkan Alasan boleh menyusul', async () => {
    let posted = 0;
    server.use(
      signedInAs(admin),
      serveOptions(),
      serveInvoiceLines,
      http.post('/api/v1/credit-notes', ({ response }) => {
        posted += 1;
        return response(201).json(creditNote.draft());
      }),
    );
    const user = await openNew();
    await user.click(screen.getByRole('combobox', { name: text.invoiceLabel }));
    await user.click(await screen.findByTitle(/INV\/2026\/03\/0001/));
    await user.type(screen.getByLabelText(text.buyerNoteNumberLabel), 'NP-0042');

    await user.click(screen.getByRole('button', { name: shared.save }));

    expect(await screen.findByText(text.buyerNotePair)).toBeInTheDocument();
    expect(posted).toBe(0);
  });

  it('menampilkan galat server atas Nilai dibatalkan pada baris yang disebutnya', async () => {
    server.use(
      signedInAs(admin),
      serveOptions(),
      serveInvoiceLines,
      http.post('/api/v1/credit-notes', ({ response }) =>
        response(422).json(
          rejected([
            {
              field: 'lines.1.amount',
              code: 'CREDIT_NOTE_LINE_EXCEEDED',
              message: 'Nilai dibatalkan melebihi sisa baris faktur',
            },
          ]),
        ),
      ),
    );
    const user = await openNew();
    await startNote(user);
    await checkAll(user);
    await waitFor(() => {
      expect(amountOf(2)).toHaveValue('1.000.000,00');
    });

    await user.click(screen.getByRole('button', { name: shared.save }));

    const error = await screen.findByText('Nilai dibatalkan melebihi sisa baris faktur');
    expect(amountOf(2)).toHaveAttribute('aria-describedby', error.id);
  });

  it('memuat Draf: faktur, alasan, dan Nilai dibatalkan tersimpan, lalu menyimpan perubahan dengan versinya', async () => {
    const saved: (CreditNoteInput & { version: number })[] = [];
    const draft: CreditNote = creditNote.draft();
    server.use(
      signedInAs(admin),
      serveOptions(),
      serveInvoiceLines,
      http.get('/api/v1/credit-notes/{creditNoteId}', ({ response }) => response(200).json(draft)),
      http.put('/api/v1/credit-notes/{creditNoteId}', async ({ request, response }) => {
        saved.push(await request.json());
        return response(200).json(draft);
      }),
    );
    const user = userEvent.setup();
    renderApp(`/sales/credit-notes/${documentId}/edit`);
    await screen.findByRole('heading', { name: text.editTitle('DRAFT-0001') });
    // The title shows while the form loads; it is in once it can be saved.
    await screen.findByRole('button', { name: shared.save });

    expect(screen.getByLabelText(text.reasonLabel)).toHaveValue('Jasa dibatalkan sebagian');
    expect(amountOf(1)).toHaveValue('5.000.000,00');
    await user.type(screen.getByLabelText(text.notesLabel), 'Catatan baru');
    await user.click(screen.getByRole('button', { name: shared.save }));

    await screen.findByRole('heading', { name: cycle.detailTitle('DRAFT-0001') });
    expect(saved).toEqual([
      {
        sales_invoice_id: invoiceId,
        document_date: '2026-03-20',
        reason: 'Jasa dibatalkan sebagian',
        notes: 'Catatan baru',
        lines: [{ invoice_line_no: 1, amount: '5000000' }],
        version: 3,
      },
    ]);
  });
  it('memperingatkan nota pembatalan yang belum lengkap atas faktur ber-PPN, dan diam bila lengkap', async () => {
    server.use(signedInAs(admin), serveOptions('13000000', notRecorded), serveInvoiceLines);
    const user = await openNew();
    await startNote(user);

    const warning = await findBuyerWarning();
    expect(warning).toHaveTextContent(text.taxInvoiceMissing);
    expect(warning).toHaveTextContent(text.buyerNoteMayFollow);

    await user.type(screen.getByLabelText(text.buyerNoteNumberLabel), 'NP-0042');
    await typeDate(user, screen.getByLabelText(text.buyerNoteDateLabel), '21/3/2026');
    expect(warning).not.toHaveTextContent(text.buyerNoteMayFollow);
    expect(warning).toHaveTextContent(text.buyerNoteDateDiffers(formatDate('2026-03-21')));

    await typeDate(user, screen.getByLabelText(text.buyerNoteDateLabel), '20/3/2026');
    expect(warning).not.toHaveTextContent(text.buyerNoteDateDiffers(formatDate('2026-03-21')));
    expect(warning).toHaveTextContent(text.taxInvoiceMissing);
  });

  it('menganggap nota pembeli belum lengkap selama tanggalnya bukan tanggal', async () => {
    server.use(signedInAs(admin), serveOptions('13000000', recorded), serveInvoiceLines);
    const user = await openNew();
    await startNote(user);
    await user.type(screen.getByLabelText(text.buyerNoteNumberLabel), 'NP-0042');
    const date = screen.getByLabelText(text.buyerNoteDateLabel);

    await typeDate(user, date, 'minggu lalu');

    expect(buyerWarning()).toHaveTextContent(text.buyerNoteMayFollow);
    await user.tab();
    await waitFor(() => {
      expect(date).toHaveAccessibleDescription(messages.date.unreadable);
    });
    expect(date).toHaveValue('minggu lalu');
  });

  it('hanya memperingatkan nota pembeli bila Faktur Pajak faktur sudah tercatat', async () => {
    server.use(signedInAs(admin), serveOptions('13000000', recorded), serveInvoiceLines);
    const user = await openNew();
    await startNote(user);

    const warning = await findBuyerWarning();
    expect(warning).toHaveTextContent(text.buyerNoteMayFollow);
    expect(warning).not.toHaveTextContent(text.taxInvoiceMissing);
  });

  it('tidak memperingatkan nota pembatalan atas faktur tanpa PPN', async () => {
    server.use(signedInAs(admin), serveOptions('13000000', { total_ppn: '0' }), serveInvoiceLines);
    const user = await openNew();
    await startNote(user);

    await screen.findByRole('combobox', { name: text.invoiceLabel });
    expect(buyerWarning()).toBeNull();
  });

  it('menampilkan nomor faktur saja di isiannya, dan menyebut Pelanggan serta sisanya di bawah kepala', async () => {
    server.use(signedInAs(admin), serveOptions('13000000'), serveInvoiceLines);
    const user = await openNew();
    const chooser = screen.getByRole('combobox', { name: text.invoiceLabel });
    expect(screen.getByText(text.invoiceUnchosen)).toBeInTheDocument();

    await user.click(chooser);
    await user.click(await screen.findByTitle(/INV\/2026\/03\/0001 — .*, sisa 13\.000\.000,00/));

    const shown = chooser.closest('.ant-select')?.querySelector('.ant-select-content');
    expect(shown).toHaveTextContent(/^INV\/2026\/03\/0001$/);
    expect(screen.getByText(text.invoiceOwes(sinar.name, '13.000.000,00'))).toBeInTheDocument();
    expect(screen.queryByText(text.invoiceUnchosen)).not.toBeInTheDocument();
  });

  it('cukup menyebut Pelanggan untuk faktur yang sisanya nol', async () => {
    server.use(signedInAs(admin), serveOptions('0'), serveInvoiceLines);
    const user = await openNew();

    await user.click(screen.getByRole('combobox', { name: text.invoiceLabel }));
    await user.click(await screen.findByTitle(/INV\/2026\/03\/0001/));

    expect(screen.getByText(text.invoiceSettled(sinar.name))).toBeInTheDocument();
  });

  it('cukup menyebut Pelanggan untuk Draf yang fakturnya tidak lagi ditawarkan', async () => {
    const draft = creditNote.draft();
    server.use(
      signedInAs(admin),
      http.get('/api/v1/credit-notes/form-options', ({ response }) =>
        response(200).json({ currency: idr, invoices: [] }),
      ),
      serveInvoiceLines,
      http.get('/api/v1/credit-notes/{creditNoteId}', ({ response }) => response(200).json(draft)),
    );
    renderApp(`/sales/credit-notes/${documentId}/edit`);

    expect(await screen.findByText(text.invoiceSettled(draft.customer.name))).toBeInTheDocument();
    const chooser = screen.getByRole('combobox', { name: text.invoiceLabel });
    expect(chooser.closest('.ant-select')?.querySelector('.ant-select-content')).toHaveTextContent(
      draft.sales_invoice.number,
    );
  });

  it('tidak menganggap berubah Draf yang nominalnya hanya dimasuki lalu ditinggalkan', async () => {
    server.use(
      signedInAs(admin),
      serveOptions(),
      serveInvoiceLines,
      http.get('/api/v1/credit-notes/{creditNoteId}', ({ response }) =>
        response(200).json(creditNote.draft()),
      ),
    );
    const user = userEvent.setup();
    renderApp(`/sales/credit-notes/${documentId}/edit`);
    await screen.findByRole('button', { name: shared.save });

    await visitAmounts(user);

    expect(unloadPrevented()).toBe(false);
  });

  it('tidak menganggap berubah form yang barisnya terisi otomatis dari faktur', async () => {
    server.use(signedInAs(admin), serveOptions(), serveInvoiceLines);
    const user = userEvent.setup();
    renderApp(`/sales/credit-notes/new?sales_invoice_id=${invoiceId}`);
    await screen.findByRole('button', { name: shared.save });

    await visitAmounts(user);

    expect(unloadPrevented()).toBe(false);
  });

  it('tidak menganggap berubah baris yang dilepas lalu dicentang lagi dengan nilai yang sama', async () => {
    const draft = creditNote.draft();
    const [first] = draft.lines;
    if (first === undefined) {
      throw new Error('the Draf has no line');
    }
    // All that is left of the invoice line, which is what checking it fills in.
    const lines = [{ ...first, amount: '10000000' }];
    server.use(
      signedInAs(admin),
      serveOptions(),
      serveInvoiceLines,
      http.get('/api/v1/credit-notes/{creditNoteId}', ({ response }) =>
        response(200).json({ ...draft, lines }),
      ),
    );
    const user = userEvent.setup();
    renderApp(`/sales/credit-notes/${documentId}/edit`);
    await screen.findByRole('button', { name: shared.save });

    await user.click(
      await screen.findByRole('checkbox', {
        name: text.pickLabel(text.invoiceLineText(1, taxedLine.description)),
      }),
    );
    expect(unloadPrevented()).toBe(true);
    await user.click(
      screen.getByRole('checkbox', {
        name: text.pickLabel(text.invoiceLineText(1, taxedLine.description)),
      }),
    );

    expect(amountOf(1)).toHaveValue('10.000.000,00');
    expect(unloadPrevented()).toBe(false);
  });
});

describe('Form Nota Kredit bila baris faktur gagal dimuat', () => {
  /** A Draf whose invoice lines answer 500 while `failing`, once `held` lets the answer go. */
  async function openDraft({
    failing,
    held = Promise.resolve(),
    items = [taxedLine, plainLine],
    pph23WithheldLeft = '0',
  }: {
    failing: boolean;
    held?: Promise<void>;
    items?: CancellableLine[];
    pph23WithheldLeft?: string;
  }) {
    const lines = { failing, held, items };
    server.use(
      signedInAs(admin),
      serveOptions('13000000', recorded, pph23WithheldLeft),
      http.get('/api/v1/credit-notes/invoice-lines', async ({ response }) => {
        await lines.held;
        return lines.failing
          ? response.untyped(new HttpResponse(null, { status: 500 }))
          : response(200).json({ items: lines.items });
      }),
      http.get('/api/v1/credit-notes/{creditNoteId}', ({ response }) =>
        response(200).json(creditNote.draft()),
      ),
    );
    const user = userEvent.setup();
    const { queryClient } = renderApp(`/sales/credit-notes/${documentId}/edit`);
    await screen.findByRole('button', { name: shared.save });
    return { user, lines, queryClient };
  }

  it('mempertahankan baris bila baris faktur gagal dimuat, dan Coba lagi hanya memuat datanya', async () => {
    const { user, lines } = await openDraft({ failing: true });

    expect(await screen.findByText(text.invoiceLinesFailed)).toBeInTheDocument();
    expect(amountOf(1)).toHaveValue('5.000.000,00');
    expect(checkOf(text.lineName('1'))).toBeChecked();

    const held = deferred();
    lines.held = held.promise;
    lines.failing = false;
    await user.click(retryButton());

    expect(retryButton()).toHaveClass('ant-btn-loading');
    expect(retryButton()).toHaveFocus();
    expect(screen.getByText(text.invoiceLinesFailed)).toBeInTheDocument();
    held.resolve();

    await screen.findByRole('checkbox', { name: text.pickLabel(second) });
    expect(screen.queryByText(text.invoiceLinesFailed)).not.toBeInTheDocument();
    // Coba lagi is gone: the focus stays in the page instead of going back to its start.
    expect(screen.getByRole('main')).toHaveFocus();
    expect(amountOf(1)).toHaveValue('5.000.000,00');
    expect(checkOf(second)).not.toBeChecked();

    await checkAll(user);

    expect(amountOf(1)).toHaveValue('5.000.000,00');
    expect(amountOf(2)).toHaveValue('1.000.000,00');
  });

  it('tetap memakai baris faktur yang sudah ada bila memuat ulangnya gagal', async () => {
    const { user, lines, queryClient } = await openDraft({ failing: false });
    await screen.findByRole('checkbox', { name: text.pickLabel(second) });

    lines.failing = true;
    await reconnectAndSettle(queryClient);

    expect(await screen.findByText(text.invoiceLinesFailed)).toBeInTheDocument();
    expect(retryButton()).toBeInTheDocument();
    await user.click(checkOf(second));
    expect(amountOf(2)).toHaveValue('1.000.000,00');
  });

  /** The Draf cancels 5.000.000 of a service whose invoice had 240.000 of PPh 23 withheld. */
  const withheldService = { items: [serviceWithPph23], pph23WithheldLeft: '240000' };

  // A saved Draf waits for its lines before it opens (#749): only a form already open, whose
  // invoice is chosen in it, shows what stands meanwhile.
  it('hanya menampilkan Sisa faktur di ringkasan selama baris faktur yang baru dipilih masih dimuat', async () => {
    const held = deferred();
    server.use(
      signedInAs(admin),
      serveOptions('13000000', recorded, withheldService.pph23WithheldLeft),
      http.get('/api/v1/credit-notes/invoice-lines', async ({ response }) => {
        await held.promise;
        return response(200).json({ items: withheldService.items });
      }),
    );
    const user = await openNew();
    await startNote(user);

    expect(summary()).toEqual(onlyOutstanding);

    held.resolve();
    await checkAll(user);
    expect(summary()).toMatchObject({
      [text.totalLabel]: '13.320.000,00',
      [text.ppnLabel]: '1.320.000,00',
      [text.pph23CorrectionLabel]: '240.000,00',
    });
  });

  it('hanya menampilkan Sisa faktur bila baris faktur dijawab 500, dan seluruh ringkasan sesudah Coba lagi', async () => {
    const { user, lines } = await openDraft({ failing: true, ...withheldService });
    await screen.findByText(text.invoiceLinesFailed);

    expect(summary()).toEqual(onlyOutstanding);
    expect(amountOf(1)).toHaveValue('5.000.000,00');

    lines.failing = false;
    await user.click(retryButton());

    await waitFor(() => {
      expect(summary()).toEqual(wholeSummary);
    });
    expect(amountOf(1)).toHaveValue('5.000.000,00');
  });

  it('tetap menghitung ringkasan dari baris faktur yang sudah ada bila memuat ulangnya gagal', async () => {
    const { lines, queryClient } = await openDraft({ failing: false, ...withheldService });
    await waitFor(() => {
      expect(summary()).toEqual(wholeSummary);
    });

    lines.failing = true;
    await reconnectAndSettle(queryClient);
    await screen.findByText(text.invoiceLinesFailed);

    expect(summary()).toEqual(wholeSummary);
  });

  it('tidak mengaku faktur tak punya baris selama muat ulangnya gagal', async () => {
    const { user, lines, queryClient } = await openDraft({ failing: true });
    await screen.findByText(text.invoiceLinesFailed);
    lines.failing = false;
    lines.items = [];
    await user.click(retryButton());
    expect(await screen.findByText(text.noInvoiceLines)).toBeInTheDocument();

    lines.failing = true;
    await reconnectAndSettle(queryClient);

    expect(await screen.findByText(text.invoiceLinesFailed)).toBeInTheDocument();
    expect(screen.queryByText(text.noInvoiceLines)).not.toBeInTheDocument();
  });
});

describe('Form ubah Nota Kredit yang Drafnya diubah orang lain', () => {
  it('tetap memperingatkan nota pembatalan menurut faktur di isian sesudah dimuat ulang', async () => {
    let held = creditNote.draft();
    server.use(
      signedInAs(admin),
      // The Draf's invoice owes nothing anymore, so only the Draf tells what its tax asks.
      http.get('/api/v1/credit-notes/form-options', ({ response }) =>
        response(200).json({ currency: idr, invoices: [] }),
      ),
      serveInvoiceLines,
      http.get('/api/v1/credit-notes/{creditNoteId}', ({ response }) => response(200).json(held)),
    );
    const { queryClient } = renderApp(`/sales/credit-notes/${documentId}/edit`);
    await screen.findByRole('button', { name: shared.save });
    expect(buyerWarning()).toBeInTheDocument();

    // Someone else moves the Draf to an invoice without PPN.
    held = creditNote.draft({
      version: 4,
      sales_invoice: {
        id: '0190f1d2-0000-7000-8000-00000000f002',
        number: 'INV/2026/03/0002',
        invoice_date: '2026-03-12',
      },
      invoice_tax: { total_ppn: '0' },
    });
    await reconnectAndSettle(queryClient);

    expect(buyerWarning()).toBeInTheDocument();
  });
});

describe('Form Nota Kredit: pesan atas isian yang diisi form', () => {
  it('menghilangkan pesan atas Nilai dibatalkan begitu barisnya dilepas lalu dicentang lagi', async () => {
    server.use(signedInAs(admin), serveOptions(), serveInvoiceLines);
    const user = await openNew();
    await startNote(user);
    await checkAll(user);
    await user.clear(amountOf(1));
    await user.type(amountOf(1), '0');
    await user.tab();
    expect(await screen.findByText(text.amountPositive)).toBeInTheDocument();

    await user.click(checkOf(first));
    await user.click(checkOf(first));

    expect(amountOf(1)).toHaveValue('10.000.000,00');
    await waitFor(() => {
      expect(screen.queryByText(text.amountPositive)).not.toBeInTheDocument();
    });
  });
});

describe('Form Nota Kredit atas faktur yang PPN-nya dipungut Pelanggan', () => {
  const serveCollected = (outstanding: string, pph23WithheldLeft = '0') => {
    const options = optionsOf(outstanding, recorded, pph23WithheldLeft);
    return http.get('/api/v1/credit-notes/form-options', ({ response }) =>
      response(200).json({
        ...options,
        invoices: options.invoices.map((invoice) => ({
          ...invoice,
          ppn_collected_by_customer: true,
        })),
      }),
    );
  };

  async function cancelTenMillion(outstanding: string) {
    server.use(signedInAs(admin), serveCollected(outstanding), serveInvoiceLines);
    const user = await openNew();
    await startNote(user);
    await waitFor(() => {
      expect(amountOf(1)).toBeEnabled();
    });
    await user.type(amountOf(1), '10.000.000');
    await user.tab();
  }

  it('memperlihatkan Total, PPN dipungut Pelanggan, dan nilai yang mengurangi piutang', async () => {
    await cancelTenMillion('12000000');

    expect(figure(text.totalLabel)).toBe('11.100.000,00');
    expect(figure(text.ppnCollectedLabel)).toBe('1.100.000,00');
    expect(figure(text.netTotalLabel)).toBe('10.000.000,00');
    expect(figure(text.reductionLabel)).toBe('10.000.000,00');
    expect(figure(text.creditMadeLabel)).toBe('0,00');
  });

  it('menjadikan Kredit Pelanggan hanya nilai tanpa PPN yang melebihi sisa faktur', async () => {
    await cancelTenMillion('4000000');

    expect(figure(text.reductionLabel)).toBe('4.000.000,00');
    expect(figure(text.creditMadeLabel)).toBe('6.000.000,00');
  });

  it('mengurangkan Koreksi PPh 23 dari nilai ke piutang, bukan dari Total', async () => {
    server.use(
      signedInAs(admin),
      serveCollected('13000000', '240000'),
      http.get('/api/v1/credit-notes/invoice-lines', ({ response }) =>
        response(200).json({ items: [serviceWithPph23] }),
      ),
    );
    const user = await openNew();
    await startNote(user);
    await checkAll(user);
    await waitFor(() => {
      expect(amountOf(1)).toHaveValue('12.000.000,00');
    });

    await user.clear(amountOf(1));
    await user.type(amountOf(1), '5000000');

    await waitFor(() => {
      expect(figure(text.totalLabel)).toBe('5.550.000,00');
    });
    expect(figure(text.netTotalLabel)).toBe('5.000.000,00');
    expect(figure(text.pph23CorrectionLabel)).toBe('100.000,00');
    expect(figure(text.reductionLabel)).toBe('4.900.000,00');
    expect(figure(text.creditMadeLabel)).toBe('0,00');
  });
});

describe('Simpan & ajukan Nota Kredit tanpa baris', () => {
  it('tidak mengirim apa pun, dan membawa ke kotak centang pertama', async () => {
    const sent: unknown[] = [];
    server.use(
      signedInAs(admin),
      serveOptions(),
      serveInvoiceLines,
      http.post('/api/v1/credit-notes', async ({ request, response }) => {
        sent.push(await request.json());
        return response(201).json(creditNote.draft());
      }),
    );
    const user = await openNew();
    await startNote(user);
    const box = await screen.findByRole('checkbox', { name: text.pickLabel(first) });

    await user.click(screen.getByRole('button', { name: shared.saveAndSubmit }));

    await waitFor(() => {
      expect(box).toHaveFocus();
    });
    expect(screen.getByRole('button', { name: text.lineRequired })).toBeInTheDocument();
    expect(sent).toEqual([]);

    // Picked, the row answers the message.
    await user.click(box);
    await waitFor(() => {
      expect(screen.queryByText(text.lineRequired)).not.toBeInTheDocument();
    });
  });

  it('tidak meminta centang selagi Faktur Penjualannya belum dipilih', async () => {
    server.use(signedInAs(admin), serveOptions());
    const user = await openNew();

    await user.click(screen.getByRole('button', { name: shared.saveAndSubmit }));

    // The one thing wrong is the invoice.
    expect(await screen.findByText(shared.errorCount(1))).toBeInTheDocument();
    expect(screen.queryByText(text.lineRequired)).not.toBeInTheDocument();
  });
});

// Drawn before it is answered, what is worked out from it would move the buttons (#749).
describe('Draf Nota Kredit yang menunggu baris faktur', () => {
  it('tidak menggambar form sebelum baris fakturnya dijawab', async () => {
    const held = deferred();
    let asked = false;
    server.use(
      signedInAs(admin),
      http.get('/api/v1/credit-notes/invoice-lines', async ({ response }) => {
        asked = true;
        await held.promise;
        return response(200).json({ items: [] });
      }),
      serveOptions(),
      http.get('/api/v1/credit-notes/{creditNoteId}', ({ response }) =>
        response(200).json(creditNote.draft()),
      ),
    );
    const { queryClient } = renderApp(`/sales/credit-notes/${documentId}/edit`);
    const save = () => screen.queryByRole('button', { name: messages.documentForm.save });

    // Every other answer is in: only the held one is still awaited.
    await waitFor(() => {
      expect(asked).toBe(true);
      expect(queryClient.isFetching()).toBe(1);
    });
    await act(() => new Promise((done) => setTimeout(done, 50)));
    expect(queryClient.isFetching()).toBe(1);
    expect(save()).not.toBeInTheDocument();
    held.resolve();

    await waitFor(() => {
      expect(save()).toBeInTheDocument();
    });
  });

  it('tetap membuka form bila baris fakturnya gagal dimuat', async () => {
    let requests = 0;
    server.use(
      signedInAs(admin),
      http.get('/api/v1/credit-notes/invoice-lines', ({ response }) => {
        requests += 1;
        return response.untyped(new HttpResponse(null, { status: 500 }));
      }),
      serveOptions(),
      http.get('/api/v1/credit-notes/{creditNoteId}', ({ response }) =>
        response(200).json(creditNote.draft()),
      ),
    );
    renderApp(`/sales/credit-notes/${documentId}/edit`);

    // With the buttons, not after them, which would move them; and not asked again to say so.
    await screen.findByRole('button', { name: messages.documentForm.save });
    expect(screen.getByText(messages.creditNotes.invoiceLinesFailed)).toBeInTheDocument();
    expect(requests).toBe(1);
  });
});
