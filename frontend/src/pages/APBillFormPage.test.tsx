import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';

import type {
  APBill,
  APBillFormOptions,
  APBillInput,
  ErrorCode,
  OpenVendorDeposit,
} from '../lib/api/client';
import { messages } from '../lib/messages';
import { cycleText, apBills } from '../lib/sourceDocuments';
import { admin, signedInAs } from '../test/auth';
import { typeDate } from '../test/date';
import { apBill } from '../test/documents';
import { account, bpo, idr, mitra, net14, net30, ppn12, salaries } from '../test/fixtures';
import { renderApp } from '../test/renderApp';
import { chooseOption, chosenIn } from '../test/select';
import { http, server } from '../test/server';

const text = messages.apBills;
const shared = messages.documentForm;
const cycle = cycleText(apBills);

const pph4 = account('2120', 'Utang PPh 4 ayat (2)');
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
  deduction_accounts: [pph4],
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
  // The path also matches the open deposits, which another handler answers.
  return http.get('/api/v1/ap-bills/{apBillId}', ({ params, response }) =>
    params.apBillId === 'open-deposits' ? undefined : response(200).json(current),
  );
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
const bar = () => screen.getByRole('group', { name: shared.barLabel });
const inBar = (label: string) => within(bar()).queryByLabelText(label);
const linesTable = () => screen.getByRole('table', { name: shared.linesTitle });
const taxLane = (line: number) => screen.getByRole('group', { name: text.taxLane(line) });

async function retype(user: User, input: HTMLElement, value: string) {
  await user.clear(input);
  await user.type(input, value);
  await user.tab();
}

async function openNew() {
  const user = userEvent.setup();
  renderApp('/purchasing/bills/new');
  await screen.findByRole('button', { name: shared.save });
  return user;
}

// A bill asks for the Uang Muka of its Vendor; most here have none.
beforeEach(() => {
  server.use(
    http.get('/api/v1/ap-bills/open-deposits', ({ response }) => response(200).json({ items: [] })),
  );
});

describe('Form Tagihan Vendor', () => {
  it('menyimpan tagihan tanpa nomor dengan baris belum lengkap, dan menyebut yang kurang di bilah', async () => {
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
    await user.type(field(text.unitPriceLabel), '1000000');

    expect(
      within(bar()).getByText(`${text.billNumberMissing}; ${shared.incompleteLines([1])}`),
    ).toBeInTheDocument();
    expect(within(bar()).getByText(shared.draftStillSaves)).toBeInTheDocument();
    expect(figure(text.provisionalNetPayableLabel)).toContain('0,00');

    await user.click(screen.getByRole('button', { name: shared.save }));

    await screen.findByRole('heading', { name: cycle.detailTitle('DRAFT-0001') });
    expect(bodies.map(({ vendor_bill_number, lines }) => ({ vendor_bill_number, lines }))).toEqual([
      { vendor_bill_number: '', lines: [{ unit_price: '1000000' }] },
    ]);
  });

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
    expect(figure(text.totalPph23Label)).toBe('-200.000,00');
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
    expect(figure(text.totalPph23Label)).toBe('-20.000,00');

    await chooseVendor(user, person);

    expect(screen.getByText(text.notPkpHelp, { exact: false })).toBeInTheDocument();
    expect(await screen.findByText(text.notPkpTax)).toBeInTheDocument();
    expect(figure(text.totalPph23Label)).toBe('-40.000,00');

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
        {
          id: '0190f1d2-0000-7000-8000-00000000b009',
          draft_code: 'DRAFT-0009',
          status: 'DRAFT',
          kind: 'AP_BILL',
        },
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

    expect(await screen.findByText(text.duplicateUnderField)).toBeInTheDocument();
    // Another Vendor's bills of that number are not these.
    await chooseVendor(user, person);
    expect(screen.queryByText(text.duplicateUnderField)).not.toBeInTheDocument();
    await chooseVendor(user, mitra);
    await user.click(screen.getByRole('button', { name: shared.save }));

    expect(await screen.findByText(rejected.message)).toBeInTheDocument();
  });

  it('memperingatkan PPN dan PPh 23 yang diubah, mengembalikannya ke hitungan, dan mengirim yang diubah', async () => {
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
    await chooseVendor(user, mitra);
    await typeDate(user, dateInput(text.billDateLabel), '10/3/2026');
    await user.type(screen.getByRole('textbox', { name: text.billNumberLabel }), 'INV-1');
    await fillLine(user, '10000000', ppn12);
    expect(field(text.ppnLabel)).toHaveValue('1.100.000,00');
    expect(field(text.pph23Label)).toHaveValue('200.000,00');

    await retype(user, field(text.ppnLabel), '1100001');
    await retype(user, field(text.pph23Label), '0');

    expect(await screen.findByText(text.ppnDiffers('1.100.000,00'))).toBeInTheDocument();
    expect(await screen.findByText(text.pph23Differs('200.000,00'))).toBeInTheDocument();
    expect(figure(text.totalLabel)).toBe('11.100.001,00');
    expect(figure(text.netPayableLabel)).toBe('11.100.001,00');

    await user.click(screen.getByRole('button', { name: shared.inLine(text.restorePph23, 1) }));

    expect(field(text.pph23Label)).toHaveValue('200.000,00');
    expect(field(text.pph23Label)).toHaveFocus();
    expect(screen.queryByText(text.pph23Differs('200.000,00'))).not.toBeInTheDocument();
    expect(figure(text.netPayableLabel)).toBe('10.900.001,00');
    await user.click(
      screen.getByRole('checkbox', { name: shared.inLine(text.ppnCreditableLabel, 1) }),
    );
    await user.click(screen.getByRole('button', { name: shared.save }));

    await screen.findByRole('heading', { name: cycle.detailTitle('DRAFT-0001') });
    expect(bodies.map(({ lines }) => lines[0])).toEqual([
      {
        account_id: salaries.id,
        description: 'Jasa pemeliharaan',
        quantity: '1',
        unit_price: '10000000',
        tax_code_id: ppn12.id,
        ppn_amount: '1100001',
        ppn_creditable: false,
      },
    ]);
  });

  it('menghitung ulang pajak baris saat nilai baris, Kode Pajak, atau Vendor berubah', async () => {
    server.use(signedInAs(admin), serveOptions);
    const user = await openNew();
    await chooseVendor(user, mitra);
    await fillLine(user, '1000000', ppn12);
    const changeBoth = async () => {
      await retype(user, field(text.ppnLabel), '7');
      await retype(user, field(text.pph23Label), '9');
    };

    await changeBoth();
    await retype(user, field(text.unitPriceLabel), '2000000');
    expect(field(text.ppnLabel)).toHaveValue('220.000,00');
    expect(field(text.pph23Label)).toHaveValue('40.000,00');

    await changeBoth();
    await retype(user, field(text.quantityLabel), '2');
    expect(field(text.ppnLabel)).toHaveValue('440.000,00');

    await changeBoth();
    await chooseOption(
      user,
      document.body,
      shared.inLine(text.taxCodeLabel, 1),
      shared.refLabel(pph23Only.code, pph23Only.name),
    );
    expect(field(text.pph23Label)).toHaveValue('80.000,00');
    expect(
      screen.queryByRole('textbox', { name: shared.inLine(text.ppnLabel, 1) }),
    ).not.toBeInTheDocument();

    await retype(user, field(text.pph23Label), '9');
    await chooseVendor(user, person);
    // Twice the rate from a Vendor without NPWP, and a person draws the PPh 21 warning.
    expect(field(text.pph23Label)).toHaveValue('160.000,00');
    expect(await screen.findByText(text.pph23Individual)).toBeInTheDocument();
  });

  it('menolak pajak yang bukan rupiah penuh atau PPh 23 di atas Jumlah baris', async () => {
    server.use(signedInAs(admin), serveOptions);
    const user = await openNew();
    await chooseVendor(user, mitra);
    await fillLine(user, '1000', ppn12);

    await retype(user, field(text.ppnLabel), '1,5');
    await retype(user, field(text.pph23Label), '1001');
    await user.click(screen.getByRole('button', { name: shared.save }));

    expect(await screen.findByText(text.taxWholeUnit)).toBeInTheDocument();
    expect(await screen.findByText(text.pph23OverLine)).toBeInTheDocument();
  });

  it('membuka Baris pengurang hanya saat diisi, menguranginya dari Utang ke Vendor, dan mengirimnya', async () => {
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
    await chooseVendor(user, mitra);
    await typeDate(user, dateInput(text.billDateLabel), '10/3/2026');
    await user.type(screen.getByRole('textbox', { name: text.billNumberLabel }), 'INV-1');
    await fillLine(user, '1000000', ppn12);
    expect(screen.queryByRole('rowgroup', { name: text.deductionsTitle })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: text.addDeduction }));
    expect(
      screen.getByRole('combobox', { name: shared.inLine(text.deductionAccountLabel, 1) }),
    ).toHaveFocus();
    // Its isian is as narrow as the column: empty, it shows the column's name, and keeps its own.
    const costCenter = screen.getByRole('combobox', {
      name: shared.inLine(text.deductionCostCenterLabel, 1),
    });
    expect(
      costCenter.closest('.ant-select')?.querySelector('.ant-select-placeholder'),
    ).toHaveTextContent(new RegExp(`^${text.costCenterLabel}$`));
    await chooseOption(
      user,
      document.body,
      shared.inLine(text.deductionAccountLabel, 1),
      shared.refLabel(pph4.code, pph4.name),
    );
    await user.type(field(text.deductionDescriptionLabel), 'PPh 4 ayat (2)');
    await user.type(field(text.deductionAmountLabel), '100000');

    expect(figure(text.totalDeductionsLabel)).toBe('-100.000,00');
    expect(figure(text.netPayableLabel)).toBe('990.000,00');
    await user.click(screen.getByRole('button', { name: text.removeDeduction(1) }));
    expect(figure(text.netPayableLabel)).toBe('1.090.000,00');
    expect(screen.getByText(text.deductionRemoved(1))).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: shared.undo }));
    expect(figure(text.netPayableLabel)).toBe('990.000,00');
    await user.click(screen.getByRole('button', { name: shared.save }));

    await screen.findByRole('heading', { name: cycle.detailTitle('DRAFT-0001') });
    expect(bodies.map(({ deductions }) => deductions)).toEqual([
      [{ account_id: pph4.id, description: 'PPh 4 ayat (2)', amount: '100000' }],
    ]);
  });

  it('membuka Draf yang pajaknya diubah dengan peringatannya', async () => {
    const [line] = apBill.draft().lines;
    if (line === undefined) {
      throw new Error('the fixture has a line');
    }
    const draft = apBill.draft({
      lines: [{ ...line, ppn_amount: '1100001', ppn_overridden: true }],
      deductions: [
        { incomplete: false, line_no: 1, description: 'Retensi', account: pph4, amount: '100000' },
      ],
      total_deductions: '100000',
    });
    server.use(signedInAs(admin), serveOptions, serveBill(draft));
    const user = userEvent.setup();
    renderApp(`/purchasing/bills/${draft.id}/edit`);
    await screen.findByRole('button', { name: shared.save });

    expect(field(text.ppnLabel)).toHaveValue('1.100.001,00');
    expect(
      await screen.findByText(text.ppnDiffers('1.100.000,00'), {}, { timeout: 3000 }),
    ).toBeInTheDocument();
    expect(field(text.deductionAmountLabel)).toHaveValue('100.000,00');
    expect(figure(text.netPayableLabel)).toBe('10.800.001,00');
    await user.click(screen.getByRole('button', { name: shared.inLine(text.restorePpn, 1) }));
    expect(figure(text.netPayableLabel)).toBe('10.800.000,00');
  });

  it('mempertahankan pajak yang diubah selama nilai barisnya tetap', async () => {
    server.use(signedInAs(admin), serveOptions);
    const user = await openNew();
    await chooseVendor(user, mitra);
    await fillLine(user, '1000000', ppn12);
    await retype(user, field(text.ppnLabel), '110001');

    // The same value written another way.
    await user.type(field(text.unitPriceLabel), '0');
    expect(field(text.ppnLabel)).toHaveValue('110.001,00');
    await retype(user, field(text.unitPriceLabel), '2000000');
    expect(field(text.ppnLabel)).toHaveValue('220.000,00');
    expect(figure(text.ppnLabel)).toBe('220.000,00');
  });

  it('memperlakukan isian pajak sebagai bagian barisnya dari keyboard, juga saat ada Baris pengurang', async () => {
    server.use(signedInAs(admin), serveOptions);
    const user = await openNew();
    await chooseVendor(user, mitra);
    await fillLine(user, '1000000', ppn12);
    await user.click(screen.getByRole('button', { name: text.addDeduction }));
    const removeSecond = () => screen.queryByRole('button', { name: shared.removeLine(2) });

    // Enter past the last isian of the last line adds a line, not a step into the deductions.
    field(text.pph23Label).focus();
    await user.keyboard('{Enter}');
    expect(removeSecond()).toBeInTheDocument();

    field(text.pph23Label).focus();
    await user.keyboard('{Alt>}{Delete}{/Alt}');
    expect(screen.getByText(shared.lineRemoved(1))).toBeInTheDocument();
    expect(removeSecond()).not.toBeInTheDocument();
  });

  it('mengirim Faktur Pajak yang diisi, dan meminta keduanya bila satu diisi', async () => {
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
    await chooseVendor(user, mitra);
    await user.type(screen.getByLabelText(text.billNumberLabel), 'INV/1');
    await fillLine(user, '1000000', ppn12);
    await user.type(screen.getByLabelText(text.taxInvoiceNumberLabel), '040026000000');

    await user.click(screen.getByRole('button', { name: shared.save }));

    expect(await screen.findByText(text.taxInvoiceNumberInvalid)).toBeInTheDocument();
    expect(dateInput(text.taxInvoiceDateLabel)).toHaveAccessibleDescription(messages.date.required);
    expect(bodies).toEqual([]);

    await user.type(screen.getByLabelText(text.taxInvoiceNumberLabel), '12345');
    await typeDate(user, dateInput(text.taxInvoiceDateLabel), '11/3/2026');
    await user.click(screen.getByRole('button', { name: shared.save }));

    await expect.poll(() => bodies).toHaveLength(1);
    expect(bodies[0]).toMatchObject({
      tax_invoice_number: '04002600000012345',
      tax_invoice_date: '2026-03-11',
    });
  });

  it('meminta tanggal yang diganti bagi Faktur Pajak Pengganti di Draf, dan mengirimnya', async () => {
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
    await chooseVendor(user, mitra);
    await user.type(screen.getByLabelText(text.billNumberLabel), 'INV/1');
    await fillLine(user, '1000000', ppn12);
    expect(screen.queryByLabelText(text.taxInvoiceFirstDateLabel)).not.toBeInTheDocument();

    await user.type(screen.getByLabelText(text.taxInvoiceNumberLabel), '04012600000012345');
    await typeDate(user, dateInput(text.taxInvoiceDateLabel), '3/4/2026');
    await typeDate(user, dateInput(text.taxInvoiceFirstDateLabel), '12/3/2026');
    await user.click(screen.getByRole('button', { name: shared.save }));

    await expect.poll(() => bodies).toHaveLength(1);
    expect(bodies[0]).toMatchObject({
      tax_invoice_number: '04012600000012345',
      tax_invoice_date: '2026-04-03',
      tax_invoice_first_date: '2026-03-12',
    });
  });

  it('menanyakan tanggal yang diganti menurut Draf yang tersimpan, juga bila Ajukan ditolak', async () => {
    const held = apBill.draft({
      tax_invoice: {
        number: '04002600000012345',
        date: '2026-03-11',
        first_date: '2026-03-11',
        recorded_at: '2026-03-11T03:00:00Z',
        recorded_by: { id: admin.id, email: admin.email, name: admin.name },
      },
    });
    server.use(
      signedInAs(admin),
      serveOptions,
      serveBill(held),
      // Saved without its Faktur Pajak, then refused on Ajukan.
      http.put('/api/v1/ap-bills/{apBillId}', ({ response }) => response(200).json(apBill.draft())),
      http.post('/api/v1/ap-bills/{apBillId}/submit', ({ response }) =>
        response(422).json(
          {
            type: 'about:blank',
            title: 'Unprocessable Entity',
            status: 422,
            code: 'VALIDATION_FAILED',
            errors: [{ field: 'vendor_bill_number', message: 'sudah dipakai' }],
          },
          { headers: { 'content-type': 'application/problem+json' } },
        ),
      ),
    );
    const user = userEvent.setup();
    renderApp(`/purchasing/bills/${held.id}/edit`);
    const numberInput = () => screen.getByLabelText(text.taxInvoiceNumberLabel);
    await screen.findByRole('button', { name: shared.saveAndSubmit });
    await user.clear(numberInput());
    await user.clear(dateInput(text.taxInvoiceDateLabel));
    await user.click(screen.getByRole('button', { name: shared.saveAndSubmit }));
    await screen.findByText('sudah dipakai');

    await user.type(numberInput(), '04012600000012345');

    expect(screen.getByLabelText(text.taxInvoiceFirstDateLabel)).toBeInTheDocument();
  });

  it('membuang penolakan Faktur Pajak begitu isian pasangannya dikosongkan', async () => {
    server.use(signedInAs(admin), serveOptions);
    const user = await openNew();
    const numberInput = () => screen.getByLabelText(text.taxInvoiceNumberLabel);
    await user.type(numberInput(), '04002600000012345');
    await user.click(screen.getByRole('button', { name: shared.save }));
    await waitFor(() => {
      expect(dateInput(text.taxInvoiceDateLabel)).toHaveAccessibleDescription(
        messages.date.required,
      );
    });

    await user.clear(numberInput());

    await waitFor(() => {
      expect(dateInput(text.taxInvoiceDateLabel)).toBeValid();
    });

    await typeDate(user, dateInput(text.taxInvoiceDateLabel), '11/3/2026');
    await user.click(screen.getByRole('button', { name: shared.save }));
    expect(await screen.findByText(text.taxInvoiceNumberRequired)).toBeInTheDocument();

    await user.clear(dateInput(text.taxInvoiceDateLabel));
    await user.tab();

    await waitFor(() => {
      expect(screen.queryByText(text.taxInvoiceNumberRequired)).not.toBeInTheDocument();
    });
  });

  it('menandai tanggal yang salah ketik begitu ditinggalkan, tanpa Enter', async () => {
    server.use(signedInAs(admin), serveOptions);
    const user = await openNew();
    const due = dateInput(text.dueDateLabel);

    // Tab commits the date and leaves it in one go.
    await user.type(due, 'abc');
    await user.tab();

    await waitFor(() => {
      expect(due).toBeInvalid();
    });
  });

  it('tidak menandai Tanggal Faktur Pajak yang belum diisi sebelum disimpan', async () => {
    server.use(signedInAs(admin), serveOptions);
    const user = await openNew();
    const number = screen.getByLabelText(text.taxInvoiceNumberLabel);

    await user.type(number, '0400');
    // Left for somewhere else, without going through the date.
    await user.click(screen.getByRole('heading', { name: text.newTitle }));

    await waitFor(() => {
      expect(number).toBeInvalid();
    });
    expect(dateInput(text.taxInvoiceDateLabel)).toBeValid();
  });

  it('memindahkan fokus ke isian Faktur Pajak yang salah sebelum Catatan di bawahnya', async () => {
    server.use(
      signedInAs(admin),
      serveOptions,
      serveBill(apBill.draft()),
      http.put('/api/v1/ap-bills/{apBillId}', ({ response }) =>
        response(422).json(
          {
            type: 'about:blank',
            title: 'Validation failed',
            status: 422,
            code: 'VALIDATION_FAILED',
            errors: [
              { field: 'notes', message: 'terlalu panjang' },
              { field: 'tax_invoice_number', message: 'sudah dicatat pada dokumen Pembelian lain' },
            ],
          },
          { headers: { 'Content-Type': 'application/problem+json' } },
        ),
      ),
    );
    const user = userEvent.setup();
    renderApp(`/purchasing/bills/${apBill.draft().id}/edit`);
    await user.click(await screen.findByRole('button', { name: shared.save }));

    await waitFor(() => {
      expect(screen.getByLabelText(text.taxInvoiceNumberLabel)).toHaveFocus();
    });
  });

  it('melipatnya di balik Lainnya, yang terbuka saat isiannya difokus dan bertanda bila terisi', async () => {
    server.use(signedInAs(admin), serveOptions);
    const user = await openNew();
    const more = screen.getByRole('button', { name: shared.moreFields });
    expect(more).toHaveAttribute('aria-expanded', 'false');
    expect(within(more).queryByRole('img', { name: shared.notesFilled })).not.toBeInTheDocument();

    await user.click(more);

    const number = screen.getByLabelText(text.taxInvoiceNumberLabel);
    expect(number).toHaveFocus();
    expect(more).toHaveAttribute('aria-expanded', 'true');
    await user.type(number, '1');
    expect(screen.getByRole('img', { name: shared.notesFilled })).toBeInTheDocument();
  });

  it('membuka Draf dengan Faktur Pajaknya', async () => {
    server.use(
      signedInAs(admin),
      serveOptions,
      serveBill(
        apBill.draft({
          tax_invoice: {
            number: '04002600000012345',
            date: '2026-03-11',
            first_date: '2026-03-11',
            recorded_at: '2026-03-11T03:00:00Z',
            recorded_by: { id: admin.id, email: admin.email, name: admin.name },
          },
        }),
      ),
    );
    renderApp(`/purchasing/bills/${apBill.draft().id}/edit`);
    await screen.findByRole('button', { name: shared.save });

    expect(screen.getByLabelText(text.taxInvoiceNumberLabel)).toHaveValue('04002600000012345');
    expect(dateInput(text.taxInvoiceDateLabel)).toHaveValue('11 Mar 2026');
  });
});

const deposit: OpenVendorDeposit = {
  id: '0190f1d2-0000-7000-8000-00000000b401',
  number: 'UMV/2026/03/0001',
  vendor_bill_number: 'DP/2026/007',
  description: 'Uang muka jasa pemeliharaan',
  posting_date: '2026-03-01',
  amount: '30000000',
  ppn_amount: '3300000',
  pph23_amount: '600000',
  remaining: '30000000',
  remaining_ppn: '3300000',
  remaining_pph23: '600000',
  paid_on: '2026-03-05',
};
const unpaid: OpenVendorDeposit = {
  id: '0190f1d2-0000-7000-8000-00000000b402',
  number: 'UMV/2026/03/0002',
  vendor_bill_number: 'DP/2026/008',
  description: 'Uang muka bahan',
  posting_date: '2026-03-02',
  amount: '5000000',
  ppn_amount: '0',
  pph23_amount: '0',
  remaining: '5000000',
  remaining_ppn: '0',
  remaining_pph23: '0',
};

const serveDeposits = (items: OpenVendorDeposit[]) =>
  http.get('/api/v1/ap-bills/open-deposits', ({ response }) => response(200).json({ items }));

const openDeposits = async (user: User, available: string) =>
  user.click(await screen.findByRole('button', { name: text.openDeposits(available) }));
const deductBox = (number: string) =>
  screen.getByRole('checkbox', { name: text.deductDeposit(number) });
const deductedAmount = () =>
  screen.getByRole('textbox', { name: text.depositAmountOf(deposit.number) });

describe('Form Tagihan Vendor: kisi, jalur pajak, dan bilah bawah', () => {
  it('menaruh pajak tiap baris di jalur bernama barisnya, dan menandai sel Kode Pajak yang pajaknya diubah', async () => {
    server.use(signedInAs(admin), serveOptions);
    const user = await openNew();
    await chooseVendor(user, mitra);
    await fillLine(user, '10000000', ppn12);

    expect(
      within(taxLane(1)).getByRole('textbox', { name: shared.inLine(text.ppnLabel, 1) }),
    ).toHaveValue('1.100.000,00');
    expect(screen.queryByRole('img', { name: text.ppnDiffersOnLine(1) })).not.toBeInTheDocument();
    expect(within(bar()).queryByText(text.ppnDiffersOnLine(1))).not.toBeInTheDocument();

    await retype(user, field(text.ppnLabel), '1100001');

    expect(await screen.findByRole('img', { name: text.ppnDiffersOnLine(1) })).toBeInTheDocument();
    expect(within(bar()).getByText(text.ppnDiffersOnLine(1))).toBeInTheDocument();

    await retype(user, field(text.pph23Label), '1');
    expect(within(bar()).getByText(text.pph23DiffersOnLine(1))).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: shared.inLine(text.restorePpn, 1) }));
    expect(screen.queryByRole('img', { name: text.ppnDiffersOnLine(1) })).not.toBeInTheDocument();
  });

  it('menyebut jumlah baris yang pajaknya berbeda bila lebih dari satu', async () => {
    const [line] = apBill.draft().lines;
    if (line === undefined) {
      throw new Error('the fixture has a line');
    }
    const changed = { ...line, ppn_amount: '1100001', ppn_overridden: true };
    const draft = apBill.draft({ lines: [changed, { ...changed, line_no: 2 }] });
    server.use(signedInAs(admin), serveOptions, serveBill(draft));
    renderApp(`/purchasing/bills/${draft.id}/edit`);
    await screen.findByRole('button', { name: shared.save });

    expect(await within(bar()).findByText(text.ppnDiffersOnLines(2))).toBeInTheDocument();
  });

  it('menaruh Baris pengurang di kisi yang sama, di bawah judulnya, dengan panah dan Alt Delete sendiri', async () => {
    server.use(signedInAs(admin), serveOptions);
    const user = await openNew();
    await chooseVendor(user, mitra);
    await fillLine(user, '1000000', ppn12);

    await user.click(screen.getByRole('button', { name: text.addDeduction }));
    await user.click(screen.getByRole('button', { name: text.addDeduction }));

    const rows = within(linesTable()).getByRole('rowgroup', { name: text.deductionsTitle });
    expect(
      within(rows).getByRole('columnheader', { name: new RegExp(text.deductionAmountLabel) }),
    ).toBeInTheDocument();
    expect(within(rows).getAllByRole('button', { name: /Hapus baris pengurang/ })).toHaveLength(2);
    const amount = (no: number) =>
      screen.getByRole('textbox', { name: shared.inLine(text.deductionAmountLabel, no) });

    await user.click(amount(2));
    await user.keyboard('{Alt>}{ArrowUp}{/Alt}');
    expect(amount(1)).toHaveFocus();
    await user.keyboard('{Alt>}{Delete}{/Alt}');
    expect(screen.getByText(text.deductionRemoved(1))).toBeInTheDocument();
    expect(within(rows).getAllByRole('button', { name: /Hapus baris pengurang/ })).toHaveLength(1);
  });

  it('menampilkan di bilah hanya angka yang dipakai, dengan yang mengurangi bertanda minus', async () => {
    server.use(signedInAs(admin), serveOptions);
    const user = await openNew();
    await chooseVendor(user, mitra);

    expect(inBar(text.subtotalLabel)).toBeInTheDocument();
    expect(inBar(text.totalLabel)).toBeInTheDocument();
    expect(inBar(text.netPayableLabel)).toBeInTheDocument();
    for (const unused of [
      text.ppnLabel,
      text.totalPph23Label,
      text.totalDeductionsLabel,
      text.totalDepositLabel,
    ]) {
      expect(inBar(unused)).not.toBeInTheDocument();
    }

    await fillLine(user, '1000000', ppn12);
    await user.click(screen.getByRole('button', { name: text.addDeduction }));
    await chooseOption(
      user,
      document.body,
      shared.inLine(text.deductionAccountLabel, 1),
      shared.refLabel(pph4.code, pph4.name),
    );
    await user.type(field(text.deductionDescriptionLabel), 'PPh 4 ayat (2)');
    await user.type(field(text.deductionAmountLabel), '100000');

    expect(figure(text.ppnLabel)).toBe('110.000,00');
    expect(figure(text.totalPph23Label)).toBe('-20.000,00');
    expect(figure(text.totalDeductionsLabel)).toBe('-100.000,00');
    expect(inBar(text.totalDppLabel)).not.toBeInTheDocument();
    expect(screen.queryByText(text.previewHelp)).not.toBeInTheDocument();
  });

  it('menaruh penolakan nomor tagihan di isiannya, dengan tautan ke tagihan yang memakainya', async () => {
    const holder = {
      id: '0190f1d2-0000-7000-8000-00000000b009',
      draft_code: 'DRAFT-0009',
      number: 'TV/2026/03/0001',
      status: 'POSTED' as const,
      kind: 'AP_BILL' as const,
    };
    const draft = apBill.draft({ duplicates: [holder] });
    const taken = 'No. tagihan Vendor INV/1 sudah dipakai TV/2026/03/0001';
    server.use(
      signedInAs(admin),
      serveOptions,
      serveBill(draft),
      http.put('/api/v1/ap-bills/{apBillId}', ({ response }) => response(200).json(draft)),
      http.post('/api/v1/ap-bills/{apBillId}/submit', ({ response }) =>
        response(422).json(
          {
            type: 'about:blank',
            title: 'Unprocessable Entity',
            status: 422,
            code: 'VALIDATION_FAILED',
            errors: [{ field: 'vendor_bill_number', message: taken }],
          },
          { headers: { 'content-type': 'application/problem+json' } },
        ),
      ),
    );
    const user = userEvent.setup();
    renderApp(`/purchasing/bills/${draft.id}/edit`);
    await user.click(await screen.findByRole('button', { name: shared.saveAndSubmit }));

    const number = screen.getByRole('textbox', { name: text.billNumberLabel });
    await waitFor(() => {
      expect(number).toHaveFocus();
    });
    expect(number).toHaveAccessibleDescription(taken);
    expect(screen.getByRole('link', { name: /TV\/2026\/03\/0001/ })).toHaveAttribute(
      'href',
      `/purchasing/bills/${holder.id}`,
    );
  });

  it('menyebut tagihan bernomor sama tanpa tautan bila User tidak boleh membacanya', async () => {
    const draft = apBill.draft({
      duplicates: [
        {
          id: '0190f1d2-0000-7000-8000-00000000b00a',
          draft_code: 'DRAFT-0010',
          status: 'DRAFT',
          kind: 'VENDOR_DEPOSIT',
        },
      ],
    });
    server.use(
      signedInAs({
        ...admin,
        permissions: admin.permissions.filter((each) => each !== 'vendor_deposit.read'),
      }),
      serveOptions,
      serveBill(draft),
    );
    renderApp(`/purchasing/bills/${draft.id}/edit`);

    expect(await screen.findByText(/DRAFT-0010/)).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /DRAFT-0010/ })).not.toBeInTheDocument();
  });
});

describe('Form Tagihan Vendor yang dibuka untuk satu Vendor', () => {
  const openFor = async (vendorId: string) => {
    server.use(signedInAs(admin), serveOptions);
    const user = userEvent.setup();
    renderApp(`/purchasing/bills/new?vendor_id=${vendorId}`);
    await screen.findByRole('button', { name: shared.save });
    return user;
  };

  it('sudah berisi Vendor dan Jatuh tempo menurut Terminnya, yang tetap mengikuti', async () => {
    const user = await openFor(mitra.id);

    expect(chosenIn(text.vendorLabel)).toHaveTextContent(mitra.name);
    expect(dateInput(text.dueDateLabel)).not.toHaveValue('');
    await typeDate(user, dateInput(text.billDateLabel), '20/3/2026');
    expect(dateInput(text.dueDateLabel)).toHaveValue('19 Apr 2026');
  });

  it('mengabaikan Vendor yang tidak ditawarkan form', async () => {
    await openFor('0190f1d2-0000-7000-8000-00000000dead');

    expect(chosenIn(text.vendorLabel)).not.toHaveTextContent(messages.unknownChoice);
    expect(dateInput(text.dueDateLabel)).toHaveValue('');
  });
});

describe('Potong uang muka di Form Tagihan Vendor', () => {
  it('memilih uang muka Vendor, mengubah nilainya, meringkasnya, dan mengirimnya', async () => {
    const bodies: APBillInput[] = [];
    server.use(
      signedInAs(admin),
      serveOptions,
      serveDeposits([deposit, unpaid]),
      http.post('/api/v1/ap-bills', async ({ request, response }) => {
        bodies.push(await request.json());
        return response(201).json(apBill.draft());
      }),
      serveBill(apBill.draft()),
    );
    const user = await openNew();
    await typeDate(user, dateInput(text.billDateLabel), '10/3/2026');
    await chooseVendor(user, mitra);
    await fillLine(user, '100000000', ppn12);
    await user.type(screen.getByRole('textbox', { name: text.billNumberLabel }), 'INV/2026/031');

    // Said in the bar while none is deducted; the section opens with what can be deducted.
    expect(await within(bar()).findByText(text.depositsUndeductedShort)).toBeInTheDocument();
    expect(screen.queryByRole('group', { name: text.depositsTitle })).not.toBeInTheDocument();
    await openDeposits(user, '30.000.000,00');
    await screen.findByRole('group', { name: text.depositsTitle });
    expect(screen.getByText(text.depositsUndeducted)).toBeInTheDocument();
    expect(deductBox(unpaid.number)).toBeDisabled();
    expect(screen.getByText(text.depositUnpaid)).toBeInTheDocument();

    await user.click(deductBox(deposit.number));
    expect(deductedAmount()).toHaveValue('30.000.000,00');
    expect(screen.queryByText(text.depositsUndeducted)).not.toBeInTheDocument();
    // 111.000.000 − 2.000.000 − 30.000.000 − 3.300.000 + 600.000
    expect(figure(text.netPayableLabel)).toContain('76.300.000,00');

    await retype(user, deductedAmount(), '10000000');
    expect(figure(text.totalDepositLabel)).toBe('-10.000.000,00');
    expect(figure(text.totalDepositPpnLabel)).toBe('-1.100.000,00');
    // The bill's 2.000.000 less the 200.000 the deposit already withheld.
    expect(figure(text.totalPph23Label)).toBe('-1.800.000,00');
    expect(figure(text.netPayableLabel)).toContain('98.100.000,00');

    await user.click(screen.getByRole('button', { name: shared.save }));
    await waitFor(() => {
      expect(bodies).toHaveLength(1);
    });
    expect(bodies[0]?.deposits).toEqual([{ vendor_deposit_id: deposit.id, amount: '10000000' }]);
  });

  it('melepas uang muka yang dipilih saat Vendor diganti, dan tidak menawarkan yang belum lunas pada tanggal pembukuan', async () => {
    server.use(signedInAs(admin), serveOptions, serveDeposits([deposit]));
    const user = await openNew();
    await typeDate(user, dateInput(text.billDateLabel), '3/3/2026');
    await chooseVendor(user, mitra);
    await openDeposits(user, '0,00');
    await screen.findByRole('group', { name: text.depositsTitle });
    // Booked on 3 March, before the deposit was paid.
    expect(deductBox(deposit.number)).toBeDisabled();
    expect(screen.getByText(text.depositPaidAfter('5 Mar 2026'))).toBeInTheDocument();
    expect(screen.queryByText(text.depositsUndeducted)).not.toBeInTheDocument();

    await typeDate(user, dateInput(text.postingDateLabel), '10/3/2026');
    await user.click(deductBox(deposit.number));
    expect(deductedAmount()).toHaveValue('30.000.000,00');
    await chooseVendor(user, person);
    await chooseVendor(user, mitra);
    await screen.findByRole('group', { name: text.depositsTitle });
    expect(deductBox(deposit.number)).not.toBeChecked();
  });
});

describe('Form Tagihan Vendor: bagian uang muka dan jalur pajak pada Draf', () => {
  it('tetap terbuka, dengan fokus di kotaknya, saat uang muka terakhir Draf dilepas', async () => {
    const draft = apBill.draft({
      deposits: [
        {
          vendor_deposit_id: deposit.id,
          number: deposit.number,
          vendor_bill_number: deposit.vendor_bill_number,
          amount: '1000000',
          ppn_amount: '110000',
          pph23_amount: '20000',
        },
      ],
    });
    server.use(signedInAs(admin), serveOptions, serveDeposits([deposit]), serveBill(draft));
    const user = userEvent.setup();
    renderApp(`/purchasing/bills/${draft.id}/edit`);
    await screen.findByRole('group', { name: text.depositsTitle });

    await user.click(deductBox(deposit.number));

    expect(screen.getByRole('group', { name: text.depositsTitle })).toBeInTheDocument();
    expect(deductBox(deposit.number)).toHaveFocus();
  });

  it('membawa fokus ke uang muka yang sudah terpilih saat tombolnya ditekan lagi', async () => {
    server.use(signedInAs(admin), serveOptions, serveDeposits([unpaid, deposit]));
    const user = await openNew();
    await typeDate(user, dateInput(text.billDateLabel), '10/3/2026');
    await chooseVendor(user, mitra);
    await openDeposits(user, '30.000.000,00');
    await user.click(deductBox(deposit.number));

    await openDeposits(user, '30.000.000,00');

    expect(screen.getByRole('group', { name: text.depositsTitle })).toContainElement(
      document.activeElement instanceof HTMLElement ? document.activeElement : null,
    );
  });

  it('tidak menampilkan angka uang muka yang nol di bilah', async () => {
    const paid = { ...unpaid, paid_on: '2026-03-05' };
    server.use(signedInAs(admin), serveOptions, serveDeposits([paid]));
    const user = await openNew();
    await typeDate(user, dateInput(text.billDateLabel), '10/3/2026');
    await chooseVendor(user, mitra);
    await openDeposits(user, '5.000.000,00');
    await user.click(deductBox(paid.number));

    expect(inBar(text.totalDepositLabel)).toBeInTheDocument();
    expect(inBar(text.totalDepositPpnLabel)).not.toBeInTheDocument();
  });

  it('meminta Kuantitas dan Harga satuan, bukan menyebut tanpa pajak, selagi pajaknya belum bisa dihitung', async () => {
    server.use(signedInAs(admin), serveOptions);
    const user = await openNew();
    await chooseVendor(user, mitra);
    expect(within(taxLane(1)).getByText(text.noLineTax)).toBeInTheDocument();

    await chooseOption(
      user,
      document.body,
      shared.inLine(text.taxCodeLabel, 1),
      shared.refLabel(ppn12.code, ppn12.name),
    );

    expect(within(taxLane(1)).getByText(text.lineTaxNeedsAmount)).toBeVisible();
    expect(within(taxLane(1)).queryByText(text.noLineTax)).not.toBeInTheDocument();
  });
});

describe('Form Tagihan Vendor: pesan atas isian yang diisi form', () => {
  it('menghilangkan pesan Jatuh tempo kosong begitu Termin Vendor mengisinya', async () => {
    server.use(signedInAs(admin), serveOptions);
    const user = await openNew();
    await retype(user, dateInput(text.billDateLabel), '10/3/2026');
    await user.click(screen.getByRole('button', { name: shared.save }));
    await waitFor(() => {
      expect(dateInput(text.dueDateLabel)).toHaveAccessibleDescription(messages.date.required);
    });

    const [vendor] = formOptions.vendors;
    if (vendor === undefined) {
      throw new Error('no vendor offered');
    }
    await chooseVendor(user, vendor);

    expect(dateInput(text.dueDateLabel)).not.toHaveValue('');
    await waitFor(() => {
      expect(dateInput(text.dueDateLabel)).toBeValid();
    });
  });

  it('menghilangkan pesan atas PPN yang salah ketik begitu Kode Pajak lain menghitungnya lagi', async () => {
    server.use(signedInAs(admin), serveOptions);
    const user = await openNew();
    const [vendor] = formOptions.vendors;
    if (vendor === undefined) {
      throw new Error('no vendor offered');
    }
    await chooseVendor(user, vendor);
    await fillLine(user, '10000000', ppn12);
    await retype(user, field(text.ppnLabel), '1,234');
    await waitFor(() => {
      expect(field(text.ppnLabel)).toHaveAttribute('aria-invalid', 'true');
    });

    await chooseOption(
      user,
      document.body,
      shared.inLine(text.taxCodeLabel, 1),
      shared.refLabel(pph23Only.code, pph23Only.name),
    );
    await chooseOption(
      user,
      document.body,
      shared.inLine(text.taxCodeLabel, 1),
      shared.refLabel(ppn12.code, ppn12.name),
    );

    expect(field(text.ppnLabel)).toHaveValue('1.100.000,00');
    await waitFor(() => {
      expect(field(text.ppnLabel)).not.toHaveAttribute('aria-invalid', 'true');
    });
  });

  it('menghilangkan pesan atas PPN yang salah ketik begitu Harga satuan berubah', async () => {
    server.use(signedInAs(admin), serveOptions);
    const user = await openNew();
    await chooseVendor(user, mitra);
    await fillLine(user, '10000000', ppn12);
    await retype(user, field(text.ppnLabel), '1,234');
    await waitFor(() => {
      expect(field(text.ppnLabel)).toHaveAttribute('aria-invalid', 'true');
    });

    await retype(user, field(text.unitPriceLabel), '20000000');

    expect(field(text.ppnLabel)).toHaveValue('2.200.000,00');
    await waitFor(() => {
      expect(field(text.ppnLabel)).not.toHaveAttribute('aria-invalid', 'true');
    });
  });
});

describe('Simpan & ajukan Tagihan Vendor tanpa baris', () => {
  it('tidak mengirim apa pun, dan menandai Akun baris 1 yang tetap ada', async () => {
    const sent: unknown[] = [];
    server.use(
      signedInAs(admin),
      serveOptions,
      http.post('/api/v1/ap-bills', async ({ request, response }) => {
        sent.push(await request.json());
        return response(201).json(apBill.draft());
      }),
    );
    const user = await openNew();
    await typeDate(user, dateInput(text.billDateLabel), '10/3/2026');
    await chooseVendor(user, mitra);
    await user.type(screen.getByLabelText(text.billNumberLabel), 'F-1');

    await user.click(screen.getByRole('button', { name: shared.saveAndSubmit }));

    const account = screen.getByRole('combobox', { name: shared.inLine(text.accountLabel, 1) });
    await waitFor(() => {
      expect(account).toHaveFocus();
    });
    expect(account).toHaveAccessibleDescription(text.accountRequired);
    expect(screen.getByText(shared.errorOnLine(1, text.accountRequired))).toBeInTheDocument();
    expect(sent).toEqual([]);
  });
});
