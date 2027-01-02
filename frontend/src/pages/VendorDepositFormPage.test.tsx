import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';

import type { ErrorCode, VendorDepositFormOptions, VendorDepositInput } from '../lib/api/client';
import { messages } from '../lib/messages';
import { cycleText, vendorDeposits } from '../lib/sourceDocuments';
import { admin, signedInAs } from '../test/auth';
import { typeDate } from '../test/date';
import { vendorDeposit } from '../test/documents';
import { idr, mitra, net14, net30, ppn12 } from '../test/fixtures';
import { renderApp } from '../test/renderApp';
import { chooseOption } from '../test/select';
import { http, server } from '../test/server';

const text = messages.vendorDeposits;
const shared = messages.documentForm;
const cycle = cycleText(vendorDeposits);

const person = { id: '0190f1d2-0000-7000-8000-0000000c0102', code: 'BUDI', name: 'Budi' };

const formOptions: VendorDepositFormOptions = {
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
  tax_codes: [
    { ...ppn12, dpp_numerator: 11, dpp_denominator: 12, ppn_rate: '0.12', pph23_rate: '0.02' },
  ],
};

const serveOptions = http.get('/api/v1/vendor-deposits/form-options', ({ response }) =>
  response(200).json(formOptions),
);

const serveDeposit = http.get('/api/v1/vendor-deposits/{vendorDepositId}', ({ response }) =>
  response(200).json(vendorDeposit.draft()),
);

type User = ReturnType<typeof userEvent.setup>;

const vendorOption = (vendor: { code: string; name: string }) =>
  shared.refLabel(vendor.code, vendor.name);

async function openNew() {
  const user = userEvent.setup();
  renderApp('/purchasing/deposits/new');
  await screen.findByRole('button', { name: shared.save });
  return user;
}

const field = (label: string) => screen.getByRole('textbox', { name: label });

const figure = (label: string) => screen.getByLabelText(label).textContent;

async function fill(user: User, vendor: { code: string; name: string }, amount: string) {
  await typeDate(user, screen.getByLabelText(text.billDateLabel), '10/3/2026');
  await chooseOption(user, document.body, text.vendorLabel, vendorOption(vendor));
  await user.type(field(text.billNumberLabel), 'DP/2026/007');
  await user.type(field(text.descriptionLabel), 'Uang muka jasa pemeliharaan');
  await user.type(field(text.amountLabel), amount);
  await chooseOption(
    user,
    document.body,
    text.taxCodeLabel,
    shared.refLabel(ppn12.code, ppn12.name),
  );
}

const header = {
  vendor_id: mitra.id,
  vendor_bill_number: 'DP/2026/007',
  bill_date: '2026-03-10',
  posting_date: '2026-03-10',
  due_date: '2026-04-09',
  description: 'Uang muka jasa pemeliharaan',
  amount: '10000000',
  tax_code_id: ppn12.id,
};

function servePost(bodies: VendorDepositInput[]) {
  return http.post('/api/v1/vendor-deposits', async ({ request, response }) => {
    bodies.push(await request.json());
    return response(201).json(vendorDeposit.draft());
  });
}

describe('Form Uang Muka Vendor', () => {
  it('tidak menjanjikan diskon pelunasan Termin di samping form', async () => {
    const discounted = { ...net30, discount_percent: '2', discount_days: 10 };
    server.use(
      signedInAs(admin),
      http.get('/api/v1/vendor-deposits/form-options', ({ response }) =>
        response(200).json({
          ...formOptions,
          vendors: formOptions.vendors.map((vendor) => ({ ...vendor, payment_term: discounted })),
        }),
      ),
    );
    const user = await openNew();

    await chooseOption(user, document.body, text.vendorLabel, vendorOption(mitra));

    expect(screen.getByText(text.termDue(30))).toBeInTheDocument();
    expect(screen.queryByText(text.termDiscount('2', 10))).not.toBeInTheDocument();
  });

  it('menghitung DPP, PPN, PPh 23, dan Utang ke Vendor dari satu Nominal, lalu menyimpannya persis', async () => {
    const bodies: VendorDepositInput[] = [];
    server.use(signedInAs(admin), serveOptions, servePost(bodies), serveDeposit);
    const user = await openNew();

    await fill(user, mitra, '10000000');

    expect(field(text.ppnLabel)).toHaveValue('1.100.000,00');
    expect(field(text.pph23Label)).toHaveValue('200.000,00');
    expect(figure(text.totalDppLabel)).toContain('9.166.667,00');
    expect(figure(text.totalLabel)).toContain('11.100.000,00');
    expect(figure(text.netPayableLabel)).toContain('10.900.000,00');

    await user.click(screen.getByRole('button', { name: shared.save }));
    await screen.findByRole('heading', { name: cycle.detailTitle('DRAFT-0001') });
    expect(bodies).toEqual([header]);
  });

  it('mengirim PPN yang diubah dan tidak dikreditkan', async () => {
    const bodies: VendorDepositInput[] = [];
    server.use(signedInAs(admin), serveOptions, servePost(bodies), serveDeposit);
    const user = await openNew();
    await fill(user, mitra, '10000000');

    await user.clear(field(text.ppnLabel));
    await user.type(field(text.ppnLabel), '1100001');
    await user.tab();
    expect(await screen.findByText(text.ppnDiffers('1.100.000,00'))).toBeInTheDocument();
    expect(figure(text.netPayableLabel)).toContain('10.900.001,00');
    await user.click(screen.getByRole('checkbox', { name: text.ppnCreditableLabel }));
    await user.click(screen.getByRole('button', { name: shared.save }));

    await screen.findByRole('heading', { name: cycle.detailTitle('DRAFT-0001') });
    expect(bodies).toEqual([{ ...header, ppn_amount: '1100001', ppn_creditable: false }]);
  });

  it('menyimpan Draf yang hanya berisi Vendor dan tanggal, dan menyebut yang kurang di bilah', async () => {
    const bodies: VendorDepositInput[] = [];
    server.use(signedInAs(admin), serveOptions, servePost(bodies), serveDeposit);
    const user = await openNew();
    await typeDate(user, screen.getByLabelText(text.billDateLabel), '10/3/2026');
    await chooseOption(user, document.body, text.vendorLabel, vendorOption(mitra));

    const bar = screen.getByRole('group', { name: shared.barLabel });
    expect(
      within(bar).getByText(`${text.billNumberMissing}; ${shared.incompleteLabel}`),
    ).toBeInTheDocument();
    expect(within(bar).getByText(shared.draftStillSaves)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: shared.save }));

    await screen.findByRole('heading', { name: cycle.detailTitle('DRAFT-0001') });
    expect(bodies).toEqual([
      {
        vendor_id: mitra.id,
        vendor_bill_number: '',
        bill_date: '2026-03-10',
        posting_date: '2026-03-10',
        due_date: '2026-04-09',
        description: '',
      },
    ]);
  });

  it('menolak Kode Pajak ber-PPN bagi Vendor bukan PKP', async () => {
    server.use(signedInAs(admin), serveOptions);
    const user = await openNew();
    await fill(user, person, '1000000');

    await user.click(screen.getByRole('button', { name: shared.save }));

    expect(await screen.findByText(text.notPkpTax)).toBeInTheDocument();
    expect(screen.getByText(text.notPkpHelp, { exact: false })).toBeInTheDocument();
  });

  it('menampilkan penolakan server pada isiannya', async () => {
    const rejected: { field: string; code: ErrorCode; message: string } = {
      field: 'amount',
      code: 'VALIDATION_FAILED',
      message: 'terlalu besar',
    };
    server.use(
      signedInAs(admin),
      serveOptions,
      http.post('/api/v1/vendor-deposits', ({ response }) =>
        response(422).json({
          type: 'about:blank',
          title: 'Unprocessable Entity',
          status: 422,
          code: 'VALIDATION_FAILED',
          errors: [rejected],
        }),
      ),
    );
    const user = await openNew();
    await fill(user, mitra, '10000000');

    await user.click(screen.getByRole('button', { name: shared.save }));

    await waitFor(() => {
      expect(field(text.amountLabel)).toHaveAccessibleDescription('Terlalu besar');
    });
  });
});

describe('Form Uang Muka Vendor: bilah bawah', () => {
  it('memuat Nominal sampai Utang ke Vendor di bilah, dengan PPh 23 bertanda minus', async () => {
    server.use(signedInAs(admin), serveOptions);
    const user = await openNew();
    await fill(user, mitra, '10000000');

    const bar = within(screen.getByRole('group', { name: shared.barLabel }));
    expect(bar.getByLabelText(text.amountLabel).textContent).toBe('10.000.000,00');
    expect(bar.getByLabelText(text.totalDppLabel).textContent).toBe('9.166.667,00');
    expect(bar.getByLabelText(text.ppnLabel).textContent).toBe('1.100.000,00');
    expect(bar.getByLabelText(text.totalLabel).textContent).toBe('11.100.000,00');
    expect(bar.getByLabelText(text.totalPph23Label).textContent).toBe('-200.000,00');
    expect(screen.queryByText(text.previewHelp)).not.toBeInTheDocument();
  });
});

describe('Form Uang Muka Vendor: pesan atas isian yang diisi form', () => {
  it('menghilangkan pesan atas PPh 23 yang salah ketik begitu Vendor lain menghitungnya lagi', async () => {
    server.use(signedInAs(admin), serveOptions);
    const user = await openNew();
    await fill(user, mitra, '10000000');
    await user.clear(field(text.pph23Label));
    await user.type(field(text.pph23Label), '1,234');
    await user.tab();
    await waitFor(() => {
      expect(field(text.pph23Label)).toHaveAttribute('aria-invalid', 'true');
    });

    await chooseOption(user, document.body, text.vendorLabel, vendorOption(person));

    expect(field(text.pph23Label)).toHaveValue('400.000,00');
    await waitFor(() => {
      expect(field(text.pph23Label)).not.toHaveAttribute('aria-invalid', 'true');
    });
  });

  it('menghilangkan pesan atas PPh 23 yang salah ketik begitu Nominal berubah', async () => {
    server.use(signedInAs(admin), serveOptions);
    const user = await openNew();
    await fill(user, mitra, '10000000');
    await user.clear(field(text.pph23Label));
    await user.type(field(text.pph23Label), '1,234');
    await user.tab();
    await waitFor(() => {
      expect(field(text.pph23Label)).toHaveAttribute('aria-invalid', 'true');
    });

    await user.clear(field(text.amountLabel));
    await user.type(field(text.amountLabel), '20000000');

    expect(field(text.pph23Label)).toHaveValue('400.000,00');
    await waitFor(() => {
      expect(field(text.pph23Label)).not.toHaveAttribute('aria-invalid', 'true');
    });
  });
});

describe('Simpan & ajukan Uang Muka Vendor tanpa Keterangan dan Nominal', () => {
  it('tidak mengirim apa pun, dan menandai keduanya', async () => {
    const sent: unknown[] = [];
    server.use(
      signedInAs(admin),
      serveOptions,
      http.post('/api/v1/vendor-deposits', async ({ request, response }) => {
        sent.push(await request.json());
        return response(201).json(vendorDeposit.draft());
      }),
    );
    const user = await openNew();
    await typeDate(user, screen.getByLabelText(text.billDateLabel), '10/3/2026');
    await chooseOption(user, document.body, text.vendorLabel, vendorOption(mitra));
    await user.type(field(text.billNumberLabel), 'DP/2026/007');

    await user.click(screen.getByRole('button', { name: shared.saveAndSubmit }));

    await waitFor(() => {
      expect(field(text.descriptionLabel)).toHaveFocus();
    });
    expect(field(text.descriptionLabel)).toHaveAccessibleDescription(text.descriptionRequired);
    expect(field(text.amountLabel)).toHaveAccessibleDescription(text.amountRequired);
    expect(screen.getByText(shared.errorCount(2))).toBeInTheDocument();
    expect(sent).toEqual([]);
  });

  // A save said earlier would leave it only its count, behind a link.
  it('tetap menyebut yang kurang untuk diajukan sesudah Draf disimpan (#771)', async () => {
    server.use(
      signedInAs(admin),
      serveOptions,
      http.post('/api/v1/vendor-deposits', ({ response }) =>
        response(201).json(vendorDeposit.draft()),
      ),
    );
    const user = await openNew();
    const bar = within(screen.getByRole('group', { name: shared.barLabel }));
    await typeDate(user, screen.getByLabelText(text.billDateLabel), '10/3/2026');
    await chooseOption(user, document.body, text.vendorLabel, vendorOption(mitra));
    await user.keyboard('{Control>}s{/Control}');
    await bar.findByText(/^Draf tersimpan pukul/);

    await user.click(bar.getByRole('button', { name: shared.saveAndSubmit }));

    await waitFor(() => {
      expect(bar.getByRole('alert')).toHaveTextContent(shared.errorCount(2));
    });
    expect(bar.getByText(shared.lackingToSubmit(text.billNumberMissing))).toBeVisible();
  });
});
