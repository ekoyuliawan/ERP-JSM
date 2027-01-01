import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';

import type {
  ErrorCode,
  OpeningReceivable,
  OpeningReceivableFormOptions,
  OpeningReceivableInput,
} from '../lib/api/client';
import { messages } from '../lib/messages';
import { cycleText, openingReceivables } from '../lib/sourceDocuments';
import { typeDate } from '../test/date';
import { admin, salesInvoiceReader, signedInAs } from '../test/auth';
import { openingReceivable } from '../test/documents';
import { budi, idr, sinar } from '../test/fixtures';
import { expectOneLineCell } from '../test/lineText';
import { renderApp } from '../test/renderApp';
import { http, server } from '../test/server';
import { unloadPrevented, visitAmounts } from '../test/unsavedChanges';

const text = messages.openingReceivables;
const shared = messages.documentForm;
const cycle = cycleText(openingReceivables);

const formOptions: OpeningReceivableFormOptions = { currency: idr, customers: [budi, sinar] };
const documentId = openingReceivable.draft().id;

const serveOptions = http.get('/api/v1/opening-receivables/form-options', ({ response }) =>
  response(200).json(formOptions),
);

function serveDocument(current: OpeningReceivable) {
  return http.get('/api/v1/opening-receivables/{openingReceivableId}', ({ response }) =>
    response(200).json(current),
  );
}

type User = ReturnType<typeof userEvent.setup>;

function field(label: string, line: number): HTMLElement {
  return screen.getByRole('textbox', { name: shared.inLine(label, line) });
}

async function type(user: User, label: string, line: number, value: string) {
  await user.type(field(label, line), value);
}

async function choose(user: User, label: string, option: string) {
  await user.click(screen.getByRole('combobox', { name: label }));
  // Earlier dropdowns stay in the DOM, so the option clicked is the one just opened.
  const options = (await screen.findAllByTitle(option)).filter((element) =>
    element.classList.contains('ant-select-item-option'),
  );
  const target = options.at(-1);
  if (target === undefined) {
    throw new Error(`no option ${option}`);
  }
  await user.click(target);
}

function total(): string | null {
  return screen.getByLabelText(text.totalLabel).textContent;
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

async function openNew() {
  const user = userEvent.setup();
  renderApp('/sales/opening-receivables/new');
  await screen.findByRole('heading', { name: text.newTitle });
  // The title shows while the form loads; it is in once it can be saved.
  await screen.findByRole('button', { name: shared.save });
  return user;
}

/** Fills row `line` the way an old invoice of Sinar is typed in. */
async function fillRow(user: User, line: number, customer: string, number: string) {
  await choose(user, shared.inLine(text.customerLabel, line), customer);
  await type(user, text.invoiceNumberLabel, line, number);
  await typeDate(
    user,
    screen.getByLabelText(shared.inLine(text.invoiceDateLabel, line)),
    '20/11/2025',
  );
  await typeDate(user, screen.getByLabelText(shared.inLine(text.dueDateLabel, line)), '20/12/2025');
}

describe('Form Saldo Awal Piutang', () => {
  it('mengingatkan bahwa Sisa tagihan Pelanggan pemungut PPN diisi tanpa PPN yang dipungutnya', async () => {
    server.use(signedInAs(admin), serveOptions);
    await openNew();

    expect(screen.getByText(text.collectorHelp)).toBeInTheDocument();
  });

  it('menaruh baris di kisi berkepala kolom, Total di bilah bawah, dan menandai isian wajib', async () => {
    server.use(signedInAs(admin), serveOptions);
    await openNew();

    const grid = screen.getByRole('table', { name: shared.linesTitle });
    expect(
      within(grid)
        .getAllByRole('columnheader')
        .map((column) => column.textContent),
    ).toEqual([
      shared.lineNumberLabel,
      text.customerLabel,
      text.invoiceNumberLabel,
      text.invoiceDateLabel,
      text.dueDateLabel,
      text.outstandingLabel,
      text.pph23Label,
    ]);
    const bar = screen.getByRole('group', { name: shared.barLabel });
    expect(within(bar).getByLabelText(text.totalLabel)).toHaveTextContent('0,00');
    for (const required of [
      screen.getByLabelText(text.dateLabel),
      screen.getByRole('combobox', { name: shared.inLine(text.customerLabel, 1) }),
      field(text.invoiceNumberLabel, 1),
      screen.getByLabelText(shared.inLine(text.invoiceDateLabel, 1)),
      screen.getByLabelText(shared.inLine(text.dueDateLabel, 1)),
      field(text.outstandingLabel, 1),
    ]) {
      expect(required).toBeRequired();
    }
    expect(field(text.pph23Label, 1)).not.toBeRequired();
  });

  it('menjadikan nomor faktur lama satu isian yang bisa turun baris', async () => {
    server.use(signedInAs(admin), serveOptions);
    const user = await openNew();

    await expectOneLineCell(
      user,
      (line) => field(text.invoiceNumberLabel, line),
      () => screen.getByLabelText(shared.inLine(text.invoiceDateLabel, 1)),
    );
  });

  it('menerima tanggal baris yang diketik lewat Enter, dan berpindah baris di kolom tanggal', async () => {
    server.use(signedInAs(admin), serveOptions);
    const user = await openNew();
    const cell = (label: string, line: number) => screen.getByLabelText(shared.inLine(label, line));
    await user.click(screen.getByRole('button', { name: shared.addLine }));

    await user.type(cell(text.invoiceDateLabel, 1), '201125{Enter}');

    expect(cell(text.invoiceDateLabel, 1)).toHaveValue('20 Nov 2025');
    expect(cell(text.dueDateLabel, 1)).toHaveFocus();
    await user.keyboard('{Alt>}{ArrowDown}{/Alt}');
    expect(cell(text.dueDateLabel, 2)).toHaveFocus();
  });

  it('menyimpan satu baris per faktur lama, dari beberapa Pelanggan, dengan nilai persis', async () => {
    const bodies: OpeningReceivableInput[] = [];
    server.use(
      signedInAs(admin),
      serveOptions,
      http.post('/api/v1/opening-receivables', async ({ request, response }) => {
        bodies.push(await request.json());
        return response(201).json(openingReceivable.draft());
      }),
      serveDocument(openingReceivable.draft()),
    );
    const user = await openNew();

    await typeDate(user, screen.getByLabelText(text.dateLabel), '1/1/2026');
    await fillRow(user, 1, shared.refLabel('SINAR', 'PT Sinar Jaya'), 'INV-2025/0412');
    await type(user, text.outstandingLabel, 1, '13320000');
    await type(user, text.pph23Label, 1, '240000');
    await user.click(screen.getByRole('button', { name: shared.addLine }));
    await fillRow(user, 2, shared.refLabel('BUDI', 'CV Budi'), 'FP-0099');
    await type(user, text.outstandingLabel, 2, '5000000,5');
    expect(total()).toBe('18.320.000,50');

    await user.click(screen.getByRole('button', { name: shared.save }));

    await screen.findByRole('heading', { name: cycle.detailTitle('DRAFT-0001') });
    expect(bodies).toEqual([
      {
        document_date: '2026-01-01',
        lines: [
          {
            customer_id: sinar.id,
            invoice_number: 'INV-2025/0412',
            invoice_date: '2025-11-20',
            due_date: '2025-12-20',
            outstanding_amount: '13320000',
            estimated_pph23: '240000',
          },
          {
            customer_id: budi.id,
            invoice_number: 'FP-0099',
            invoice_date: '2025-11-20',
            due_date: '2025-12-20',
            outstanding_amount: '5000000.5',
          },
        ],
      },
    ]);
    expect(window.location.pathname).toBe(`/sales/opening-receivables/${documentId}`);
  });

  it('menolak tanggal dan nominal yang tak mungkin tanpa memanggil server', async () => {
    let posts = 0;
    server.use(
      signedInAs(admin),
      serveOptions,
      http.post('/api/v1/opening-receivables', ({ response }) => {
        posts += 1;
        return response(201).json(openingReceivable.draft());
      }),
    );
    const user = await openNew();

    await typeDate(user, screen.getByLabelText(text.dateLabel), '1/1/2026');
    // Faktur lama bertanggal setelah saldo awal, jatuh tempo sebelum fakturnya.
    await typeDate(
      user,
      screen.getByLabelText(shared.inLine(text.invoiceDateLabel, 1)),
      '1/2/2026',
    );
    await typeDate(user, screen.getByLabelText(shared.inLine(text.dueDateLabel, 1)), '15/1/2026');
    await type(user, text.outstandingLabel, 1, '1000');
    await type(user, text.pph23Label, 1, '1000');
    await user.click(screen.getByRole('button', { name: shared.save }));

    expect(await screen.findByText(text.customerRequired)).toBeInTheDocument();
    expect(screen.getByText(text.invoiceNumberRequired)).toBeInTheDocument();
    expect(screen.getByText(text.invoiceAfterDate)).toBeInTheDocument();
    expect(screen.getByText(text.dueBeforeInvoice)).toBeInTheDocument();
    expect(screen.getByText(text.pph23NotBelowOutstanding)).toBeInTheDocument();
    expect(posts).toBe(0);
  });

  it('tidak membandingkan tanggal dengan ketikan yang bukan tanggal', async () => {
    server.use(signedInAs(admin), serveOptions);
    const user = await openNew();
    const invoiceDate = screen.getByLabelText(shared.inLine(text.invoiceDateLabel, 1));

    await typeDate(user, screen.getByLabelText(text.dateLabel), '31/2/2026');
    await typeDate(user, invoiceDate, '31/2/2026');
    await typeDate(user, screen.getByLabelText(shared.inLine(text.dueDateLabel, 1)), '15/1/2026');
    await user.click(screen.getByRole('button', { name: shared.save }));

    expect(await screen.findByText(text.customerRequired)).toBeInTheDocument();
    expect(invoiceDate).toHaveAccessibleDescription(messages.date.unreadable);
    expect(screen.queryByText(text.dueBeforeInvoice)).not.toBeInTheDocument();
    expect(screen.queryByText(text.invoiceAfterDate)).not.toBeInTheDocument();
  });

  it('menolak nominal nol dan nominal yang bukan angka tanpa memanggil server', async () => {
    server.use(signedInAs(admin), serveOptions);
    const user = await openNew();

    await type(user, text.outstandingLabel, 1, '0');
    await user.click(screen.getByRole('button', { name: shared.save }));
    expect(await screen.findByText(text.outstandingPositive)).toBeInTheDocument();

    await user.clear(field(text.outstandingLabel, 1));
    await type(user, text.outstandingLabel, 1, 'seribu');
    await type(user, text.pph23Label, 1, 'sedikit');
    await user.click(screen.getByRole('button', { name: shared.save }));
    expect(await screen.findByText(text.outstandingInvalid)).toBeInTheDocument();
    expect(screen.getByText(text.pph23Invalid)).toBeInTheDocument();
  });

  it('menampilkan di atas form galat server atas dokumen tanpa baris', async () => {
    server.use(
      signedInAs(admin),
      serveOptions,
      http.post('/api/v1/opening-receivables', ({ response }) =>
        response(422).json(
          rejected([
            {
              field: 'lines',
              code: 'VALIDATION_FAILED',
              message: 'harus memuat paling sedikit satu baris',
            },
          ]),
        ),
      ),
    );
    const user = await openNew();

    await user.click(screen.getByRole('button', { name: shared.removeLine(1) }));
    await user.click(screen.getByRole('button', { name: shared.save }));

    expect(await screen.findByText(/harus memuat paling sedikit satu baris/)).toBeInTheDocument();
  });

  it('menampilkan galat server pada baris yang disebutnya', async () => {
    server.use(
      signedInAs(admin),
      serveOptions,
      http.post('/api/v1/opening-receivables', ({ response }) =>
        response(422).json(
          rejected([
            {
              field: 'lines.0.invoice_number',
              code: 'VALIDATION_FAILED',
              message: 'sudah dipakai di baris 2 dokumen ini',
            },
            {
              field: 'document_date',
              code: 'VALIDATION_FAILED',
              message: 'harus berada di Periode Fiskal yang terbuka',
            },
          ]),
        ),
      ),
    );
    const user = await openNew();

    await typeDate(user, screen.getByLabelText(text.dateLabel), '1/1/2026');
    await fillRow(user, 1, shared.refLabel('SINAR', 'PT Sinar Jaya'), 'INV-1');
    await type(user, text.outstandingLabel, 1, '1000');
    await user.click(screen.getByRole('button', { name: shared.save }));

    const numberError = await screen.findByText('sudah dipakai di baris 2 dokumen ini');
    expect(field(text.invoiceNumberLabel, 1)).toHaveAttribute('aria-describedby', numberError.id);
    expect(screen.getByText('harus berada di Periode Fiskal yang terbuka')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: text.newTitle })).toBeInTheDocument();
  });

  it('mengubah Draf dari versi yang dibuka', async () => {
    const updates: { body: OpeningReceivableInput; id: string }[] = [];
    let current = openingReceivable.draft();
    server.use(
      signedInAs(admin),
      serveOptions,
      http.get('/api/v1/opening-receivables/{openingReceivableId}', ({ response }) =>
        response(200).json(current),
      ),
      http.put(
        '/api/v1/opening-receivables/{openingReceivableId}',
        async ({ request, params, response }) => {
          updates.push({ body: await request.json(), id: params.openingReceivableId });
          current = openingReceivable.draft({ version: 4 });
          return response(200).json(current);
        },
      ),
    );
    const user = userEvent.setup();
    renderApp(`/sales/opening-receivables/${documentId}/edit`);
    await screen.findByRole('heading', { name: text.editTitle('DRAFT-0001') });
    await screen.findByRole('button', { name: shared.save });

    expect(screen.getByLabelText(text.dateLabel)).toHaveValue('1 Jan 2026');
    expect(field(text.invoiceNumberLabel, 1)).toHaveValue('INV-2025/0412');
    expect(screen.getByLabelText(shared.inLine(text.dueDateLabel, 2))).toHaveValue('4 Jan 2026');
    expect(field(text.outstandingLabel, 1)).toHaveValue('13.320.000,00');
    expect(field(text.pph23Label, 1)).toHaveValue('240.000,00');
    expect(field(text.pph23Label, 2)).toHaveValue('');
    expect(total()).toBe('18.320.000,50');
    await user.clear(field(text.outstandingLabel, 2));
    await type(user, text.outstandingLabel, 2, '4000000');
    expect(total()).toBe('17.320.000,00');
    await user.click(screen.getByRole('button', { name: shared.save }));

    await screen.findByRole('heading', { name: cycle.detailTitle('DRAFT-0001') });
    expect(updates).toEqual([
      {
        id: documentId,
        body: {
          document_date: '2026-01-01',
          version: 3,
          lines: [
            {
              customer_id: sinar.id,
              invoice_number: 'INV-2025/0412',
              invoice_date: '2025-11-20',
              due_date: '2025-12-20',
              outstanding_amount: '13320000',
              estimated_pph23: '240000',
            },
            {
              customer_id: budi.id,
              invoice_number: 'FP-0099',
              invoice_date: '2025-12-05',
              due_date: '2026-01-04',
              outstanding_amount: '4000000',
            },
          ],
        },
      },
    ]);
  });

  it('tidak membuka form ubah untuk Saldo Awal Piutang yang bukan Draf, dan menaut ke daftar', async () => {
    server.use(signedInAs(admin), serveOptions, serveDocument(openingReceivable.submitted()));
    renderApp(`/sales/opening-receivables/${documentId}/edit`);

    expect(await screen.findByText(text.notDraft)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: cycle.backToList })).toHaveAttribute(
      'href',
      '/sales/opening-receivables',
    );
  });

  it('menampilkan 403 bagi User tanpa opening_receivable.create', async () => {
    server.use(signedInAs(salesInvoiceReader));
    renderApp('/sales/opening-receivables/new');

    expect(await screen.findByText(messages.forbidden.description)).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.queryByRole('heading', { name: text.newTitle })).not.toBeInTheDocument();
    });
  });

  it('tidak menganggap berubah Draf yang nominalnya hanya dimasuki lalu ditinggalkan', async () => {
    server.use(signedInAs(admin), serveOptions, serveDocument(openingReceivable.draft()));
    const user = userEvent.setup();
    renderApp(`/sales/opening-receivables/${documentId}/edit`);
    await screen.findByRole('button', { name: shared.save });

    await visitAmounts(user);

    expect(unloadPrevented()).toBe(false);
  });
});

describe('Simpan & ajukan Saldo Awal Piutang tanpa baris', () => {
  it('tidak mengirim apa pun, dan memberi satu baris untuk diisi', async () => {
    const sent: unknown[] = [];
    server.use(
      signedInAs(admin),
      serveOptions,
      http.post('/api/v1/opening-receivables', async ({ request, response }) => {
        sent.push(await request.json());
        return response(201).json(openingReceivable.draft());
      }),
    );
    const user = userEvent.setup();
    renderApp('/sales/opening-receivables/new');
    await screen.findByRole('button', { name: shared.save });
    await user.click(screen.getByRole('button', { name: shared.removeLine(1) }));

    await user.click(screen.getByRole('button', { name: shared.saveAndSubmit }));

    const first = await screen.findByRole('combobox', {
      name: shared.inLine(text.customerLabel, 1),
    });
    await waitFor(() => {
      expect(first).toHaveAttribute('aria-invalid', 'true');
    });
    expect(sent).toEqual([]);
  });
});
