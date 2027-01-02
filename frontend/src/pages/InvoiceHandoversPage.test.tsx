import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';

import { messages } from '../lib/messages';
import { admin, signedInAs } from '../test/auth';
import { noHandoverSummary, sinar } from '../test/fixtures';
import { handoverId, handoverSummary } from '../test/invoiceHandover';
import { renderApp } from '../test/renderApp';
import { chooseOption } from '../test/select';
import { http, server } from '../test/server';
import { chooseQueue, openFilters } from '../test/filters';

const text = messages.invoiceHandovers;

function serve(summary = noHandoverSummary): URLSearchParams[] {
  const asked: URLSearchParams[] = [];
  server.use(
    signedInAs(admin),
    http.get('/api/v1/invoice-handovers/filter-options', ({ response }) =>
      response(200).json({ customers: [sinar] }),
    ),
    http.get('/api/v1/invoice-handovers', ({ request, response }) => {
      asked.push(new URL(request.url).searchParams);
      return response(200).json({
        items: [handoverSummary({ status: 'RECEIVED', received_date: '2026-03-17' })],
        total: 1,
        summary,
      });
    }),
  );
  return asked;
}

describe('Daftar Tanda Terima Faktur', () => {
  it('menampilkan nomor, status, tanggal terima, dan tautan ke rinciannya', async () => {
    serve();
    renderApp('/sales/invoice-handovers');

    expect(await screen.findByRole('link', { name: 'TTF/2026/03/0001' })).toHaveAttribute(
      'href',
      `/sales/invoice-handovers/${handoverId}`,
    );
    expect(screen.getByText(text.status.RECEIVED)).toBeInTheDocument();
    expect(screen.getByText('17 Mar 2026')).toBeInTheDocument();
  });

  it('mencoret Total Tanda Terima yang dibatalkan', async () => {
    serve();
    server.use(
      http.get('/api/v1/invoice-handovers', ({ response }) =>
        response(200).json({
          items: [handoverSummary({ status: 'CANCELLED' })],
          total: 1,
          summary: noHandoverSummary,
        }),
      ),
    );
    renderApp('/sales/invoice-handovers');

    await screen.findByText(text.status.CANCELLED);
    const total = screen.getByRole('cell', { name: /,00$/ });
    expect(total.querySelector('del')).toHaveTextContent(total.textContent);
  });

  it('menyaring menurut Pelanggan dan status', async () => {
    const user = userEvent.setup();
    const asked = serve();
    renderApp('/sales/invoice-handovers');
    await screen.findByRole('link', { name: 'TTF/2026/03/0001' });

    await openFilters(user);
    await chooseOption(user, document.body, text.customerLabel, 'SINAR — PT Sinar Jaya');
    await chooseOption(user, document.body, text.statusLabel, text.status.AWAITING);

    await waitFor(() => {
      expect(asked.at(-1)?.get('customer_id')).toBe(sinar.id);
      expect(asked.at(-1)?.get('status')).toBe('AWAITING');
    });

    await user.click(
      await screen.findByRole('button', {
        name: messages.documentList.removeFilter(`${text.customerLabel}: PT Sinar Jaya`),
      }),
    );
    await waitFor(() => {
      expect(asked.at(-1)?.has('customer_id')).toBe(false);
      expect(asked.at(-1)?.get('status')).toBe('AWAITING');
    });
  });

  it('mencari, mengurutkan, mengantre, dan menjumlahkan lewat server', async () => {
    const user = userEvent.setup();
    const asked = serve({
      queues: { all: 12, awaiting: 3 },
      counted: { count: 11, total: '66600000' },
    });
    renderApp('/sales/invoice-handovers');
    await screen.findByRole('radio', { name: `${messages.documentList.allQueue} 12` });
    const last = () => Object.fromEntries(asked.at(-1) ?? []);
    expect(screen.getByText(text.counted(11)).parentElement).toHaveTextContent(
      `${messages.documentList.totals} ${text.totalLabel} 66.600.000,00`,
    );

    expect(screen.getByRole('radio', { name: `${text.status.AWAITING} 3` })).toBeInTheDocument();
    await chooseQueue(user, text.status.AWAITING);
    await waitFor(() => {
      expect(last()).toEqual({ page: '1', page_size: '50', queue: 'AWAITING' });
    });
    await user.click(screen.getByRole('columnheader', { name: text.totalLabel }));
    await waitFor(() => {
      expect(last()).toMatchObject({ queue: 'AWAITING', sort: '-total' });
    });
    const box = screen.getByRole('searchbox', {
      name: messages.documentList.searchLabel(text.title),
    });
    await user.type(box, 'TTF/2026/03');
    await waitFor(() => {
      expect(last()).toMatchObject({ search: 'TTF/2026/03', queue: 'AWAITING', sort: '-total' });
    });
    expect(box).toHaveFocus();
  });

  it('tidak menulis Total bila tidak ada yang dijumlahkan', async () => {
    serve({ queues: { all: 1, awaiting: 0 }, counted: { count: 0, total: '0' } });
    renderApp('/sales/invoice-handovers');

    await screen.findByRole('radio', { name: `${messages.documentList.allQueue} 1` });

    expect(screen.queryByText(text.counted(0))).not.toBeInTheDocument();
  });

  it('menawarkan mencari tanpa antrean dan saringan bila tidak ada yang cocok', async () => {
    const user = userEvent.setup();
    const asked: URLSearchParams[] = [];
    server.use(
      signedInAs(admin),
      http.get('/api/v1/invoice-handovers/filter-options', ({ response }) =>
        response(200).json({ customers: [sinar] }),
      ),
      http.get('/api/v1/invoice-handovers', ({ request, response }) => {
        asked.push(new URL(request.url).searchParams);
        return response(200).json({ items: [], total: 0, summary: noHandoverSummary });
      }),
    );
    renderApp('/sales/invoice-handovers?queue=AWAITING&status=RECEIVED&search=sinar');

    await user.click(
      await screen.findByRole('button', { name: messages.documentList.widenSearch }),
    );

    await waitFor(() => {
      expect(Object.fromEntries(asked.at(-1) ?? [])).toEqual({
        page: '1',
        page_size: '50',
        search: 'sinar',
      });
    });
  });

  it('membaca alamat lama yang mencari lewat nomor', async () => {
    const asked = serve();
    renderApp('/sales/invoice-handovers?number=TTF%2F2026%2F03');

    await screen.findByRole('link', { name: 'TTF/2026/03/0001' });
    expect(Object.fromEntries(asked.at(-1) ?? [])).toEqual({
      page: '1',
      page_size: '50',
      search: 'TTF/2026/03',
    });
    expect(Object.fromEntries(new URLSearchParams(window.location.search))).toEqual({
      search: 'TTF/2026/03',
    });
  });

  it('membuka Tanda Terima dari mana saja di barisnya', async () => {
    const user = userEvent.setup();
    serve();
    renderApp('/sales/invoice-handovers');
    await screen.findByRole('link', { name: 'TTF/2026/03/0001' });

    await user.click(screen.getByText(text.status.RECEIVED));

    await waitFor(() => {
      expect(window.location.pathname).toBe(`/sales/invoice-handovers/${handoverId}`);
    });
  });
});
