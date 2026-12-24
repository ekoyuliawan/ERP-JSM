// The isian tanggal every form, line, filter and dialog shares, through the pages that hold one.
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { TrialBalance } from '../lib/api/client';
import { messages } from '../lib/messages';
import { reportReader, signedInAs } from '../test/auth';
import { typeDate } from '../test/date';
import { idr } from '../test/fixtures';
import { renderApp } from '../test/renderApp';
import { http, server } from '../test/server';

const text = messages.reports;

const report: TrialBalance = {
  currency: idr,
  date_from: '2026-12-01',
  date_to: '2026-12-24',
  rows: [],
  totals: {
    opening_debit: '0',
    opening_credit: '0',
    debit: '0',
    credit: '0',
    closing_debit: '0',
    closing_credit: '0',
  },
};

const serveReport = http.get('/api/v1/reports/trial-balance', ({ response }) =>
  response(200).json(report),
);

function asked(name: 'date_from' | 'date_to'): string | null {
  return new URLSearchParams(window.location.search).get(name);
}

/** Neraca Saldo, whose two dates are filters kept in the address. */
async function openFilter(search = '') {
  server.use(signedInAs(reportReader), serveReport);
  const user = userEvent.setup();
  renderApp(`/finance/trial-balance${search}`);
  await screen.findByRole('heading', { name: text.trialBalanceTitle });
  return { user, from: screen.getByLabelText(text.dateFromLabel) };
}

describe('Isian tanggal', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 11, 24, 10, 0));
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });

  it('menampilkan tanggal dengan bulan berbahasa Indonesia, apa pun bahasa peramban', async () => {
    const { from } = await openFilter('?date_from=2026-08-23');

    expect(from).toHaveValue('23 Agu 2026');
    expect(from).not.toHaveAttribute('type', 'date');
  });

  it.each([
    ['1/11', '2026-11-01'],
    ['1/12/2025', '2025-12-01'],
    ['01-12-2025', '2025-12-01'],
    ['1.12.25', '2025-12-01'],
    ['1 12 2025', '2025-12-01'],
    ['011126', '2026-11-01'],
    ['01122025', '2025-12-01'],
    ['22 jan', '2027-01-22'],
    ['22 Januari 2026', '2026-01-22'],
    ['5 mei 2026', '2026-05-05'],
    ['5 may 2026', '2026-05-05'],
    ['17 agt 2026', '2026-08-17'],
    ['17 agustus 2026', '2026-08-17'],
    ['17 aug 2026', '2026-08-17'],
    ['3 okt 26', '2026-10-03'],
    ['3 December 2026', '2026-12-03'],
    ['2026-04-02', '2026-04-02'],
    // Without a year, the one that lands nearest today: the turn of the year goes forward,
    ['2 jan', '2027-01-02'],
    ['30/6', '2026-06-30'],
    // and 29 Februari goes to the nearest year that has one.
    ['29/2', '2028-02-29'],
    ['29/2/2024', '2024-02-29'],
  ])('membaca ketikan "%s" sebagai %s', async (typed, date) => {
    const { user, from } = await openFilter();

    await typeDate(user, from, typed);

    await waitFor(() => {
      expect(asked('date_from')).toBe(date);
    });
  });

  it('memilih tahun lalu untuk tanggal akhir tahun yang diketik pada awal tahun', async () => {
    vi.setSystemTime(new Date(2027, 0, 3, 10, 0));
    const { user, from } = await openFilter();

    await typeDate(user, from, '30/12');

    await waitFor(() => {
      expect(asked('date_from')).toBe('2026-12-30');
    });
  });

  it.each([
    '31/2',
    '29/2/2026',
    '1/13',
    '12',
    'besok',
    '1/12/202',
    '22 ja',
    '2026-02-30',
    '1/1/0026',
    '0026-01-01',
  ])(
    'membiarkan ketikan "%s" terlihat, menyebutnya salah, dan tidak mengubah filter',
    async (typed) => {
      const { user, from } = await openFilter('?date_from=2026-03-01');

      await typeDate(user, from, typed);

      expect(from).toHaveValue(typed);
      expect(from).toHaveAttribute('aria-invalid', 'true');
      expect(from).toHaveAccessibleDescription(messages.date.unreadable);
      expect(asked('date_from')).toBe('2026-03-01');
    },
  );

  it('menerima ketikan saat isiannya ditinggalkan dan menghapus filter yang dikosongkan', async () => {
    const { user, from } = await openFilter();

    await user.clear(from);
    await user.type(from, '5/3/2026');
    await user.tab();
    await waitFor(() => {
      expect(asked('date_from')).toBe('2026-03-05');
    });
    expect(from).toHaveValue('5 Mar 2026');

    await user.clear(from);
    await user.tab();
    await waitFor(() => {
      expect(asked('date_from')).toBeNull();
    });
  });

  it('menerima tanggal yang dipilih dari kalender', async () => {
    const { user, from } = await openFilter('?date_from=2026-03-01');

    await user.click(from);
    await user.click(await screen.findByTitle('2026-03-17'));

    await waitFor(() => {
      expect(asked('date_from')).toBe('2026-03-17');
    });
    expect(from).toHaveValue('17 Mar 2026');
  });

  it('membuang ketikan saat hari yang sudah terpilih dipilih lagi di kalender', async () => {
    const { user, from } = await openFilter('?date_from=2026-03-01');

    await user.click(from);
    await user.clear(from);
    await user.type(from, '5/3/2026');
    await user.click(await screen.findByTitle('2026-03-01'));
    expect(from).toHaveValue('1 Mar 2026');
    await user.tab();

    expect(from).toHaveValue('1 Mar 2026');
    expect(asked('date_from')).toBe('2026-03-01');
  });

  it('tidak memunculkan lagi ketikan salah setelah filternya berganti lalu kembali', async () => {
    const { user, from } = await openFilter('?date_from=2026-03-01');
    await typeDate(user, from, 'besok');

    window.history.pushState(null, '', '/finance/trial-balance?date_from=2026-04-01');
    await waitFor(() => {
      expect(from).toHaveValue('1 Apr 2026');
    });
    window.history.back();

    await waitFor(() => {
      expect(asked('date_from')).toBe('2026-03-01');
    });
    await waitFor(() => {
      expect(from).toHaveValue('1 Mar 2026');
    });
    expect(from).not.toHaveAccessibleDescription();
  });

  // The furthest zones either side of UTC, where a date read through a timestamp would move.
  it.each(['Pacific/Kiritimati', 'Pacific/Pago_Pago'])(
    'tidak menggeser tanggal di zona waktu %s',
    async (zone) => {
      vi.stubEnv('TZ', zone);
      const { user, from } = await openFilter('?date_from=2026-03-01');
      expect(from).toHaveValue('1 Mar 2026');

      await typeDate(user, from, '31/3/2026');
      await waitFor(() => {
        expect(asked('date_from')).toBe('2026-03-31');
      });
      await user.click(from);
      await user.click(await screen.findByTitle('2026-03-15'));

      await waitFor(() => {
        expect(asked('date_from')).toBe('2026-03-15');
      });
      expect(from).toHaveValue('15 Mar 2026');
    },
  );
});
