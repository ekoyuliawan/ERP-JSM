import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';

import type { CostCenter } from '../lib/api/client';
import { messages } from '../lib/messages';
import { admin, costCenterReader, signedInAs, warehouseStaff } from '../test/auth';
import { renderApp } from '../test/renderApp';
import { http, server } from '../test/server';

const text = messages.costCenters;

function costCenter(
  fields: Partial<CostCenter> & Pick<CostCenter, 'id' | 'code' | 'name'>,
): CostCenter {
  return {
    is_active: true,
    version: 1,
    updated_at: '2026-12-01T03:00:00Z',
    updated_by: { id: admin.id, email: admin.email },
    ...fields,
  };
}

const bpo = costCenter({
  id: '0190f1d2-0000-7000-8000-00000000c001',
  code: 'BPO',
  name: 'Business Process Outsourcing',
});
const telco = costCenter({
  id: '0190f1d2-0000-7000-8000-00000000c002',
  code: 'TEL',
  name: 'Telco',
  is_active: false,
  version: 3,
});

/** Serves a list and records the query string of every list request. */
function serveList(items: CostCenter[], total = items.length) {
  const queries: URLSearchParams[] = [];
  const handler = http.get('/api/v1/cost-centers', ({ request, response }) => {
    queries.push(new URL(request.url).searchParams);
    return response(200).json({ items, total });
  });
  return { handler, queries };
}

async function openCostCentersAs(
  me = admin,
  path = '/finance/cost-centers',
  items = [bpo, telco],
  total?: number,
) {
  const list = serveList(items, total);
  server.use(signedInAs(me), list.handler);
  const user = userEvent.setup();
  renderApp(path);
  await screen.findByRole('heading', { name: text.title });
  return { user, queries: list.queries };
}

function row(code: string): HTMLElement {
  const tr = screen.getByText(code, { selector: 'td' }).closest('tr');
  if (tr === null) {
    throw new Error(`no row for ${code}`);
  }
  return tr;
}

// The filter is a button-style radio: Users click its label, the input itself is hidden.
function filterButton(name: string): HTMLElement {
  const label = screen.getByRole('radio', { name }).closest('label');
  if (label === null) {
    throw new Error(`no filter button ${name}`);
  }
  return label;
}

function lastQuery(queries: URLSearchParams[]): Record<string, string> {
  const last = queries.at(-1);
  if (last === undefined) {
    throw new Error('no list request');
  }
  return Object.fromEntries(last.entries());
}

describe('Pusat Biaya', () => {
  it('menampilkan daftar Pusat Biaya beserta statusnya di menu Keuangan', async () => {
    const { queries } = await openCostCentersAs();

    expect(screen.getByRole('link', { name: messages.nav.costCenters })).toBeInTheDocument();
    expect(within(row('BPO')).getByText('Business Process Outsourcing')).toBeInTheDocument();
    expect(within(row('BPO')).getByText(text.active)).toBeInTheDocument();
    expect(within(row('TEL')).getByText(text.inactive)).toBeInTheDocument();
    expect(screen.getByText(text.total(2))).toBeInTheDocument();
    expect(lastQuery(queries)).toEqual({ page: '1', page_size: '50' });
  });

  it('tidak tampil bagi User tanpa cost_center.read, dan rutenya menampilkan 403', async () => {
    server.use(signedInAs(warehouseStaff));
    renderApp('/finance/cost-centers');

    expect(await screen.findByText(messages.forbidden.description)).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: messages.nav.costCenters })).not.toBeInTheDocument();
  });

  it('hanya menampilkan tombol tambah dan ubah kepada pemegang Permission-nya', async () => {
    await openCostCentersAs(costCenterReader);

    expect(within(row('BPO')).getByText('Business Process Outsourcing')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: text.add })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: text.edit })).not.toBeInTheDocument();
  });

  it('menyimpan halaman dan filter status di URL', async () => {
    const { user, queries } = await openCostCentersAs(admin, '/finance/cost-centers', [bpo], 120);

    // The page number is a button inside the pagination item titled with that number.
    await user.click(within(screen.getByTitle('2')).getByRole('button'));
    await waitFor(() => {
      expect(lastQuery(queries)).toEqual({ page: '2', page_size: '50' });
    });
    expect(new URLSearchParams(window.location.search).get('page')).toBe('2');

    // Changing the filter starts again from the first page.
    await user.click(filterButton(messages.statusFilter.inactive));
    await waitFor(() => {
      expect(lastQuery(queries)).toEqual({ page: '1', page_size: '50', is_active: 'false' });
    });
    // Back on the first page, which is the default and so left out of the URL.
    expect(Object.fromEntries(new URLSearchParams(window.location.search))).toEqual({
      status: 'inactive',
    });
  });

  it('membuka halaman dan filter yang tersimpan di URL', async () => {
    const { queries } = await openCostCentersAs(
      admin,
      '/finance/cost-centers?page=3&status=active',
      [bpo],
      120,
    );

    await waitFor(() => {
      expect(lastQuery(queries)).toEqual({ page: '3', page_size: '50', is_active: 'true' });
    });
    expect(screen.getByRole('radio', { name: messages.statusFilter.active })).toBeChecked();
  });

  it('memakai halaman pertama dan semua status bila search params di URL tidak sah', async () => {
    const { queries } = await openCostCentersAs(
      admin,
      '/finance/cost-centers?page=-4&status=semua',
    );

    expect(lastQuery(queries)).toEqual({ page: '1', page_size: '50' });
    expect(screen.getByRole('radio', { name: messages.statusFilter.all })).toBeChecked();
  });

  it('menambah Pusat Biaya lalu menampilkannya di daftar', async () => {
    let sent: unknown;
    const ga = costCenter({
      id: '0190f1d2-0000-7000-8000-00000000c003',
      code: 'GA',
      name: 'GA/Backoffice',
    });
    server.use(
      http.post('/api/v1/cost-centers', async ({ request, response }) => {
        sent = await request.json();
        server.use(serveList([bpo, ga, telco]).handler);
        return response(201).json(ga);
      }),
    );
    const { user } = await openCostCentersAs();

    await user.click(screen.getByRole('button', { name: text.add }));
    const dialog = await screen.findByRole('dialog', { name: text.addTitle });
    await user.type(within(dialog).getByLabelText(text.codeLabel), 'GA');
    await user.type(within(dialog).getByLabelText(text.nameLabel), 'GA/Backoffice');
    await user.click(within(dialog).getByRole('button', { name: text.submit }));

    expect(await screen.findByText(text.saved)).toBeInTheDocument();
    expect(sent).toEqual({ code: 'GA', name: 'GA/Backoffice' });
    expect(await screen.findByText('GA/Backoffice')).toBeInTheDocument();
  });

  it('menahan Pusat Biaya tanpa kode dan nama tanpa mengirim request', async () => {
    let requests = 0;
    server.use(
      http.post('/api/v1/cost-centers', ({ response }) => {
        requests += 1;
        return response(201).json(bpo);
      }),
    );
    const { user } = await openCostCentersAs();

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

  it('menampilkan kode yang sudah dipakai di field kode', async () => {
    server.use(
      http.post('/api/v1/cost-centers', ({ response }) =>
        response(422).json({
          type: 'about:blank',
          title: 'Unprocessable Entity',
          status: 422,
          code: 'VALIDATION_FAILED',
          errors: [{ field: 'code', message: 'sudah dipakai Pusat Biaya lain' }],
        }),
      ),
    );
    const { user } = await openCostCentersAs();

    await user.click(screen.getByRole('button', { name: text.add }));
    const dialog = await screen.findByRole('dialog', { name: text.addTitle });
    await user.type(within(dialog).getByLabelText(text.codeLabel), 'bpo');
    await user.type(within(dialog).getByLabelText(text.nameLabel), 'BPO Kedua');
    await user.click(within(dialog).getByRole('button', { name: text.submit }));

    await waitFor(() => {
      expect(within(dialog).getByLabelText(text.codeLabel)).toHaveAccessibleDescription(
        'sudah dipakai Pusat Biaya lain',
      );
    });
  });

  it('mengubah nama dan status dengan version-nya, tanpa bisa mengubah kode', async () => {
    let sent: unknown;
    server.use(
      http.put('/api/v1/cost-centers/{costCenterId}', async ({ request, response }) => {
        sent = await request.json();
        return response(409).json({
          type: 'about:blank',
          title: 'Conflict',
          status: 409,
          code: 'VERSION_CONFLICT',
        });
      }),
    );
    const { user } = await openCostCentersAs();

    await user.click(within(row('TEL')).getByRole('button', { name: text.edit }));
    const dialog = await screen.findByRole('dialog', { name: text.editTitle('TEL') });
    expect(within(dialog).getByLabelText(text.codeLabel)).toBeDisabled();
    const name = within(dialog).getByLabelText(text.nameLabel);
    await user.clear(name);
    await user.type(name, 'Telekomunikasi');
    await user.click(within(dialog).getByRole('checkbox', { name: text.activeLabel }));
    await user.click(within(dialog).getByRole('button', { name: text.submit }));

    expect(await within(dialog).findByText(text.conflict)).toBeInTheDocument();
    expect(sent).toEqual({ name: 'Telekomunikasi', is_active: true, version: 3 });
  });

  it('setelah konflik, membuka ulang dialog memakai data dan version terbaru', async () => {
    const sent: unknown[] = [];
    const changedElsewhere = { ...telco, name: 'Telco Baru', version: 4 };
    server.use(
      http.put('/api/v1/cost-centers/{costCenterId}', async ({ request, response }) => {
        sent.push(await request.json());
        if (sent.length === 1) {
          server.use(serveList([bpo, changedElsewhere]).handler);
          return response(409).json({
            type: 'about:blank',
            title: 'Conflict',
            status: 409,
            code: 'VERSION_CONFLICT',
          });
        }
        return response(200).json({ ...changedElsewhere, version: 5 });
      }),
    );
    const { user } = await openCostCentersAs();

    await user.click(within(row('TEL')).getByRole('button', { name: text.edit }));
    let dialog = await screen.findByRole('dialog', { name: text.editTitle('TEL') });
    await user.click(within(dialog).getByRole('button', { name: text.submit }));
    expect(await within(dialog).findByText(text.conflict)).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: text.cancel }));

    await waitFor(() => {
      expect(within(row('TEL')).getByText('Telco Baru')).toBeInTheDocument();
    });
    await user.click(within(row('TEL')).getByRole('button', { name: text.edit }));
    dialog = await screen.findByRole('dialog', { name: text.editTitle('TEL') });
    expect(within(dialog).getByLabelText(text.nameLabel)).toHaveValue('Telco Baru');
    await user.click(within(dialog).getByRole('button', { name: text.submit }));

    expect(await screen.findByText(text.saved)).toBeInTheDocument();
    expect(sent[1]).toEqual({ name: 'Telco Baru', is_active: false, version: 4 });
  });
});
