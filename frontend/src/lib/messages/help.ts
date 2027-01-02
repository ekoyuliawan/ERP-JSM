import { nav } from './nav.ts';

/** What Catat Faktur Pajak says on a Faktur Penjualan and on a Tagihan Vendor alike. */
const askOrSaveHelp = {
  question: 'Simpan draf atau Simpan & ajukan?',
  answer:
    'Simpan draf menyimpan tanpa mengirimnya ke pemeriksa. Simpan & ajukan mengirimnya untuk diperiksa. Bagian bawah form mengatakan apakah dokumennya sudah siap.',
};

export const help = {
  title: 'Bantuan',
  close: 'Tutup Bantuan',
  here: 'Di halaman ini',
  search: 'Cari di Bantuan',
  elsewhere: 'Di halaman lain',
  nothingFound: 'Tidak ada yang cocok di Bantuan.',
  /** Each is asked only of a User whose Beranda holds what it answers. */
  home: {
    waiting: {
      question: 'Mulai dari mana?',
      answer:
        'Bagian Menunggu Anda menghitung dokumen yang perlu dikerjakan. Pilih satu baris untuk melihat dokumennya.',
    },
    approve: {
      question: 'Menyetujui dokumen?',
      answer:
        'Pilih baris di Menunggu persetujuan, periksa dokumennya, lalu Setujui. Dokumen berikutnya langsung terbuka, dan Finance bisa memposting yang sudah disetujui.',
    },
    create: {
      question: 'Membuat dokumen baru?',
      answer: 'Pilih Buat dokumen di kanan atas, atau cari nama halamannya lewat Buka atau cari.',
    },
    figures: {
      question: 'Angka kas, Piutang, dan Utang dari mana?',
      answer: 'Dari dokumen yang sudah Diposting. Draf dan dokumen Diajukan belum dihitung.',
    },
  },
  list: [
    {
      question: 'Dokumen yang dicari tidak kelihatan?',
      answer:
        'Periksa tab, rentang tanggal, dan Saring di atas daftar. Kotak cari mencari tanpa memakai rentang tanggal.',
    },
    {
      question: 'Kolomnya bisa diatur?',
      answer: 'Bisa. Tombol Atur kolom dan jarak baris di atas daftar memilih kolom yang tampil.',
    },
  ],
  detail: [
    {
      question: 'Apa bedanya Draf, Diajukan, dan Diposting?',
      answer:
        'Draf masih bisa diubah. Diajukan menunggu diperiksa. Diposting sudah punya nomor resmi dan Entri Jurnal.',
    },
    {
      question: 'Salah sesudah diposting?',
      answer:
        'Dokumen Diposting tidak bisa diubah. Buka Aksi lain, pilih Void, lalu buat dokumen baru.',
    },
    {
      question: 'Draf tidak dipakai lagi?',
      answer: 'Pilih Hapus di halaman Draf itu. Draf dan barisnya dihapus permanen.',
    },
  ],
  review: [
    {
      question: 'Apa yang perlu diperiksa?',
      answer:
        'Cocokkan isinya, baca Perlu diperiksa, dan lihat Jurnal yang akan terbentuk sebelum Posting.',
    },
    {
      question: 'Dokumennya salah?',
      answer:
        'Pilih Kembalikan ke Draf dan tulis alasannya. Sesudah diperbaiki, dokumennya diajukan lagi.',
    },
    {
      question: 'Kapan perlu Setujui?',
      answer:
        'Bila jenis dokumennya dicentang di Persetujuan Dokumen: orang lain harus memilih Setujui sebelum bisa diposting. Persetujuan gugur bila dikembalikan ke Draf.',
    },
    {
      question: 'Bisa dibatalkan sesudah Posting?',
      answer: 'Hanya dengan Void. Dokumennya tidak bisa diubah atau kembali ke Draf.',
    },
  ],
  form: [
    askOrSaveHelp,
    {
      question: 'Salah sesudah diposting?',
      answer: 'Buka dokumennya, pilih Aksi lain, lalu Void. Sesudah itu buat dokumen baru.',
    },
  ],
  salesInvoiceForm: [
    askOrSaveHelp,
    {
      question: 'Harga terakhir dari mana?',
      answer:
        'Dari Faktur Penjualan terbaru yang sudah Diposting untuk Pelanggan, Barang/Jasa, dan satuan yang sama. Harganya tidak pernah terisi sendiri.',
    },
    {
      question: 'Salah sesudah diposting?',
      answer: 'Buka fakturnya, pilih Aksi lain, lalu Void. Sesudah itu buat faktur baru.',
    },
  ],
  report: [
    {
      question: 'Angkanya dari dokumen yang mana?',
      answer: 'Dari dokumen yang sudah Diposting. Draf dan dokumen Diajukan belum dihitung.',
    },
    {
      question: 'Bisa dibawa ke Excel?',
      answer: 'Bisa, dengan tombol Ekspor Excel di atas laporan.',
    },
  ],
  balanceSheet: [
    {
      question: 'Apa isi Kredit pelanggan?',
      answer:
        'Lebih bayar dan Nota Kredit yang menjadi hak Pelanggan. Saldo Piutang Usaha di Buku Besar sudah dikurangi jumlah ini.',
    },
  ],
  account: [
    {
      question: 'Akun ini tidak dipakai lagi?',
      answer:
        'Buka akunnya, hilangkan centang Aktif, lalu simpan. Akun yang dipakai di Pemetaan Akun dipindahkan dulu di sana.',
    },
  ],
  roles: [
    {
      question: 'Role tidak dipakai lagi?',
      answer:
        'Buka Role itu, pilih Aksi lain, lalu Hapus Role. Hanya bisa bila tidak diberikan ke User mana pun, juga yang nonaktif.',
    },
  ],
  role: [
    {
      question: 'Ingin Role yang mirip?',
      answer: 'Buka Role yang paling dekat, pilih Salin Role, lalu ubah izinnya.',
    },
    {
      question: 'Bagaimana memberikannya ke User?',
      answer: 'Di halaman User, buka User itu lalu pilih Role-nya.',
    },
  ],
  handover: [
    {
      question: 'Isinya salah?',
      answer: 'Tanda Terima tidak bisa diubah. Pilih Batalkan Tanda Terima, lalu buat yang baru.',
    },
    {
      question: 'Pelanggan sudah menandatangani?',
      answer:
        'Pilih Catat penerimaan, lalu isi nama penerima dan tanggal terima. Bila salah isi, pakai Koreksi penerimaan.',
    },
  ],
  handoverForm: [
    {
      question: 'Faktur yang dicari tidak ada?',
      answer:
        'Yang ditawarkan hanya milik Pelanggan yang dipilih, sudah Diposting, dan belum ada di Tanda Terima lain.',
    },
    {
      question: 'Bisa diubah sesudah disimpan?',
      answer: 'Tidak. Yang salah dibatalkan, lalu dibuat baru.',
    },
  ],
  certificates: [
    {
      question: 'Bukti Potong dari Pelanggan sudah datang?',
      answer: 'Centang barisnya, pilih Terima Bukti Potong, lalu isi nomor dan tanggalnya.',
    },
    {
      question: 'Salah dicatat?',
      answer: 'Centang barisnya, lalu pilih Batalkan penerimaan.',
    },
  ],
  reconciliations: [
    {
      question: 'Bagaimana memulainya?',
      answer: 'Pilih Mulai Rekonsiliasi, lalu isi rekening, tanggal, dan saldo rekening koran.',
    },
  ],
  reconciliation: [
    {
      question: 'Kenapa Selesai belum bisa dipilih?',
      answer:
        'Selisihnya harus 0. Centang baris yang sudah ada di rekening koran, dan periksa saldo rekening koran.',
    },
    {
      question: 'Banyak baris yang harus dicocokkan?',
      answer:
        'Kotak di kepala kolom Cocok mencocokkan semua baris yang tampil. Shift lalu klik mencocokkan dari baris yang terakhir diklik sampai baris itu.',
    },
    {
      question: 'Ada baris yang belum tampil di rekening koran?',
      answer: 'Biarkan tidak dicentang. Baris itu terbawa ke rekonsiliasi berikutnya.',
    },
    {
      question: 'Baris yang dicentang masih tampil di Belum cocok?',
      answer:
        'Baris tidak pindah selama tab itu terbuka, supaya salah centang bisa langsung dibatalkan. Buka tab Semua, lalu Belum cocok lagi.',
    },
  ],
  master: [
    {
      question: 'Data ini tidak dipakai lagi?',
      answer: 'Tidak perlu dihapus. Buka datanya, hilangkan centang Aktif, lalu simpan.',
    },
    {
      question: 'Data lama tidak kelihatan?',
      answer: 'Pilih Nonaktif atau Semua di atas daftarnya.',
    },
  ],
} as const;

/**
 * Every list of questions under the page it is about, so a search can say whose an answer is. Where
 * two ask the same thing, the earlier one is found.
 */
export const helpPages = [
  { page: 'Halaman dokumen', asks: help.detail },
  { page: 'Daftar dokumen', asks: help.list },
  { page: 'Pemeriksaan dokumen', asks: help.review },
  { page: 'Form dokumen', asks: help.form },
  { page: 'Form Faktur Penjualan', asks: help.salesInvoiceForm },
  { page: 'Laporan', asks: help.report },
  { page: nav.home, asks: Object.values(help.home) },
  { page: nav.balanceSheet, asks: help.balanceSheet },
  { page: nav.chartOfAccounts, asks: help.account },
  { page: nav.roles, asks: help.roles },
  { page: nav.roles, asks: help.role },
  { page: nav.invoiceHandovers, asks: help.handover },
  { page: nav.invoiceHandovers, asks: help.handoverForm },
  { page: nav.withholdingCertificates, asks: help.certificates },
  { page: nav.bankReconciliations, asks: help.reconciliations },
  { page: nav.bankReconciliations, asks: help.reconciliation },
  { page: 'Data master', asks: help.master },
] as const;

export const shortcuts = {
  listSearch: { title: 'Pencarian daftar', focus: 'Cari di daftar ini' },
  print: { title: 'Cetak', whole: 'Buka cetakan resmi, yang memuat semua baris' },
  anywhere: 'Di mana saja',
  search: 'Cari dokumen, Pelanggan, Vendor, atau halaman',
  list: 'Buka atau tutup Bantuan ini',
  close: 'Tutup menu, pencarian, dialog, atau Bantuan yang sedang Anda pakai',
  form: {
    title: 'Di form dokumen',
    enter: 'Terima isian lalu ke isian berikutnya',
    newLineInText: 'Baris baru di isian beberapa baris, seperti Catatan',
    move: 'Pindah baris di kolom yang sama',
    remove: 'Hapus baris',
    copyAbove: 'Salin isi sel di atasnya',
    menu: 'Buka menu baris: salin, sisipkan, naikkan, turunkan, hapus',
    undo: 'Urungkan perubahan baris terakhir',
    save: 'Simpan dan tetap di sini',
    submit: 'Simpan & ajukan',
    // Beside the keys on the form itself, after them.
    next: 'isian berikutnya',
    moveHint: 'pindah baris',
    removeHint: 'hapus baris',
    copyAboveHint: 'salin dari atas',
    // A form whose lines are checked in a list.
    check: 'Centang atau lepas centang baris',
    uncheck: 'Lepas centang baris',
    spaceKey: 'Spasi',
    checkHint: 'centang',
    uncheckHint: 'lepas centang',
    saveHint: 'simpan draf',
    submitHint: 'simpan & ajukan',
    // A form saved once, with no Draf and nothing to submit, such as a Tanda Terima.
    saveOnceHint: 'simpan',
  },
  rows: {
    title: 'Di daftar dokumen',
    move: 'Pindah ke baris lain',
    ends: 'Ke baris pertama atau terakhir',
    open: 'Buka dokumennya',
    // Beside the keys at the foot of the list, after them.
    moveHint: 'pindah',
    openHint: 'buka',
    select: 'Pilih dokumennya',
    selectHint: 'pilih',
  },
  reconciliationRows: {
    title: 'Di baris Rekonsiliasi Bank',
    tick: 'Cocokkan baris atau lepas',
    range: 'Cocokkan atau lepas dari baris terakhir diklik sampai baris ini',
    // Beside the keys at the foot of the table, after them.
    tickHint: 'cocokkan',
    rangeHint: 'rentang',
  },
} as const;
