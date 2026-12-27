import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';

import type { APBill, APBillFormOptions, APBillInput, ErrorCode } from '../lib/api/client';
import { messages } from '../lib/messages';
import { cycleText, apBills } from '../lib/sourceDocuments';
import { admin, signedInAs } from '../test/auth';
import { typeDate } from '../test/date';
import { apBill } from '../test/documents';
import { bpo, idr, mitra, net14, net30, ppn12, salaries } from '../test/fixtures';
import { renderApp } from '../test/renderApp';
import { chooseOption } from '../test/select';
import { http, server } from '../test/server';

const text = messages.apBills;
const shared = messages.documentForm;
const cycle = cycleText(apBills);

const person = { id: '0190f1d2-0000-7000-8000-0000000c0102', code: 'BUDI', name: 'Budi' };
const pph23Only = {
  id: '0190f1d2-0000-7000-8000-0000000d0023',
  code: 'PPH23',
  name: 'PPh 23 tanpa PPN',
  is_active: true,
};

const formOptions: APBillFormOptions = {
  currency: idr,
  vendors: [
    {
      ...mitra,
      vendor_type: 'COMPANY',
      npwp: '0098765432101000',
      is_pkp: true,
      payment_term: net30,
    },
    { ...person, vendor_type: 'INDIVIDUAL', is_pkp: false, payment_term: net14 },
  ],
  accounts: [salaries],
  tax_codes: [
    { ...ppn12, dpp_numerator: 11, dpp_denominator: 12, ppn_rate: '0.12', pph23_rate: '0.02' },
    { ...pph23Only, dpp_numerator: 1, dpp_denominator: 1, ppn_rate: '0', pph23_rate: '0.02' },
  ],
  cost_centers: [bpo],
};

const serveOptions = http.get('/api/v1/ap-bills/form-options', ({ response }) =>
  response(200).json(formOptions),
);

function serveBill(current: APBill) {
  return http.get('/api/v1/ap-bills/{apBillId}', ({ response }) => response(200).json(current));
}

type User = ReturnType<typeof userEvent.setup>;

const vendorOption = (vendor: { code: string; name: string }) =>
  shared.refLabel(vendor.code, vendor.name);

async function chooseVendor(user: User, vendor: { code: string; name: string }) {
  await chooseOption(user, document.body, text.vendorLabel, vendorOption(vendor));
}

function field(label: string, line = 1): HTMLElement {
  return screen.getByRole('textbox', { name: shared.inLine(label, line) });
}

async function fillLine(user: User, amount: string, taxCode: { code: string; name: string }) {
  await chooseOption(
    user,
    document.body,
    shared.inLine(text.accountLabel, 1),
    shared.refLabel(salaries.code, salaries.name),
  );
  await user.type(field(text.descriptionLabel), 'Jasa pemeliharaan');
  await user.type(field(text.quantityLabel), '1');
  await user.type(field(text.unitPriceLabel), amount);
  await chooseOption(
    user,
    document.body,
    shared.inLine(text.taxCodeLabel, 1),
    shared.refLabel(taxCode.code, taxCode.name),
  );
}

function figure(label: string): string | null {
  return screen.getByLabelText(label).textContent;
}

const dateInput = (label: string) => screen.getByLabelText(label);

async function openNew() {
  const user = userEvent.setup();
  renderApp('/purchasing/bills/new');
  await screen.findByRole('button', { name: shared.save });
  return user;
}

describe('Form Tagihan Vendor', () => {
  it('mengisi tanggal pembukuan dan jatuh tempo dari tanggal tagihan dan Termin, lalu menyimpan nilai persis', async () => {
    const bodies: APBillInput[] = [];
    server.use(
      signedInAs(admin),
      serveOptions,
      http.post('/api/v1/ap-bills', async ({ request, response }) => {
        bodies.push(await request.json());
        return response(201).json(apBill.draft());
      }),
      serveBill(apBill.draft()),
    );
    const user = await openNew();

    await typeDate(user, dateInput(text.billDateLabel), '10/3/2026');
    await chooseVendor(user, mitra);
    expect(dateInput(text.postingDateLabel)).toHaveValue('10 Mar 2026');
    expect(dateInput(text.dueDateLabel)).toHaveValue('9 Apr 2026');
    // Net 14 once the Vendor changes, and again when the bill date moves.
    await chooseVendor(user, person);
    expect(dateInput(text.dueDateLabel)).toHaveValue('24 Mar 2026');
    await typeDate(user, dateInput(text.billDateLabel), '20/3/2026');
    expect(dateInput(text.postingDateLabel)).toHaveValue('20 Mar 2026');
    expect(dateInput(text.dueDateLabel)).toHaveValue('3 Apr 2026');
    // What the User types stays.
    await typeDate(user, dateInput(text.postingDateLabel), '22/3/2026');
    await typeDate(user, dateInput(text.dueDateLabel), '31/3/2026');
    await chooseVendor(user, mitra);
    await typeDate(user, dateInput(text.billDateLabel), '11/3/2026');
    expect(dateInput(text.postingDateLabel)).toHaveValue('22 Mar 2026');
    expect(dateInput(text.dueDateLabel)).toHaveValue('31 Mar 2026');

    await user.type(screen.getByRole('textbox', { name: text.billNumberLabel }), 'INV/2026/031');
    await fillLine(user, '10000000', ppn12);
    expect(figure(text.totalLabel)).toBe('11.100.000,00');
    expect(figure(text.totalPph23Label)).toBe('200.000,00');
    expect(figure(text.netPayableLabel)).toBe('10.900.000,00');

    await user.click(screen.getByRole('button', { name: shared.save }));

    await screen.findByRole('heading', { name: cycle.detailTitle('DRAFT-0001') });
    expect(bodies).toEqual([
      {
        vendor_id: mitra.id,
        vendor_bill_number: 'INV/2026/031',
        bill_date: '2026-03-11',
        posting_date: '2026-03-22',
        due_date: '2026-03-31',
        lines: [
          {
            account_id: salaries.id,
            description: 'Jasa pemeliharaan',
            quantity: '1',
            unit_price: '10000000',
            tax_code_id: ppn12.id,
          },
        ],
      },
    ]);
  });

  it('memotong PPh 23 dua kali tarif untuk Vendor tanpa NPWP dan menolak PPN untuk yang bukan PKP', async () => {
    server.use(signedInAs(admin), serveOptions);
    const user = await openNew();
    await chooseVendor(user, mitra);
    await fillLine(user, '1000000', ppn12);
    expect(figure(text.totalPph23Label)).toBe('20.000,00');

    await chooseVendor(user, person);

    expect(screen.getByText(text.notPkpHelp, { exact: false })).toBeInTheDocument();
    expect(await screen.findByText(text.notPkpTax)).toBeInTheDocument();
    expect(figure(text.totalPph23Label)).toBe('40.000,00');

    await chooseOption(
      user,
      document.body,
      shared.inLine(text.taxCodeLabel, 1),
      shared.refLabel(pph23Only.code, pph23Only.name),
    );
    expect(figure(text.netPayableLabel)).toBe('960.000,00');
    await waitFor(() => {
      expect(screen.queryByText(text.notPkpTax)).not.toBeInTheDocument();
    });
  });

  it('menghitung ulang jatuh tempo Draf yang Vendornya sudah nonaktif saat Vendor diganti', async () => {
    const draft = apBill.draft({
      vendor: { id: '0190f1d2-0000-7000-8000-0000000c0103', code: 'LAMA', name: 'PT Lama' },
    });
    server.use(signedInAs(admin), serveOptions, serveBill(draft));
    const user = userEvent.setup();
    renderApp(`/purchasing/bills/${draft.id}/edit`);
    await screen.findByRole('button', { name: shared.save });
    expect(dateInput(text.dueDateLabel)).toHaveValue('9 Apr 2026');

    await chooseVendor(user, person);

    expect(dateInput(text.dueDateLabel)).toHaveValue('24 Mar 2026');
  });

  it('menaruh penolakan server pada barisnya dan memperingatkan nomor tagihan yang sudah ada', async () => {
    const draft = apBill.draft({
      duplicates: [
        { id: '0190f1d2-0000-7000-8000-00000000b009', draft_code: 'DRAFT-0009', status: 'DRAFT' },
      ],
    });
    const rejected: { field: string; code: ErrorCode; message: string } = {
      field: 'lines.0.account_id',
      code: 'CONTROL_ACCOUNT',
      message: 'Akun 6101 dipetakan ke Utang Usaha, yang diisi otomatis oleh dokumennya',
    };
    server.use(
      signedInAs(admin),
      serveOptions,
      serveBill(draft),
      http.put('/api/v1/ap-bills/{apBillId}', ({ response }) =>
        response(422).json(
          {
            type: 'about:blank',
            title: 'Unprocessable Entity',
            status: 422,
            code: 'VALIDATION_FAILED',
            errors: [rejected],
          },
          { headers: { 'content-type': 'application/problem+json' } },
        ),
      ),
    );
    const user = userEvent.setup();
    renderApp(`/purchasing/bills/${draft.id}/edit`);

    expect(await screen.findByText(text.duplicateTitle)).toBeInTheDocument();
    // Another Vendor's bills of that number are not these.
    await chooseVendor(user, person);
    expect(screen.queryByText(text.duplicateTitle)).not.toBeInTheDocument();
    await chooseVendor(user, mitra);
    await user.click(screen.getByRole('button', { name: shared.save }));

    expect(await screen.findByText(rejected.message)).toBeInTheDocument();
  });
});
