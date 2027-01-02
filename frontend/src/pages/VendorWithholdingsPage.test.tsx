import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HttpResponse } from 'msw';
import { describe, expect, it, vi } from 'vitest';

import type { VendorWithholding } from '../lib/api/client';
import { monthRange, today } from '../lib/dates';
import { messages } from '../lib/messages';
import { admin, signedInAs, warehouseStaff, withholdingCertificateReader } from '../test/auth';
import { amountText } from '../test/amount';
import { approveByKeyboard, askByKeyboard } from '../test/confirm';
import { captureDownloads, xlsxResponse } from '../test/downloads';
import { menuEntry } from '../test/menu';
import { renderApp } from '../test/renderApp';
import { chooseQueue, openDates, openFilters } from '../test/filters';
import { chooseOption } from '../test/select';
import { http, server } from '../test/server';

const text = messages.vendorWithholdings;

const mitra = { id: '0190f1d2-0000-7000-8000-0000000c0001', code: 'MT-01', name: 'PT Mitra' };
const budi = { id: '0190f1d2-0000-7000-8000-0000000c0002', code: 'BUDI', name: 'Budi' };

function withholding(
  fields: Partial<VendorWithholding> & Pick<VendorWithholding, 'ap_bill_id' | 'bill_number'>,
): VendorWithholding {
  return {
    kind: 'AP_BILL',
    vendor: mitra,
    npwp: '0123456789012345',
    posting_date: '2026-03-10',
    base: '1000000',
    pph23: '20000',
    ...fields,
  };
}

const first = withholding({
  ap_bill_id: '0190f1d2-0000-7000-8000-0000000b0001',
  bill_number: 'TV/2026/03/0001',
});
const second = withholding({
  ap_bill_id: '0190f1d2-0000-7000-8000-0000000b0002',
  bill_number: 'TV/2026/03/0002',
  base: '500000',
  pph23: '10000',
});
const other = withholding({
  ap_bill_id: '0190f1d2-0000-7000-8000-0000000b0003',
  bill_number: 'TV/2026/03/0003',
  vendor: budi,
});
delete other.npwp;
const done = withholding({
  ap_bill_id: '0190f1d2-0000-7000-8000-0000000b0004',
  bill_number: 'TV/2026/03/0004',
  certificate_number: '2600001234',
  certificate_date: '2026-03-31',
});

interface Served {
  lists: URLSearchParams[];
  exports: URLSearchParams[];
  recorded: unknown[];
  cancelled: unknown[];
}

function serve(initial: VendorWithholding[]) {
  let held = [...initial];
  const served: Served = { lists: [], exports: [], recorded: [], cancelled: [] };
  const handlers = [
    http.get('/api/v1/vendor-withholding-certificates', ({ request, response }) => {
      served.lists.push(new URL(request.url).searchParams);
      return response(200).json({
        items: held,
        total: held.length,
        total_base: '2500000.5',
        total_pph23: '50000',
        currency: { code: 'IDR', minor_unit: 2 },
      });
    }),
    http.get('/api/v1/ap-bills/filter-options', ({ response }) =>
      response(200).json({ vendors: [budi, mitra] }),
    ),
    http.get('/api/v1/reports/vendor-withholding-certificates/export', ({ request, response }) => {
      served.exports.push(new URL(request.url).searchParams);
      return response.untyped(xlsxResponse('Bukti-Potong-Vendor.xlsx'));
    }),
    http.post('/api/v1/vendor-withholding-certificates/record', async ({ request }) => {
      const body = await request.json();
      served.recorded.push(body);
      held = held.map((w) =>
        body.ap_bill_ids.includes(w.ap_bill_id)
          ? { ...w, certificate_number: body.number, certificate_date: body.date }
          : w,
      );
      return new HttpResponse(null, { status: 204 });
    }),
    http.post('/api/v1/vendor-withholding-certificates/cancel', async ({ request }) => {
      const body = await request.json();
      served.cancelled.push(body);
      held = held.map((w) => {
        if (!body.ap_bill_ids.includes(w.ap_bill_id)) {
          return w;
        }
        const pending = { ...w };
        delete pending.certificate_number;
        delete pending.certificate_date;
        return pending;
      });
      return new HttpResponse(null, { status: 204 });
    }),
  ];
  return { served, handlers };
}

async function openAs(me = admin, items = [first, second, other, done]) {
  const { served, handlers } = serve(items);
  server.use(signedInAs(me), ...handlers);
  const user = userEvent.setup();
  const { router } = renderApp('/purchasing/withholding-certificates');
  await screen.findByRole('heading', { name: text.title });
  return { user, served, router };
}

const tick = (user: ReturnType<typeof userEvent.setup>, bill: VendorWithholding) =>
  user.click(
    screen.getByRole('checkbox', {
      name: messages.documentList.select(text.rowName(bill.bill_number, bill.vendor.name)),
    }),
  );
const recordButton = () => screen.getByRole('button', { name: text.record });
const cancelButton = () => screen.getByRole('button', { name: text.cancelRecord });

describe('Bukti Potong Vendor', () => {
  it('menampilkan PPh 23 bulan berjalan dengan total, keadaan, dan tautan tagihannya', async () => {
    const { served } = await openAs();

    expect(
      await menuEntry(messages.nav.purchasing, messages.nav.vendorWithholdings),
    ).toBeInTheDocument();
    await screen.findByText(text.total(4));
    const month = monthRange(today(), 0);
    expect(Object.fromEntries(served.lists.at(-1) ?? [])).toEqual({
      page: '1',
      page_size: '50',
      posting_date_from: month.from,
      posting_date_to: month.to,
    });
    const row = within(screen.getByRole('row', { name: /TV\/2026\/03\/0002/ }));
    expect(row.getByText(amountText('500.000,00'))).toBeInTheDocument();
    expect(row.getByText(amountText('10.000,00'))).toBeInTheDocument();
    expect(row.getByText(text.pending)).toBeInTheDocument();
    expect(row.getByRole('link', { name: 'TV/2026/03/0002' })).toHaveAttribute(
      'href',
      `/purchasing/bills/${second.ap_bill_id}`,
    );
    expect(screen.getByText('2600001234')).toBeInTheDocument();
    // The Dasar PPh 23 and PPh 23 of every match, at the foot.
    const said = (label: string, amount: string) =>
      screen.getByText(amountText(`${messages.documentList.totals} ${label} ${amount}`));
    expect(said(text.baseLabel, '2.500.000,50')).toBeInTheDocument();
    expect(said(text.pph23Label, '50.000,00')).toBeInTheDocument();
  });

  it('menyaring menurut Vendor dan keadaan, dan mengekspor yang tersaring', async () => {
    const saved = captureDownloads();
    const { user, served } = await openAs();
    await screen.findByText(text.total(4));

    await openFilters(user);
    await chooseOption(user, document.body, text.vendorLabel, 'BUDI — Budi');
    await chooseQueue(user, text.pending);
    await waitFor(() => {
      expect(served.lists.at(-1)?.get('recorded')).toBe('false');
    });
    expect(served.lists.at(-1)?.get('vendor_id')).toBe(budi.id);

    await user.click(screen.getByRole('button', { name: messages.reports.exportExcel }));

    await waitFor(() => {
      expect(saved).toEqual(['Bukti-Potong-Vendor.xlsx']);
    });
    const month = monthRange(today(), 0);
    expect(Object.fromEntries(served.exports.at(-1) ?? [])).toEqual({
      vendor_id: budi.id,
      recorded: 'false',
      posting_date_from: month.from,
      posting_date_to: month.to,
    });
  });

  it('mencatat satu nomor untuk beberapa tagihan satu Vendor', async () => {
    const { user, served } = await openAs();
    await screen.findByText(text.total(4));
    // The actions come with the rows they act on, as in the other lists.
    expect(screen.queryByRole('button', { name: text.record })).not.toBeInTheDocument();

    await tick(user, first);
    await tick(user, second);
    await user.click(recordButton());
    const dialog = within(await screen.findByRole('dialog', { name: text.record }));
    expect(dialog.getByText(text.recordIntro(2))).toBeInTheDocument();
    await user.type(dialog.getByRole('textbox', { name: text.numberLabel }), ' 2600009999 ');
    await user.click(dialog.getByRole('button', { name: text.submit }));

    expect(await screen.findByText(text.recordSucceeded(2))).toBeInTheDocument();
    expect(served.recorded).toEqual([
      { ap_bill_ids: [first.ap_bill_id, second.ap_bill_id], number: '2600009999', date: today() },
    ]);
    expect(await screen.findAllByText('2600009999')).toHaveLength(2);
    // The rows recorded are let go of, and the actions with them.
    expect(screen.queryByRole('button', { name: text.record })).not.toBeInTheDocument();
  });

  it('tidak mencatat tagihan dua Vendor bersama, atau yang sudah dicatat', async () => {
    const { user } = await openAs();
    await screen.findByText(text.total(4));

    // Only what the server takes is offered, and why there is nothing is said.
    const offered = () =>
      [text.record, text.cancelRecord].filter(
        (name) => screen.queryByRole('button', { name }) !== null,
      );
    await tick(user, first);
    await tick(user, other);
    expect(screen.getByText(text.oneVendor)).toBeInTheDocument();
    expect(offered()).toEqual([]);
    await tick(user, other);
    expect(offered()).toEqual([text.record]);

    await tick(user, done);
    expect(offered()).toEqual([]);
    expect(screen.getByText(text.mixedState)).toBeInTheDocument();
  });

  it('menyebut antrean yang kosong, bukan filter yang mengosongkannya', async () => {
    const { user } = await openAs(admin, []);
    await screen.findByText(text.empty);

    await user.click(screen.getByText(text.pending));

    expect(await screen.findByText(text.emptyQueue(text.pending))).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: messages.documentForm.clearFilters }),
    ).not.toBeInTheDocument();
  });

  it('membatalkan pencatatan sesudah konfirmasi', async () => {
    const { user, served } = await openAs();
    await screen.findByText(text.total(4));
    await tick(user, done);

    await askByKeyboard(user, cancelButton());
    expect(screen.getByText(text.cancelConfirm(1))).toBeInTheDocument();
    expect(served.cancelled).toEqual([]);
    // A step back is not the next step's yellow.
    expect(
      within(screen.getByRole('dialog')).getByRole('button', { name: text.cancelRecord }),
    ).toHaveClass('ant-btn-dangerous');
    await approveByKeyboard(user);

    expect(await screen.findByText(text.cancelled(1))).toBeInTheDocument();
    expect(served.cancelled).toEqual([{ ap_bill_ids: [done.ap_bill_id] }]);
    await waitFor(() => {
      expect(screen.queryByText('2600001234')).not.toBeInTheDocument();
    });
  });

  it('mundur satu halaman saat pencatatan mengosongkan halaman terakhir dari filter', async () => {
    const { served, handlers } = serve([first]);
    server.use(signedInAs(admin), ...handlers);
    server.use(
      http.get('/api/v1/vendor-withholding-certificates', ({ request, response }) => {
        served.lists.push(new URL(request.url).searchParams);
        return response(200).json({
          items: served.recorded.length === 0 ? [first] : [],
          total: served.recorded.length === 0 ? 51 : 50,
          total_base: '1000000',
          total_pph23: '20000',
          currency: { code: 'IDR', minor_unit: 2 },
        });
      }),
    );
    const user = userEvent.setup();
    renderApp('/purchasing/withholding-certificates?state=pending&page=2');
    await screen.findByText(text.total(51));

    await tick(user, first);
    await user.click(recordButton());
    const dialog = within(await screen.findByRole('dialog', { name: text.record }));
    await user.type(dialog.getByRole('textbox', { name: text.numberLabel }), '2600009999');
    await user.click(dialog.getByRole('button', { name: text.submit }));

    await waitFor(() => {
      expect(served.lists.at(-1)?.get('page')).toBe('1');
    });
    expect(screen.getByText(text.recordSucceeded(1))).toBeInTheDocument();
  });

  it('memuat ulang daftar sesudah server menolak', async () => {
    const { user, served } = await openAs();
    server.use(
      http.post('/api/v1/vendor-withholding-certificates/record', ({ response }) =>
        response(422).json({
          type: 'about:blank',
          title: 'Unprocessable Entity',
          status: 422,
          code: 'VALIDATION_FAILED',
          errors: [{ field: 'ap_bill_ids', message: 'semua harus tagihan satu Vendor' }],
        }),
      ),
    );
    await screen.findByText(text.total(4));
    await tick(user, first);
    await user.click(recordButton());
    const dialog = within(await screen.findByRole('dialog', { name: text.record }));
    await user.type(dialog.getByRole('textbox', { name: text.numberLabel }), '2600009999');
    const asked = served.lists.length;
    await user.click(dialog.getByRole('button', { name: text.submit }));

    await waitFor(() => {
      expect(served.lists.length).toBeGreaterThan(asked);
    });
  });

  it('menampilkan penolakan server di dialog tanpa menghilangkan isian', async () => {
    const { user } = await openAs();
    server.use(
      http.post('/api/v1/vendor-withholding-certificates/record', ({ response }) =>
        response(422).json({
          type: 'about:blank',
          title: 'Unprocessable Entity',
          status: 422,
          code: 'VALIDATION_FAILED',
          errors: [{ field: 'ap_bill_ids', message: 'semua harus tagihan satu Vendor' }],
        }),
      ),
    );
    await screen.findByText(text.total(4));
    await tick(user, first);
    await user.click(recordButton());
    const dialog = within(await screen.findByRole('dialog', { name: text.record }));
    const number = dialog.getByRole('textbox', { name: text.numberLabel });
    await user.type(number, '2600009999');
    await user.click(dialog.getByRole('button', { name: text.submit }));

    expect(await dialog.findByText(/Semua harus tagihan satu Vendor/)).toBeInTheDocument();
    expect(number).toHaveValue('2600009999');
  });

  it('mencari di semua tanggal, juga pada yang diekspor', async () => {
    const saved = captureDownloads();
    const { user, served } = await openAs();
    await screen.findByText(text.total(4));

    await user.type(
      screen.getByRole('searchbox', { name: messages.documentList.searchLabel(text.title) }),
      'mitra{Enter}',
    );

    await waitFor(() => {
      expect(Object.fromEntries(served.lists.at(-1) ?? [])).toEqual({
        page: '1',
        page_size: '50',
        search: 'mitra',
      });
    });
    expect(screen.getByText(messages.documentList.datesIgnored)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: messages.reports.exportExcel }));
    await waitFor(() => {
      expect(saved).toHaveLength(1);
    });
    expect(Object.fromEntries(served.exports.at(-1) ?? [])).toEqual({ search: 'mitra' });
  });

  it('tidak menawarkan Semua tanggal, karena daftar ini selalu berentang', async () => {
    const { user } = await openAs();
    await screen.findByText(text.total(4));

    const dates = await openDates(user, text.postingDateLabel);

    expect(within(dates).getByLabelText(text.postingDateFromLabel)).toBeInTheDocument();
    expect(
      within(dates).queryByRole('button', { name: messages.documentList.allDates }),
    ).not.toBeInTheDocument();
  });

  it('hanya menampilkan daftar tanpa izin mencatat', async () => {
    const reader = { ...withholdingCertificateReader, permissions: ['ap_bill.read' as const] };
    await openAs(reader);
    await screen.findByText(text.total(4));

    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: text.record })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: messages.reports.exportExcel })).toBeInTheDocument();
  });

  it('menolak User tanpa izin melihat Tagihan Vendor', async () => {
    server.use(signedInAs(warehouseStaff));
    renderApp('/purchasing/withholding-certificates');

    expect(await screen.findByText(messages.forbidden.title)).toBeInTheDocument();
  });

  it('mematikan ekspor selama daftarnya gagal dimuat', async () => {
    server.use(
      signedInAs(admin),
      http.get('/api/v1/vendor-withholding-certificates', () =>
        HttpResponse.json(null, { status: 500 }),
      ),
    );
    renderApp('/purchasing/withholding-certificates');

    await screen.findByText(text.loadFailed);
    expect(
      screen.getByRole('button', { name: new RegExp(messages.reports.exportExcel) }),
    ).toBeDisabled();
  });

  it('memperingatkan rentang terbalik tanpa meminta daftar', async () => {
    const spy = vi.fn();
    server.use(
      signedInAs(admin),
      ...serve([first]).handlers.slice(1),
      http.get('/api/v1/vendor-withholding-certificates', ({ response }) => {
        spy();
        return response(200).json({
          items: [],
          total: 0,
          total_base: '0',
          total_pph23: '0',
          currency: { code: 'IDR', minor_unit: 2 },
        });
      }),
    );
    renderApp(
      '/purchasing/withholding-certificates?posting_date_from=2026-03-31&posting_date_to=2026-03-01',
    );

    expect(await screen.findByText(text.invalidRange)).toBeInTheDocument();
    expect(spy).not.toHaveBeenCalled();
  });
});
