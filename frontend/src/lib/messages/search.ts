export const search = {
  title: 'Cari',
  button: 'Buka atau cari',
  placeholder: 'Nomor, nama, jumlah, atau halaman',
  pages: 'Halaman',
  create: 'Buat',
  recent: 'Terakhir dibuka',
  createDocument: 'Buat dokumen',
  documents: 'Dokumen, terbaru di atas',
  customers: 'Pelanggan',
  vendors: 'Vendor',
  createForCustomer: 'Buat untuk Pelanggan ini',
  createForVendor: 'Buat untuk Vendor ini',
  report: 'Laporan',
  voided: 'Dibatalkan',
  inactive: 'Nonaktif',
  all: (count: number, label: string) => `Lihat semua ${String(count)} ${label}`,
  openList: (label: string) => `Buka daftar ${label}`,
  searching: 'Mencari dokumen…',
  failed: 'Pencarian data gagal.',
  retry: 'Coba cari lagi',
  found: (count: number) => `${String(count)} dokumen dan nama ditemukan`,
  none: (query: string) => `Tidak ada yang cocok dengan “${query}”.`,
  /** Says only what this User's search looked in. */
  searched: (documents: boolean, parties: readonly string[]) => {
    const named = parties.join(' dan ');
    const what = documents
      ? ['Nomor, nama, dan jumlah dokumen', named].filter((part) => part !== '').join(' serta ')
      : named;
    return `${what} juga sudah dicari.`;
  },
  tooShort: 'Ketik sedikitnya 2 huruf untuk mencari dokumen.',
  tryThis: 'Coba ini',
  escape: 'Esc',
  choose: 'pilih',
  open: 'buka',
} as const;
