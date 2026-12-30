/** The page a Pelanggan or a Vendor is added and changed on (4B). */
export const masterPage = {
  identity: 'Identitas',
  billing: 'Penagihan',
  tax: 'Pajak',
  unchanged: 'Belum ada perubahan',
  changed: 'Ada perubahan yang belum disimpan',
  history: 'Riwayat',
  updated: 'Diubah',
  created: 'Dibuat',
  moreActions: 'Aksi lain',
} as const;

export const statusFilter = {
  label: 'Status',
  all: 'Semua',
  active: 'Aktif',
  inactive: 'Nonaktif',
} as const;

export const masterRecords = {
  // Names the row for a screen reader; the button reads Ubah.
  editRow: (name: string) => `Ubah ${name}`,
  codeLater: 'Kode tidak dapat diubah setelah disimpan.',
} as const;
