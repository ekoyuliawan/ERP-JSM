import { count, creditSourceKind } from './shared.ts';

export const customerRefunds = {
  /** Of a Kredit Pelanggan another Diajukan refund is about to draw too. */
  claims: {
    lead: 'Pengembalian lain yang diajukan:',
    overOutstanding: 'Bersama pengembalian ini melebihi Kredit Pelanggan.',
    overOutstandingOf: (available: string) =>
      `Bersama pengembalian ini melebihi Kredit Pelanggan ${available}.`,
    over: (customer: string) =>
      `Kredit Pelanggan ${customer} bisa dikembalikan melebihi yang tersedia`,
    alsoElsewhere: (customer: string) => `Pelanggan ${customer} punya pengembalian lain`,
  },
  title: 'Pengembalian Dana Pelanggan',
  /** One of its documents, after a count, such as "4 pengembalian dipilih". */
  noun: 'pengembalian',
  empty: 'Belum ada Pengembalian Dana Pelanggan.',
  emptyFiltered: 'Tidak ada Pengembalian Dana Pelanggan yang cocok dengan filter.',
  total: (total: number) => `${count(total)} Pengembalian Dana Pelanggan`,
  posted: (posted: number) => `${count(posted)} pengembalian diposting`,
  create: 'Buat Pengembalian Dana Pelanggan',
  newTitle: 'Pengembalian Dana Pelanggan baru',
  editTitle: (code: string) => `Ubah Pengembalian Dana Pelanggan ${code}`,
  customerLabel: 'Pelanggan',
  allCustomers: 'Semua',
  cashAccountLabel: 'Rekening Kas/Bank',
  allCashAccounts: 'Semua',
  dateLabel: 'Tanggal pengembalian',
  // The list is of one kind of date, so its column only needs the word.
  dateColumnLabel: 'Tanggal',
  dateFromLabel: 'Tanggal pengembalian dari',
  dateToLabel: 'Tanggal pengembalian sampai',
  amountLabel: 'Nominal',
  referenceLabel: 'Referensi',
  notesLabel: 'Catatan',
  currencyLabel: 'Mata uang',
  currencyValue: (code: string, rate: string) => `${code}, kurs ${rate}`,
  help: 'Mengembalikan uang Kredit Pelanggan (lebih bayar yang belum dipakai) dari rekening kas atau bank. Kredit diambil dari penerimaan tertua lebih dulu; hanya penerimaan bertanggal sama atau lebih awal dari tanggal pengembalian yang bisa diambil.',
  creditAvailableLabel: 'Kredit Pelanggan tersedia',
  creditLeftLabel: 'Kredit tersisa setelah pengembalian',
  creditExceeds: (available: string) =>
    `Nominal melebihi Kredit Pelanggan tersedia ${available}; Ajukan akan menolaknya.`,
  creditFailed: 'Kredit Pelanggan gagal dimuat. Coba lagi beberapa saat lagi.',
  chooseCustomerAndDate: 'Pilih Pelanggan dan tanggal pengembalian untuk melihat Kredit Pelanggan.',
  creditSourcesTitle: 'Kredit yang dikembalikan',
  creditSourcesHelp:
    'Penerimaan Pelanggan atau Nota Kredit yang kreditnya diambil, dari yang tertua.',
  creditSourceKind,
  customerRequired: 'Pilih Pelanggan',
  cashAccountRequired: 'Pilih Rekening Kas/Bank',
  dateRequired: 'Tanggal pengembalian wajib diisi',
  amountRequired: 'Nominal wajib diisi',
  amountInvalid: 'Tulis nominal seperti 1.500.000,50',
  amountPositive: 'Nominal harus lebih dari 0',
  amountDecimals: (decimals: number, currency: string) =>
    `Paling banyak ${String(decimals)} desimal untuk ${currency}`,
  saveFailed: 'Pengembalian Dana Pelanggan gagal disimpan. Coba lagi beberapa saat lagi.',
  notDraft: 'Hanya Pengembalian Dana Pelanggan berstatus Draf yang dapat diubah.',
  optionsFailed:
    'Pilihan Pelanggan dan Rekening Kas/Bank gagal dimuat. Coba lagi beberapa saat lagi.',
} as const;
