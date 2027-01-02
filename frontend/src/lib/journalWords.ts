/**
 * A journal's description beside the column of its number: without `number`, which is said there,
 * so the name of its party has the room (#712, #775).
 */
export const withoutNumber = (description: string, number: string | undefined) =>
  description
    .split(' ')
    .filter((word) => word !== number)
    .join(' ');

/** Below this a Keterangan has no room for the words a journal opens with before its party (#791). */
export const narrowForWords = '(max-width: 1199.98px)';

// What the server writes between a document's number and its party, by the document's label.
const openings = [
  ['Penerimaan Pelanggan', 'dari'],
  ['Pengembalian Dana Pelanggan', 'kepada'],
  ['Pembayaran Vendor', 'kepada'],
  ['Kas Keluar', 'kepada'],
  ['Kas Masuk', 'dari'],
  ['Faktur Penjualan', '-'],
  ['Uang Muka Pelanggan', '-'],
  ['Tagihan Vendor', '-'],
  ['Uang Muka Vendor', '-'],
  // Its two Rekening Kas/Bank stand for the party.
  ['Transfer Kas/Bank', 'dari'],
] as const;

/**
 * A document's journal description with its party first, for a narrow window: the number's column
 * already tells the kind of document. A description written otherwise only loses its number.
 */
export function partyFirst(description: string, number: string): string {
  for (const [label, join] of openings) {
    const opening = `${label} ${number} ${join} `;
    if (description.startsWith(opening)) {
      return description.slice(opening.length);
    }
  }
  // A Nota Kredit names the Faktur it reduces before its Pelanggan.
  const credit = `Nota Kredit ${number} atas `;
  if (description.startsWith(credit)) {
    const [invoice, ...party] = description.slice(credit.length).split(' - ');
    if (party.length > 0) {
      return `${party.join(' - ')}, atas ${String(invoice)}`;
    }
  }
  return withoutNumber(description, number);
}
