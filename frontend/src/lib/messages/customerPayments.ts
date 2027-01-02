import { count, documentNotFound, documentNotPrintable } from './shared.ts';

/** What a Penerimaan Pelanggan opened from a bill of the Pelanggan says about it. */
function customerReceiptSource(label: string, itsNoun: string) {
  return {
    sourceFilled: (number: string, amount: string) =>
      `Dibuka dari ${label} ${number}: yang harus diterima sesudah potongan ${amount}. Ketik Tunai diterima.`,
    openSource: `Lihat ${label}`,
    backToSource: `Kembali ke ${label}`,
    sourceNotFound: `${label} yang akan diterima tidak ditemukan. Bila masih Draf, mungkin sudah dihapus.`,
    sourceLoadFailed: `${label} yang akan diterima gagal dimuat. Coba lagi beberapa saat lagi.`,
    sourcePaid: (number: string) =>
      `${label} ${number} sudah lunas, jadi tidak diisikan ke alokasi.`,
    sourceVoided: (number: string) =>
      `${label} ${number} sudah dibatalkan, jadi tidak diisikan ke alokasi.`,
    sourceNotPosted: (number: string) =>
      `${label} ${number} belum diposting, jadi tidak diisikan ke alokasi.`,
    sourceDatedAhead: (number: string, date: string) =>
      `${label} ${number} bertanggal ${date}, sesudah hari ini, jadi tidak diisikan ke alokasi. Ganti Tanggal penerimaan, lalu pilih ${itsNoun}.`,
  };
}

export const customerPayments = {
  /** Of an invoice another Diajukan receipt already names; each kind of payment words its own. */
  claims: {
    overOutstanding: 'Bersama penerimaan ini melebihi sisa faktur.',
    overOutstandingOf: (outstanding: string) =>
      `Bersama penerimaan ini melebihi sisa faktur ${outstanding}.`,
    over: (invoice: string) => `Faktur ${invoice} bisa diterima melebihi sisa`,
    alsoElsewhere: (invoice: string) => `Faktur ${invoice} juga di penerimaan lain`,
    alsoInMany: (count: number) => `Juga di ${String(count)} penerimaan`,
  },
  title: 'Penerimaan Pelanggan',
  /** One of its documents, after a count, such as "4 penerimaan dipilih". */
  noun: 'penerimaan',
  empty: 'Belum ada Penerimaan Pelanggan.',
  emptyFiltered: 'Tidak ada Penerimaan Pelanggan yang cocok dengan filter.',
  total: (total: number) => `${count(total)} Penerimaan Pelanggan`,
  posted: (posted: number) => `${count(posted)} penerimaan diposting`,
  create: 'Buat Penerimaan Pelanggan',
  createFromInvoice: 'Buat Penerimaan',
  ...customerReceiptSource('Faktur Penjualan', 'fakturnya'),
  fromCustomerDeposit: customerReceiptSource('Uang Muka Pelanggan', 'uang mukanya'),
  newTitle: 'Penerimaan Pelanggan baru',
  editTitle: (code: string) => `Ubah Penerimaan Pelanggan ${code}`,
  customerLabel: 'Pelanggan',
  allCustomers: 'Semua',
  cashAccountLabel: 'Rekening Kas/Bank',
  allCashAccounts: 'Semua',
  dateLabel: 'Tanggal penerimaan',
  // The list is of one kind of date, so its column only needs the word.
  dateColumnLabel: 'Tanggal',
  dateFromLabel: 'Tanggal penerimaan dari',
  dateToLabel: 'Tanggal penerimaan sampai',
  cashReceivedLabel: 'Tunai diterima',
  referenceLabel: 'Referensi',
  notesLabel: 'Catatan',
  currencyLabel: 'Mata uang',
  currencyValue: (code: string, rate: string) => `${code}, kurs ${rate}`,
  invoiceLabel: 'Faktur',
  invoiceKind: {
    SALES_INVOICE: 'Faktur Penjualan',
    CUSTOMER_DEPOSIT: 'Uang Muka Pelanggan',
    OPENING_RECEIVABLE: 'Saldo Awal Piutang',
  },
  invoiceDateLabel: 'Tanggal faktur',
  dueDateLabel: 'Jatuh tempo',
  outstandingLabel: 'Sisa faktur',
  cashLabel: 'Tunai',
  discountLabel: 'Diskon pelunasan',
  discountRequired: 'Tulis Diskon pelunasan seperti 20.000,00',
  discountDiffers: (termDiscount: string) =>
    `Diskon pelunasan berbeda dari diskon termin ${termDiscount} pada tanggal penerimaan`,
  pph23Label: 'PPh 23 dipotong',
  pph23Required: 'Tulis PPh 23 dipotong seperti 20.000,00',
  pph23Differs: (estimate: string) => `PPh 23 dipotong berbeda dari perkiraan ${estimate}`,
  remainingAfterLabel: 'Sisa setelah penerimaan',
  settledLabel: 'Dilunasi',
  allocatedLabel: 'Total Tunai alokasi',
  discountTotalLabel: 'Total Diskon pelunasan',
  pph23TotalLabel: 'Total PPh 23 dipotong',
  settledTotalLabel: 'Total dilunasi',
  creditUsedLabel: 'Kredit dipakai',
  creditUsedRequired: 'Tulis Kredit dipakai seperti 20.000,00',
  creditUsedTotalLabel: 'Total Kredit dipakai',
  creditAvailableLabel: 'Kredit Pelanggan tersedia',
  overpaymentLabel: 'Lebih bayar',
  overpaymentWarning: (amount: string) =>
    `Tunai diterima melebihi Total Tunai alokasi sebesar ${amount}; selisihnya menjadi Kredit Pelanggan.`,
  cashShort: (amount: string) =>
    `Tunai diterima kurang ${amount} dari Total Tunai alokasi; Ajukan akan menolaknya.`,
  creditExceeds: (available: string) =>
    `Kredit dipakai melebihi Kredit Pelanggan tersedia ${available}; Ajukan akan menolaknya.`,
  creditFailed: 'Kredit Pelanggan gagal dimuat. Coba lagi beberapa saat lagi.',
  linesHelpToggle: 'Cara mengisi baris',
  linesHelp:
    'Centang faktur yang dilunasi; hanya baris yang dicentang yang disimpan. Mencentang mengisi Tunai sebesar sisanya, dan mengetik nominal di baris yang belum dicentang mencentangnya. Tunai diterima tidak boleh kurang dari jumlah Tunai semua baris; kelebihannya menjadi Kredit Pelanggan. PPh 23 dipotong terisi dari sisa perkiraan faktur; ubah bila angka yang dipotong Pelanggan berbeda. Diskon pelunasan terisi bila tanggal penerimaan masih dalam batas hari diskon Termin pembayaran faktur dan penerimaan ini melunasi fakturnya; bila jumlahnya kurang, diskonnya dikosongkan. Ubah atau kosongkan bila Pelanggan tidak berhak. Kredit dipakai diambil dari Kredit Pelanggan tersedia, dari penerimaan tertua lebih dulu; hanya penerimaan bertanggal sama atau lebih awal dari tanggal penerimaan ini yang bisa dipakai.',
  fillFromOldest: 'Isi dari yang terlama',
  fillFromOldestHelp:
    'Isi dari yang terlama membagi Tunai diterima ke faktur yang jatuh temponya paling lama lebih dulu sampai habis. Bila Tunai diterima kosong, semua faktur dilunasi penuh dan Tunai diterima diisi sebesar jumlahnya.',
  loadingOpenInvoices: 'Memuat faktur terbuka…',
  searchLabel: 'Cari faktur',
  pickLabel: (number: string) => `Lunasi ${number}`,
  pickAllLabel: 'Lunasi semua faktur',
  openCount: (total: number) => `${count(total)} faktur terbuka`,
  outstandingTotalLabel: 'Total sisa faktur',
  remainingTotalLabel: 'Total sisa setelah penerimaan',
  allocatedAll: 'Tunai sudah teralokasi semua',
  paidOff: (total: number) => `${count(total)} faktur menjadi lunas`,
  creditAllUsed: 'dipakai semua',
  chooseCustomerAndDate: 'Pilih Pelanggan dan tanggal penerimaan lebih dulu',
  noOpenInvoices: 'Pelanggan ini tidak punya faktur terbuka pada tanggal itu.',
  openInvoicesFailed: 'Faktur terbuka gagal dimuat. Coba lagi beberapa saat lagi.',
  customerRequired: 'Pilih Pelanggan',
  cashAccountRequired: 'Pilih Rekening Kas/Bank',
  dateRequired: 'Tanggal penerimaan wajib diisi',
  cashReceivedRequired: 'Tunai diterima wajib diisi',
  cashReceivedInvalid: 'Tulis Tunai diterima seperti 1.500.000,50',
  invoiceRequired: 'Pilih faktur yang dilunasi',
  lineRequired: 'Centang minimal satu faktur',
  cashRequired: 'Tunai wajib diisi',
  cashInvalid: 'Tulis Tunai seperti 1.500.000,50',
  cashPositive: 'Tunai harus lebih dari 0',
  amountDecimals: (decimals: number, currency: string) =>
    `Paling banyak ${String(decimals)} desimal untuk ${currency}`,
  saveFailed: 'Penerimaan Pelanggan gagal disimpan. Coba lagi beberapa saat lagi.',
  notDraft: 'Hanya Penerimaan Pelanggan berstatus Draf yang dapat diubah.',
  optionsFailed:
    'Pilihan Pelanggan dan Rekening Kas/Bank gagal dimuat. Coba lagi beberapa saat lagi.',
} as const;

export const customerPaymentPrint = {
  title: 'BUKTI PENERIMAAN PELANGGAN',
  runningTitle: 'Bukti Penerimaan Pelanggan',
  numberLabel: 'Nomor',
  dateLabel: 'Tanggal',
  customerLabel: 'Diterima dari',
  cashAccountLabel: 'Rekening Kas/Bank',
  referenceLabel: 'Referensi',
  notesLabel: 'Catatan',
  lineNumberLabel: 'No',
  invoiceLabel: 'Faktur',
  invoiceDateLabel: 'Tanggal faktur',
  dueDateLabel: 'Jatuh tempo',
  cashLabel: 'Tunai',
  discountLabel: 'Diskon pelunasan',
  pph23Label: 'PPh 23 dipotong',
  creditUsedLabel: 'Kredit dipakai',
  settledLabel: 'Dilunasi',
  totalLabel: 'Total',
  totalsTitle: 'Ringkasan penerimaan',
  cashReceivedLabel: 'Tunai diterima',
  overpaymentLabel: 'Lebih bayar',
  inWords: (words: string) => `Terbilang: ${words}`,
  preparedBy: 'Dibuat oleh',
  approvedBy: 'Disetujui oleh',
  receivedBy: 'Diterima oleh',
  voided: 'DIBATALKAN',
  notPrintable: documentNotPrintable('Penerimaan Pelanggan'),
  notFound: documentNotFound('Penerimaan Pelanggan'),
  loadFailed: 'Penerimaan Pelanggan gagal dimuat. Coba lagi beberapa saat lagi.',
} as const;
