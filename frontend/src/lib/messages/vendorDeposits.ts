import { count, vendorBillText } from './shared.ts';

export const vendorDeposits = {
  ...vendorBillText,
  title: 'Uang Muka Vendor',
  /** One of its documents, after a count, such as "4 uang muka dipilih". */
  noun: 'uang muka',
  empty: 'Belum ada Uang Muka Vendor.',
  emptyFiltered: 'Tidak ada Uang Muka Vendor yang cocok dengan filter.',
  total: (total: number) => `${count(total)} Uang Muka Vendor`,
  posted: (posted: number) => `${count(posted)} uang muka diposting`,
  create: 'Buat Uang Muka Vendor',
  newTitle: 'Uang Muka Vendor baru',
  editTitle: (code: string) => `Ubah Uang Muka Vendor ${code}`,
  amountLabel: 'Nominal',
  pph23OverLine: 'PPh 23 tidak boleh melebihi Nominal',
  saveFailed: 'Uang Muka Vendor gagal disimpan. Coba lagi beberapa saat lagi.',
  notDraft: 'Hanya Uang Muka Vendor berstatus Draf yang dapat diubah.',
  optionsFailed: 'Pilihan Vendor dan Kode Pajak gagal dimuat. Coba lagi beberapa saat lagi.',
  noPayments: 'Belum ada Pembayaran Vendor yang diposting untuk uang muka ini.',
  voidPaidTitle: 'Uang muka ini belum bisa dibatalkan',
  taxInvoiceConflict: 'Uang Muka Vendor berubah. Muat ulang halaman ini.',
  depositRemainingLabel: 'Sisa uang muka',
  usesTitle: 'Dipotong tagihan',
  noUses: 'Belum ada Tagihan Vendor yang memotong uang muka ini.',
  voidUsedTitle: 'Uang muka ini belum bisa dibatalkan',
  voidUsedHelp: 'Batalkan dulu tagihan yang memotongnya.',
} as const;
