import { count, emptiedOnLines } from './shared.ts';

export const manualJournals = {
  title: 'Jurnal Umum',
  /** One of its documents, after a count, such as "4 jurnal dipilih". */
  noun: 'jurnal',
  empty: 'Belum ada Jurnal Umum.',
  emptyFiltered: 'Tidak ada Jurnal Umum yang cocok dengan filter.',
  total: (total: number) => `${count(total)} Jurnal Umum`,
  create: 'Buat Jurnal Umum',
  newTitle: 'Jurnal Umum baru',
  editTitle: (code: string) => `Ubah Jurnal Umum ${code}`,
  copy: 'Salin jurnal',
  copiedFrom: (number: string) => `Disalin dari Jurnal Umum ${number}`,
  copiedDate: (date: string) => `Tanggal jurnal menjadi hari ini, ${date}.`,
  copiedReferenceShort: 'Referensi eksternal dikosongkan',
  copiedReferenceCleared: (reference: string) => `Referensi eksternal ${reference} dikosongkan.`,
  copiedDescriptionMonth: (from: string, to: string) => `Deskripsi: ${from} menjadi ${to}.`,
  copiedMemoMonth: (lines: string, from: string, to: string) =>
    `Keterangan baris ${lines}: ${from} menjadi ${to}.`,
  copiedEmptied: 'Dikosongkan karena tidak bisa dipakai lagi:',
  copiedEmptiedLines: emptiedOnLines,
  /** Pembalikan bulan berikutnya (GLOSSARY: Accrual Reversal). */
  reverse: 'Buat pembalikan',
  reverseTitle: (number: string) => `Buat pembalikan ${number}`,
  reverseHelp: (number: string, date: string) =>
    `Pembalikan bulan berikutnya: Draf baru berisi semua baris Jurnal Umum ${number} tanggal ${date} dengan sisi ditukar. Jurnal asalnya tidak berubah.`,
  reverseDateLabel: 'Tanggal pembalikan',
  reverseDateRequired: 'Tanggal pembalikan wajib diisi',
  reverseDateNotAfter: (date: string) => `Tanggal harus sesudah ${date}`,
  reverseCancel: 'Batal',
  reverseConfirm: 'Buat pembalikan',
  reverseExists: 'Jurnal ini sudah punya pembalikan.',
  reverseOpenExisting: (code: string) => `Buka ${code}`,
  reverseConflict:
    'Jurnal ini sudah diubah oleh orang lain. Tutup jendela ini dan periksa jurnalnya lagi.',
  reverseFailed: 'Pembalikan gagal dibuat. Coba lagi beberapa saat lagi.',
  /** The mark of a journal that is to be reversed, which only reminds. */
  reverseNextMonthHeading: 'Pembalikan',
  reverseNextMonthLabel: 'Perlu dibalik bulan berikutnya',
  reverseNextMonthWaiting: 'Belum dibalik',
  reverseNextMonthDone: 'Sudah dibalik',
  /** Hapus tanda, of a journal Belum dibalik: for good, and the ledger stays. */
  removeMark: 'Hapus tanda',
  removeMarkTitle: (number: string) => `Hapus tanda Perlu dibalik ${number}?`,
  removeMarkHelp:
    'Jurnal ini tidak lagi diingatkan. Buku Besar tidak berubah. Tanda tidak bisa dipasang lagi.',
  removeMarkConfirm: 'Hapus tanda',
  removeMarkConflict:
    'Jurnal ini sudah dibalik atau diubah oleh orang lain. Tutup jendela ini dan periksa jurnalnya lagi.',
  removeMarkFailed: 'Tanda gagal dihapus. Coba lagi beberapa saat lagi.',
  markRemovedDone: 'Tanda pembalikan sudah dihapus.',
  /** The fact Pembalikan afterwards, and the step of the Document Trail. */
  markRemoved: 'Tanda dihapus',
  markRemovedStep: 'Tanda pembalikan dihapus',
  reversedByTitle: 'Dibalik oleh',
  reversesTitle: 'Pembalikan dari',
  /** Under the link of a reversal that is still a Draf, which may be edited. */
  reversalKeepsLines: 'Akun, Pusat Biaya, sisi, dan nominalnya harus tetap kebalikan jurnal asal.',
  /** Under the reversals when every one of them was voided. */
  reversalsVoided: 'Pembalikannya dibatalkan, jadi jurnal ini belum dibalik.',
  voidReversedTitle: 'Jurnal ini belum bisa dibatalkan',
  voidReversedHelp: {
    DRAFT: 'Jurnal ini punya pembalikan yang masih Draf. Hapus Draf itu lebih dulu.',
    SUBMITTED:
      'Jurnal ini punya pembalikan yang sudah diajukan. Kembalikan ke Draf lalu hapus lebih dulu.',
    POSTED: 'Jurnal ini sudah dibalik. Void pembalikannya lebih dulu.',
  },
  sourceNotFound:
    'Jurnal Umum yang akan disalin tidak ditemukan. Bila masih Draf, mungkin sudah dihapus.',
  sourceLoadFailed: 'Jurnal Umum yang akan disalin gagal dimuat. Coba lagi beberapa saat lagi.',
  dateLabel: 'Tanggal',
  descriptionLabel: 'Deskripsi',
  referenceLabel: 'Referensi eksternal',
  currencyLabel: 'Mata uang',
  currencyValue: (code: string, rate: string) => `${code}, kurs ${rate}`,
  dateFromLabel: 'Dari tanggal',
  dateToLabel: 'Sampai tanggal',
  accountLabel: 'Akun',
  sideLabel: 'Sisi',
  side: { DEBIT: 'Debit', CREDIT: 'Kredit' },
  amountLabel: 'Nominal',
  costCenterLabel: 'Pusat Biaya',
  memoLabel: 'Keterangan',
  totalDebitLabel: 'Total Debit',
  totalCreditLabel: 'Total Kredit',
  /** The two totals of a Draf saved incomplete, which leave its incomplete lines out. */
  provisionalTotalDebitLabel: 'Total Debit sementara',
  provisionalTotalCreditLabel: 'Total Kredit sementara',
  differenceLabel: 'Selisih',
  balanced: 'Seimbang',
  unbalanced: 'Belum seimbang',
  heavier: (side: string) => `Belum seimbang: ${side} lebih besar`,
  dateRequired: 'Tanggal wajib diisi',
  accountRequired: 'Pilih Akun',
  descriptionMissing: 'Deskripsi belum diisi',
  amountRequired: 'Nominal wajib diisi',
  amountInvalid: 'Tulis nominal seperti 1.500.000,50',
  amountPositive: 'Nominal harus lebih dari 0',
  amountDecimals: (decimals: number, currency: string) =>
    `Paling banyak ${String(decimals)} desimal untuk ${currency}`,
  saveFailed: 'Jurnal Umum gagal disimpan. Coba lagi beberapa saat lagi.',
  notDraft: 'Hanya Jurnal Umum berstatus Draf yang dapat diubah.',
  optionsFailed: 'Pilihan Akun dan Pusat Biaya gagal dimuat. Coba lagi beberapa saat lagi.',
} as const;
