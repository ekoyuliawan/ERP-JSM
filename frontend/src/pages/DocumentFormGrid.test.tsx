import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { ErrorCode, SalesInvoice, SalesInvoiceFormOptions } from '../lib/api/client';
import { messages } from '../lib/messages';
import { admin, signedInAs } from '../test/auth';
import { salesInvoice } from '../test/documents';
import { bpo, idr, jasa, net30, ppn12, reimb, sinar } from '../test/fixtures';
import { renderApp } from '../test/renderApp';
import { chooseOption } from '../test/select';
import { http, server } from '../test/server';

// What every document form with lines does in its grid and its bar (#522), seen on the form of a
// Faktur Penjualan: the keys and the menu of a line, the way through the mistakes, and the one
// yellow button.
const text = messages.salesInvoices;
const shared = messages.documentForm;
const keys = messages.shortcuts.form;
const [first] = salesInvoice.draft().lines;

const options: SalesInvoiceFormOptions = {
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
  items: [
    { ...jasa, unit: 'Orang', default_tax_code_id: ppn12.id },
    { ...reimb, unit: 'Paket' },
  ],
  tax_codes: [
    { ...ppn12, dpp_numerator: 11, dpp_denominator: 12, ppn_rate: '0.12', pph23_rate: '0.02' },
  ],
  cost_centers: [bpo],
};

/** A Draf with a line for each of `descriptions`, alike but for their quantity. */
function draftOf(...descriptions: string[]): SalesInvoice {
  if (first === undefined) {
    throw new Error('the Draf has no line');
  }
  return salesInvoice.draft({
    lines: descriptions.map((description, index) => ({
      ...first,
      line_no: index + 1,
      description,
      quantity: String(index + 1),
    })),
  });
}

beforeEach(() => {
  server.use(
    signedInAs(admin),
    http.get('/api/v1/sales-invoices/form-options', ({ response }) => response(200).json(options)),
    http.get('/api/v1/sales-invoices/open-deposits', ({ response }) =>
      response(200).json({ items: [] }),
    ),
    http.get('/api/v1/sales-invoices/last-prices', ({ response }) =>
      response(200).json({ items: [] }),
    ),
  );
});

async function openDraft(draft: SalesInvoice) {
  server.use(
    http.get('/api/v1/sales-invoices/{salesInvoiceId}', ({ params, response }) =>
      ['open-deposits', 'last-prices', 'form-options'].includes(params.salesInvoiceId)
        ? undefined
        : response(200).json(draft),
    ),
  );
  const user = userEvent.setup();
  renderApp(`/sales/invoices/${draft.id}/edit`);
  await screen.findByRole('button', { name: shared.save });
  return user;
}

async function openNew() {
  const user = userEvent.setup();
  renderApp('/sales/invoices/new');
  await screen.findByRole('button', { name: shared.save });
  return user;
}

type User = ReturnType<typeof userEvent.setup>;

const field = (label: string, line: number) =>
  screen.getByRole('textbox', { name: shared.inLine(label, line) });
const list = (label: string, line: number) =>
  screen.getByRole('combobox', { name: shared.inLine(label, line) });
const descriptions = () =>
  screen
    .getAllByRole('textbox', { name: new RegExp(`^${text.descriptionLabel} baris`) })
    .map((input) => (input instanceof HTMLTextAreaElement ? input.value : null));
const bar = () => screen.getByRole('group', { name: shared.barLabel });
const undo = (user: User) => user.keyboard('{Control>}z{/Control}');
const total = () => screen.getByLabelText(text.totalLabel).textContent;

const focused = () =>
  document.activeElement instanceof HTMLElement ? document.activeElement : null;

/** An item of the menu opened last: one closed before stays here, where nothing ends its closing. */
async function lastOpened(name: string) {
  const item = (await screen.findAllByRole('menuitem', { name })).at(-1);
  if (item === undefined) {
    throw new Error(`no ${name}`);
  }
  // An open menu takes the focus a few frames later, which a hand never outruns.
  await waitFor(() => {
    expect(focused()?.closest('[role="menu"]')).toBeTruthy();
  });
  return item;
}

async function fromMenu(user: User, line: number, action: string) {
  await user.click(screen.getByRole('button', { name: shared.lineMenu(line) }));
  const item = await lastOpened(action);
  await user.click(item);
}

describe('Ctrl+D di kisi baris', () => {
  it('menyalin isi sel di atasnya ke sel yang difokus, dan bisa diurungkan', async () => {
    const user = await openDraft(draftOf('satu', 'dua'));
    field(text.descriptionLabel, 2).focus();

    await user.keyboard('{Control>}d{/Control}');
    expect(descriptions()).toEqual(['satu', 'satu']);
    expect(field(text.descriptionLabel, 2)).toHaveFocus();

    await undo(user);
    expect(descriptions()).toEqual(['satu', 'dua']);
    expect(field(text.descriptionLabel, 2)).toHaveFocus();
  });

  it('mengisi baris seperti memilih Barang/Jasa itu sendiri', async () => {
    const user = await openNew();
    await chooseOption(
      user,
      document.body,
      shared.inLine(text.itemLabel, 1),
      shared.refLabel(jasa.code, jasa.name),
    );
    await user.click(screen.getByRole('button', { name: shared.addLine }));

    await user.keyboard('{Control>}d{/Control}');

    expect(field(text.descriptionLabel, 2)).toHaveValue(jasa.name);
    expect(screen.getByLabelText(shared.inLine(text.unitLabel, 2))).toHaveTextContent('Orang');
    await undo(user);
    expect(field(text.descriptionLabel, 2)).toHaveValue('');
    expect(screen.getByLabelText(shared.inLine(text.unitLabel, 2))).toBeEmptyDOMElement();
  });

  it('membuka seluruh Deskripsi yang baru disalin, dan sesudah diurungkan', async () => {
    const user = await openDraft(draftOf('teks yang panjang', 'dua'));
    // jsdom lays nothing out: a text is as tall here as it is long.
    vi.spyOn(HTMLTextAreaElement.prototype, 'scrollHeight', 'get').mockImplementation(function (
      this: HTMLTextAreaElement,
    ) {
      return this.value.length;
    });
    const description = field(text.descriptionLabel, 2);
    description.focus();
    expect(description).toHaveStyle({ height: '3px' });

    await user.keyboard('{Control>}d{/Control}');
    expect(description).toHaveStyle({ height: '17px' });

    await undo(user);
    expect(description).toHaveStyle({ height: '3px' });
  });

  it('mencegah penanda buku peramban di mana pun di form, juga saat tidak ada yang disalin', async () => {
    await openDraft(draftOf('satu', 'dua'));

    for (const element of [
      field(text.descriptionLabel, 1),
      list(text.itemLabel, 2),
      screen.getByLabelText(text.customerReferenceLabel),
    ]) {
      // False once the key was taken from the browser.
      expect(fireEvent.keyDown(element, { key: 'd', ctrlKey: true })).toBe(false);
    }
    expect(descriptions()).toEqual(['satu', 'dua']);
  });
});

describe('Menu baris', () => {
  it.each([
    { action: shared.copyLine, line: 1, after: ['satu', 'satu', 'dua', 'tiga'] },
    { action: shared.insertLine, line: 2, after: ['satu', '', 'dua', 'tiga'] },
    { action: shared.moveLineUp, line: 2, after: ['dua', 'satu', 'tiga'] },
    { action: shared.moveLineDown, line: 2, after: ['satu', 'tiga', 'dua'] },
    { action: shared.deleteLine, line: 2, after: ['satu', 'tiga'] },
  ])('$action, lalu Ctrl+Z mengembalikannya', async ({ action, line, after }) => {
    const user = await openDraft(draftOf('satu', 'dua', 'tiga'));

    await fromMenu(user, line, action);
    await waitFor(() => {
      expect(descriptions()).toEqual(after);
    });
    // Somewhere in the grid, from where the key is ours.
    expect(screen.getByRole('table', { name: shared.linesTitle })).toContainElement(focused());

    await undo(user);
    expect(descriptions()).toEqual(['satu', 'dua', 'tiga']);
  });

  it.each([
    { action: shared.copyLine, line: 2 },
    { action: shared.insertLine, line: 3 },
  ])('$action yang diurungkan menaruh fokus di baris sekitarnya', async ({ action, line }) => {
    const user = await openDraft(draftOf('satu', 'dua', 'tiga', 'empat'));
    await fromMenu(user, line, action);

    await undo(user);

    expect(list(text.itemLabel, line)).toHaveFocus();
  });

  it('menutup saat penyimpanan yang ditolak memindahkan fokus ke isian yang salah', async () => {
    const user = await openDraft(draftOf('satu', 'dua'));
    await user.clear(field(text.quantityLabel, 1));
    await user.type(field(text.quantityLabel, 1), '0');
    const trigger = screen.getByRole('button', { name: shared.lineMenu(2) });
    await user.click(trigger);
    await lastOpened(shared.copyLine);
    expect(trigger).toHaveClass('ant-dropdown-open');

    await user.keyboard('{Control>}s{/Control}');

    await waitFor(() => {
      expect(field(text.quantityLabel, 1)).toHaveFocus();
    });
    expect(trigger).not.toHaveClass('ant-dropdown-open');
  });

  it('mengurungkan beberapa tindakan satu per satu, dari yang terakhir', async () => {
    const user = await openDraft(draftOf('satu', 'dua'));
    await fromMenu(user, 1, shared.copyLine);
    await fromMenu(user, 3, shared.moveLineUp);
    await fromMenu(user, 2, shared.deleteLine);
    expect(descriptions()).toEqual(['satu', 'satu']);

    await undo(user);
    expect(descriptions()).toEqual(['satu', 'dua', 'satu']);
    await undo(user);
    expect(descriptions()).toEqual(['satu', 'satu', 'dua']);
    await undo(user);
    expect(descriptions()).toEqual(['satu', 'dua']);
  });

  it('terbuka dari papan ketik, dengan yang tidak mungkin dimatikan', async () => {
    const user = await openDraft(draftOf('satu', 'dua'));
    field(text.descriptionLabel, 1).focus();

    await user.keyboard('{Shift>}{F10}{/Shift}');

    expect(await screen.findByRole('menuitem', { name: shared.moveLineUp })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
    expect(screen.getByRole('menuitem', { name: shared.moveLineDown })).not.toHaveAttribute(
      'aria-disabled',
      'true',
    );
  });
});

describe('Kesalahan di form dokumen', () => {
  const steps = () => within(screen.getByRole('group', { name: shared.errorsLabel }));

  async function refused() {
    const user = await openDraft(draftOf('satu', 'dua', 'tiga'));
    await user.clear(field(text.quantityLabel, 1));
    await user.type(field(text.quantityLabel, 1), '0');
    await user.clear(field(text.unitPriceLabel, 3));
    await user.type(field(text.unitPriceLabel, 3), 'x');
    await user.click(screen.getByRole('button', { name: shared.save }));
    await screen.findByRole('group', { name: shared.errorsLabel });
    return user;
  }

  it('menunjukkan satu per satu, berurutan, dengan fokus di isiannya', async () => {
    const user = await refused();
    expect(steps().getByText(shared.errorPosition(1, 2))).toBeInTheDocument();
    expect(field(text.quantityLabel, 1)).toHaveFocus();
    expect(steps().getByRole('button', { name: shared.previousError })).toBeDisabled();

    await user.click(steps().getByRole('button', { name: shared.nextError }));
    expect(steps().getByText(shared.errorPosition(2, 2))).toBeInTheDocument();
    expect(field(text.unitPriceLabel, 3)).toHaveFocus();
    expect(steps().getByRole('button', { name: shared.nextError })).toBeDisabled();

    await user.click(steps().getByRole('button', { name: shared.previousError }));
    expect(field(text.quantityLabel, 1)).toHaveFocus();

    screen.getByLabelText(text.customerReferenceLabel).focus();
    await user.click(
      steps().getByRole('button', { name: shared.errorOnLine(1, text.quantityPositive) }),
    );
    expect(field(text.quantityLabel, 1)).toHaveFocus();
  });

  it('menuju kesalahan sesudahnya begitu yang ditunjuk sudah benar, tanpa melewatinya', async () => {
    const user = await refused();
    await user.clear(field(text.quantityLabel, 1));
    await user.type(field(text.quantityLabel, 1), '1');
    await waitFor(() => {
      expect(steps().getByText(shared.errorPosition(1, 1))).toBeInTheDocument();
    });

    await user.click(steps().getByRole('button', { name: shared.nextError }));

    expect(field(text.unitPriceLabel, 3)).toHaveFocus();
    expect(steps().getByRole('button', { name: shared.nextError })).toBeDisabled();
  });

  it('menyebut semuanya dari Lihat semua, dan memindahkan fokus ke yang dipilih', async () => {
    const user = await refused();

    await user.click(steps().getByRole('button', { name: shared.allErrors }));
    const items = await screen.findAllByRole('menuitem');
    expect(items.map((item) => item.textContent)).toEqual([
      shared.errorOnLine(1, text.quantityPositive),
      shared.errorOnLine(3, text.priceInvalid),
    ]);
    await user.click(await lastOpened(shared.errorOnLine(3, text.priceInvalid)));

    await waitFor(() => {
      expect(field(text.unitPriceLabel, 3)).toHaveFocus();
    });
    expect(steps().getByText(shared.errorPosition(2, 2))).toBeInTheDocument();
  });

  it('hilang begitu semuanya diperbaiki, dan pintasan baris kembali', async () => {
    const user = await refused();
    expect(screen.queryByText(keys.copyAboveHint)).not.toBeInTheDocument();

    await user.clear(field(text.quantityLabel, 1));
    await user.type(field(text.quantityLabel, 1), '1');
    await waitFor(() => {
      expect(steps().getByText(shared.errorPosition(1, 1))).toBeInTheDocument();
    });
    await user.clear(field(text.unitPriceLabel, 3));
    await user.type(field(text.unitPriceLabel, 3), '1');

    await waitFor(() => {
      expect(screen.queryByRole('group', { name: shared.errorsLabel })).not.toBeInTheDocument();
    });
    expect(screen.getByText(keys.copyAboveHint)).toBeInTheDocument();
  });

  it('memberi kata singkat di sel yang kosong, dan pesan lengkapnya pada isiannya', async () => {
    // Only Ajukan asks for them, so it is the server that says they are missing.
    server.use(
      http.put('/api/v1/sales-invoices/{salesInvoiceId}', ({ response }) =>
        response(200).json(draftOf('satu')),
      ),
      http.post('/api/v1/sales-invoices/{salesInvoiceId}/submit', ({ response }) =>
        response(422).json({
          type: 'about:blank',
          title: 'Unprocessable Entity',
          status: 422,
          code: 'VALIDATION_FAILED',
          errors: [
            // Takes the focus, so both cells are ones left.
            { field: 'customer_id', code: 'VALIDATION_FAILED', message: 'Pelanggan nonaktif' },
            { field: 'lines.0.item_id', code: 'VALIDATION_FAILED', message: 'Pilih Barang/Jasa' },
            {
              field: 'lines.0.quantity',
              code: 'VALIDATION_FAILED',
              message: text.quantityRequired,
            },
          ],
        }),
      ),
    );
    const user = await openDraft(
      salesInvoice.draft({
        provisional: true,
        lines: [
          {
            line_no: 1,
            description: 'satu',
            unit: '',
            unit_price: '1000',
            incomplete: true,
            cancelled: '0',
          },
        ],
      }),
    );

    await user.click(screen.getByRole('button', { name: shared.saveAndSubmit }));

    await waitFor(() => {
      expect(field(text.quantityLabel, 1)).toHaveAttribute('placeholder', shared.wrongEmpty);
    });
    expect(field(text.quantityLabel, 1)).toHaveAccessibleDescription(text.quantityRequired);
    expect(screen.getByText(shared.wrongUnchosen)).toBeInTheDocument();
    // Only the message is said of it, not the word drawn in its place.
    expect(list(text.itemLabel, 1)).toHaveAccessibleDescription('Pilih Barang/Jasa');
  });
});

describe('Satu tombol kuning di form dokumen', () => {
  const button = (name: string) => within(bar()).getByRole('button', { name });
  const yellow = () =>
    within(bar())
      .getAllByRole('button')
      .filter((element) => element.classList.contains('ant-btn-primary'))
      .map((element) => element.textContent);

  it('menjadi kuning pada Simpan & ajukan begitu form siap', async () => {
    const user = await openDraft(draftOf('satu'));

    await waitFor(() => {
      expect(yellow()).toEqual([shared.saveAndSubmit]);
    });
    expect(within(bar()).getByText(shared.readyToSubmit)).toBeInTheDocument();

    await user.clear(field(text.quantityLabel, 1));
    await user.type(field(text.quantityLabel, 1), '0');
    await waitFor(() => {
      expect(yellow()).toEqual([]);
    });
    expect(within(bar()).getByText(shared.incomplete)).toBeInTheDocument();
    // Neutral, and still there to press.
    expect(button(shared.saveAndSubmit)).toBeEnabled();
    expect(button(shared.save)).toBeEnabled();

    await user.click(button(shared.saveAndSubmit));
    await waitFor(() => {
      expect(field(text.quantityLabel, 1)).toHaveFocus();
    });
  });

  it('tetap netral selama dokumen tidak berisi satu baris pun', async () => {
    const user = await openDraft(draftOf('satu'));
    await waitFor(() => {
      expect(yellow()).toEqual([shared.saveAndSubmit]);
    });

    await user.click(screen.getByRole('button', { name: shared.removeLine(1) }));

    expect(yellow()).toEqual([]);
    expect(within(bar()).getByText(shared.noLines)).toBeInTheDocument();
  });

  it('tetap netral selama Total 0', async () => {
    const user = await openDraft(draftOf('satu'));
    await user.clear(field(text.unitPriceLabel, 1));
    await user.type(field(text.unitPriceLabel, 1), '0');

    expect(await within(bar()).findByText(shared.notSubmittable)).toBeInTheDocument();
    expect(yellow()).toEqual([]);
  });

  it('menjadi kuning pada Simpan draf bagi yang tidak boleh mengajukan', async () => {
    const permissions = admin.permissions.filter((name) => name !== 'sales_invoice.submit');
    server.use(signedInAs({ ...admin, permissions }));
    await openDraft(draftOf('satu'));

    await waitFor(() => {
      expect(yellow()).toEqual([shared.save]);
    });
    expect(within(bar()).getByText(shared.readyToSave)).toBeInTheDocument();
  });

  it('tetap netral selama kesalahan dari server belum diperbaiki', async () => {
    server.use(
      http.put('/api/v1/sales-invoices/{salesInvoiceId}', ({ response }) =>
        response(422).json({
          type: 'about:blank',
          title: 'Unprocessable Entity',
          status: 422,
          code: 'VALIDATION_FAILED' as const,
          errors: [
            {
              field: 'lines.0.item_id',
              code: 'VALIDATION_FAILED' satisfies ErrorCode,
              message: 'tanpa akun',
            },
          ],
        }),
      ),
    );
    const user = await openDraft(draftOf('satu'));
    await user.click(button(shared.save));

    await within(bar()).findByText(shared.errorCount(1));
    expect(yellow()).toEqual([]);
  });
});

describe('Kepala dan bilah bawah form dokumen', () => {
  it('melipat Catatan di balik tombol yang menandai bila sudah berisi', async () => {
    const user = await openDraft(draftOf('satu'));
    const button = screen.getByRole('button', { name: text.notesLabel });
    expect(button).toHaveAttribute('aria-expanded', 'false');

    await user.click(button);
    expect(button).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByLabelText(text.notesLabel)).toHaveFocus();
    await user.keyboard('Kirim ke gudang');
    await user.click(field(text.descriptionLabel, 1));

    const filled = screen.getByRole('button', {
      name: `${text.notesLabel} ${shared.notesFilled}`,
    });
    expect(filled).toHaveAttribute('aria-expanded', 'false');
    await user.click(filled);
    expect(screen.getByLabelText(text.notesLabel)).toHaveValue('Kirim ke gudang');
    // Pressed again, it folds.
    await user.click(filled);
    expect(filled).toHaveAttribute('aria-expanded', 'false');
  });

  it('merinci total di bilah bawah dan menyebut jumlah baris', async () => {
    await openDraft(draftOf('satu', 'dua'));

    for (const label of [text.subtotalLabel, text.totalDppLabel, text.totalPpnLabel]) {
      expect(within(bar()).getByLabelText(label)).toBeInTheDocument();
    }
    expect(within(bar()).getByLabelText(text.totalLabel)).toHaveTextContent(total());
    expect(screen.getByText(shared.lineCount(2))).toBeInTheDocument();
  });
});
