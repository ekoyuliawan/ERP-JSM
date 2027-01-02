import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';

import type { Me, SalesInvoice } from '../lib/api/client';
import { messages } from '../lib/messages';
import { cycleText, salesInvoices } from '../lib/sourceDocuments';
import { asSentence } from '../lib/serverErrors';
import { admin, signedInAs } from '../test/auth';
import { salesInvoice } from '../test/documents';
import { renderApp } from '../test/renderApp';
import { expectRequired } from '../test/required';
import { http, server } from '../test/server';
import { trailStep } from '../test/trail';

const cycle = cycleText(salesInvoices);
const { reasonLabel, tooLong } = messages.returnForm;

const reviewer: Me = {
  ...admin,
  id: '0190f1d2-7a3b-7c4d-8e5f-6a7b8c9d0e35',
  email: 'dewi@jsm.co.id',
  name: 'Dewi Anggraini',
};

// Submitted by admin, as the fixtures are.
const submitted = salesInvoice.submitted();
const reason = 'Harga baris 2 belum sesuai PO';
const returnedAt = '2026-04-15T01:20:00Z';
const missing = 'wajib diisi karena bukan Anda yang mengajukan';

/** The Draf the server holds once `by` has returned the submitted invoice. */
function returnedBy(by: Me, why?: string): SalesInvoice {
  const draft = salesInvoice.draft();
  return salesInvoice.draft({
    version: submitted.version + 1,
    trail: {
      ...draft.trail,
      updated_at: returnedAt,
      returned_at: returnedAt,
      returned_by: { id: by.id, email: by.email, name: by.name },
      ...(why !== undefined && { return_reason: why }),
    },
  });
}

/** Serves the invoice as `viewer` sees it, taking a return the way the server does. */
async function openAs(viewer: Me, first: SalesInvoice = submitted) {
  let current = first;
  const sent: unknown[] = [];
  server.use(
    signedInAs(viewer),
    http.get('/api/v1/sales-invoices/{salesInvoiceId}', ({ response }) =>
      response(200).json(current),
    ),
    http.post(
      '/api/v1/sales-invoices/{salesInvoiceId}/return-to-draft',
      async ({ request, response }) => {
        const body = await request.json();
        sent.push(body);
        if (body.reason === undefined && viewer.id !== admin.id) {
          return response(422).json({
            type: 'about:blank',
            title: 'Unprocessable Entity',
            status: 422,
            code: 'VALIDATION_FAILED',
            errors: [{ field: 'reason', code: 'VALIDATION_FAILED', message: missing }],
          });
        }
        current = returnedBy(viewer, body.reason);
        return response(200).json(current);
      },
    ),
    http.post('/api/v1/sales-invoices/{salesInvoiceId}/submit', ({ response }) => {
      current = {
        ...submitted,
        version: current.version + 1,
        trail: { ...current.trail, ...submitted.trail },
      };
      return response(200).json(current);
    }),
  );
  const user = userEvent.setup();
  renderApp(`/sales/invoices/${current.id}`);
  await screen.findByRole('heading', { name: cycle.detailTitle(current.draft_code) });
  return { user, sent };
}

async function openDialog(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('button', { name: cycle.returnToDraft }));
  const dialog = within(
    await screen.findByRole('dialog', { name: cycle.returnTitle(submitted.draft_code) }),
  );
  return {
    dialog,
    element: screen.getByRole('dialog'),
    field: dialog.getByLabelText(reasonLabel),
    confirm: dialog.getByRole('button', { name: cycle.returnToDraft }),
  };
}

/** The banner above a returned Draf, which the page says as a note. */
function banner(): string | null {
  return screen.queryByRole('note')?.textContent ?? null;
}

describe('Alasan dikembalikan', () => {
  it('meminta alasan dari pemeriksa di isiannya, lalu Draf menampilkan siapa dan mengapa', async () => {
    const { user, sent } = await openAs(reviewer);
    const { dialog, element, field, confirm } = await openDialog(user);
    expect(dialog.getByText(cycle.returnHelpOnHome(admin.name))).toBeInTheDocument();
    expect(dialog.getByText(cycle.returnReasonNote)).toBeInTheDocument();
    expectRequired(element, [reasonLabel]);

    await user.click(confirm);
    await waitFor(() => {
      expect(field).toHaveAccessibleDescription(new RegExp(asSentence(missing)));
    });
    expect(field).toHaveAttribute('aria-invalid', 'true');
    expect(field).toHaveFocus();

    await user.type(field, ` ${reason} `);
    await user.click(confirm);
    await waitFor(() => {
      expect(banner()).toBe(`${cycle.returnedBy(reviewer.name)} ${reason}`);
    });
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(sent).toEqual([{ version: 4 }, { version: 4, reason }]);
    // Where it stands, as the list and the form say it (#800).
    expect(document.querySelector('[data-status="DRAFT"]')).toHaveTextContent(cycle.returnedLabel);
    expect(trailStep(cycle.returnedLabel)).toHaveTextContent(reviewer.name);
    expect(trailStep(cycle.returnedLabel)).toHaveTextContent(
      `${cycle.returnReasonShownLabel}: ${reason}`,
    );
  });

  it('tidak menjanjikan Beranda pengaju bila Drafnya dibuat orang lain', async () => {
    // Beranda lists a returned Draf under the User who made it, not under who submitted it.
    const { user } = await openAs(reviewer, {
      ...submitted,
      trail: {
        ...submitted.trail,
        created_by: { id: reviewer.id, email: reviewer.email, name: reviewer.name },
      },
    });
    const { dialog } = await openDialog(user);

    expect(dialog.getByText(cycle.returnHelp(admin.name))).toBeInTheDocument();
  });

  it('membolehkan pengaju menarik pengajuannya sendiri tanpa alasan', async () => {
    const { user, sent } = await openAs(admin);
    const { dialog, element, confirm } = await openDialog(user);
    expect(dialog.getByText(cycle.returnOwnHelp)).toBeInTheDocument();
    expectRequired(element, [], [reasonLabel]);

    await user.click(confirm);
    await waitFor(() => {
      expect(banner()).toBe(cycle.returnedBy(admin.name));
    });
    expect(sent).toEqual([{ version: 4 }]);
  });

  it('tidak mengubah isi dialog saat dokumennya sudah dikembalikan orang lain', async () => {
    let current: SalesInvoice = submitted;
    const { user } = await openAs(reviewer);
    server.use(
      http.get('/api/v1/sales-invoices/{salesInvoiceId}', ({ response }) =>
        response(200).json(current),
      ),
      http.post('/api/v1/sales-invoices/{salesInvoiceId}/return-to-draft', ({ response }) => {
        current = returnedBy(admin);
        return response(409).json({
          type: 'about:blank',
          title: 'Conflict',
          status: 409,
          code: 'VERSION_CONFLICT',
        });
      }),
    );
    const { dialog, element, confirm } = await openDialog(user);

    await user.click(confirm);

    // The page behind it has read the Draf again.
    await waitFor(() => {
      expect(banner()).toBe(cycle.returnedBy(admin.name));
    });
    expect(await dialog.findByText(cycle.conflictReloaded)).toBeInTheDocument();
    expect(dialog.getByText(cycle.returnHelpOnHome(admin.name))).toBeInTheDocument();
    expectRequired(element, [reasonLabel]);
  });

  it('menolak alasan lebih dari 500 karakter tanpa mengirim apa pun', async () => {
    const { user, sent } = await openAs(reviewer);
    const { field, confirm } = await openDialog(user);

    await user.click(field);
    await user.paste('a'.repeat(501));
    await user.click(confirm);

    await waitFor(() => {
      expect(field).toHaveAccessibleDescription(new RegExp(tooLong(500)));
    });
    expect(sent).toEqual([]);
  });

  it('mengangkat banner begitu diajukan lagi, dan Jejak tetap mencatatnya', async () => {
    const { user } = await openAs(admin, returnedBy(reviewer, reason));
    expect(banner()).toBe(`${cycle.returnedBy(reviewer.name)} ${reason}`);

    await user.click(screen.getByRole('button', { name: cycle.submit }));

    await screen.findByText(messages.documentStatus.SUBMITTED, { selector: '[data-status]' });
    expect(banner()).toBeNull();
    expect(trailStep(cycle.returnedLabel)).toHaveTextContent(reason);
  });

  it('membaca Draf yang tidak pernah dikembalikan seperti semula', async () => {
    await openAs(admin, salesInvoice.draft());

    expect(banner()).toBeNull();
    expect(screen.queryByText(cycle.returnedLabel, { selector: 'strong' })).not.toBeInTheDocument();
  });
});
