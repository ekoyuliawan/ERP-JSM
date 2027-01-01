import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';

import type {
  OpeningPayable,
  OpeningPayableFormOptions,
  OpeningPayableInput,
} from '../lib/api/client';
import { messages } from '../lib/messages';
import { cycleText, openingPayables } from '../lib/sourceDocuments';
import { asSentence } from '../lib/serverErrors';
import { typeDate } from '../test/date';
import { admin, salesInvoiceReader, signedInAs } from '../test/auth';
import { openingPayable } from '../test/documents';
import { idr, mitra, sumber } from '../test/fixtures';
import { renderApp } from '../test/renderApp';
import { http, server } from '../test/server';

const text = messages.openingPayables;
const shared = messages.documentForm;
const cycle = cycleText(openingPayables);

const formOptions: OpeningPayableFormOptions = { currency: idr, vendors: [mitra, sumber] };
const documentId = openingPayable.draft().id;

const serveOptions = http.get('/api/v1/opening-payables/form-options', ({ response }) =>
  response(200).json(formOptions),
);

function serveDocument(current: OpeningPayable) {
  return http.get('/api/v1/opening-payables/{openingPayableId}', ({ response }) =>
    response(200).json(current),
  );
}

type User = ReturnType<typeof userEvent.setup>;

function field(label: string, line: number): HTMLElement {
  return screen.getByRole('textbox', { name: shared.inLine(label, line) });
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

/** Fills row `line` the way an old bill is typed in. */
async function fillRow(user: User, line: number, vendor: string, number: string, amount: string) {
  await choose(user, shared.inLine(text.vendorLabel, line), vendor);
  await user.type(field(text.billNumberLabel, line), number);
  await typeDate(
    user,
    screen.getByLabelText(shared.inLine(text.billDateLabel, line)),
    '20/11/2025',
  );
  await typeDate(user, screen.getByLabelText(shared.inLine(text.dueDateLabel, line)), '20/12/2025');
  await user.type(field(text.outstandingLabel, line), amount);
}

async function openNew() {
  const user = userEvent.setup();
  renderApp('/purchasing/opening-payables/new');
  await screen.findByRole('heading', { name: text.newTitle });
  // The title shows while the form loads; it is in once it can be saved.
  await screen.findByRole('button', { name: shared.save });
  return user;
}

describe('Form Saldo Awal Utang', () => {
  it('menaruh baris di kisi berkepala kolom tanpa PPh 23, dan menandai isian wajib', async () => {
    server.use(signedInAs(admin), serveOptions);
    await openNew();

    const grid = screen.getByRole('table', { name: shared.linesTitle });
    expect(
      within(grid)
        .getAllByRole('columnheader')
        .map((column) => column.textContent),
    ).toEqual([
      shared.lineNumberLabel,
      text.vendorLabel,
      text.billNumberLabel,
      text.billDateLabel,
      text.dueDateLabel,
      text.outstandingLabel,
    ]);
    for (const required of [
      screen.getByLabelText(text.dateLabel),
      screen.getByRole('combobox', { name: shared.inLine(text.vendorLabel, 1) }),
      field(text.billNumberLabel, 1),
      screen.getByLabelText(shared.inLine(text.billDateLabel, 1)),
      screen.getByLabelText(shared.inLine(text.dueDateLabel, 1)),
      field(text.outstandingLabel, 1),
    ]) {
      expect(required).toBeRequired();
    }
  });

  it('menyimpan satu baris per tagihan lama, dari beberapa Vendor, dengan nilai persis', async () => {
    const bodies: OpeningPayableInput[] = [];
    server.use(
      signedInAs(admin),
      serveOptions,
      http.post('/api/v1/opening-payables', async ({ request, response }) => {
        bodies.push(await request.json());
        return response(201).json(openingPayable.draft());
      }),
      serveDocument(openingPayable.draft()),
    );
    const user = await openNew();

    await typeDate(user, screen.getByLabelText(text.dateLabel), '1/1/2026');
    await fillRow(user, 1, shared.refLabel(mitra.code, mitra.name), 'LAMA-0412', '13320000');
    await user.click(screen.getByRole('button', { name: shared.addLine }));
    await fillRow(user, 2, shared.refLabel(sumber.code, sumber.name), 'TG-0099', '5000000,5');
    expect(screen.getByLabelText(text.totalLabel).textContent).toBe('18.320.000,50');

    await user.click(screen.getByRole('button', { name: shared.save }));

    await screen.findByRole('heading', { name: cycle.detailTitle('DRAFT-0001') });
    const dates = { bill_date: '2025-11-20', due_date: '2025-12-20' };
    expect(bodies).toEqual([
      {
        document_date: '2026-01-01',
        lines: [
          {
            vendor_id: mitra.id,
            vendor_bill_number: 'LAMA-0412',
            ...dates,
            outstanding_amount: '13320000',
          },
          {
            vendor_id: sumber.id,
            vendor_bill_number: 'TG-0099',
            ...dates,
            outstanding_amount: '5000000.5',
          },
        ],
      },
    ]);
    expect(window.location.pathname).toBe(`/purchasing/opening-payables/${documentId}`);
  });

  it('menolak isian kosong, tanggal yang tak mungkin, dan nominal nol tanpa memanggil server', async () => {
    let posts = 0;
    server.use(
      signedInAs(admin),
      serveOptions,
      http.post('/api/v1/opening-payables', ({ response }) => {
        posts += 1;
        return response(201).json(openingPayable.draft());
      }),
    );
    const user = await openNew();

    await typeDate(user, screen.getByLabelText(text.dateLabel), '1/1/2026');
    // Tagihan lama bertanggal setelah saldo awal, jatuh tempo sebelum tagihannya.
    await typeDate(user, screen.getByLabelText(shared.inLine(text.billDateLabel, 1)), '1/2/2026');
    await typeDate(user, screen.getByLabelText(shared.inLine(text.dueDateLabel, 1)), '15/1/2026');
    await user.type(field(text.outstandingLabel, 1), '0');
    await user.click(screen.getByRole('button', { name: shared.save }));

    expect(await screen.findByText(text.vendorRequired)).toBeInTheDocument();
    expect(screen.getByText(text.billNumberRequired)).toBeInTheDocument();
    expect(screen.getByText(text.billAfterDate)).toBeInTheDocument();
    expect(screen.getByText(text.dueBeforeBill)).toBeInTheDocument();
    expect(screen.getByText(text.outstandingPositive)).toBeInTheDocument();
    expect(posts).toBe(0);
  });

  it('menampilkan galat server pada baris yang disebutnya', async () => {
    const message = 'sudah dipakai Tagihan Vendor TV/2026/03/0001';
    server.use(
      signedInAs(admin),
      serveOptions,
      http.post('/api/v1/opening-payables', ({ response }) =>
        response(422).json({
          type: 'about:blank',
          title: 'Unprocessable Entity',
          status: 422,
          code: 'VALIDATION_FAILED' as const,
          errors: [
            { field: 'lines.0.vendor_bill_number', code: 'VALIDATION_FAILED' as const, message },
          ],
        }),
      ),
    );
    const user = await openNew();
    await typeDate(user, screen.getByLabelText(text.dateLabel), '1/1/2026');
    await fillRow(user, 1, shared.refLabel(mitra.code, mitra.name), 'LAMA-1', '1000');

    await user.click(screen.getByRole('button', { name: shared.save }));

    const error = await screen.findByText(asSentence(message));
    expect(field(text.billNumberLabel, 1)).toHaveAttribute('aria-describedby', error.id);
  });

  it('membuka Draf dengan isinya dan menyimpannya dari versi yang dibuka', async () => {
    const updates: OpeningPayableInput[] = [];
    server.use(
      signedInAs(admin),
      serveOptions,
      serveDocument(openingPayable.draft()),
      http.put('/api/v1/opening-payables/{openingPayableId}', async ({ request, response }) => {
        updates.push(await request.json());
        return response(200).json(openingPayable.draft({ version: 4 }));
      }),
    );
    const user = userEvent.setup();
    renderApp(`/purchasing/opening-payables/${documentId}/edit`);
    await screen.findByRole('heading', { name: text.editTitle('DRAFT-0001') });
    await screen.findByRole('button', { name: shared.save });

    expect(field(text.billNumberLabel, 1)).toHaveValue('LAMA-0412');
    expect(field(text.outstandingLabel, 1)).toHaveValue('13.320.000,00');
    await user.clear(field(text.outstandingLabel, 2));
    await user.type(field(text.outstandingLabel, 2), '4000000');
    await user.click(screen.getByRole('button', { name: shared.save }));

    await screen.findByRole('heading', { name: cycle.detailTitle('DRAFT-0001') });
    expect(updates[0]).toMatchObject({ document_date: '2026-01-01', version: 3 });
    expect(updates[0]?.lines.map((line) => line.outstanding_amount)).toEqual([
      '13320000',
      '4000000',
    ]);
  });

  it('menampilkan 403 bagi User tanpa opening_payable.create', async () => {
    server.use(signedInAs(salesInvoiceReader));
    renderApp('/purchasing/opening-payables/new');

    expect(await screen.findByText(messages.forbidden.description)).toBeInTheDocument();
  });
});

describe('Simpan & ajukan Saldo Awal Utang tanpa baris', () => {
  it('memberi satu baris untuk diisi bila semuanya sudah dihapus, tanpa mengirim apa pun', async () => {
    const sent: unknown[] = [];
    server.use(
      signedInAs(admin),
      serveOptions,
      http.post('/api/v1/opening-payables', async ({ request, response }) => {
        sent.push(await request.json());
        return response(201).json(openingPayable.draft());
      }),
    );
    const user = await openNew();
    await user.click(screen.getByRole('button', { name: shared.removeLine(1) }));

    await user.click(screen.getByRole('button', { name: shared.saveAndSubmit }));

    const vendor = await screen.findByRole('combobox', {
      name: shared.inLine(text.vendorLabel, 1),
    });
    await waitFor(() => {
      expect(vendor).toHaveFocus();
    });
    expect(vendor).toHaveAccessibleDescription(text.vendorRequired);
    expect(sent).toEqual([]);
  });
});
