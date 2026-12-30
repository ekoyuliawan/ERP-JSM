import { count } from './shared.ts';

export const paymentTerms = {
  title: 'Termin pembayaran',
  loadFailed: 'Termin pembayaran gagal dimuat. Coba lagi beberapa saat lagi.',
  empty: 'Belum ada Termin pembayaran.',
  emptyFiltered: 'Tidak ada Termin pembayaran yang cocok.',
  add: 'Tambah Termin pembayaran',
  addTitle: 'Tambah Termin pembayaran',
  edit: 'Ubah',
  editTitle: (name: string) => `Ubah Termin pembayaran ${name}`,
  submit: 'Simpan',
  cancel: 'Batal',
  saved: 'Termin pembayaran tersimpan.',
  saveFailed: 'Termin pembayaran gagal disimpan. Coba lagi beberapa saat lagi.',
  conflict:
    'Termin pembayaran sudah diubah orang lain. Tutup lalu buka kembali untuk melihat versi terbaru.',
  // The name is the master's code: a Payment Term has no separate code.
  codeLabel: 'Nama',
  netDaysLabel: 'Net (hari)',
  netDaysHelp: '0 untuk tunai. Jatuh tempo = tanggal tagihan + Net hari.',
  discountPercentLabel: 'Diskon pelunasan (%)',
  discountDaysLabel: 'Batas hari diskon',
  discountHelp:
    'Isi bila ada diskon karena tagihan dilunasi lebih cepat, mis. 2% bila lunas dalam 10 hari. Kosongkan keduanya bila tanpa diskon.',
  numbersFixed:
    'Net dan diskon tidak dapat diubah selama Termin ini sudah dipakai. Nonaktifkan Termin ini dan buat yang baru bila angkanya perlu berbeda.',
  netColumn: 'Net',
  net: (days: number) => (days === 0 ? 'Tunai' : `${String(days)} hari`),
  discountColumn: 'Diskon pelunasan',
  discount: (percent: string, days: number) => `${percent}% bila lunas dalam ${String(days)} hari`,
  noDiscount: '—',
  activeLabel: 'Aktif',
  statusLabel: 'Status',
  actionsLabel: 'Aksi',
  active: 'Aktif',
  inactive: 'Nonaktif',
  nameRequired: 'Nama wajib diisi',
  netInvalid: 'Isi 0 sampai 365 hari',
  discountPercentInvalid: 'Isi di atas 0 dan di bawah 100, mis. 2 atau 2,5',
  discountDaysInvalid: 'Isi 0 sampai Net hari',
  discountTogether: 'Isi diskon dan batas harinya bersama, atau kosongkan keduanya',
  total: (total: number) => `${count(total)} Termin pembayaran`,
} as const;
