import { count } from './shared.ts';

export const costCenters = {
  title: 'Pusat Biaya',
  loadFailed: 'Pusat Biaya gagal dimuat. Coba lagi beberapa saat lagi.',
  empty: 'Belum ada Pusat Biaya.',
  emptyFiltered: 'Tidak ada Pusat Biaya dengan status ini.',
  add: 'Tambah Pusat Biaya',
  addTitle: 'Tambah Pusat Biaya',
  edit: 'Ubah',
  editTitle: (code: string) => `Ubah Pusat Biaya ${code}`,
  submit: 'Simpan',
  cancel: 'Batal',
  saved: 'Pusat Biaya tersimpan.',
  saveFailed: 'Pusat Biaya gagal disimpan. Coba lagi beberapa saat lagi.',
  conflict:
    'Pusat Biaya sudah diubah orang lain. Tutup lalu buka kembali untuk melihat versi terbaru.',
  codeLabel: 'Kode',
  codeFixed: 'Kode tidak dapat diubah.',
  nameLabel: 'Nama',
  activeLabel: 'Aktif',
  statusLabel: 'Status',
  actionsLabel: 'Aksi',
  active: 'Aktif',
  inactive: 'Nonaktif',
  codeRequired: 'Kode wajib diisi',
  nameRequired: 'Nama wajib diisi',
  total: (total: number) => `${count(total)} Pusat Biaya`,
} as const;
