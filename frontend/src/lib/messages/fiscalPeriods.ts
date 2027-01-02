import { count } from './shared.ts';

export const fiscalPeriods = {
  title: 'Tahun Fiskal & Periode Fiskal',
  loadFailed: 'Tahun Fiskal gagal dimuat. Coba lagi beberapa saat lagi.',
  empty: 'Belum ada Tahun Fiskal. Buat Tahun Fiskal pertama untuk membuka Periode Fiskal.',
  create: 'Buat Tahun Fiskal',
  createTitle: 'Buat Tahun Fiskal',
  startYearLabel: 'Tahun mulai',
  startYearHelp:
    'Tahun kalender bulan pertama Tahun Fiskal. Tahun berikutnya harus menyambung tahun terakhir.',
  startYearInvalid: 'Tahun mulai harus antara 1900 dan 9998',
  submit: 'Buat',
  cancel: 'Batal',
  created: (name: string) => `${name} dibuat beserta 12 Periode Fiskal.`,
  createFailed: 'Tahun Fiskal gagal dibuat. Coba lagi beberapa saat lagi.',
  periodLabel: 'Periode Fiskal',
  datesLabel: 'Tanggal',
  statusLabel: 'Status',
  historyLabel: 'Riwayat',
  actionsLabel: 'Aksi',
  open: 'Terbuka',
  closed: 'Ditutup',
  close: 'Tutup',
  reopen: 'Buka kembali',
  closeConfirm: (period: string) => `Tutup Periode Fiskal ${period}?`,
  closeConfirmHelp: 'Periode Fiskal yang ditutup menolak semua posting dan void.',
  checking: 'Memeriksa dokumen yang belum selesai…',
  nothingToCheck:
    'Tidak ada dokumen belum diposting, Faktur Pajak penjualan belum dicatat, atau jurnal belum dibalik.',
  holdsClose: 'Belum bisa ditutup. Posting atau kembalikan ke Draf dulu:',
  checkFirst: 'Periksa dulu; tidak menahan penutupan:',
  submittedCounted: (total: number, kind: string) => `${count(total)} ${kind} Diajukan`,
  draftCounted: (total: number, kind: string) => `${count(total)} ${kind} Draf`,
  taxInvoiceCounted: (total: number, kind: string) => `${count(total)} ${kind} tanpa Faktur Pajak`,
  unreversed: (total: number, before: string) =>
    `${count(total)} Jurnal Umum bertanggal sebelum ${before} belum dibalik`,
  retry: 'Coba lagi',
  checkFailed:
    'Dokumen yang belum selesai gagal diperiksa. Anda tetap bisa mencoba menutup periode.',
  reopenConfirm: (period: string) => `Buka kembali Periode Fiskal ${period}?`,
  confirmClose: 'Tutup periode',
  confirmReopen: 'Buka kembali periode',
  closedDone: (period: string) => `Periode Fiskal ${period} ditutup.`,
  reopenedDone: (period: string) => `Periode Fiskal ${period} dibuka kembali.`,
  closedBy: (at: string, name: string) => `Ditutup ${at} oleh ${name}`,
  reopenedBy: (at: string, name: string) => `Dibuka kembali ${at} oleh ${name}`,
  closeOutOfOrder:
    'Hanya Periode Fiskal Terbuka yang paling awal yang dapat ditutup. Daftar sudah dimuat ulang.',
  reopenOutOfOrder:
    'Hanya Periode Fiskal yang terakhir ditutup yang dapat dibuka kembali. Daftar sudah dimuat ulang.',
  closePending: (period: string) =>
    `Periode Fiskal ${period} belum dapat ditutup. Posting atau kembalikan ke Draf dulu:`,
  pendingCount: (count: number, label: string) => `${String(count)} ${label}`,
  closeRetainedEarningsUnmapped:
    'Periode terakhir Tahun Fiskal belum dapat ditutup karena Akun Laba Ditahan belum dipetakan: Jurnal Penutup memindahkan laba tahun ini ke Akun itu.',
  closingEntries: (numbers: string[]) => `Jurnal Penutup: ${numbers.join(', ')}`,
  conflict: 'Periode Fiskal sudah diubah orang lain. Daftar sudah dimuat ulang; coba lagi.',
  changeFailed: 'Status Periode Fiskal gagal diubah. Coba lagi beberapa saat lagi.',
  total: (total: number) => `${count(total)} Tahun Fiskal`,
} as const;
