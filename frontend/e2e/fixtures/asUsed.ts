// The fixtures' answers as long as the company's own data, for `npm run sweep` (../sweep.ts) and the
// checks of lists in a narrow window (pages-list.spec.ts): the reference pictures and the other
// checks keep the short ones. A part that is cut or that jumps
// only with data this long was not seen with the short one (30 December 2026, #714). Every name and
// code is made up.
import { type Schemas, idr, user } from '../fixtures.ts';
import { period } from './ownPages.ts';
import { handovers } from './handovers.ts';
import { found } from './search.ts';

/** How the server begins the numbers of each list of documents. */
export const numbers: Partial<Record<string, string>> = {
  '/api/v1/ap-bills': 'TV',
  '/api/v1/cash-disbursements': 'BKK/MANDIRIGIRO1',
  '/api/v1/cash-receipts': 'BKM/MANDIRIGIRO1',
  '/api/v1/cash-transfers': 'TRF/MANDIRIGIRO1',
  '/api/v1/credit-notes': 'NK',
  '/api/v1/customer-deposits': 'UMP',
  '/api/v1/customer-payments': 'PP/MANDIRIGIRO1',
  '/api/v1/customer-refunds': 'PDP/MANDIRIGIRO1',
  '/api/v1/manual-journals': 'JV',
  '/api/v1/opening-payables': 'SAU',
  '/api/v1/opening-receivables': 'SAP',
  '/api/v1/vendor-deposits': 'UMV',
  '/api/v1/vendor-payments': 'PV/MANDIRIGIRO1',
};

/** A Pelanggan of 25 letters and a Vendor of 21, in place of the short ones of the fixtures. */
const parties: readonly (readonly [RegExp, string])[] = [
  // Not where a longer name goes on from the short one.
  [/PT Sinar Jaya(?! [A-Z])/g, 'PT Sinar Jaya Makmur Raya'],
  [/PT Mitra Teknik(?! [A-Z])/g, 'PT Mitra Teknik Utama'],
];

const olderYear = (year: number): Schemas['FiscalYear'] => {
  const closed_at = `${String(year + 1)}-03-01T02:00:00Z`;
  return {
    id: `0190f1d2-0000-7000-8000-000000f8${String(year)}`,
    name: `TF ${String(year)}`,
    start_date: `${String(year)}-01-01`,
    end_date: `${String(year)}-12-31`,
    periods: Array.from({ length: 12 }, (_, index) => {
      const month = String(index + 1).padStart(2, '0');
      const last = String(new Date(Date.UTC(year, index + 1, 0)).getUTCDate());
      return {
        id: `0190f1d2-0000-7000-8000-${String(year).slice(2)}0000f9${month}00`,
        start_date: `${String(year)}-${month}-01`,
        end_date: `${String(year)}-${month}-${last}`,
        status: 'CLOSED',
        version: 2,
        closed_at,
        closed_by: period(1).closed_by ?? user,
      };
    }),
    closing_entry_numbers: [`JP/${String(year)}/01`],
  };
};
/** A list of one Tahun Fiskal, with three older: it scrolls, and its head stays. */
function fourYears(body: unknown): unknown {
  if (
    typeof body !== 'object' ||
    body === null ||
    !('items' in body) ||
    !Array.isArray(body.items) ||
    body.items.length !== 1
  ) {
    return body;
  }
  const items: unknown[] = body.items;
  return { ...body, items: [...items, ...[2025, 2024, 2023].map(olderYear)], total: 4 };
}

/** A Tanda Terima Faktur of each status. */
const everyStatus: Schemas['InvoiceHandoverPage'] = {
  ...handovers,
  items: (['AWAITING', 'RECEIVED', 'CANCELLED'] as const).flatMap((status, at) =>
    handovers.items.map(({ received_date, recipient_name, ...handed }) => ({
      ...handed,
      id: `${handed.id.slice(0, -3)}9${String(at).padStart(2, '0')}`,
      number: `TTF/2026/03/000${String(at + 1)}`,
      status,
      currency: idr,
      ...(status === 'RECEIVED' && received_date !== undefined && recipient_name !== undefined
        ? { received_date, recipient_name }
        : {}),
    })),
  ),
  total: 3,
};

/** What Ctrl K finds of a Pelanggan whose name is six words. */
const sixWords = 'PT Cakra Buana Logistik Nusantara Jaya';
const foundLong: Schemas['SearchResults'] = {
  ...found,
  parties: found.parties.map((party) => ({ ...party, name: sixWords })),
  documents: found.documents.map((document) => ({ ...document, subject: sixWords })),
};

/** An answer of the fixtures that holds too little, and what the sweep answers instead. */
const fuller = new Map<unknown, unknown>([
  [handovers, everyStatus],
  [found, foundLong],
]);

/** Every name, Kode Pajak, and code of a Rekening Kas/Bank in `value`, as long as the company's. */
function lengthened(value: unknown): unknown {
  if (typeof value === 'string') {
    return parties.reduce((text, [short, long]) => text.replace(short, long), value);
  }
  if (Array.isArray(value)) {
    return value.map(lengthened);
  }
  if (typeof value !== 'object' || value === null) {
    return value;
  }
  const entries = Object.fromEntries(
    Object.entries(value).map(([key, each]) => [key, lengthened(each)]),
  );
  const { code, kind, name } = entries;
  if (code === 'PPN12') {
    return { ...entries, code: 'PPN12-PPH23' };
  }
  // A Rekening Kas/Bank: its code there has up to 12 letters.
  if (
    typeof code === 'string' &&
    typeof name === 'string' &&
    (kind === 'BANK' || kind === 'CASH')
  ) {
    const long = code === 'BCA' ? 'MANDIRIGIRO1' : `${code}OPERASIONAL1`.slice(0, 12);
    return { ...entries, code: long };
  }
  return entries;
}

/**
 * `body` as the company would fill it: names and codes as long as its own, the number of a
 * document paid from a bank with its Rekening Kas/Bank, and a list whose rows are all Draf holding
 * a posted one of each too. A list of Draf alone showed no number, and none was seen to run over
 * the name beside it (30 December 2026).
 */
export function asUsed(path: string, body: unknown): unknown {
  // By its path: a visit may hold a copy of the fixtures' list.
  const held = path === '/api/v1/fiscal-years' ? fourYears(body) : (fuller.get(body) ?? body);
  const named: unknown = lengthened(
    JSON.parse(
      JSON.stringify(held).replace(
        /"(PAY|PP|PV|BKM|BKK|TRF|PDP)(?:\/[A-Z\d]+)?\/(\d{4}\/\d{2}\/\d{4})"/g,
        (_, kind: string, rest: string) => `"${kind === 'PAY' ? 'PP' : kind}/MANDIRIGIRO1/${rest}"`,
      ),
    ),
  );
  const start = numbers[path];
  if (
    start === undefined ||
    typeof named !== 'object' ||
    named === null ||
    !('items' in named) ||
    !Array.isArray(named.items)
  ) {
    return named;
  }
  const rows: unknown[] = named.items;
  const posted = rows.flatMap((row, at) =>
    typeof row === 'object' && row !== null && !('number' in row) && 'id' in row
      ? [
          {
            ...row,
            id: `${String(row.id).slice(0, -3)}9${String(at).padStart(2, '0')}`,
            status: 'POSTED',
            number: `${start}/2026/12/000${String(at + 1)}`,
          },
        ]
      : [],
  );
  return { ...named, items: [...posted, ...rows], total: rows.length + posted.length };
}
