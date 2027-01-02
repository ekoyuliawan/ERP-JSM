import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';

import type { CashAccount } from '../lib/api/client';
import { messages } from '../lib/messages';
import { admin, cashAccountReader, signedInAs, warehouseStaff, without } from '../test/auth';
import { findMainMenu, menuEntry } from '../test/menu';
import { renderApp } from '../test/renderApp';
import { retryButton } from '../test/retryButton';
import { expectRequired } from '../test/required';
import { http, server } from '../test/server';

const text = messages.cashAccounts;

function cashAccount(
  fields: Partial<CashAccount> & Pick<CashAccount, 'id' | 'code' | 'name'>,
): CashAccount {
  return {
    kind: 'CASH',
    account: { id: '0190f1d2-0000-7000-8000-0000000a1101', code: '1101', name: 'Kas' },
    allow_overdraft: false,
    is_active: true,
    balance: '0.0000',
    version: 1,
    updated_at: '2026-12-01T03:00:00Z',
    updated_by: { id: admin.id, email: admin.email, name: admin.name },
    ...fields,
  };
}

const kasKecil = cashAccount({
  id: '0190f1d2-0000-7000-8000-0000000b0001',
  code: 'KAS',
  name: 'Kas Kecil',
  balance: '1500000.5000',
});
const bca = cashAccount({
  id: '0190f1d2-0000-7000-8000-0000000b0002',
  code: 'BCA',
  name: 'Bank BCA Operasional',
  kind: 'BANK',
  bank_name: 'Bank Central Asia',
  account_number: '1234567890',
  account_holder: 'PT Jasa Mitra',
  account: { id: '0190f1d2-0000-7000-8000-0000000a1102', code: '1102', name: 'Bank BCA' },
  balance: '-250.0000',
  allow_overdraft: true,
  is_active: false,
  version: 3,
});

const freeAccounts = [
  { id: '0190f1d2-0000-7000-8000-0000000a1103', code: '1103', name: 'Bank Mandiri' },
  { id: '0190f1d2-0000-7000-8000-0000000a1104', code: '1104', name: 'Bank BNI' },
];

function serveList(items: CashAccount[]) {
  const queries: URLSearchParams[] = [];
  const handler = http.get('/api/v1/cash-accounts', ({ request, response }) => {
    queries.push(new URL(request.url).searchParams);
    return response(200).json({
      items,
      total: items.length,
      currency: { code: 'IDR', minor_unit: 2 },
    });
  });
  const options = http.get('/api/v1/cash-accounts/form-options', ({ response }) =>
    response(200).json({ accounts: freeAccounts }),
  );
  return { handlers: [handler, options], queries };
}

async function openCashAccountsAs(me = admin, items = [bca, kasKecil]) {
  const list = serveList(items);
  server.use(signedInAs(me), ...list.handlers);
  const user = userEvent.setup();
  renderApp('/cash-bank/accounts');
  await screen.findByRole('heading', { name: text.title });
  // The title shows while the list loads; the records are in once it counts them.
  await screen.findByText(items.length === 0 ? text.empty : text.total(items.length));
  return { user, queries: list.queries };
}

function row(code: string): HTMLElement {
  const tr = screen.getByText(code, { selector: 'td span' }).closest('tr');
  if (tr === null) {
    throw new Error(`no row for ${code}`);
  }
  return tr;
}

async function chooseKind(
  user: ReturnType<typeof userEvent.setup>,
  dialog: HTMLElement,
  kind: CashAccount['kind'],
) {
  await user.click(within(dialog).getByLabelText(text.kindLabel));
  await user.click(
    await screen.findByText(text.kind[kind], { selector: '.ant-select-item-option-content' }),
  );
}

async function chooseAccount(user: ReturnType<typeof userEvent.setup>, dialog: HTMLElement) {
  await user.click(within(dialog).getByLabelText(text.accountLabel));
  await user.click(await screen.findByText('1103 — Bank Mandiri'));
}

async function replaceText(
  user: ReturnType<typeof userEvent.setup>,
  dialog: HTMLElement,
  label: string,
  value: string,
) {
  await user.clear(within(dialog).getByLabelText(label));
  await user.paste(value);
}

/** The requests the server received for a new Cash Account. */
function serveCreate() {
  const sent: unknown[] = [];
  server.use(
    http.post('/api/v1/cash-accounts', async ({ request, response }) => {
      sent.push(await request.json());
      return response(201).json(bca);
    }),
  );
  return sent;
}

describe('Rekening Kas/Bank', () => {
  it('menandai isian wajib di dialog Tambah', async () => {
    const { user } = await openCashAccountsAs();

    await user.click(screen.getByRole('button', { name: text.add }));
    const dialog = await screen.findByRole('dialog', { name: text.addTitle });

    expectRequired(dialog, [text.codeLabel, text.nameLabel, text.kindLabel, text.accountLabel]);
    await chooseKind(user, dialog, 'BANK');
    expectRequired(dialog, [text.bankNameLabel, text.accountNumberLabel, text.accountHolderLabel]);
  });

  it('menampilkan jenis, rekening bank, saldo hari ini, dan tautan Buku Besar di grup Kas & Bank', async () => {
    const { queries } = await openCashAccountsAs();

    expect(
      within(await findMainMenu()).getByRole('button', { name: messages.nav.cashAndBank }),
    ).toBeInTheDocument();
    expect(
      await menuEntry(messages.nav.cashAndBank, messages.nav.cashAccounts),
    ).toBeInTheDocument();
    const bank = within(row('BCA'));
    expect(bank.getByText(text.kind.BANK)).toBeInTheDocument();
    const number = bank.getByText('Bank Central Asia 1234567890');
    await userEvent.setup().hover(number);
    expect(await screen.findByRole('tooltip')).toHaveTextContent(
      'Bank Central Asia 1234567890 a.n. PT Jasa Mitra',
    );
    expect(row('BCA')).toHaveTextContent('-250,00');
    expect(bank.getByText(text.inactive)).toBeInTheDocument();
    expect(
      bank.getByRole('link', { name: text.ledgerLink('Bank BCA Operasional') }),
    ).toHaveTextContent(text.ledgerColumn);
    expect(
      bank.getByRole('link', { name: text.ledgerLink('Bank BCA Operasional') }),
    ).toHaveAttribute(
      'href',
      '/finance/general-ledger?account_id=0190f1d2-0000-7000-8000-0000000a1102',
    );
    const cash = within(row('KAS'));
    expect(cash.getByText(text.kind.CASH)).toBeInTheDocument();
    expect(row('KAS')).toHaveTextContent('1.500.000,50');
    expect(Object.fromEntries(queries.at(-1) ?? [])).toEqual({ page: '1', page_size: '50' });
  });

  it('tidak menautkan Buku Besar bagi User tanpa journal_entry.read', async () => {
    await openCashAccountsAs(without(admin, 'journal_entry.read'));

    expect(
      within(row('BCA')).queryByRole('link', { name: text.ledgerLink('Bank BCA Operasional') }),
    ).not.toBeInTheDocument();
  });

  it('tidak tampil bagi User tanpa cash_account.read, dan rutenya menampilkan 403', async () => {
    server.use(signedInAs(warehouseStaff));
    renderApp('/cash-bank/accounts');

    expect(await screen.findByText(messages.forbidden.description)).toBeInTheDocument();
    expect(
      await menuEntry(messages.nav.cashAndBank, messages.nav.cashAccounts),
    ).not.toBeInTheDocument();
  });

  it('hanya menampilkan tombol tambah dan ubah kepada pemegang Permission-nya', async () => {
    await openCashAccountsAs(cashAccountReader);

    expect(within(row('KAS')).getByText(text.kind.CASH)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: text.add })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Ubah / })).not.toBeInTheDocument();
  });

  it('menambah rekening Bank dengan nama bank, nomor, dan atas nama; rekening Kas tidak memintanya', async () => {
    let sent: unknown;
    server.use(
      http.post('/api/v1/cash-accounts', async ({ request, response }) => {
        sent = await request.json();
        return response(201).json(bca);
      }),
    );
    const { user } = await openCashAccountsAs(admin, []);

    await user.click(screen.getByRole('button', { name: text.add }));
    const dialog = await screen.findByRole('dialog', { name: text.addTitle });
    expect(within(dialog).queryByLabelText(text.bankNameLabel)).not.toBeInTheDocument();
    expect(
      within(dialog).queryByRole('checkbox', { name: text.allowOverdraftLabel }),
    ).not.toBeInTheDocument();
    await user.type(within(dialog).getByLabelText(text.codeLabel), 'BMRI');
    await user.type(within(dialog).getByLabelText(text.nameLabel), 'Bank Mandiri Gaji');
    await chooseKind(user, dialog, 'BANK');
    await user.type(await within(dialog).findByLabelText(text.bankNameLabel), 'Bank Mandiri');
    await user.type(within(dialog).getByLabelText(text.accountNumberLabel), '9876543210');
    await user.type(within(dialog).getByLabelText(text.accountHolderLabel), 'PT Jasa Mitra');
    await chooseAccount(user, dialog);
    await user.click(within(dialog).getByRole('button', { name: text.submit }));

    expect(await screen.findByText(text.saved)).toBeInTheDocument();
    expect(sent).toEqual({
      code: 'BMRI',
      name: 'Bank Mandiri Gaji',
      kind: 'BANK',
      bank_name: 'Bank Mandiri',
      account_number: '9876543210',
      account_holder: 'PT Jasa Mitra',
      account_id: freeAccounts[0]?.id,
    });
  });

  it('menahan rekening Bank tanpa data bank dan nomor bukan angka, tanpa mengirim request', async () => {
    let requests = 0;
    server.use(
      http.post('/api/v1/cash-accounts', ({ response }) => {
        requests += 1;
        return response(201).json(bca);
      }),
    );
    const { user } = await openCashAccountsAs(admin, []);

    await user.click(screen.getByRole('button', { name: text.add }));
    const dialog = await screen.findByRole('dialog', { name: text.addTitle });
    await user.type(within(dialog).getByLabelText(text.codeLabel), 'X');
    await user.type(within(dialog).getByLabelText(text.nameLabel), 'Salah');
    await chooseKind(user, dialog, 'BANK');
    await user.type(await within(dialog).findByLabelText(text.accountNumberLabel), '12-34');
    await user.click(within(dialog).getByRole('button', { name: text.submit }));

    await waitFor(() => {
      expect(within(dialog).getByLabelText(text.bankNameLabel)).toHaveAccessibleDescription(
        text.bankNameRequired,
      );
    });
    expect(within(dialog).getByLabelText(text.accountNumberLabel)).toHaveAccessibleDescription(
      text.accountNumberDigits,
    );
    expect(within(dialog).getByLabelText(text.accountHolderLabel)).toHaveAccessibleDescription(
      text.accountHolderRequired,
    );
    expect(within(dialog).getByLabelText(text.accountLabel)).toHaveAccessibleDescription(
      `${text.accountPlaceholder} ${text.accountRequired}`,
    );
    expect(requests).toBe(0);
  });

  it('menampilkan kesalahan server di field Akun', async () => {
    server.use(
      http.post('/api/v1/cash-accounts', ({ response }) =>
        response(422).json({
          type: 'about:blank',
          title: 'Unprocessable Entity',
          status: 422,
          code: 'VALIDATION_FAILED',
          errors: [{ field: 'account_id', message: 'sudah dimiliki Rekening Kas/Bank lain' }],
        }),
      ),
    );
    const { user } = await openCashAccountsAs(admin, []);

    await user.click(screen.getByRole('button', { name: text.add }));
    const dialog = await screen.findByRole('dialog', { name: text.addTitle });
    await user.type(within(dialog).getByLabelText(text.codeLabel), 'KAS2');
    await user.type(within(dialog).getByLabelText(text.nameLabel), 'Kas Kedua');
    await chooseAccount(user, dialog);
    await user.click(within(dialog).getByRole('button', { name: text.submit }));

    await waitFor(() => {
      expect(within(dialog).getByLabelText(text.accountLabel)).toHaveAccessibleDescription(
        '1103 — Bank Mandiri Sudah dimiliki Rekening Kas/Bank lain',
      );
    });
  });

  it('mengubah rekening dengan kode terkunci, Boleh cerukan, dan versi yang dibuka', async () => {
    let sent: unknown;
    server.use(
      http.put('/api/v1/cash-accounts/{cashAccountId}', async ({ request, response }) => {
        sent = await request.json();
        return response(200).json({ ...bca, is_active: true, version: 4 });
      }),
    );
    const { user } = await openCashAccountsAs();

    await user.click(within(row('BCA')).getByRole('button', { name: /^Ubah / }));
    const dialog = await screen.findByRole('dialog', { name: text.editTitle('BCA') });
    expect(within(dialog).getByLabelText(text.codeLabel)).toBeDisabled();
    expect(within(dialog).getByRole('checkbox', { name: text.allowOverdraftLabel })).toBeChecked();
    expect(within(dialog).getByLabelText(text.bankNameLabel)).toHaveValue('Bank Central Asia');
    await user.click(within(dialog).getByRole('checkbox', { name: text.allowOverdraftLabel }));
    await user.click(within(dialog).getByRole('checkbox', { name: text.activeLabel }));
    await user.click(within(dialog).getByRole('button', { name: text.submit }));

    expect(await screen.findByText(text.saved)).toBeInTheDocument();
    expect(sent).toEqual({
      name: 'Bank BCA Operasional',
      kind: 'BANK',
      bank_name: 'Bank Central Asia',
      account_number: '1234567890',
      account_holder: 'PT Jasa Mitra',
      account_id: bca.account.id,
      allow_overdraft: false,
      is_active: true,
      version: 3,
    });
  });

  it('menampilkan konflik versi sebagai pesan konflik', async () => {
    server.use(
      http.put('/api/v1/cash-accounts/{cashAccountId}', ({ response }) =>
        response(409).json({
          type: 'about:blank',
          title: 'Conflict',
          status: 409,
          code: 'VERSION_CONFLICT',
        }),
      ),
    );
    const { user } = await openCashAccountsAs();

    await user.click(within(row('KAS')).getByRole('button', { name: /^Ubah / }));
    const dialog = await screen.findByRole('dialog', { name: text.editTitle('KAS') });
    await user.click(within(dialog).getByRole('button', { name: text.submit }));

    // The list reloaded as it was: nothing newer to take into the dialog.
    expect(
      await within(dialog).findByText(`${text.conflict} ${messages.reopenForLatest}`),
    ).toBeInTheDocument();
  });

  it('menyebut batas kode dan nama di isiannya sebelum dikirim', async () => {
    const sent = serveCreate();
    const { user } = await openCashAccountsAs(admin, []);

    await user.click(screen.getByRole('button', { name: text.add }));
    const dialog = await screen.findByRole('dialog', { name: text.addTitle });
    await replaceText(user, dialog, text.codeLabel, 'k'.repeat(101));
    await replaceText(user, dialog, text.nameLabel, 'n'.repeat(101));
    await chooseAccount(user, dialog);
    await user.click(within(dialog).getByRole('button', { name: text.submit }));

    await waitFor(() => {
      expect(within(dialog).getByLabelText(text.codeLabel)).toHaveAccessibleDescription(
        'Paling banyak 100 karakter',
      );
    });
    expect(within(dialog).getByLabelText(text.nameLabel)).toHaveAccessibleDescription(
      'Paling banyak 100 karakter',
    );

    // The outer spaces are not counted.
    await replaceText(user, dialog, text.codeLabel, ` ${'k'.repeat(100)} `);
    await replaceText(user, dialog, text.nameLabel, ` ${'n'.repeat(100)} `);
    await user.click(within(dialog).getByRole('button', { name: text.submit }));

    expect(await screen.findByText(text.saved)).toBeInTheDocument();
    // Only the second save reached the server.
    expect(sent).toEqual([
      expect.objectContaining({ code: 'k'.repeat(100), name: 'n'.repeat(100) }),
    ]);
  });

  it('menyebut batas data bank di isiannya sebelum dikirim', async () => {
    const sent = serveCreate();
    const { user } = await openCashAccountsAs(admin, []);

    await user.click(screen.getByRole('button', { name: text.add }));
    const dialog = await screen.findByRole('dialog', { name: text.addTitle });
    await replaceText(user, dialog, text.codeLabel, 'BMRI');
    await replaceText(user, dialog, text.nameLabel, 'Bank Mandiri Gaji');
    await chooseKind(user, dialog, 'BANK');
    await within(dialog).findByLabelText(text.bankNameLabel);
    await replaceText(user, dialog, text.bankNameLabel, 'b'.repeat(101));
    await replaceText(user, dialog, text.accountNumberLabel, '9'.repeat(31));
    await replaceText(user, dialog, text.accountHolderLabel, 'a'.repeat(101));
    await chooseAccount(user, dialog);
    await user.click(within(dialog).getByRole('button', { name: text.submit }));

    await waitFor(() => {
      expect(within(dialog).getByLabelText(text.bankNameLabel)).toHaveAccessibleDescription(
        'Paling banyak 100 karakter',
      );
    });
    expect(within(dialog).getByLabelText(text.accountNumberLabel)).toHaveAccessibleDescription(
      'Paling banyak 30 karakter',
    );
    expect(within(dialog).getByLabelText(text.accountHolderLabel)).toHaveAccessibleDescription(
      'Paling banyak 100 karakter',
    );

    await replaceText(user, dialog, text.bankNameLabel, 'b'.repeat(100));
    await replaceText(user, dialog, text.accountNumberLabel, ` ${'9'.repeat(30)} `);
    await replaceText(user, dialog, text.accountHolderLabel, 'a'.repeat(100));
    await user.click(within(dialog).getByRole('button', { name: text.submit }));

    expect(await screen.findByText(text.saved)).toBeInTheDocument();
    // Only the second save reached the server.
    expect(sent).toEqual([
      expect.objectContaining({
        bank_name: 'b'.repeat(100),
        account_number: '9'.repeat(30),
        account_holder: 'a'.repeat(100),
      }),
    ]);
  });

  it('tidak menahan penyimpanan karena data bank yang tersembunyi sesudah jenisnya Kas', async () => {
    const sent = serveCreate();
    const { user } = await openCashAccountsAs(admin, []);

    await user.click(screen.getByRole('button', { name: text.add }));
    const dialog = await screen.findByRole('dialog', { name: text.addTitle });
    await replaceText(user, dialog, text.codeLabel, 'KAS2');
    await replaceText(user, dialog, text.nameLabel, 'Kas Kedua');
    await chooseKind(user, dialog, 'BANK');
    await within(dialog).findByLabelText(text.bankNameLabel);
    await replaceText(user, dialog, text.bankNameLabel, 'b'.repeat(101));
    await replaceText(user, dialog, text.accountNumberLabel, '9'.repeat(31));
    await replaceText(user, dialog, text.accountHolderLabel, 'a'.repeat(101));
    await chooseKind(user, dialog, 'CASH');
    await chooseAccount(user, dialog);
    await user.click(within(dialog).getByRole('button', { name: text.submit }));

    expect(await screen.findByText(text.saved)).toBeInTheDocument();
    expect(sent).toEqual([
      { code: 'KAS2', name: 'Kas Kedua', kind: 'CASH', account_id: freeAccounts[0]?.id },
    ]);
  });
});

describe('Rekening Kas/Bank saat pilihan Akun gagal dimuat', () => {
  const failingOptions = () =>
    http.get('/api/v1/cash-accounts/form-options', ({ response }) =>
      response.untyped(new Response(null, { status: 500 })),
    );

  async function openEditDialog(code: string) {
    const page = await openCashAccountsAs();
    server.use(failingOptions());
    await page.user.click(within(row(code)).getByRole('button', { name: /^Ubah / }));
    const dialog = await screen.findByRole('dialog', { name: text.editTitle(code) });
    await within(dialog).findByText(text.optionsFailed);
    return { ...page, dialog };
  }

  it('menampilkan penolakan server atas Akun di isiannya dan memfokuskannya', async () => {
    server.use(
      http.put('/api/v1/cash-accounts/{cashAccountId}', ({ response }) =>
        response(422).json({
          type: 'about:blank',
          title: 'Unprocessable Entity',
          status: 422,
          code: 'VALIDATION_FAILED',
          errors: [{ field: 'account_id', message: 'sudah dipetakan di Pemetaan Akun' }],
        }),
      ),
    );
    const { user, dialog } = await openEditDialog('BCA');

    await user.click(within(dialog).getByRole('button', { name: text.submit }));

    const account = within(dialog).getByRole('combobox', { name: text.accountLabel });
    await waitFor(() => {
      expect(account).toHaveAccessibleDescription(
        '1102 — Bank BCA Sudah dipetakan di Pemetaan Akun',
      );
    });
    expect(account).toHaveFocus();
  });

  it('tetap menampilkan Akun yang dipegang dan mengirimnya tanpa perubahan', async () => {
    let sent: unknown;
    server.use(
      http.put('/api/v1/cash-accounts/{cashAccountId}', async ({ request, response }) => {
        sent = await request.json();
        return response(200).json({ ...bca, version: 4 });
      }),
    );
    const { user, dialog } = await openEditDialog('BCA');

    expect(within(dialog).getByTitle('1102 — Bank BCA')).toBeInTheDocument();
    await user.type(within(dialog).getByLabelText(text.nameLabel), ' Utama');
    await user.click(within(dialog).getByRole('button', { name: text.submit }));

    expect(await screen.findByText(text.saved)).toBeInTheDocument();
    expect(sent).toMatchObject({
      name: 'Bank BCA Operasional Utama',
      account_id: bca.account.id,
    });
  });

  it('memuat pilihannya lagi di dialog yang sama tanpa membuang isian', async () => {
    const { user, dialog } = await openEditDialog('BCA');
    await user.type(within(dialog).getByLabelText(text.nameLabel), ' Utama');
    server.use(
      http.get('/api/v1/cash-accounts/form-options', ({ response }) =>
        response(200).json({ accounts: freeAccounts }),
      ),
    );

    await user.click(retryButton());

    await waitFor(() => {
      expect(within(dialog).queryByText(text.optionsFailed)).not.toBeInTheDocument();
    });
    expect(within(dialog).getByRole('combobox', { name: text.accountLabel })).toHaveFocus();
    expect(within(dialog).getByLabelText(text.nameLabel)).toHaveValue('Bank BCA Operasional Utama');
    await chooseAccount(user, dialog);
    expect(within(dialog).getByTitle('1103 — Bank Mandiri')).toBeInTheDocument();
  });

  it('meminta Akun pada dialog tambah dan memfokuskannya, tanpa mengirim request', async () => {
    let requests = 0;
    server.use(
      http.post('/api/v1/cash-accounts', ({ response }) => {
        requests += 1;
        return response(201).json(kasKecil);
      }),
    );
    const { user } = await openCashAccountsAs(admin, []);
    server.use(failingOptions());

    await user.click(screen.getByRole('button', { name: text.add }));
    const dialog = await screen.findByRole('dialog', { name: text.addTitle });
    await within(dialog).findByText(text.optionsFailed);
    await user.type(within(dialog).getByLabelText(text.codeLabel), 'KAS2');
    await user.type(within(dialog).getByLabelText(text.nameLabel), 'Kas Kedua');
    await user.click(within(dialog).getByRole('button', { name: text.submit }));

    const account = within(dialog).getByRole('combobox', { name: text.accountLabel });
    await waitFor(() => {
      expect(account).toHaveAccessibleDescription(
        `${text.accountPlaceholder} ${text.accountRequired}`,
      );
    });
    expect(account).toHaveFocus();
    expect(requests).toBe(0);
  });
});
