import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';

import type { CustomerDepositFormOptions, CustomerDepositInput } from '../lib/api/client';
import { messages } from '../lib/messages';
import { customerDeposits, cycleText } from '../lib/sourceDocuments';
import { admin, signedInAs } from '../test/auth';
import { typeDate } from '../test/date';
import { customerDeposit } from '../test/documents';
import { idr, net30, ppn12, sinar } from '../test/fixtures';
import { renderApp } from '../test/renderApp';
import { chooseOption } from '../test/select';
import { http, server } from '../test/server';

const text = messages.customerDeposits;
const shared = messages.documentForm;
const cycle = cycleText(customerDeposits);

const formOptions: CustomerDepositFormOptions = {
  currency: idr,
  customers: [
    {
      ...sinar,
      billing_address: 'Jl. Gatot Subroto 1, Jakarta',
      withholds_pph23: true,
      vat_collector: 'NONE',
      payment_term: { ...net30, discount_percent: '2', discount_days: 10 },
    },
  ],
  tax_codes: [
    { ...ppn12, dpp_numerator: 11, dpp_denominator: 12, ppn_rate: '0.12', pph23_rate: '0.02' },
  ],
};

const serveOptions = http.get('/api/v1/customer-deposits/form-options', ({ response }) =>
  response(200).json(formOptions),
);

const serveDeposit = http.get('/api/v1/customer-deposits/{customerDepositId}', ({ response }) =>
  response(200).json(customerDeposit.draft()),
);

async function openNew() {
  const user = userEvent.setup();
  renderApp('/sales/deposits/new');
  await screen.findByRole('button', { name: shared.save });
  return user;
}

const field = (label: string) => screen.getByRole('textbox', { name: label });

const figure = (label: string) => screen.getByLabelText(label).textContent;

const chooseCustomer = (user: ReturnType<typeof userEvent.setup>) =>
  chooseOption(user, document.body, text.customerLabel, shared.refLabel(sinar.code, sinar.name));

describe('Form Uang Muka Pelanggan', () => {
  it('menghitung DPP, PPN, Total, dan perkiraan PPh 23 dari satu Nominal, lalu menyimpannya persis', async () => {
    const bodies: CustomerDepositInput[] = [];
    server.use(
      signedInAs(admin),
      serveOptions,
      serveDeposit,
      http.post('/api/v1/customer-deposits', async ({ request, response }) => {
        bodies.push(await request.json());
        return response(201).json(customerDeposit.draft());
      }),
    );
    const user = await openNew();

    await typeDate(user, screen.getByLabelText(text.invoiceDateLabel), '10/3/2026');
    await chooseCustomer(user);
    await user.type(field(text.descriptionLabel), 'Uang muka jasa outsourcing');
    await user.type(field(text.amountLabel), '12000000');
    await chooseOption(
      user,
      document.body,
      text.taxCodeLabel,
      shared.refLabel(ppn12.code, ppn12.name),
    );

    expect(figure(text.totalDppLabel)).toContain('11.000.000,00');
    expect(figure(text.totalPpnLabel)).toContain('1.320.000,00');
    expect(figure(text.totalLabel)).toContain('13.320.000,00');
    expect(figure(text.estimatedPph23Label)).toContain('240.000,00');
    // Its Termin gives the due date, never its discount.
    expect(screen.getByText(text.termDue(30))).toBeInTheDocument();
    expect(screen.queryByText(text.termDiscount('2', 10))).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: shared.save }));
    await screen.findByRole('heading', { name: cycle.detailTitle('DRAFT-0001') });
    expect(bodies).toEqual([
      {
        customer_id: sinar.id,
        invoice_date: '2026-03-10',
        due_date: '2026-04-09',
        description: 'Uang muka jasa outsourcing',
        amount: '12000000',
        tax_code_id: ppn12.id,
      },
    ]);
  });

  it('menyimpan Draf tanpa Keterangan dan Nominal, dan menyebut bahwa ia belum lengkap', async () => {
    const bodies: CustomerDepositInput[] = [];
    server.use(
      signedInAs(admin),
      serveOptions,
      serveDeposit,
      http.post('/api/v1/customer-deposits', async ({ request, response }) => {
        bodies.push(await request.json());
        return response(201).json(customerDeposit.draft());
      }),
    );
    const user = await openNew();
    await typeDate(user, screen.getByLabelText(text.invoiceDateLabel), '10/3/2026');
    await chooseCustomer(user);
    await user.type(field(text.amountLabel), '12000000');

    const bar = within(screen.getByRole('group', { name: shared.barLabel }));
    expect(bar.getByText(shared.incompleteLabel)).toBeInTheDocument();
    expect(bar.getByText(shared.draftStillSaves)).toBeInTheDocument();
    // The Nominal counts once the value has its Keterangan too.
    expect(figure(shared.provisionalTotalLabel)).toContain('0,00');
    expect(bar.queryByRole('status', { name: text.amountLabel })).not.toBeInTheDocument();
    expect(bar.getByRole('button', { name: shared.saveAndSubmit })).not.toHaveClass(
      'ant-btn-primary',
    );

    await user.click(screen.getByRole('button', { name: shared.save }));
    await screen.findByRole('heading', { name: cycle.detailTitle('DRAFT-0001') });
    expect(bodies).toEqual([
      {
        customer_id: sinar.id,
        invoice_date: '2026-03-10',
        due_date: '2026-04-09',
        amount: '12000000',
      },
    ]);
  });

  it('menampilkan penolakan server pada Nominal', async () => {
    server.use(
      signedInAs(admin),
      serveOptions,
      serveDeposit,
      http.put('/api/v1/customer-deposits/{customerDepositId}', ({ response }) =>
        response(422).json({
          type: 'about:blank',
          title: 'Unprocessable Entity',
          status: 422,
          code: 'VALIDATION_FAILED',
          errors: [{ field: 'amount', code: 'VALIDATION_FAILED', message: 'terlalu besar' }],
        }),
      ),
    );
    const user = userEvent.setup();
    renderApp(`/sales/deposits/${customerDeposit.draft().id}/edit`);
    await screen.findByRole('button', { name: shared.save });
    expect(field(text.amountLabel)).toHaveValue('12.000.000,00');

    await user.type(field(text.notesLabel), 'ubah');
    await user.click(screen.getByRole('button', { name: shared.save }));

    await waitFor(() => {
      expect(field(text.amountLabel)).toHaveAccessibleDescription('terlalu besar');
    });
  });
});
