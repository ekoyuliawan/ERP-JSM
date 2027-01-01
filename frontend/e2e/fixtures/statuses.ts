// The fixtures' documents in another status than theirs, for `npm run shoot` (../shoot.ts): a list
// opened on one status, and a document Diajukan as its sender or its approver sees it.
import type { components } from '../../src/lib/api/schema.d.ts';
import { numbers } from './asUsed.ts';

type Schemas = components['schemas'];

/** A record as the server could return it, whatever its document. */
interface Row {
  status: string;
  number?: string;
  trail?: Schemas['DocumentTrail'];
}

const isRow = (value: unknown): value is Row =>
  typeof value === 'object' && value !== null && 'status' in value;

/** The status an address asks a list for. */
const askedFor = (address: URL) =>
  address.searchParams.get('queue') === 'SUBMITTED'
    ? 'SUBMITTED'
    : address.searchParams.get('status');

/**
 * `body` as the server answers a list asked for one status: every row of it, numbered only where
 * such a document has a number, and nothing posted to add up.
 */
export function asQueried(address: URL, path: string, body: unknown): unknown {
  const status = askedFor(address);
  if (
    status === null ||
    typeof body !== 'object' ||
    body === null ||
    !('items' in body) ||
    !Array.isArray(body.items) ||
    !('summary' in body)
  ) {
    return body;
  }
  const items = body.items.map((each: unknown, at) => {
    if (!isRow(each)) {
      return each;
    }
    const posted = ['number', 'outstanding', 'settlement_status', 'days_overdue'];
    const kept = Object.fromEntries(Object.entries(each).filter(([key]) => !posted.includes(key)));
    const row: Record<string, unknown> = {
      ...kept,
      status,
      draft_code: `DRAFT-${String(at + 1).padStart(4, '0')}`,
      // Only a posted document waits for its Faktur Pajak.
      ...('awaiting_tax_invoice' in each && { awaiting_tax_invoice: false }),
    };
    return status === 'VOIDED' || status === 'POSTED'
      ? { ...row, number: `${numbers[path] ?? 'INV'}/2026/03/${String(at + 1).padStart(4, '0')}` }
      : row;
  });
  const posted = { count: 0, total: '0', outstanding: '0' };
  const summary = body.summary as Schemas['DocumentListSummary'];
  const queues = { ...summary.queues, ...(status === 'SUBMITTED' && { submitted: items.length }) };
  return {
    ...body,
    items,
    total: items.length,
    summary: { ...summary, queues, ...(status !== 'POSTED' && { posted }) },
  };
}

/** The Permissions of a User who may also approve all that it may send. */
const approving = (me: Schemas['Me']): Schemas['Me'] => ({
  ...me,
  permissions: me.permissions.flatMap((permission) =>
    permission.endsWith('.post')
      ? [permission, permission.replace(/post$/, 'approve') as Schemas['Permission']]
      : [permission],
  ),
});

/**
 * `body` where every document is Diajukan and waits for its approval, as `viewer` sees it: its
 * sender, who may not approve, or its approver.
 */
export function asSubmitted(viewer: 'pengaju' | 'pimpinan', path: string, body: unknown): unknown {
  if (path === '/api/v1/me') {
    return viewer === 'pimpinan' ? approving(body as Schemas['Me']) : body;
  }
  if (!isRow(body) || body.trail === undefined) {
    return body;
  }
  const { created_at, created_by, updated_at, updated_by } = body.trail;
  // Its approver reads the name of another, who sent it; its sender reads their own.
  const sender =
    viewer === 'pimpinan'
      ? { ...updated_by, id: '0190f1d2-0000-7000-8000-00000000d0e1', name: 'Dewi Anggraini' }
      : updated_by;
  const record: Record<string, unknown> = {
    ...body,
    status: 'SUBMITTED',
    approval_state: 'WAITING',
    trail: {
      created_at,
      created_by,
      updated_at,
      updated_by,
      submitted_at: updated_at,
      submitted_by: sender,
    },
  };
  delete record.number;
  delete record.settlement;
  return record;
}
