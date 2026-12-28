import { fireEvent, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HttpResponse, http } from 'msw';
import { describe, expect, it, vi } from 'vitest';

import type { Me } from '../lib/api/client';
import { formatLongDate } from '../lib/dates';
import { messages } from '../lib/messages';
import { admin, company, signedInAs } from '../test/auth';
import {
  cashDisbursement,
  cashReceipt,
  creditNote,
  customerPayment,
  salesInvoice,
  vendorPayment,
} from '../test/documents';
import { kopLines } from '../test/print';
import { renderApp } from '../test/renderApp';
import { server } from '../test/server';

const printName = messages.reports.print;

const signatory = {
  signatory_name: 'Budi Santoso',
  signatory_title: 'Manajer Keuangan',
  signing_city: 'Bekasi',
};

/** Every print of a Source Document, each of which is headed by the kop. */
const prints = [
  {
    label: 'Faktur Penjualan',
    page: '/print/sales/invoices',
    api: '/api/v1/sales-invoices',
    document: salesInvoice.posted(),
  },
  {
    label: 'Nota Kredit',
    page: '/print/sales/credit-notes',
    api: '/api/v1/credit-notes',
    document: creditNote.posted(),
  },
  {
    label: 'Penerimaan Pelanggan',
    page: '/print/sales/customer-payments',
    api: '/api/v1/customer-payments',
    document: customerPayment.posted(),
  },
  {
    label: 'Pembayaran Vendor',
    page: '/print/purchasing/payments',
    api: '/api/v1/vendor-payments',
    document: vendorPayment.posted(),
  },
  {
    label: 'Kas Keluar',
    page: '/print/cash-bank/disbursements',
    api: '/api/v1/cash-disbursements',
    document: cashDisbursement.posted(),
  },
  {
    label: 'Kas Masuk',
    page: '/print/cash-bank/receipts',
    api: '/api/v1/cash-receipts',
    document: cashReceipt.posted(),
  },
];

async function open(print: (typeof prints)[number], heading: Partial<Me['company']>) {
  server.use(
    signedInAs({ ...admin, company: { ...company, ...heading } }),
    // Untyped on purpose: one handler serves the same read of every Source Document.
    http.get(`${window.location.origin}${print.api}/:id`, () => HttpResponse.json(print.document)),
  );
  renderApp(`${print.page}/${print.document.id}`);
  // Busy, the button says so in its name too.
  await screen.findByRole('button', { name: new RegExp(printName) });
}

function logo(): HTMLElement | null {
  return within(screen.getByRole('banner')).queryByRole('img', {
    name: messages.companySettings.logoAlt,
  });
}

describe.each(prints)('Kop cetakan $label', (print) => {
  it('memuat logo di versi saat ini, dan Cetak menunggu logonya', async () => {
    const printed = vi.spyOn(window, 'print').mockImplementation(() => undefined);
    const user = userEvent.setup();
    await open(print, { logo_version: 'v-1' });

    expect(logo()).toHaveAttribute('src', '/api/v1/company-settings/logo?v=v-1');
    const waiting = screen.getByRole('button', { name: `${messages.busy} ${printName}` });
    await user.click(waiting);
    expect(printed).not.toHaveBeenCalled();

    fireEvent.load(logo() ?? document.body);
    await user.click(await screen.findByRole('button', { name: printName }));

    expect(printed).toHaveBeenCalledOnce();
  });

  it('tetap dapat dicetak tanpa logo yang gagal dimuat', async () => {
    const printed = vi.spyOn(window, 'print').mockImplementation(() => undefined);
    const user = userEvent.setup();
    await open(print, { logo_version: 'v-1' });

    fireEvent.error(logo() ?? document.body);

    expect(logo()).not.toBeInTheDocument();
    await user.click(await screen.findByRole('button', { name: printName }));
    expect(printed).toHaveBeenCalledOnce();
  });

  it('memuat telepon dan email di bawah alamat', async () => {
    await open(print, { phone: '021-555 0101', email: 'keuangan@jsm.co.id' });

    expect(kopLines()).toEqual([
      company.legal_name,
      messages.reports.printNpwp(company.npwp),
      company.address,
      messages.reports.printPhone('021-555 0101'),
      messages.reports.printEmail('keuangan@jsm.co.id'),
    ]);
    expect(logo()).not.toBeInTheDocument();
  });

  it('tanpa isian baru sama seperti sebelumnya', async () => {
    await open(print, {});

    expect(kopLines()).toEqual([
      company.legal_name,
      messages.reports.printNpwp(company.npwp),
      company.address,
    ]);
    expect(logo()).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: printName })).toBeInTheDocument();
  });
});

const [invoicePrint, creditNotePrint, ...vouchers] = prints;
if (invoicePrint === undefined || creditNotePrint === undefined) {
  throw new Error('no prints');
}

/** The lines of the signature block, top to bottom, without the room left to sign in. */
function signatureLines(): string[] {
  const block = screen.getByRole('region', { name: messages.companySignature.regards });
  return Array.from(block.children, (line) => line.textContent).filter((line) => line !== '');
}

describe.each([invoicePrint, creditNotePrint])('Penanda tangan $label', (print) => {
  const date = print.label === 'Nota Kredit' ? creditNote.posted().document_date : '2026-03-10';

  it('menulis kota dan tanggal dokumen, perusahaan, lalu nama dan jabatannya', async () => {
    await open(print, signatory);

    expect(signatureLines()).toEqual([
      messages.companySignature.signedAt('Bekasi', formatLongDate(date)),
      messages.companySignature.regards,
      company.legal_name,
      'Budi Santoso',
      'Manajer Keuangan',
    ]);
    expect(screen.queryByText(messages.creditNotePrint.preparedBy)).not.toBeInTheDocument();
  });

  it('tanpa kota tidak menulis baris tanggal', async () => {
    await open(print, { signatory_name: 'Budi Santoso' });

    expect(signatureLines()).toEqual([
      messages.companySignature.regards,
      company.legal_name,
      'Budi Santoso',
    ]);
  });
});

describe('Cetakan tanpa penanda tangan', () => {
  it('Faktur Penjualan tetap menutup dengan Hormat kami dan nama perusahaan', async () => {
    await open(invoicePrint, {});

    expect(signatureLines()).toEqual([messages.companySignature.regards, company.legal_name]);
  });

  it('Nota Kredit tetap memakai kolom tanda tangannya', async () => {
    await open(creditNotePrint, {});

    expect(screen.getByText(messages.creditNotePrint.preparedBy)).toBeInTheDocument();
    expect(
      screen.queryByRole('region', { name: messages.companySignature.regards }),
    ).not.toBeInTheDocument();
  });

  it.each(vouchers)('$label tetap memakai kolom tanda tangannya', async (print) => {
    await open(print, signatory);

    expect(
      screen.queryByRole('region', { name: messages.companySignature.regards }),
    ).not.toBeInTheDocument();
    expect(screen.queryByText('Budi Santoso')).not.toBeInTheDocument();
  });
});
