import { type ApiResult, unwrap, unwrapEmpty } from './errors';
import { type ReportFile, reportFile } from './reportFile';
import { api } from './client';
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

/** A status change of the cycle that needs nothing but the version. */
export type Transition = 'submit' | 'return-to-draft' | 'post';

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
  void(change: DocumentVoid): Promise<Document>;
  remove(current: DocumentVersion): Promise<void>;
  /** How many documents are Diajukan, waiting to be posted. */
  countSubmitted(): Promise<number>;
  /** Its list as an xlsx, narrowed by the list's own query and, for the chosen, their ids. */
  export(query: object, filename: string): Promise<ReportFile>;
}

/** The cycle endpoints of the collection at base; `subject` names it in unexpected failures. */
export function sourceDocumentApi<Base extends SourceDocumentPath>(
  base: Base,
  subject: string,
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
    async countSubmitted(): Promise<number> {
      const page = unwrap(
        // One row is enough: the answer carries the count of all of them.
        await cycleClient.GET(base, { params: { query: { status: 'SUBMITTED', page_size: 1 } } }),
        `daftar ${subject}`,
      ) as { total: number };
      return page.total;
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
