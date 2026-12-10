import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';

import type { Account, AccountTreeNode } from '../lib/api/client';
import { messages } from '../lib/messages';
import { accountReader, admin, signedInAs, warehouseStaff } from '../test/auth';
import { renderApp } from '../test/renderApp';
import { http, server } from '../test/server';

const text = messages.accounts;

function account(fields: Partial<Account> & Pick<Account, 'id' | 'code' | 'name'>): Account {
  return {
    account_type: 'ASSET',
    is_postable: true,
    is_active: true,
    is_cost_center_required: false,
    is_project_required: false,
    version: 1,
    updated_at: '2026-12-01T03:00:00Z',
    updated_by: { id: admin.id, email: admin.email },
    ...fields,
  };
}

const assets = account({
  id: '0190f1d2-0000-7000-8000-000000001000',
  code: '1000',
  name: 'Aset',
  is_postable: false,
});
const cash = account({
  id: '0190f1d2-0000-7000-8000-000000001101',
  code: '1101',
  name: 'Kas',
  parent_id: assets.id,
});
const expenses = account({
  id: '0190f1d2-0000-7000-8000-000000006000',
  code: '6000',
  name: 'Beban Usaha',
  account_type: 'EXPENSE',
  is_postable: false,
});

function node(a: Account, children: AccountTreeNode[] = []): AccountTreeNode {
  return { account: a, children };
}

const chart: AccountTreeNode[] = [node(assets, [node(cash)]), node(expenses)];

function serveChart(items: AccountTreeNode[]) {
  return http.get('/api/v1/accounts', ({ response }) => response(200).json({ items }));
}

async function openChartAs(me = admin, items = chart) {
  server.use(signedInAs(me), serveChart(items));
  const user = userEvent.setup();
  renderApp('/finance/accounts');
  await screen.findByRole('heading', { name: text.title });
  return { user };
}

// Found by its code text: the tree's expand button sits in the same cell as the code.
function row(code: string): HTMLElement {
  const tr = screen.getByText(code, { selector: 'td, td *' }).closest('tr');
  if (tr === null) {
    throw new Error(`no row for ${code}`);
  }
  return tr;
}

describe('Bagan Akun', () => {
  it('menampilkan seluruh Bagan Akun sebagai pohon di menu Keuangan', async () => {
    await openChartAs();

    expect(screen.getByRole('link', { name: messages.nav.chartOfAccounts })).toBeInTheDocument();
    // 1000 is named Aset and has the type Aset.
    expect(within(row('1000')).getAllByText(text.type.ASSET)).toHaveLength(2);
    expect(within(row('1000')).getByText(text.kind.header)).toBeInTheDocument();
    // Children are shown without the User having to expand their header first.
    expect(within(row('1101')).getByText('Kas')).toBeInTheDocument();
    expect(within(row('1101')).getByText(text.kind.detail)).toBeInTheDocument();
    expect(within(row('6000')).getByText(text.type.EXPENSE)).toBeInTheDocument();
  });

  it('menyembunyikan dan menampilkan lagi anak Akun Header yang dilipat', async () => {
    const { user } = await openChartAs();

    await user.click(within(row('1000')).getByRole('button', { expanded: true }));
    expect(screen.queryByText('1101', { selector: 'td, td *' })).not.toBeInTheDocument();

    await user.click(within(row('1000')).getByRole('button', { expanded: false }));
    expect(within(row('1101')).getByText('Kas')).toBeInTheDocument();
  });

  it('tidak tampil bagi User tanpa account.read, dan rutenya menampilkan 403', async () => {
    server.use(signedInAs(warehouseStaff));
    renderApp('/finance/accounts');

    expect(await screen.findByText(messages.forbidden.description)).toBeInTheDocument();
    expect(
      screen.queryByRole('link', { name: messages.nav.chartOfAccounts }),
    ).not.toBeInTheDocument();
  });

  it('hanya menampilkan tombol tambah dan ubah kepada pemegang Permission-nya', async () => {
    await openChartAs(accountReader);

    expect(within(row('1101')).getByText('Kas')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: text.add })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: text.edit })).not.toBeInTheDocument();
  });

  it('menambah Akun Detail di bawah Akun Header lalu menampilkannya di pohon', async () => {
    let sent: unknown;
    const bank = account({
      id: '0190f1d2-0000-7000-8000-000000001102',
      code: '1102',
      name: 'Bank',
      parent_id: assets.id,
    });
    server.use(
      http.post('/api/v1/accounts', async ({ request, response }) => {
        sent = await request.json();
        server.use(serveChart([node(assets, [node(cash), node(bank)]), node(expenses)]));
        return response(201).json(bank);
      }),
    );
    const { user } = await openChartAs();

    await user.click(screen.getByRole('button', { name: text.add }));
    const dialog = await screen.findByRole('dialog', { name: text.addTitle });
    await user.type(within(dialog).getByLabelText(text.codeLabel), '1102');
    await user.type(within(dialog).getByLabelText(text.nameLabel), 'Bank');
    await user.click(within(dialog).getByRole('radio', { name: text.type.ASSET }));
    await user.click(within(dialog).getByRole('radio', { name: text.kind.detail }));
    await user.click(within(dialog).getByRole('combobox', { name: text.parentLabel }));
    await user.click(await screen.findByTitle('1000 · Aset'));
    await user.click(within(dialog).getByRole('checkbox', { name: text.costCenterRequiredLabel }));
    await user.click(within(dialog).getByRole('button', { name: text.submit }));

    expect(await screen.findByText(text.saved)).toBeInTheDocument();
    expect(sent).toEqual({
      code: '1102',
      name: 'Bank',
      account_type: 'ASSET',
      is_postable: true,
      parent_id: assets.id,
      is_cost_center_required: true,
      is_project_required: false,
    });
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: text.addTitle })).not.toBeInTheDocument();
    });
    expect(within(row('1102')).getByText('Bank')).toBeInTheDocument();
  });

  it('menampilkan anak pertama dari Akun Header yang baru dibuat tanpa perlu dibuka', async () => {
    const salaries = account({
      id: '0190f1d2-0000-7000-8000-000000006101',
      code: '6101',
      name: 'Beban Gaji',
      account_type: 'EXPENSE',
      parent_id: expenses.id,
    });
    // Each save answers with the next state of a chart that starts empty.
    const saves = [
      { saved: expenses, chart: [node(expenses)] },
      { saved: salaries, chart: [node(expenses, [node(salaries)])] },
    ];
    server.use(
      http.post('/api/v1/accounts', ({ response }) => {
        const next = saves.shift();
        if (next === undefined) {
          throw new Error('unexpected save');
        }
        server.use(serveChart(next.chart));
        return response(201).json(next.saved);
      }),
    );
    const { user } = await openChartAs(admin, []);

    await user.click(screen.getByRole('button', { name: text.add }));
    let dialog = await screen.findByRole('dialog', { name: text.addTitle });
    await user.type(within(dialog).getByLabelText(text.codeLabel), '6000');
    await user.type(within(dialog).getByLabelText(text.nameLabel), 'Beban Usaha');
    await user.click(within(dialog).getByRole('radio', { name: text.type.EXPENSE }));
    await user.click(within(dialog).getByRole('radio', { name: text.kind.header }));
    await user.click(within(dialog).getByRole('button', { name: text.submit }));
    await screen.findByText('6000', { selector: 'td, td *' });

    await user.click(screen.getByRole('button', { name: text.add }));
    dialog = await screen.findByRole('dialog', { name: text.addTitle });
    await user.type(within(dialog).getByLabelText(text.codeLabel), '6101');
    await user.type(within(dialog).getByLabelText(text.nameLabel), 'Beban Gaji');
    await user.click(within(dialog).getByRole('radio', { name: text.type.EXPENSE }));
    await user.click(within(dialog).getByRole('combobox', { name: text.parentLabel }));
    await user.click(await screen.findByTitle('6000 · Beban Usaha'));
    await user.click(within(dialog).getByRole('button', { name: text.submit }));

    expect(await screen.findByText('6101', { selector: 'td, td *' })).toBeVisible();
  });

  it('menahan Akun tanpa kode dan nama tanpa mengirim request', async () => {
    let requests = 0;
    server.use(
      http.post('/api/v1/accounts', ({ response }) => {
        requests += 1;
        return response(201).json(cash);
      }),
    );
    const { user } = await openChartAs();

    await user.click(screen.getByRole('button', { name: text.add }));
    const dialog = await screen.findByRole('dialog', { name: text.addTitle });
    await user.click(within(dialog).getByRole('button', { name: text.submit }));

    await waitFor(() => {
      expect(within(dialog).getByLabelText(text.codeLabel)).toHaveAccessibleDescription(
        text.codeRequired,
      );
    });
    expect(within(dialog).getByLabelText(text.nameLabel)).toHaveAccessibleDescription(
      text.nameRequired,
    );
    expect(requests).toBe(0);
  });

  it('menampilkan penolakan server di field yang bersangkutan', async () => {
    server.use(
      http.post('/api/v1/accounts', ({ response }) =>
        response(422).json({
          type: 'about:blank',
          title: 'Unprocessable Entity',
          status: 422,
          code: 'VALIDATION_FAILED',
          errors: [{ field: 'code', message: 'sudah dipakai Akun lain' }],
        }),
      ),
    );
    const { user } = await openChartAs();

    await user.click(screen.getByRole('button', { name: text.add }));
    const dialog = await screen.findByRole('dialog', { name: text.addTitle });
    await user.type(within(dialog).getByLabelText(text.codeLabel), '1000');
    await user.type(within(dialog).getByLabelText(text.nameLabel), 'Aset Lain');
    await user.click(within(dialog).getByRole('radio', { name: text.type.ASSET }));
    await user.click(within(dialog).getByRole('button', { name: text.submit }));

    await waitFor(() => {
      expect(within(dialog).getByLabelText(text.codeLabel)).toHaveAccessibleDescription(
        'sudah dipakai Akun lain',
      );
    });
  });

  it('mengubah Akun dengan version-nya dan memberi tahu bila sudah diubah orang lain', async () => {
    let sent: unknown;
    server.use(
      http.put('/api/v1/accounts/{accountId}', async ({ request, response }) => {
        sent = await request.json();
        return response(409).json({
          type: 'about:blank',
          title: 'Conflict',
          status: 409,
          code: 'VERSION_CONFLICT',
        });
      }),
    );
    const { user } = await openChartAs();

    await user.click(within(row('1101')).getByRole('button', { name: text.edit }));
    const dialog = await screen.findByRole('dialog', { name: text.editTitle('1101') });
    const name = within(dialog).getByLabelText(text.nameLabel);
    await user.clear(name);
    await user.type(name, 'Kas Besar');
    await user.click(within(dialog).getByRole('checkbox', { name: text.activeLabel }));
    await user.click(within(dialog).getByRole('button', { name: text.submit }));

    expect(await within(dialog).findByText(text.conflict)).toBeInTheDocument();
    expect(sent).toEqual({
      code: '1101',
      name: 'Kas Besar',
      account_type: 'ASSET',
      is_postable: true,
      parent_id: assets.id,
      is_active: false,
      is_cost_center_required: false,
      is_project_required: false,
      version: 1,
    });
  });

  it('setelah konflik, membuka ulang dialog memakai data dan version terbaru', async () => {
    const sent: unknown[] = [];
    const changedElsewhere = { ...cash, name: 'Kas Kecil', version: 2 };
    server.use(
      http.put('/api/v1/accounts/{accountId}', async ({ request, response }) => {
        sent.push(await request.json());
        if (sent.length === 1) {
          server.use(serveChart([node(assets, [node(changedElsewhere)]), node(expenses)]));
          return response(409).json({
            type: 'about:blank',
            title: 'Conflict',
            status: 409,
            code: 'VERSION_CONFLICT',
          });
        }
        return response(200).json({ ...changedElsewhere, version: 3 });
      }),
    );
    const { user } = await openChartAs();

    await user.click(within(row('1101')).getByRole('button', { name: text.edit }));
    let dialog = await screen.findByRole('dialog', { name: text.editTitle('1101') });
    await user.click(within(dialog).getByRole('button', { name: text.submit }));
    expect(await within(dialog).findByText(text.conflict)).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: text.cancel }));

    await waitFor(() => {
      expect(within(row('1101')).getByText('Kas Kecil')).toBeInTheDocument();
    });
    await user.click(within(row('1101')).getByRole('button', { name: text.edit }));
    dialog = await screen.findByRole('dialog', { name: text.editTitle('1101') });
    await user.click(within(dialog).getByRole('button', { name: text.submit }));

    expect(await screen.findByText(text.saved)).toBeInTheDocument();
    expect(sent[1]).toMatchObject({ name: 'Kas Kecil', version: 2 });
  });
});
