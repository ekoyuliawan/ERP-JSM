export const accountMappings = {
  mappingColumn: 'Pemetaan',
  accountColumn: 'Akun',
  noteColumn: 'Keterangan',
  title: 'Pemetaan Akun',
  loadFailed: 'Pemetaan Akun gagal dimuat. Coba lagi beberapa saat lagi.',
  unmapped: 'Belum ditunjuk',
  placeholder: 'Pilih Akun',
  noCandidates: 'Belum ada Akun yang memenuhi syarat.',
  submit: 'Simpan',
  submitRow: (mapping: string) => `Simpan ${mapping}`,
  saved: 'Pemetaan Akun tersimpan.',
  saveFailed: 'Pemetaan Akun gagal disimpan. Coba lagi beberapa saat lagi.',
  conflict: 'Pemetaan Akun sudah diubah orang lain. Muat ulang untuk melihat versi terbaru.',
  locked: 'Terkunci',
  lockedHint: (mapping: string) =>
    `Akun ini sudah memiliki transaksi, sehingga ${mapping} tidak dapat dipindah ke Akun lain.`,
  lockedError: (mapping: string) =>
    `Pemetaan ${mapping} terkunci karena Akunnya sudah memiliki transaksi. Muat ulang halaman untuk melihat keadaan terbaru.`,
  codes: {
    RETAINED_EARNINGS: {
      label: 'Laba Ditahan',
      hint: 'Akun Detail aktif bertipe Ekuitas dengan Pos Laporan "Saldo laba". Laba tahun berjalan ditutup ke Akun ini.',
    },
    AR_TRADE: {
      label: 'Piutang Usaha',
      hint: 'Akun Detail aktif bertipe Aset tanpa kewajiban Pusat Biaya dan belum memiliki transaksi. Faktur Penjualan mendebit Akun ini; Jurnal Umum tidak dapat menyentuhnya.',
    },
    PPN_OUT: {
      label: 'PPN Keluaran',
      hint: 'Akun Detail aktif bertipe Liabilitas tanpa kewajiban Pusat Biaya. Faktur Penjualan mengkredit PPN ke Akun ini.',
    },
    OPENING_BALANCE_EQUITY: {
      label: 'Ekuitas Saldo Awal',
      hint: 'Akun Detail aktif bertipe Ekuitas tanpa kewajiban Pusat Biaya. Saldo Awal Piutang mengkredit Akun ini sebesar totalnya.',
    },
    PPH23_PREPAID: {
      label: 'PPh 23 Dibayar Dimuka',
      hint: 'Akun Detail aktif bertipe Aset tanpa kewajiban Pusat Biaya. Penerimaan Pelanggan mendebit Akun ini sebesar PPh 23 yang dipotong Pelanggan.',
    },
    SALES_DISCOUNT: {
      label: 'Diskon Penjualan',
      hint: 'Akun Detail aktif bertipe Pendapatan atau Beban tanpa kewajiban Pusat Biaya; Pos Laporannya menentukan apakah diskon tampil sebagai pengurang pendapatan atau beban. Penerimaan Pelanggan mendebit Akun ini sebesar Diskon pelunasan, tanpa koreksi PPN Keluaran.',
    },
    AP_TRADE: {
      label: 'Utang Usaha',
      hint: 'Akun Detail aktif bertipe Liabilitas tanpa kewajiban Pusat Biaya dan belum memiliki transaksi. Tagihan Vendor mengkredit Akun ini; Jurnal Umum dan Kas Keluar tidak dapat memakainya.',
    },
    PPN_IN: {
      label: 'PPN Masukan',
      hint: 'Akun Detail aktif bertipe Aset tanpa kewajiban Pusat Biaya. Tagihan Vendor mendebit PPN yang dapat dikreditkan ke Akun ini.',
    },
    PPH23_PAYABLE: {
      label: 'Utang PPh 23',
      hint: 'Akun Detail aktif bertipe Liabilitas tanpa kewajiban Pusat Biaya. Tagihan Vendor mengkredit Akun ini sebesar PPh 23 yang dipotong dari Vendor.',
    },
    PURCHASE_DISCOUNT: {
      label: 'Potongan Pembelian',
      hint: 'Akun Detail aktif bertipe Pendapatan atau Beban tanpa kewajiban Pusat Biaya. Pembayaran Vendor mengkredit Akun ini sebesar Potongan.',
    },
    PURCHASE_DEPOSIT: {
      label: 'Uang Muka Pembelian',
      hint: 'Akun Detail aktif bertipe Aset tanpa kewajiban Pusat Biaya. Uang Muka Vendor mendebit Akun ini sebesar Nominal.',
    },
    SALES_DEPOSIT: {
      label: 'Uang Muka Penjualan',
      hint: 'Akun Detail aktif bertipe Liabilitas tanpa kewajiban Pusat Biaya. Uang Muka Pelanggan mengkredit Akun ini sebesar Nominal; Kas Masuk dan Kas Keluar tidak dapat memakainya.',
    },
  },
} as const;
