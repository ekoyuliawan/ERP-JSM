import { agingColumns } from './shared.ts';

export const receivablesAging = {
  title: 'Umur Piutang',
  customerOrInvoiceLabel: 'Pelanggan / Faktur',
  invoiceDateLabel: 'Tanggal faktur',
  ...agingColumns,
  creditLabel: 'Kredit Pelanggan',
  customerTotal: (code: string) => `Total ${code}`,
  empty: 'Tidak ada piutang maupun Kredit Pelanggan pada tanggal ini.',
  note: 'Jumlah tiap Pelanggan sudah dikurangi Kredit Pelanggan; total semua Pelanggan sama dengan saldo Akun Piutang Usaha di Buku Besar pada tanggal ini.',
} as const;
