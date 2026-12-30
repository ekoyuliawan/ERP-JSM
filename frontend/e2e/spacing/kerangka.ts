// The frame around every page: the menu rail and the bar over the page. A row names a page it is
// seen on, which the check of the frame opens.
import type { Row } from './rows.ts';

export const kerangka: readonly Row[] = [
  '/ · ikon · span.period',
  '/ · tepi · button.item «Kas & Bank» dalam nav.rail',
  '/ · tepi · button.item «Pengaturan» dalam nav.rail',
  '/ · tepi · span.searchKeys>kbd «Ctrl K» dalam span.searchKeys>kbd',
  '/cash-bank/receipts · tepi · button.item «Kas & Bank» dalam button.item',
  '/finance/manual-journals · tepi · button.item «Keuangan» dalam button.item',
  '/purchasing/bills · tepi · button.item «Pembelian» dalam button.item',
  '/sales/invoices · tepi · button.item «Penjualan» dalam button.item',
  '/settings/company · tepi · button.item «Pengaturan» dalam button.item',
];
