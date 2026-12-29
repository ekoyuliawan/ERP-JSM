import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';

import { messages } from '../lib/messages';
import { admin, signedInAs } from '../test/auth';
import { sinar } from '../test/fixtures';
import { handoverId, handoverSummary } from '../test/invoiceHandover';
import { renderApp } from '../test/renderApp';
import { chooseOption } from '../test/select';
import { http, server } from '../test/server';
import { openFilters } from '../test/filters';

const text = messages.invoiceHandovers;

function serve(): URLSearchParams[] {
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

  it('mencari nomor tanpa melepas fokus, dan menyebutnya sebagai keping', async () => {
    const user = userEvent.setup();
    const asked = serve();
    renderApp('/sales/invoice-handovers');
    await screen.findByRole('link', { name: 'TTF/2026/03/0001' });
    const number = () => screen.getByLabelText(text.searchNumberLabel);

    await user.type(number(), ' TTF/2026/03 {Enter}');
    const lift = await screen.findByRole('button', {
      name: messages.documentList.removeFilter(`${text.numberLabel}: TTF/2026/03`),
    });
    expect(asked.at(-1)?.get('number')).toBe('TTF/2026/03');
    expect(number()).toHaveFocus();
    expect(number()).toHaveValue('TTF/2026/03');
    // Namanya tetap terbaca sesudah diisi.
    expect(screen.getByText(text.searchNumberLabel)).toBeInTheDocument();

    await user.click(lift);
    await waitFor(() => {
      expect(asked.at(-1)?.has('number')).toBe(false);
    });
    expect(number()).toHaveValue('');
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
