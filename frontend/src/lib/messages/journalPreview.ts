export const journalPreview = {
  title: 'Jurnal yang akan terbentuk',
  dated: (date: string, period: string) => `Tanggal ${date}, periode ${period}`,
  loading: 'Menghitung jurnal…',
  rejected: 'Posting akan ditolak',
  failed: 'Jurnal belum bisa dimuat.',
  failedPostable: 'Jurnal belum bisa dimuat. Posting tetap bisa dilakukan.',
  fixes: {
    accountMappings: 'Buka Pemetaan Akun',
    fiscalYears: 'Buka Tahun Fiskal',
    accounts: 'Buka Bagan Akun',
  },
} as const;
