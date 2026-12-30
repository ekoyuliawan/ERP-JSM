import { agingColumns } from './shared.ts';

export const payablesAging = {
  title: 'Umur Utang',
  vendorOrBillLabel: 'Vendor / Tagihan',
  billDateLabel: 'Tanggal tagihan',
  ...agingColumns,
  vendorTotal: (code: string) => `Total ${code}`,
  empty: 'Tidak ada utang pada tanggal ini.',
  note: 'Total semua Vendor sama dengan saldo Akun Utang Usaha di Buku Besar pada tanggal ini.',
} as const;
