import { type ApiResult, unwrap, unwrapEmpty } from './errors';
import { type ReportFile, reportFile } from './reportFile';
import { api, type JournalPreview } from './client';
import type { paths } from './schema';

/** The API collection of each Source Document (ADR 0015). */
export type SourceDocumentPath =
  | '/api/v1/manual-journals'
  | '/api/v1/sales-invoices'
  | '/api/v1/customer-deposits'
  | '/api/v1/opening-payables'
  | '/api/v1/opening-receivables'
  | '/api/v1/cash-disbursements'
  | '/api/v1/cash-receipts'
  | '/api/v1/cash-transfers'
  | '/api/v1/customer-payments'
  | '/api/v1/credit-notes'
  | '/api/v1/customer-refunds'
  | '/api/v1/ap-bills'
  | '/api/v1/vendor-deposits'
  | '/api/v1/vendor-payments';

type ItemPath<Base extends SourceDocumentPath> = Extract<keyof paths, `${Base}/{${string}}`>;

/** The document a collection serves, as its OpenAPI contract says. */
export type DocumentAt<Base extends SourceDocumentPath> =
  paths[ItemPath<Base>]['get']['responses'][200]['content']['application/json'];

/** One document as of the version the User last saw; a change to it carries that version. */
export interface DocumentVersion {
  id: string;
  version: number;
}

/** A Draf saved again: its new content, with the version the User last saw. */
export interface DocumentUpdate<Input> extends DocumentVersion {
  body: Input;
}

/** Voiding a POSTED document: the date of its Jurnal Pembalik and why. */
export interface DocumentVoid extends DocumentVersion {
  void_date: string;
  reason: string;
}

/** Which field of a list row holds the date the document is booked on. */
export type QueueDateField = 'invoice_date' | 'journal_date' | 'posting_date' | 'document_date';

/** A queue a Diajukan document waits in: for its Approval, or to be posted. */
export type WaitingQueue = 'AWAITING_APPROVAL' | 'SUBMITTED';

/** A Diajukan document where it waits in one. */
export interface QueuedDocument {
  id: string;
  draft_code: string;
  date: string;
}

/** Kembalikan ke Draf: the version, and why (the Return Reason), empty when not said. */
export interface DocumentReturn extends DocumentVersion {
  reason: string;
}

/** A status change of the cycle that needs nothing but the version. */
export type Transition = 'submit' | 'approve' | 'post';

// Every Source Document serves the same cycle endpoints under its own collection, with the same
// bodies, which the typed client cannot express for a collection chosen at run time. The
// document each answers with is still the one the contract gives for that collection.
interface CycleClient {
  GET(
    url: string,
    init?: { params: { query: object }; parseAs?: 'blob' },
  ): Promise<ApiResult<unknown>>;
  POST(url: string, init: { body: object }): Promise<ApiResult<unknown>>;
  DELETE(
    url: string,
    init: { params: { query: { version: number } } },
  ): Promise<ApiResult<unknown>>;
}
const cycleClient = api as unknown as CycleClient;

function itemUrl(base: SourceDocumentPath, id: string): string {
  return `${base}/${encodeURIComponent(id)}`;
}

/** The cycle endpoints of one Source Document. */
export interface SourceDocumentApi<Document> {
  get(id: string): Promise<Document>;
  transition(transition: Transition, current: DocumentVersion): Promise<Document>;
  returnToDraft(change: DocumentReturn): Promise<Document>;
  void(change: DocumentVoid): Promise<Document>;
  remove(current: DocumentVersion): Promise<void>;
  /** How many documents wait in queue. */
  countWaiting(queue: WaitingQueue): Promise<number>;
  /** How many Draf the signed-in User made; with `returned`, only those sent back to Draf. */
  countOwn(returned: boolean): Promise<number>;
  /** The Journal Entry Posting the Diajukan document id would write. */
  journalPreview(id: string): Promise<JournalPreview>;
  /** Every document in queue, by its date and then its code: the order they are checked in. */
  queue(queue: WaitingQueue): Promise<QueuedDocument[]>;
  /** Its list as an xlsx, narrowed by the list's own query and, for the chosen, their ids. */
  export(query: object, filename: string): Promise<ReportFile>;
}

/** By date, then by draft code, whose number is compared as a number. */
export function byQueueOrder(a: QueuedDocument, b: QueuedDocument): number {
  return (
    a.date.localeCompare(b.date) ||
    a.draft_code.localeCompare(b.draft_code, undefined, { numeric: true })
  );
}

/** The cycle endpoints of the collection at base; `subject` names it in unexpected failures. */
export function sourceDocumentApi<Base extends SourceDocumentPath>(
  base: Base,
  subject: string,
  dateField: QueueDateField,
): SourceDocumentApi<DocumentAt<Base>> {
  type Document = DocumentAt<Base>;
  return {
    async get(id: string): Promise<Document> {
      return unwrap(await cycleClient.GET(itemUrl(base, id)), subject) as Document;
    },
    async transition(transition: Transition, { id, version }: DocumentVersion): Promise<Document> {
      return unwrap(
        await cycleClient.POST(`${itemUrl(base, id)}/${transition}`, { body: { version } }),
        `${transition} ${subject}`,
      ) as Document;
    },
    async returnToDraft({ id, version, reason }: DocumentReturn): Promise<Document> {
      return unwrap(
        await cycleClient.POST(`${itemUrl(base, id)}/return-to-draft`, {
          body: { version, ...(reason !== '' && { reason }) },
        }),
        `return-to-draft ${subject}`,
      ) as Document;
    },
    async void({ id, version, void_date, reason }: DocumentVoid): Promise<Document> {
      return unwrap(
        await cycleClient.POST(`${itemUrl(base, id)}/void`, {
          body: { version, void_date, reason },
        }),
        `void ${subject}`,
      ) as Document;
    },
    async remove({ id, version }: DocumentVersion): Promise<void> {
      unwrapEmpty(
        await cycleClient.DELETE(itemUrl(base, id), { params: { query: { version } } }),
        `hapus ${subject}`,
      );
    },
    async countWaiting(queue: WaitingQueue): Promise<number> {
      const page = unwrap(
        // One row is enough: the answer carries the count of all of them.
        await cycleClient.GET(base, { params: { query: { queue, page_size: 1 } } }),
        `daftar ${subject}`,
      ) as { total: number };
      return page.total;
    },
    async countOwn(returned: boolean): Promise<number> {
      const query = {
        mine: true,
        page_size: 1,
        ...(returned ? { returned } : { status: 'DRAFT' }),
      };
      const page = unwrap(
        await cycleClient.GET(base, { params: { query } }),
        `daftar ${subject}`,
      ) as {
        total: number;
      };
      return page.total;
    },
    async journalPreview(id: string): Promise<JournalPreview> {
      return unwrap(
        await cycleClient.GET(`${itemUrl(base, id)}/journal-preview`),
        `jurnal ${subject}`,
      ) as JournalPreview;
    },
    async queue(queue: WaitingQueue): Promise<QueuedDocument[]> {
      type Row = { id: string; draft_code: string } & Partial<Record<QueueDateField, string>>;
      const rows: Row[] = [];
      for (let page = 1; ; page++) {
        const answer = unwrap(
          await cycleClient.GET(base, {
            params: { query: { queue, sort: 'date', page, page_size: 200 } },
          }),
          `antrean ${subject}`,
        ) as { items: Row[]; total: number };
        rows.push(...answer.items);
        // An empty page ends the loop too, should the queue shrink while it is read.
        if (rows.length >= answer.total || answer.items.length === 0) {
          break;
        }
      }
      return rows
        .map((row) => ({ id: row.id, draft_code: row.draft_code, date: row[dateField] ?? '' }))
        .sort(byQueueOrder);
    },
    async export(query: object, filename: string): Promise<ReportFile> {
      const answer = await cycleClient.GET(`${base}/export`, {
        params: { query },
        parseAs: 'blob',
      });
      return reportFile(answer as ApiResult<Blob>, filename);
    },
  };
}
