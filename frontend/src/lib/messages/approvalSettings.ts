export const approvalSettings = {
  title: 'Persetujuan Dokumen',
  typesSection: 'Jenis yang wajib disetujui',
  typesHelp: 'Dokumen yang dicentang harus disetujui orang lain sebelum bisa diposting.',
  /** Spec #675, 12: what is suggested to start with. Nothing is ticked by itself. */
  suggestion:
    'Saran awal: Faktur Penjualan, Uang Muka Pelanggan, Nota Kredit, Pengembalian Dana Pelanggan, Tagihan Vendor, Uang Muka Vendor, dan Kas Keluar.',
  /** What a change does to what is already under way (spec #675, 13). */
  reminders: [
    'Dokumen yang sudah Diajukan ikut terkena begitu jenisnya dicentang.',
    'Bila centangnya dilepas, dokumen yang Diajukan langsung boleh diposting.',
    'Pengaju tidak bisa menyetujui ajuannya sendiri, juga Administrator. Pastikan ada User lain yang Role-nya punya izin Setujui.',
  ],
  separationSection: 'Pemisahan tugas',
  forbidOwnPosting: 'Pengaju tidak boleh memposting dokumennya sendiri',
  forbidOwnPostingHelp:
    'Berlaku untuk semua jenis dokumen dan semua User, juga Administrator. Yang dilihat hanya pengajunya.',
  /** Shown while it is being switched on (#591). */
  forbidOwnPostingWarning:
    'Dokumen yang sudah Diajukan ikut terkena. Pastikan paling sedikit dua User boleh memposting, supaya ajuan seorang pemosting bisa diposting orang lain.',
  submit: 'Simpan',
  saved: 'Perubahan tersimpan.',
  loadFailed: 'Persetujuan Dokumen gagal dimuat. Coba lagi beberapa saat lagi.',
  saveFailed: 'Perubahan gagal disimpan. Coba lagi beberapa saat lagi.',
  conflict: 'Data sudah diubah orang lain. Muat ulang untuk melihat versi terbaru.',
  updatedBy: (at: string, name: string) => `Terakhir diubah ${at} oleh ${name}`,
  neverChanged: 'Belum pernah diubah.',
} as const;
