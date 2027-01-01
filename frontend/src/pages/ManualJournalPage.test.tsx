import { act, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';

import type { ManualJournal } from '../lib/api/client';
import { formatDate } from '../lib/dates';
import { messages } from '../lib/messages';
import { cycleText, manualJournals } from '../lib/sourceDocuments';
import { amountText } from '../test/amount';
import { admin, signedInAs } from '../test/auth';
import { manualJournal } from '../test/documents';
import { bpo, cash, salaries } from '../test/fixtures';
import { renderApp } from '../test/renderApp';
import { http, server } from '../test/server';
import { aside, figure } from '../test/sheet';

const text = messages.manualJournals;
const shared = messages.documentForm;
const cycle = cycleText(manualJournals);
const documentId = manualJournal.draft().id;

async function openDetail(journal: ManualJournal) {
  server.use(
    signedInAs(admin),
    http.get('/api/v1/manual-journals/{manualJournalId}', ({ response }) =>
      response(200).json(journal),
    ),
  );
  renderApp(`/finance/manual-journals/${documentId}`);
  await screen.findByRole('heading', {
    name: cycle.detailTitle(journal.number ?? journal.draft_code),
  });
}

function lineRow(account: string): HTMLElement {
  const tr = screen.getByText(account).closest('tr');
  if (tr === null) {
    throw new Error(`no line ${account}`);
  }
  return tr;
}

describe('Detail Jurnal Umum', () => {
  it('memuat Total Debit dan Total Kredit sebagai angka kunci', async () => {
    await openDetail(manualJournal.draft({ total_credit: '1000000' }));

    expect(figure(text.totalDebitLabel)).toHaveTextContent('1.500.000,50');
    expect(figure(text.totalCreditLabel)).toHaveTextContent('1.000.000,00');
  });

  it('mencoret kedua total dokumen yang Dibatalkan', async () => {
    await openDetail(manualJournal.voided());

    for (const label of [text.totalDebitLabel, text.totalCreditLabel]) {
      const total = figure(label);
      expect(total).not.toBeNull();
      expect(within(total ?? document.body).getByRole('deletion')).toHaveTextContent(
        '1.500.000,50',
      );
    }
  });

  it('menampilkan data, setiap baris pada sisinya, dan kedua totalnya', async () => {
    await openDetail(manualJournal.draft({ external_reference: 'PAYROLL-12' }));

    expect(screen.getByText(formatDate('2026-12-10'))).toBeInTheDocument();
    expect(screen.getByText('Gaji Desember')).toBeInTheDocument();
    expect(screen.getByText('PAYROLL-12')).toBeInTheDocument();
    expect(screen.getByText(text.currencyValue('IDR', '1'))).toBeInTheDocument();
    const salary = within(lineRow(shared.refLabel(salaries.code, salaries.name)));
    // The memo reads like the Pusat Biaya's code.
    expect(salary.getByText(bpo.code)).toBeInTheDocument();
    expect(salary.getByText(shared.refLabel(bpo.code, bpo.name))).toBeInTheDocument();
    expect(salary.getAllByText(amountText('1.500.000,50'))).toHaveLength(1);
    const paid = within(lineRow(shared.refLabel(cash.code, cash.name)));
    expect(paid.getByText(amountText('1.500.000,50'))).toBeInTheDocument();
    expect(screen.getByRole('status', { name: text.totalDebitLabel })).toHaveTextContent(
      '1.500.000,50',
    );
    expect(screen.getByRole('status', { name: text.totalCreditLabel })).toHaveTextContent(
      '1.500.000,50',
    );
  });

  it('memuat Entri Jurnal dan Jurnal Pembalik di bawah baris, Jejak Dokumen di samping', async () => {
    await openDetail(manualJournal.voided());

    const column = screen.getByRole('complementary');
    for (const name of [cycle.journalEntryTitle, cycle.reversalTitle]) {
      expect(column).not.toContainElement(screen.getByRole('region', { name }));
    }
    expect(aside().getByRole('region', { name: cycle.trailTitle })).toBeInTheDocument();
  });

  it('melipat Entri Jurnal, yang mengulang barisnya, dan membukanya saat diminta', async () => {
    await openDetail(manualJournal.posted());
    const entry = within(screen.getByRole('region', { name: cycle.journalEntryTitle }));
    const toggle = entry.getByRole('button', { name: messages.journalEntry.showLines });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(entry.queryAllByRole('table')).toHaveLength(0);
    // The Buku Besar is one press away all the same.
    expect(entry.getByRole('link', { name: cycle.ledgerLink })).toBeInTheDocument();

    await userEvent.setup().click(toggle);

    expect(entry.getAllByRole('table')).not.toHaveLength(0);
    expect(entry.getByRole('button', { name: messages.journalEntry.hideLines })).toHaveAttribute(
      'aria-expanded',
      'true',
    );
  });

  it('mencetak baris Entri Jurnal yang terlipat di layar, tanpa tombolnya', async () => {
    await openDetail(manualJournal.posted());
    const entry = within(screen.getByRole('region', { name: cycle.journalEntryTitle }));

    act(() => {
      window.dispatchEvent(new Event('beforeprint'));
    });

    expect(entry.getAllByRole('table')).not.toHaveLength(0);
    expect(
      entry.queryByRole('button', { name: messages.journalEntry.showLines }),
    ).not.toBeInTheDocument();

    act(() => {
      window.dispatchEvent(new Event('afterprint'));
    });
  });
});

describe('Detail Jurnal Umum bertanda', () => {
  const reversal = (status: 'DRAFT' | 'POSTED') => ({
    id: '0190f1d2-0000-7000-8000-00000000a009',
    draft_code: 'DRAFT-0009',
    journal_date: '2027-01-01',
    status,
  });

  it('menyebut bahwa jurnalnya perlu dibalik, juga selagi pembalikannya masih Draf', async () => {
    await openDetail(
      manualJournal.draft({ reverse_next_month: true, reversals: [reversal('DRAFT')] }),
    );

    expect(screen.getByText(text.reverseNextMonthLabel)).toBeInTheDocument();
  });

  it('menyebut sudah dibalik begitu pembalikannya diposting', async () => {
    await openDetail(
      manualJournal.draft({ reverse_next_month: true, reversals: [reversal('POSTED')] }),
    );

    expect(screen.getByText(text.reverseNextMonthDone)).toBeInTheDocument();
    expect(screen.queryByText(text.reverseNextMonthLabel)).not.toBeInTheDocument();
  });

  it('menyebut belum dibalik begitu jurnalnya diposting', async () => {
    await openDetail({
      ...manualJournal.posted({}, { submittedBy: admin, postedBy: admin }),
      reverse_next_month: true,
    });

    expect(screen.getByText(text.reverseNextMonthWaiting)).toBeInTheDocument();
  });

  it('tidak menyebut apa pun bila tidak bertanda', async () => {
    await openDetail(manualJournal.draft());

    expect(screen.queryByText(text.reverseNextMonthHeading)).not.toBeInTheDocument();
  });
});
