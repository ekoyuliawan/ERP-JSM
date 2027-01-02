import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';

import type { Account, AccountTreeNode, ReportLine } from '../lib/api/client';
import { messages } from '../lib/messages';
import { accountReader, admin, signedInAs, warehouseStaff } from '../test/auth';
import { deferred } from '../test/deferred';
import { expectFocusedMessage } from '../test/focus';
import { menuEntry } from '../test/menu';
import { renderApp } from '../test/renderApp';
import { resultAnnouncement } from '../test/resultCount';
import { expectRequired } from '../test/required';
import { http, server } from '../test/server';
import { expectNoQuestion, unloadPrevented } from '../test/unsavedChanges';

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
    updated_by: { id: admin.id, email: admin.email, name: admin.name },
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
  report_line: 'CASH_AND_CASH_EQUIVALENTS',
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

// Part of the catalog, enough for every type the tests pick.
const reportLines: ReportLine[] = [
  {
    code: 'CASH_AND_CASH_EQUIVALENTS',
    label: 'Kas dan setara kas',
    group: 'CURRENT_ASSET',
    account_type: 'ASSET',
  },
  {
    code: 'TRADE_RECEIVABLES',
    label: 'Piutang usaha',
    group: 'CURRENT_ASSET',
    account_type: 'ASSET',
  },
  {
    code: 'TRADE_PAYABLES',
    label: 'Utang usaha',
    group: 'CURRENT_LIABILITY',
    account_type: 'LIABILITY',
  },
  {
    code: 'COST_OF_REVENUE',
    label: 'Beban pokok pendapatan',
    group: 'PROFIT_AND_LOSS',
    account_type: 'EXPENSE',
  },
  {
    code: 'GENERAL_AND_ADMINISTRATIVE_EXPENSES',
    label: 'Beban umum dan administrasi',
    group: 'PROFIT_AND_LOSS',
    account_type: 'EXPENSE',
  },
];

function serveChart(items: AccountTreeNode[]) {
  return http.get('/api/v1/accounts', ({ response }) => response(200).json({ items }));
}

const serveReportLines = http.get('/api/v1/report-lines', ({ response }) =>
  response(200).json({ items: reportLines }),
);

async function openChartAs(me = admin, items = chart) {
  server.use(signedInAs(me), serveReportLines, serveChart(items));
  const user = userEvent.setup();
  renderApp('/finance/accounts');
  // The title shows at once; the tree once it has loaded.
  const [first] = items;
  await (first === undefined
    ? screen.findByText(text.empty)
    : screen.findByText(first.account.code, { selector: 'td, td *' }));
  return { user };
}

/** The Ubah of any row, whose name goes on to say which Akun it changes. */
const editButtons = /^Ubah /;

function editButton(code: string): HTMLElement {
  return within(row(code)).getByRole('button', { name: editButtons });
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
  it('menandai isian wajib di dialog Tambah', async () => {
    const { user } = await openChartAs();

    await user.click(screen.getByRole('button', { name: text.add }));
    const dialog = await screen.findByRole('dialog', { name: text.addTitle });

    expectRequired(dialog, [text.codeLabel, text.nameLabel]);
    expect(within(dialog).getByRole('radiogroup', { name: text.typeLabel })).toBeRequired();
    const typeLabel = within(dialog).getByText(text.typeLabel, { selector: 'label' });
    expect(typeLabel.querySelector('[data-required-mark]')).not.toBeNull();
    await user.click(within(dialog).getByRole('radio', { name: text.kind.detail }));
    expectRequired(dialog, [text.reportLineLabel]);
  });

  it('menampilkan seluruh Bagan Akun sebagai pohon di menu Keuangan', async () => {
    await openChartAs();

    expect(await menuEntry(messages.nav.finance, messages.nav.chartOfAccounts)).toBeInTheDocument();
    // 1000 is named Aset and has the type Aset.
    expect(within(row('1000')).getAllByText(text.type.ASSET)).toHaveLength(2);
    expect(within(row('1000')).getByText(text.kind.header)).toBeInTheDocument();
    // Children are shown without the User having to expand their header first.
    expect(within(row('1101')).getByText('Kas')).toBeInTheDocument();
    expect(within(row('1101')).getByText(text.kind.detail)).toBeInTheDocument();
    expect(within(row('6000')).getByText(text.type.EXPENSE)).toBeInTheDocument();
  });

  it('menyebut Akunnya pada tiap tombol Ubah', async () => {
    await openChartAs();

    expect(within(row('1101')).getByRole('button', { name: 'Ubah 1101 — Kas' })).toHaveTextContent(
      text.edit,
    );
    expect(screen.getByRole('button', { name: 'Ubah 6000 — Beban Usaha' })).toBeInTheDocument();
  });

  it('menyebut Akunnya pada tiap tombol buka-tutup pohon', async () => {
    const salaries = account({
      id: '0190f1d2-0000-7000-8000-000000006101',
      code: '6101',
      name: 'Beban Gaji',
      account_type: 'EXPENSE',
      parent_id: expenses.id,
      report_line: 'GENERAL_AND_ADMINISTRATIVE_EXPENSES',
    });
    const { user } = await openChartAs(admin, [
      node(assets, [node(cash)]),
      node(expenses, [node(salaries)]),
    ]);
    const other = screen.getByRole('button', { name: 'Perkecil 6000 — Beban Usaha' });
    const toggle = screen.getByRole('button', { name: 'Perkecil 1000 — Aset' });
    expect(toggle).toHaveAttribute('aria-expanded', 'true');

    await user.click(toggle);
    expect(screen.getByRole('button', { name: 'Perluas 1000 — Aset' })).toHaveAttribute(
      'aria-expanded',
      'false',
    );
    expect(other).toHaveAttribute('aria-expanded', 'true');

    await user.click(toggle);
    expect(screen.getByRole('button', { name: 'Perkecil 1000 — Aset' })).toHaveAttribute(
      'aria-expanded',
      'true',
    );
  });

  it('membuka dan menutup cabang dengan Enter dan Spasi, fokus tetap di tombolnya', async () => {
    const { user } = await openChartAs();
    screen.getByRole('button', { name: 'Perkecil 1000 — Aset' }).focus();

    await user.keyboard('{Enter}');
    expect(screen.getByRole('button', { name: 'Perluas 1000 — Aset' })).toHaveFocus();

    await user.keyboard(' ');
    expect(screen.getByRole('button', { name: 'Perkecil 1000 — Aset' })).toHaveFocus();
  });

  it('tidak memberi tombol buka-tutup pada Akun tanpa anak', async () => {
    await openChartAs();

    // A detail Account and a header without children: the only button is Ubah.
    for (const code of ['1101', '6000']) {
      expect(within(row(code)).getAllByRole('button')).toEqual([editButton(code)]);
    }
  });

  it('menyembunyikan dan menampilkan lagi anak Akun Header yang dilipat', async () => {
    const { user } = await openChartAs();

    await user.click(within(row('1000')).getByRole('button', { expanded: true }));
    expect(screen.queryByText('1101', { selector: 'td, td *' })).not.toBeInTheDocument();

    await user.click(within(row('1000')).getByRole('button', { expanded: false }));
    expect(within(row('1101')).getByText('Kas')).toBeInTheDocument();
  });

  it('tetap berjudul saat gagal dimuat, dan Coba lagi memuat pohonnya', async () => {
    let requests = 0;
    server.use(
      signedInAs(admin),
      serveReportLines,
      http.get('/api/v1/accounts', ({ response }) => {
        requests += 1;
        // The page asks for the chart once: the filtered list and the whole one share a key.
        return requests === 1
          ? response.untyped(new Response(null, { status: 500 }))
          : response(200).json({ items: chart });
      }),
    );
    renderApp('/finance/accounts');
    const user = userEvent.setup();

    expect(await screen.findByText(text.loadFailed)).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: text.title })).toBeInTheDocument();
    expect(screen.queryByText(text.empty)).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: messages.retry }));
    expect(await screen.findByText('1101', { selector: 'td, td *' })).toBeInTheDocument();
    expect(screen.queryByText(text.loadFailed)).not.toBeInTheDocument();
  });

  it('mengumumkan lagi kegagalan dua muatan hanya sesudah Coba lagi selesai', async () => {
    const held = deferred();
    let accounts = 0;
    let reportLines = 0;
    server.use(
      signedInAs(admin),
      http.get('/api/v1/accounts', ({ response }) => {
        accounts += 1;
        return accounts === 1
          ? response.untyped(new Response(null, { status: 500 }))
          : response(200).json({ items: chart });
      }),
      http.get('/api/v1/report-lines', async ({ response }) => {
        reportLines += 1;
        if (reportLines > 1) {
          await held.promise;
        }
        return response.untyped(new Response(null, { status: 500 }));
      }),
    );
    const { queryClient } = renderApp('/finance/accounts');
    const user = userEvent.setup();
    const retry = await screen.findByRole('button', { name: messages.retry });
    await waitFor(() => {
      expect(queryClient.isFetching()).toBe(0);
    });
    const said = screen.getByRole('alert');

    await user.click(retry);

    // One of the two has loaded and left the failure; nothing has failed anew.
    await waitFor(() => {
      expect(queryClient.isFetching()).toBe(1);
    });
    expect(screen.getByRole('alert')).toBe(said);

    held.resolve();
    await waitFor(() => {
      expect(said).not.toBeInTheDocument();
    });
    expect(screen.getByRole('alert')).toHaveTextContent(text.loadFailed);
  });

  it('memuat ulang lewat Coba lagi hanya yang tidak ditolak', async () => {
    let accounts = 0;
    let reportLines = 0;
    server.use(
      signedInAs(admin),
      http.get('/api/v1/report-lines', ({ response }) => {
        reportLines += 1;
        return response.untyped(new Response(null, { status: 403 }));
      }),
      http.get('/api/v1/accounts', ({ response }) => {
        accounts += 1;
        return accounts === 1
          ? response.untyped(new Response(null, { status: 500 }))
          : response(200).json({ items: chart });
      }),
    );
    renderApp('/finance/accounts');
    const user = userEvent.setup();

    // The two fail apart: the button is there while any of them can still be asked again.
    expect(await screen.findByText(text.loadFailed)).toBeInTheDocument();
    await user.click(await screen.findByRole('button', { name: messages.retry }));

    expect(await screen.findByText(messages.noPermission)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: messages.retry })).not.toBeInTheDocument();
    expect(reportLines).toBe(1);
  });

  it('tidak tampil bagi User tanpa account.read, dan rutenya menampilkan 403', async () => {
    server.use(signedInAs(warehouseStaff));
    renderApp('/finance/accounts');

    expect(await screen.findByText(messages.forbidden.description)).toBeInTheDocument();
    expect(
      await menuEntry(messages.nav.finance, messages.nav.chartOfAccounts),
    ).not.toBeInTheDocument();
  });

  it('hanya menampilkan tombol tambah dan ubah kepada pemegang Permission-nya', async () => {
    await openChartAs(accountReader);

    expect(within(row('1101')).getByText('Kas')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: text.add })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: editButtons })).not.toBeInTheDocument();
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
    // The other status region says how many Akun there are.
    const announcement = screen
      .getAllByRole('status')
      .find((region) => region !== resultAnnouncement());
    expect(announcement).toBeEmptyDOMElement();

    await user.click(screen.getByRole('button', { name: text.add }));
    const dialog = await screen.findByRole('dialog', { name: text.addTitle });
    await user.type(within(dialog).getByLabelText(text.codeLabel), '1102');
    await user.type(within(dialog).getByLabelText(text.nameLabel), 'Bank');
    await user.click(within(dialog).getByRole('radio', { name: text.type.ASSET }));
    await user.click(within(dialog).getByRole('radio', { name: text.kind.detail }));
    await user.click(within(dialog).getByRole('combobox', { name: text.parentLabel }));
    await user.click(await screen.findByTitle('1000 — Aset'));
    await user.click(within(dialog).getByRole('combobox', { name: text.reportLineLabel }));
    await user.click(await screen.findByTitle('Kas dan setara kas'));
    await user.click(within(dialog).getByRole('checkbox', { name: text.costCenterRequiredLabel }));
    await user.click(within(dialog).getByRole('button', { name: text.submit }));

    await waitFor(() => {
      expect(announcement).toHaveTextContent(text.saved);
    });
    await waitFor(() => {
      expect(screen.getByRole('button', { name: text.add })).toHaveFocus();
    });
    expect(sent).toEqual({
      code: '1102',
      name: 'Bank',
      account_type: 'ASSET',
      is_postable: true,
      parent_id: assets.id,
      is_cost_center_required: true,
      is_project_required: false,
      report_line: 'CASH_AND_CASH_EQUIVALENTS',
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
    await user.click(await screen.findByTitle('6000 — Beban Usaha'));
    await user.click(within(dialog).getByRole('combobox', { name: text.reportLineLabel }));
    await user.click(await screen.findByTitle('Beban umum dan administrasi'));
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
    await user.click(within(dialog).getByRole('combobox', { name: text.reportLineLabel }));
    await user.click(await screen.findByTitle('Piutang usaha'));
    await user.click(within(dialog).getByRole('button', { name: text.submit }));

    await waitFor(() => {
      expect(within(dialog).getByLabelText(text.codeLabel)).toHaveAccessibleDescription(
        'Sudah dipakai Akun lain',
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

    await user.click(editButton('1101'));
    const dialog = await screen.findByRole('dialog', { name: text.editTitle('1101') });
    const name = within(dialog).getByLabelText(text.nameLabel);
    await user.clear(name);
    await user.type(name, 'Kas Besar');
    await user.click(within(dialog).getByRole('checkbox', { name: text.activeLabel }));
    await user.click(within(dialog).getByRole('button', { name: text.submit }));

    // The list reloaded as it was: nothing newer to take into the dialog.
    expect(
      await within(dialog).findByText(`${text.conflict} ${messages.reopenForLatest}`),
    ).toBeInTheDocument();
    expect(sent).toEqual({
      code: '1101',
      name: 'Kas Besar',
      account_type: 'ASSET',
      is_postable: true,
      parent_id: assets.id,
      is_active: false,
      is_cost_center_required: false,
      is_project_required: false,
      report_line: 'CASH_AND_CASH_EQUIVALENTS',
      version: 1,
    });
  });

  it('menjelaskan bila Akun yang sedang dipetakan tidak boleh dinonaktifkan', async () => {
    server.use(
      http.put('/api/v1/accounts/{accountId}', ({ response }) =>
        response(409).json({
          type: 'about:blank',
          title: 'Conflict',
          status: 409,
          code: 'ACCOUNT_MAPPED',
        }),
      ),
    );
    const { user } = await openChartAs();

    await user.click(editButton('1101'));
    const dialog = await screen.findByRole('dialog', { name: text.editTitle('1101') });
    await user.click(within(dialog).getByRole('checkbox', { name: text.activeLabel }));
    await user.click(within(dialog).getByRole('button', { name: text.submit }));

    await expectFocusedMessage(text.mapped);
  });

  it('menampilkan dan memfokuskan penolakan server atas status aktif', async () => {
    server.use(
      http.put('/api/v1/accounts/{accountId}', ({ response }) =>
        response(422).json({
          type: 'about:blank',
          title: 'Unprocessable Entity',
          status: 422,
          code: 'VALIDATION_FAILED',
          errors: [{ field: 'is_active', message: 'nonaktifkan dulu Akun anak' }],
        }),
      ),
    );
    const { user } = await openChartAs();

    await user.click(editButton('1000'));
    const dialog = await screen.findByRole('dialog', { name: text.editTitle('1000') });
    const active = within(dialog).getByRole('checkbox', { name: text.activeLabel });
    await user.click(active);
    await user.click(within(dialog).getByRole('button', { name: text.submit }));

    await waitFor(() => {
      expect(active).toHaveFocus();
    });
    expect(active).toHaveAccessibleDescription('Nonaktifkan dulu Akun anak');
  });

  it('memfokuskan pilihan yang belum dipilih saat disimpan', async () => {
    const { user } = await openChartAs();

    await user.click(screen.getByRole('button', { name: text.add }));
    const dialog = await screen.findByRole('dialog', { name: text.addTitle });
    await user.type(within(dialog).getByLabelText(text.codeLabel), '1103');
    await user.type(within(dialog).getByLabelText(text.nameLabel), 'Kas Kecil');
    await user.click(within(dialog).getByRole('button', { name: text.submit }));

    await waitFor(() => {
      expect(within(dialog).getByRole('radio', { name: text.type.ASSET })).toHaveFocus();
    });
    expect(within(dialog).getByRole('radiogroup', { name: text.typeLabel })).toHaveAttribute(
      'aria-invalid',
      'true',
    );
  });

  it('memfokuskan isian yang paling atas di layar dari dua yang ditolak server', async () => {
    server.use(
      http.put('/api/v1/accounts/{accountId}', ({ response }) =>
        response(422).json({
          type: 'about:blank',
          title: 'Unprocessable Entity',
          status: 422,
          code: 'VALIDATION_FAILED',
          errors: [
            { field: 'parent_id', message: 'Akun induk ditolak' },
            { field: 'report_line', message: 'Pos Laporan ditolak' },
          ],
        }),
      ),
    );
    const { user } = await openChartAs();

    await user.click(editButton('1101'));
    const dialog = await screen.findByRole('dialog', { name: text.editTitle('1101') });
    await user.click(within(dialog).getByRole('button', { name: text.submit }));

    await waitFor(() => {
      expect(within(dialog).getByRole('combobox', { name: text.reportLineLabel })).toHaveFocus();
    });
    for (const name of [text.parentLabel, text.reportLineLabel]) {
      expect(within(dialog).getByRole('combobox', { name })).toHaveAttribute(
        'aria-invalid',
        'true',
      );
    }
  });
});

describe('Pos Laporan di Bagan Akun', () => {
  // An Akun Detail from before Report Lines existed, never mapped.
  const legacyBank = account({
    id: '0190f1d2-0000-7000-8000-000000001102',
    code: '1102',
    name: 'Bank',
    parent_id: assets.id,
  });
  const withLegacy: AccountTreeNode[] = [
    node(assets, [node(cash), node(legacyBank)]),
    node(expenses),
  ];

  it('menampilkan Pos tiap Akun Detail dan menandai yang belum dipetakan', async () => {
    await openChartAs(admin, withLegacy);

    expect(within(row('1101')).getByText('Kas dan setara kas')).toBeInTheDocument();
    expect(within(row('1102')).getByText(text.unmapped)).toBeInTheDocument();
    expect(within(row('1000')).queryByText(text.unmapped)).not.toBeInTheDocument();
  });

  it('mewajibkan Pos untuk Akun Detail baru dan hanya menawarkan Pos sesuai tipenya', async () => {
    let sent: unknown;
    server.use(
      http.post('/api/v1/accounts', async ({ request, response }) => {
        sent = await request.json();
        return response(201).json(account({ id: legacyBank.id, code: '6101', name: 'Beban Gaji' }));
      }),
    );
    const { user } = await openChartAs();

    await user.click(screen.getByRole('button', { name: text.add }));
    const dialog = await screen.findByRole('dialog', { name: text.addTitle });
    await user.type(within(dialog).getByLabelText(text.codeLabel), '6101');
    await user.type(within(dialog).getByLabelText(text.nameLabel), 'Beban Gaji');
    await user.click(within(dialog).getByRole('radio', { name: text.type.EXPENSE }));
    await user.click(within(dialog).getByRole('button', { name: text.submit }));

    expect(await within(dialog).findByText(text.reportLineRequired)).toBeInTheDocument();
    const reportLine = within(dialog).getByRole('combobox', { name: text.reportLineLabel });
    expect(sent).toBeUndefined();

    await user.click(reportLine);
    expect(await screen.findByTitle('Beban pokok pendapatan')).toBeInTheDocument();
    expect(screen.queryByTitle('Utang usaha')).not.toBeInTheDocument();
    await user.click(screen.getByTitle('Beban umum dan administrasi'));
    await user.click(within(dialog).getByRole('button', { name: text.submit }));

    expect(await screen.findByText(text.saved)).toBeInTheDocument();
    expect(sent).toMatchObject({
      code: '6101',
      account_type: 'EXPENSE',
      is_postable: true,
      report_line: 'GENERAL_AND_ADMINISTRATIVE_EXPENSES',
    });
  });

  it('tidak meminta Pos untuk Akun Header', async () => {
    let sent: unknown;
    server.use(
      http.post('/api/v1/accounts', async ({ request, response }) => {
        sent = await request.json();
        return response(201).json(
          account({ id: legacyBank.id, code: '2000', name: 'Liabilitas', is_postable: false }),
        );
      }),
    );
    const { user } = await openChartAs();

    await user.click(screen.getByRole('button', { name: text.add }));
    const dialog = await screen.findByRole('dialog', { name: text.addTitle });
    await user.type(within(dialog).getByLabelText(text.codeLabel), '2000');
    await user.type(within(dialog).getByLabelText(text.nameLabel), 'Liabilitas');
    await user.click(within(dialog).getByRole('radio', { name: text.type.LIABILITY }));
    await user.click(within(dialog).getByRole('radio', { name: text.kind.header }));

    expect(
      within(dialog).queryByRole('combobox', { name: text.reportLineLabel }),
    ).not.toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: text.submit }));

    expect(await screen.findByText(text.saved)).toBeInTheDocument();
    expect(sent).not.toHaveProperty('report_line');
  });

  it('membiarkan Akun Detail lama tetap tanpa Pos saat diubah', async () => {
    let sent: unknown;
    server.use(
      http.put('/api/v1/accounts/{accountId}', async ({ request, response }) => {
        sent = await request.json();
        return response(200).json({ ...legacyBank, name: 'Bank BCA', version: 2 });
      }),
    );
    const { user } = await openChartAs(admin, withLegacy);

    await user.click(editButton('1102'));
    const dialog = await screen.findByRole('dialog', { name: text.editTitle('1102') });
    const name = within(dialog).getByLabelText(text.nameLabel);
    await user.clear(name);
    await user.type(name, 'Bank BCA');
    await user.click(within(dialog).getByRole('button', { name: text.submit }));

    expect(await screen.findByText(text.saved)).toBeInTheDocument();
    expect(sent).toMatchObject({ name: 'Bank BCA', version: 1 });
    expect(sent).not.toHaveProperty('report_line');
  });

  it('menyaring Bagan Akun ke Akun Detail yang belum dipetakan lewat URL', async () => {
    const asked: string[] = [];
    server.use(
      signedInAs(admin),
      serveReportLines,
      http.get('/api/v1/accounts', ({ query, response }) => {
        asked.push(query.get('unmapped') ?? 'false');
        const items =
          query.get('unmapped') === 'true' ? [node(assets, [node(legacyBank)])] : withLegacy;
        return response(200).json({ items });
      }),
    );
    const user = userEvent.setup();
    const { router } = renderApp('/finance/accounts');
    await screen.findByRole('heading', { name: text.title });

    await user.click(screen.getByRole('checkbox', { name: text.unmapped }));

    await waitFor(() => {
      expect(screen.queryByText('1101', { selector: 'td, td *' })).not.toBeInTheDocument();
    });
    expect(within(row('1102')).getByText(text.unmapped)).toBeInTheDocument();
    expect(router.state.location.search).toEqual({ unmapped: true });
    expect(asked).toEqual(['false', 'true']);
  });
});

describe('Dialog Tambah Akun yang belum diubah', () => {
  it('langsung menutup sesudah Nama diketik lalu dihapus', async () => {
    const { user } = await openChartAs();
    await user.click(screen.getByRole('button', { name: text.add }));
    await user.type(await screen.findByLabelText(text.nameLabel), 'x{Backspace}');
    expect(unloadPrevented()).toBe(false);

    await user.keyboard('{Escape}');

    await waitFor(() => {
      expect(screen.queryByLabelText(text.nameLabel)).not.toBeInTheDocument();
    });
    expectNoQuestion();
  });

  it('menyebut batas 100 karakter di isian nama sebelum dikirim', async () => {
    const sent: unknown[] = [];
    server.use(
      http.put('/api/v1/accounts/{accountId}', async ({ request, response }) => {
        sent.push(await request.json());
        return response(200).json(cash);
      }),
    );
    const { user } = await openChartAs();

    await user.click(editButton('1101'));
    const dialog = await screen.findByRole('dialog', { name: text.editTitle('1101') });
    const name = within(dialog).getByLabelText(text.nameLabel);
    await user.clear(name);
    await user.paste('n'.repeat(101));
    await user.tab();
    await waitFor(() => {
      expect(name).toHaveAccessibleDescription('Paling banyak 100 karakter');
    });
    await user.click(within(dialog).getByRole('button', { name: text.submit }));
    await user.clear(name);
    await user.paste('n'.repeat(100));
    await user.click(within(dialog).getByRole('button', { name: text.submit }));

    expect(await screen.findByText(text.saved)).toBeInTheDocument();
    // Only the second save reached the server.
    expect(sent).toEqual([expect.objectContaining({ name: 'n'.repeat(100) })]);
  });
});

describe('Cari dan cabang di Bagan Akun', () => {
  const salaries = account({
    id: '0190f1d2-0000-7000-8000-000000006101',
    code: '6101',
    name: 'Beban Gaji',
    account_type: 'EXPENSE',
    parent_id: expenses.id,
    report_line: 'GENERAL_AND_ADMINISTRATIVE_EXPENSES',
  });
  const tree = [node(assets, [node(cash)]), node(expenses, [node(salaries)])];
  const label = messages.documentList.searchLabel(text.title);

  const codes = () =>
    ['1000', '1101', '6000', '6101'].filter(
      (code) => screen.queryByText(code, { selector: 'td, td *' }) !== null,
    );
  const searchBox = () => screen.getByRole('searchbox', { name: label });
  const button = (name: string) => screen.getByRole('button', { name });

  async function searchFor(user: ReturnType<typeof userEvent.setup>, word: string) {
    await user.clear(searchBox());
    await user.type(searchBox(), `${word}{Enter}`);
  }

  it('menampilkan akun yang kodenya cocok sebagian beserta induknya', async () => {
    const { user } = await openChartAs(admin, tree);
    expect(searchBox()).toHaveAttribute('placeholder', text.searchPlaceholder);

    await searchFor(user, '10');

    await waitFor(() => {
      expect(codes()).toEqual(['1000', '1101', '6000', '6101']);
    });
    await searchFor(user, '610');
    await waitFor(() => {
      expect(codes()).toEqual(['6000', '6101']);
    });
  });

  it('mencari kata di nama tanpa membedakan huruf besar dan spasi di tepi', async () => {
    const { user } = await openChartAs(admin, tree);

    await searchFor(user, '  gAJI ');

    await waitFor(() => {
      expect(codes()).toEqual(['6000', '6101']);
    });
    expect(resultAnnouncement()).toHaveTextContent(text.total(1));
  });

  it('menampilkan seluruh isi Akun Header yang cocok', async () => {
    const { user } = await openChartAs(admin, tree);

    await searchFor(user, 'usaha');

    await waitFor(() => {
      expect(codes()).toEqual(['6000', '6101']);
    });
    expect(resultAnnouncement()).toHaveTextContent(text.total(2));
  });

  it('menyebut pencariannya bila tidak ada yang cocok', async () => {
    const { user } = await openChartAs(admin, tree);

    await searchFor(user, 'xyz');

    expect((await screen.findAllByText(text.noMatch('xyz'))).length).toBeGreaterThan(0);
    expect(screen.queryByText(text.empty)).not.toBeInTheDocument();
  });

  it('membuka alamat dengan q langsung, juga yang berupa angka', async () => {
    server.use(signedInAs(admin), serveReportLines, serveChart(tree));
    renderApp('/finance/accounts?q=6101');

    await screen.findByText('6101', { selector: 'td, td *' });
    expect(codes()).toEqual(['6000', '6101']);
    expect(searchBox()).toHaveValue('6101');
  });

  it('berlaku bersama Belum dipetakan', async () => {
    server.use(
      signedInAs(admin),
      serveReportLines,
      http.get('/api/v1/accounts', ({ query, response }) =>
        response(200).json({
          items: query.get('unmapped') === 'true' ? [node(assets, [node(cash)])] : tree,
        }),
      ),
    );
    const user = userEvent.setup();
    const { router } = renderApp('/finance/accounts?q=a');
    await screen.findByText('6101', { selector: 'td, td *' });

    await user.click(screen.getByRole('checkbox', { name: text.unmapped }));

    await waitFor(() => {
      expect(codes()).toEqual(['1000', '1101']);
    });
    // Aset is there only to say where Kas stands.
    await waitFor(() => {
      expect(resultAnnouncement()).toHaveTextContent(text.total(1));
    });
    expect(router.state.location.search).toEqual({ unmapped: true, q: 'a' });
    await searchFor(user, 'gaji');
    expect((await screen.findAllByText(text.noMatchUnmapped('gaji'))).length).toBeGreaterThan(0);
  });

  it('menutup dan membuka semua cabang', async () => {
    const { user } = await openChartAs(admin, tree);

    await user.click(button(text.collapseAll));
    expect(codes()).toEqual(['1000', '6000']);

    await user.click(button(text.expandAll));
    expect(codes()).toEqual(['1000', '1101', '6000', '6101']);
  });

  it('membuka hasil selama mencari lalu mengembalikan cabang yang ditutup', async () => {
    const { user } = await openChartAs(admin, tree);
    await user.click(button('Perkecil 6000 — Beban Usaha'));

    await searchFor(user, 'gaji');

    await waitFor(() => {
      expect(codes()).toEqual(['6000', '6101']);
    });
    expect(button(text.collapseAll)).toBeDisabled();
    expect(button(text.expandAll)).toBeDisabled();
    // A branch of the result can still be folded, for this word only.
    await user.click(button('Perkecil 6000 — Beban Usaha'));
    expect(codes()).toEqual(['6000']);
    // Another word, then the same one again, comes back open.
    await searchFor(user, 'beban g');
    await waitFor(() => {
      expect(codes()).toEqual(['6000', '6101']);
    });
    await searchFor(user, 'gaji');
    await waitFor(() => {
      expect(codes()).toEqual(['6000', '6101']);
    });

    await user.clear(searchBox());
    await user.keyboard('{Enter}');

    await waitFor(() => {
      expect(codes()).toEqual(['1000', '1101', '6000']);
    });
    expect(button(text.collapseAll)).toBeEnabled();
  });

  it('tetap bisa mengubah Akun selagi mencari', async () => {
    const { user } = await openChartAs(admin, tree);
    await searchFor(user, 'gaji');
    await waitFor(() => {
      expect(codes()).toEqual(['6000', '6101']);
    });

    await user.click(editButton('6101'));

    expect(await screen.findByRole('dialog', { name: text.editTitle('6101') })).toBeInTheDocument();
  });
});
