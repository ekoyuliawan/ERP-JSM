import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';

import type { ApprovalSettings } from '../lib/api/client';
import { formatDateTime } from '../lib/dates';
import { messages } from '../lib/messages';
import { admin, settingsReader, signedInAs } from '../test/auth';
import { menuEntry, pagesWithoutData } from '../test/menu';
import { renderApp } from '../test/renderApp';
import { http, server } from '../test/server';
import { answer, leave } from '../test/unsavedChanges';

const text = messages.approvalSettings;
const nav = messages.nav;

const changedAt = '2026-12-01T02:00:00Z';
const off: ApprovalSettings = {
  version: 1,
  required_document_types: [],
  approvable_document_types: [
    'SALES_INVOICE',
    'CUSTOMER_DEPOSIT',
    'CUSTOMER_PAYMENT',
    'CREDIT_NOTE',
    'CUSTOMER_REFUND',
    'OPENING_RECEIVABLE',
    'AP_BILL',
    'VENDOR_DEPOSIT',
    'VENDOR_PAYMENT',
    'OPENING_PAYABLE',
    'CASH_RECEIPT',
    'CASH_DISBURSEMENT',
    'CASH_TRANSFER',
    'MANUAL_JOURNAL',
  ],
  updated_at: changedAt,
  forbid_posting_own_submission: false,
};

function serving(current: ApprovalSettings) {
  return http.get('/api/v1/approval-settings', ({ response }) => response(200).json(current));
}

async function open(current = off) {
  server.use(signedInAs(admin), serving(current), pagesWithoutData);
  const { router } = renderApp('/settings/approvals');
  const user = userEvent.setup();
  const box = await screen.findByRole('checkbox', { name: nav.salesInvoices });
  const bar = within(screen.getByRole('group', { name: messages.documentForm.barLabel }));
  return { user, router, box, save: bar.getByRole('button', { name: text.submit }) };
}

describe('Persetujuan Dokumen', () => {
  it('mengingatkan akibatnya, lalu menyimpan jenis yang dicentang', async () => {
    const sent: unknown[] = [];
    server.use(
      http.put('/api/v1/approval-settings', async ({ request, response }) => {
        const body = await request.json();
        sent.push(body);
        return response(200).json({
          ...off,
          version: 2,
          required_document_types: ['SALES_INVOICE'],
          updated_by: { id: admin.id, email: admin.email, name: admin.name },
        });
      }),
    );
    const { user, box, save } = await open();
    for (const reminder of text.reminders) {
      expect(screen.getByText(reminder)).toBeInTheDocument();
    }
    expect(box).not.toBeChecked();

    await user.click(box);
    await user.click(save);

    expect(await screen.findByText(text.saved)).toBeInTheDocument();
    expect(sent).toEqual([
      {
        version: 1,
        required_document_types: ['SALES_INVOICE'],
        forbid_posting_own_submission: false,
      },
    ]);
    expect(box).toBeChecked();
    expect(
      screen.getByText(text.updatedBy(formatDateTime(changedAt), admin.name)),
    ).toBeInTheDocument();
  });

  it('memperingatkan saat larangan posting ajuan sendiri dinyalakan, lalu menyimpannya', async () => {
    const sent: unknown[] = [];
    server.use(
      http.put('/api/v1/approval-settings', async ({ request, response }) => {
        const body = await request.json();
        sent.push(body);
        return response(200).json({ ...off, version: 2, forbid_posting_own_submission: true });
      }),
    );
    const { user, save } = await open();
    const forbid = screen.getByRole('checkbox', { name: text.forbidOwnPosting });
    expect(forbid).not.toBeChecked();
    expect(screen.queryByText(text.forbidOwnPostingWarning)).not.toBeInTheDocument();

    // What this User may post travels with them, so they are read again once saved.
    let reads = 0;
    server.use(
      http.get('/api/v1/me', ({ response }) => {
        reads += 1;
        return response(200).json(admin);
      }),
    );
    await user.click(forbid);
    expect(screen.getByText(text.forbidOwnPostingWarning)).toBeInTheDocument();
    await user.click(save);

    expect(await screen.findByText(text.saved)).toBeInTheDocument();
    expect(sent).toEqual([
      { version: 1, required_document_types: [], forbid_posting_own_submission: true },
    ]);
    expect(forbid).toBeChecked();
    await waitFor(() => {
      expect(reads).toBeGreaterThan(0);
    });
  });

  it('tidak mengulang peringatan bagi larangan yang sudah menyala', async () => {
    await open({ ...off, forbid_posting_own_submission: true });

    expect(screen.getByRole('checkbox', { name: text.forbidOwnPosting })).toBeChecked();
    expect(screen.queryByText(text.forbidOwnPostingWarning)).not.toBeInTheDocument();
  });

  it('menampilkan setiap jenis per modul menurut urutan menu, dengan saran awal', async () => {
    await open();

    expect(screen.getByText(text.typesHelp)).toBeInTheDocument();
    expect(screen.getByText(text.suggestion)).toBeInTheDocument();
    const modules = within(screen.getByRole('group', { name: text.typesSection }))
      .getAllByRole('group')
      .map((module) => [
        module.getAttribute('aria-label'),
        within(module)
          .getAllByRole('checkbox')
          .map((box) => box.closest('label')?.textContent),
      ]);
    expect(modules).toEqual([
      [
        nav.sales,
        [
          nav.salesInvoices,
          nav.customerDeposits,
          nav.customerPayments,
          nav.creditNotes,
          nav.customerRefunds,
          nav.openingReceivables,
        ],
      ],
      [nav.purchasing, [nav.apBills, nav.vendorDeposits, nav.vendorPayments, nav.openingPayables]],
      [nav.cashAndBank, [nav.cashReceipts, nav.cashDisbursements, nav.cashTransfers]],
      [nav.finance, [nav.manualJournals]],
    ]);
    // Nothing is ticked by itself.
    expect(screen.queryAllByRole('checkbox', { checked: true })).toHaveLength(0);
  });

  it('tidak menghitung centang yang dilepas lalu dipasang lagi sebagai perubahan', async () => {
    const { user, box } = await open({
      ...off,
      required_document_types: ['SALES_INVOICE', 'AP_BILL'],
    });

    await user.click(box);
    expect(screen.queryByText(messages.masterPage.unchanged)).not.toBeInTheDocument();
    await user.click(box);

    expect(screen.getByText(messages.masterPage.unchanged)).toBeInTheDocument();
  });

  it('bertanya sebelum centang yang belum disimpan hilang', async () => {
    const { user, router, box } = await open();

    await user.click(box);
    leave(router, '/settings/company');
    await answer(user, 'stay');

    expect(box).toBeChecked();
    expect(window.location.pathname).toBe('/settings/approvals');
  });

  it('menawarkan Muat ulang bila orang lain sudah mengubahnya', async () => {
    server.use(
      http.put('/api/v1/approval-settings', ({ response }) =>
        response(409).json({
          type: 'about:blank',
          title: 'Conflict',
          status: 409,
          code: 'VERSION_CONFLICT',
        }),
      ),
    );
    const { user, box, save } = await open();

    await user.click(box);
    await user.click(save);

    expect(await screen.findByText(text.conflict)).toBeInTheDocument();
    expect(box).toBeChecked();
  });

  it('ada di menu Pengaturan bagi Administrator saja', async () => {
    await open();
    expect(await menuEntry(nav.settings, nav.approvalSettings)).not.toBeNull();
  });

  it('tertutup bagi User tanpa izinnya, juga yang boleh mengubah Pengaturan Perusahaan', async () => {
    server.use(
      signedInAs({
        ...settingsReader,
        permissions: ['company_settings.read', 'company_settings.update'],
      }),
      pagesWithoutData,
    );
    renderApp('/settings/approvals');

    expect(await screen.findByText(messages.forbidden.title)).toBeInTheDocument();
    expect(await menuEntry(nav.settings, nav.approvalSettings)).toBeNull();
  });
});
