import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HttpResponse, http } from 'msw';
import { describe, expect, it } from 'vitest';

import { messages } from '../lib/messages';
import { salesInvoices } from '../lib/sourceDocuments';
import { admin, signedInAs, without } from '../test/auth';
import { confirmPosting } from '../test/cycle';
import { deferred } from '../test/deferred';
import { salesInvoice } from '../test/documents';
import { renderApp } from '../test/renderApp';
import { server } from '../test/server';

const text = messages.sourceDocument(salesInvoices.label);
const preview = messages.journalPreview;
const queue = messages.documentQueue;
const origin = window.location.origin;
const api = `${origin}/api/v1/sales-invoices`;

type Invoice = ReturnType<typeof salesInvoice.submitted>;

/** A Diajukan Faktur Penjualan of its own, numbered among the fixtures by `no`. */
function waiting(no: number, date: string): Invoice {
  return salesInvoice.submitted({
    id: `0190f1d2-0000-7000-8000-00000000f0${String(no).padStart(2, '0')}`,
    draft_code: `DRAFT-${String(no).padStart(4, '0')}`,
    invoice_date: date,
  });
}

const journal = () => {
  const entry = salesInvoice.posted().trail.journal_entry;
  if (entry === undefined) {
    throw new Error('a posted invoice has a Journal Entry');
  }
  return { entry_date: entry.entry_date, lines: entry.lines };
};

/**
 * The invoices of the test behind their endpoints: each read, posted, and listed while it waits,
 * and the journal preview of each, answered by `previewOf`.
 */
function serveQueue(
  invoices: Invoice[],
  previewOf: () => Response | Promise<Response> = () => HttpResponse.json(journal()),
) {
  const documents = new Map<string, object & { status: string }>(
    invoices.map((invoice) => [invoice.id, invoice]),
  );
  const asked: string[] = [];
  server.use(
    signedInAs(admin),
    http.get(`${api}/:id/journal-preview`, ({ params }) => {
      asked.push(`preview ${String(params.id)}`);
      return previewOf();
    }),
    http.get(`${api}/:id`, ({ params }) => HttpResponse.json(documents.get(String(params.id)))),
    http.post(`${api}/:id/post`, ({ params }) => {
      const id = String(params.id);
      const before = invoices.find((invoice) => invoice.id === id);
      const posted = salesInvoice.posted({ ...before });
      documents.set(id, posted);
      return HttpResponse.json(posted);
    }),
    http.get(api, ({ request }) => {
      const query = new URL(request.url).searchParams;
      asked.push(`list ${query.get('queue') ?? ''} ${query.get('sort') ?? ''}`);
      // In no order of its own, so the page must order the queue itself.
      const items = invoices.filter((invoice) => documents.get(invoice.id)?.status === 'SUBMITTED');
      return HttpResponse.json({ items, total: items.length });
    }),
  );
  return asked;
}

const open = (invoice: { id: string }) => renderApp(`/sales/invoices/${invoice.id}`);

const title = (code: string) => screen.findByRole('heading', { name: text.detailTitle(code) });

const card = () => screen.findByRole('region', { name: preview.title });

/** The card once its journal is in it; the loading one is replaced, so it is looked up again. */
async function loadedCard() {
  await waitFor(async () => {
    expect(within(await card()).getByText(/1201/)).toBeInTheDocument();
  });
  return card();
}

describe('Isi dokumen Diajukan saat dimuat', () => {
  // By its words: a hidden element has no name to be found by.
  const lineHead = () => screen.findByText('Barang/Jasa', { selector: 'th' });

  it('menahan isi di bawah kepala sampai pratinjau jurnal dijawab, tombolnya tidak', async () => {
    const invoice = waiting(12, '2026-03-10');
    const answer = deferred();
    serveQueue([invoice], async () => {
      await answer.promise;
      return HttpResponse.json(journal());
    });
    open(invoice);

    const lines = await lineHead();
    expect(lines).not.toBeVisible();
    expect(screen.getByRole('button', { name: text.post })).toBeVisible();
    expect(document.querySelector('[aria-busy="true"]')).not.toBeNull();

    answer.resolve();

    await waitFor(() => {
      expect(lines).toBeVisible();
    });
    expect(document.querySelector('[aria-busy="true"]')).toBeNull();
  });

  it('menahan isi sampai Perlu diperiksa dijawab, sekalipun pratinjau jurnal sudah masuk', async () => {
    const invoice = waiting(12, '2026-03-10');
    const answer = deferred();
    serveQueue([invoice]);
    server.use(
      http.get(`${api}/:id/review`, async () => {
        await answer.promise;
        return new HttpResponse(null, { status: 500 });
      }),
    );
    open(invoice);

    const lines = await lineHead();
    const journalDate = await screen.findByText(preview.dated('10 Mar 2026', 'Mar 2026'));
    expect(journalDate).not.toBeVisible();
    expect(lines).not.toBeVisible();

    answer.resolve();

    await waitFor(() => {
      expect(lines).toBeVisible();
    });
  });

  it('tetap menampilkan isi bila pratinjau jurnal gagal dimuat', async () => {
    const invoice = waiting(12, '2026-03-10');
    serveQueue([invoice], () => new HttpResponse(null, { status: 500 }));
    open(invoice);

    const lines = await lineHead();
    await waitFor(() => {
      expect(lines).toBeVisible();
    });
    expect(within(await card()).getByText(preview.failedPostable)).toBeVisible();
  });

  it('tidak mengosongkan isi yang sudah tampil ketika Draf diajukan', async () => {
    const draft = salesInvoice.draft();
    const submitted = salesInvoice.submitted({ id: draft.id, version: draft.version + 1 });
    let current: object = draft;
    serveQueue([submitted], () => new Promise<never>(() => undefined));
    server.use(
      http.get(`${api}/:id`, () => HttpResponse.json(current)),
      http.post(`${api}/:id/submit`, () => {
        current = submitted;
        return HttpResponse.json(submitted);
      }),
    );
    const user = userEvent.setup();
    open(draft);

    const lines = await lineHead();
    expect(lines).toBeVisible();
    await user.click(screen.getByRole('button', { name: text.submit }));

    // The journal of the new version is on its way, in its own card.
    expect(within(await card()).getByText(preview.loading)).toBeVisible();
    expect(screen.getByRole('columnheader', { name: 'Barang/Jasa' })).toBeVisible();
  });
});

describe('Jurnal yang akan terbentuk', () => {
  it('tampil di atas baris dokumen Diajukan, dengan tanggal dan periodenya', async () => {
    const invoice = waiting(12, '2026-03-10');
    serveQueue([invoice]);
    open(invoice);

    const region = await loadedCard();
    expect(within(region).getByText(preview.dated('10 Mar 2026', 'Mar 2026'))).toBeInTheDocument();
    // Above the lines of the invoice.
    const lines = screen.getByRole('columnheader', { name: 'Barang/Jasa' });
    expect(region.compareDocumentPosition(lines)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    // Not an entry yet, so no way into the ledger it is not in.
    expect(within(region).queryByRole('link')).not.toBeInTheDocument();
  });

  // 62 rows once stood before the lines of the invoice they come from (#540).
  it('melipat jurnal yang panjang, dengan jumlahnya tetap terlihat', async () => {
    const invoice = waiting(12, '2026-03-10');
    const { entry_date, lines } = journal();
    const many = Array.from({ length: 30 }, () => lines).flat();
    serveQueue([invoice], () => HttpResponse.json({ entry_date, lines: many }));
    const user = userEvent.setup();
    open(invoice);
    const all = await screen.findByRole('button', {
      name: messages.documentForm.showAllLines(many.length),
    });
    const region = within(await card());
    const shown = () => region.getAllByRole('row').length;
    const folded = shown();

    await user.click(all);

    // Its heads and its total are rows too.
    expect(folded).toBe(12 + 2);
    expect(shown()).toBe(many.length + 2);
  });

  it('menjadi Entri Jurnal sesudah diposting, tanpa meminta pratinjau lagi', async () => {
    const invoice = waiting(12, '2026-03-10');
    const asked = serveQueue([invoice]);
    const user = userEvent.setup();
    open(invoice);
    await card();

    await confirmPosting(user);

    await screen.findByRole('region', { name: text.journalEntryTitle });
    expect(screen.queryByRole('region', { name: preview.title })).not.toBeInTheDocument();
    expect(asked.filter((request) => request.startsWith('preview'))).toHaveLength(1);
  });

  it('menampilkan pelanggaran yang akan menolak Posting beserta tautan perbaikannya', async () => {
    const invoice = waiting(12, '2026-03-10');
    serveQueue([invoice], () =>
      HttpResponse.json(
        {
          type: 'about:blank',
          title: 'Unprocessable Entity',
          status: 422,
          code: 'ACCOUNT_MAPPING_MISSING',
          errors: [
            {
              field: 'account_mappings.PPN_OUT',
              code: 'ACCOUNT_MAPPING_MISSING',
              message: 'Akun PPN Keluaran belum dipetakan di Pemetaan Akun',
            },
            {
              field: 'lines.0.cost_center_id',
              code: 'DIMENSION_REQUIRED',
              message: 'Akun 6201 mewajibkan Pusat Biaya',
            },
          ],
        },
        { status: 422 },
      ),
    );
    open(invoice);

    const region = await card();
    await within(region).findByText(preview.rejected);
    expect(within(region).getByText(/Akun PPN Keluaran belum dipetakan/)).toBeInTheDocument();
    expect(
      within(region).getByText(text.lineError(1, 'Akun 6201 mewajibkan Pusat Biaya')),
    ).toBeInTheDocument();
    expect(
      within(region).getByRole('link', { name: preview.fixes.accountMappings }),
    ).toHaveAttribute('href', '/finance/account-mappings');
    expect(screen.getByRole('button', { name: text.post })).toBeInTheDocument();
  });

  it('tidak menghalangi Posting saat gagal dimuat, dan bisa dicoba lagi', async () => {
    const invoice = waiting(12, '2026-03-10');
    let requests = 0;
    serveQueue([invoice], () => {
      requests += 1;
      return requests === 1
        ? new HttpResponse(null, { status: 500 })
        : HttpResponse.json(journal());
    });
    const user = userEvent.setup();
    open(invoice);

    const region = await card();
    await within(region).findByText(preview.failedPostable);
    expect(screen.getByRole('button', { name: text.post })).toBeEnabled();

    await user.click(within(region).getByRole('button', { name: messages.retry }));

    await loadedCard();
    expect(screen.queryByText(preview.failedPostable)).not.toBeInTheDocument();
  });

  it('tidak menjanjikan Posting kepada yang tidak boleh, saat gagal dimuat', async () => {
    const invoice = waiting(12, '2026-03-10');
    serveQueue([invoice], () => new HttpResponse(null, { status: 500 }));
    server.use(signedInAs(without(admin, 'sales_invoice.post')));
    open(invoice);

    await within(await card()).findByText(preview.failed);
    expect(screen.queryByText(preview.failedPostable)).not.toBeInTheDocument();
  });

  it('memuat ulang dokumen yang sudah dikembalikan orang lain ke Draf', async () => {
    const invoice = waiting(12, '2026-03-10');
    let returned = false;
    serveQueue([invoice], () => {
      returned = true;
      return HttpResponse.json(
        { type: 'about:blank', title: 'Conflict', status: 409, code: 'VERSION_CONFLICT' },
        { status: 409 },
      );
    });
    let reads = 0;
    server.use(
      http.get(`${api}/:id`, () => {
        reads += 1;
        // Returned to Draf between the document being read and its journal being asked for.
        return HttpResponse.json(
          returned && reads > 1 ? { ...invoice, status: 'DRAFT', version: 3 } : invoice,
        );
      }),
    );
    const user = userEvent.setup();
    open(invoice);

    const region = await card();
    await within(region).findByText(text.conflict);
    await user.click(within(region).getByRole('button', { name: messages.retry }));

    await waitFor(() => {
      expect(screen.queryByRole('region', { name: preview.title })).not.toBeInTheDocument();
    });
    expect(screen.getByRole('button', { name: text.submit })).toBeInTheDocument();
  });

  it('tetap tampil bagi yang tidak boleh Posting, tanpa antrean', async () => {
    const invoice = waiting(12, '2026-03-10');
    const asked = serveQueue([invoice, waiting(13, '2026-03-11')]);
    server.use(signedInAs(without(admin, 'sales_invoice.post')));
    open(invoice);

    await loadedCard();
    expect(screen.queryByText(queue.position(1, 2))).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: queue.next })).not.toBeInTheDocument();
    expect(asked.filter((request) => request.startsWith('list'))).toEqual([]);
  });
});

describe('Antrean menunggu Posting', () => {
  // The queue runs by the date, then by the code, whatever order the list answers in.
  const third = waiting(10, '2026-03-12');
  const second = waiting(13, '2026-03-11');
  const first = waiting(12, '2026-03-11');
  const all = [third, second, first];

  it('tidak menawarkan aksi pada dokumen yang baru diposting selagi mencari berikutnya', async () => {
    serveQueue(all);
    const list = deferred();
    let posted = false;
    server.use(
      http.post(`${api}/:id/post`, () => {
        posted = true;
        return HttpResponse.json(salesInvoice.posted({ ...first }));
      }),
      http.get(`${api}/:id`, () =>
        HttpResponse.json(posted ? salesInvoice.posted({ ...first }) : first),
      ),
      http.get(api, async () => {
        if (posted) {
          await list.promise;
        }
        return HttpResponse.json({ items: [first], total: 1 });
      }),
    );
    const user = userEvent.setup();
    open(first);
    await loadedCard();

    await confirmPosting(user);

    await screen.findByRole('region', { name: text.journalEntryTitle });
    expect(screen.queryByRole('button', { name: text.moreActions })).not.toBeInTheDocument();

    list.resolve();
    await screen.findByRole('button', { name: text.moreActions });
  });

  it('menyebut letak dokumennya dan berpindah ke sebelum dan sesudahnya', async () => {
    const asked = serveQueue(all);
    const user = userEvent.setup();
    open(first);

    expect(await screen.findByText(queue.position(1, 3))).toBeInTheDocument();
    expect(asked).toContain('list SUBMITTED date');
    expect(screen.getByRole('button', { name: queue.previous })).toBeDisabled();

    await user.click(screen.getByRole('button', { name: queue.next }));

    await title(second.draft_code);
    expect(await screen.findByText(queue.position(2, 3))).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: queue.next }));
    await title(third.draft_code);
    expect(screen.getByRole('button', { name: queue.next })).toBeDisabled();
  });

  it('membuka dokumen berikutnya sesudah Posting, menyebut nomornya, dan memfokuskan judulnya', async () => {
    serveQueue(all);
    const user = userEvent.setup();
    open(first);
    await screen.findByText(queue.position(1, 3));

    await confirmPosting(user);

    const heading = await title(second.draft_code);
    const { number = '' } = salesInvoice.posted();
    expect(
      await screen.findByText(queue.opening(first.draft_code, number, second.draft_code)),
    ).toBeInTheDocument();
    await waitFor(() => {
      expect(heading).toHaveFocus();
    });
    expect(screen.getByRole('link', { name: queue.see('faktur') })).toHaveAttribute(
      'href',
      `/sales/invoices/${first.id}`,
    );
    expect(await screen.findByText(queue.position(1, 2))).toBeInTheDocument();
  });

  it('kembali ke dokumen terawal sesudah memposting yang terakhir', async () => {
    serveQueue(all);
    const user = userEvent.setup();
    open(third);
    await screen.findByText(queue.position(3, 3));

    await confirmPosting(user);

    await title(first.draft_code);
  });

  it('menyatakan antrean selesai dengan jalan ke daftarnya', async () => {
    serveQueue([first]);
    const user = userEvent.setup();
    open(first);
    await screen.findByText(queue.position(1, 1));

    await confirmPosting(user);

    const { number = '' } = salesInvoice.posted();
    expect(await screen.findByText(queue.done(first.draft_code, number))).toBeInTheDocument();
    expect(screen.getByRole('link', { name: queue.toList })).toHaveAttribute(
      'href',
      '/sales/invoices',
    );
    expect(screen.getByRole('heading', { name: text.detailTitle(number) })).toBeInTheDocument();
  });

  it('tidak membawa pergi yang sudah pindah halaman selagi Posting berjalan', async () => {
    serveQueue(all);
    const held = deferred();
    server.use(
      http.post(`${api}/:id/post`, async () => {
        await held.promise;
        return HttpResponse.json(salesInvoice.posted({ ...first }));
      }),
    );
    const user = userEvent.setup();
    open(first);
    await screen.findByText(queue.position(1, 3));
    await confirmPosting(user);

    await user.click(screen.getByRole('button', { name: queue.next }));
    await title(second.draft_code);
    held.resolve();

    await new Promise((resolve) => setTimeout(resolve, 100));
    await title(second.draft_code);
  });
});
