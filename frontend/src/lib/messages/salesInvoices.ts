import {
  collectedPpnText,
  count,
  customerBillText,
  documentNotFound,
  documentNotPrintable,
  refLabel,
  regards,
  taxInvoiceText,
  emptiedOnLines,
} from './shared.ts';

export const officialReceipt = {
  title: 'KUITANSI',
  runningTitle: 'Kuitansi',
  print: 'Cetak Kuitansi',
  relatedTitle: 'Kuitansi',
  invoiceNumberLabel: 'No. Faktur',
  paymentNumberLabel: 'No. Penerimaan',
  depositNumberLabel: 'No. Uang Muka',
  dateLabel: 'Tanggal',
  receivedFromLabel: 'Telah terima dari',
  inWordsLabel: 'Uang sejumlah',
  purposeLabel: 'Untuk pembayaran',
  amountLabel: 'Jumlah',
  amount: (currency: string, amount: string) => `${currency === 'IDR' ? 'Rp' : currency} ${amount}`,
  invoicePurpose: (number: string, description: string, more: boolean) =>
    `${number}, ${description}${more ? ' dan lainnya' : ''}`,
  invoiceSubjectPurpose: (number: string, subject: string) => `${number}, ${subject}`,
  servicePeriod: (period: string) => `Periode ${period}`,
  /** A Uang Muka Pelanggan is not named a Faktur on what the Customer is handed. */
  paymentPurpose: (invoices: readonly string[], deposits: readonly string[]) =>
    [
      ...(invoices.length === 0 ? [] : [`Faktur ${invoices.join(', ')}`]),
      ...(deposits.length === 0 ? [] : [`Uang Muka ${deposits.join(', ')}`]),
    ].join(', '),
  depositPurpose: (number: string, description: string) => `Uang Muka ${number}, ${description}`,
  withheld: (amount: string) => `PPh 23 dipotong ${amount}`,
  ppnExcluded: (amount: string) =>
    `Belum termasuk PPN ${amount} yang dipungut dan disetor oleh Pelanggan.`,
  awaitingFunds: 'Kuitansi ini sah setelah dana diterima di rekening kami.',
  stampDuty: 'Meterai',
  invoice: {
    title: 'KUITANSI',
    notPrintable: 'Kuitansi hanya dicetak dari Faktur Penjualan yang sudah diposting.',
    nothingToReceipt: 'Tidak ada Kuitansi: Total faktur ini sudah habis dibatalkan Nota Kredit.',
    notFound: documentNotFound('Faktur Penjualan'),
    loadFailed: 'Faktur Penjualan gagal dimuat. Coba lagi beberapa saat lagi.',
  },
  deposit: {
    title: 'KUITANSI',
    notPrintable: 'Kuitansi hanya dicetak dari Uang Muka Pelanggan yang sudah diposting.',
    notFound: documentNotFound('Uang Muka Pelanggan'),
    loadFailed: 'Uang Muka Pelanggan gagal dimuat. Coba lagi beberapa saat lagi.',
  },
  payment: {
    title: 'KUITANSI',
    notPrintable: 'Kuitansi hanya dicetak dari Penerimaan Pelanggan yang sudah diposting.',
    nothingToReceipt: 'Tidak ada Kuitansi: penerimaan ini tanpa Tunai diterima.',
    notFound: documentNotFound('Penerimaan Pelanggan'),
    loadFailed: 'Penerimaan Pelanggan gagal dimuat. Coba lagi beberapa saat lagi.',
  },
} as const;

export const salesInvoicePrint = {
  title: 'FAKTUR PENJUALAN',
  runningTitle: 'Faktur Penjualan',
  numberLabel: 'Nomor',
  taxInvoiceLabel: 'Faktur Pajak',
  taxInvoice: (number: string, date: string) => `${number}, ${date}`,
  dateLabel: 'Tanggal',
  dueDateLabel: 'Jatuh tempo',
  customerReferenceLabel: 'Referensi pelanggan',
  subjectLabel: 'Hal',
  periodLabel: 'Periode',
  billedToTitle: 'Kepada',
  npwp: (npwp: string) => `NPWP ${npwp}`,
  nitku: (nitku: string) => `NITKU ${nitku}`,
  lineNumberLabel: 'No',
  itemLabel: 'Barang/Jasa',
  quantityLabel: 'Kuantitas',
  unitLabel: 'Satuan',
  unitPriceLabel: 'Harga Satuan',
  amountLabel: 'Jumlah',
  itemRef: refLabel,
  earlyDiscount: (percent: string, deadline: string) =>
    `Diskon ${percent}% bila dilunasi paling lambat ${deadline}`,
  totalsTitle: 'Total faktur',
  subtotalLabel: 'Subtotal',
  totalDppLabel: 'DPP Nilai Lain',
  totalPpnLabel: 'PPN',
  totalLabel: 'Total',
  depositDeducted: (number: string) => `Dikurangi uang muka ${number}`,
  depositPpnDeducted: (number: string) => `Dikurangi PPN uang muka ${number}`,
  netTotalLabel: 'Tagihan bersih',
  ppnCollected: (code: string) => `PPN dipungut dan disetor oleh Pelanggan (kode ${code})`,
  inWords: (words: string) => `Terbilang: ${words}`,
  paymentInstructionsTitle: 'Instruksi pembayaran',
  regards,
  voided: 'DIBATALKAN',
  notPrintable: documentNotPrintable('Faktur Penjualan'),
  notFound: documentNotFound('Faktur Penjualan'),
  loadFailed: 'Faktur Penjualan gagal dimuat. Coba lagi beberapa saat lagi.',
} as const;

export const salesInvoices = {
  title: 'Faktur Penjualan',
  /** One of its documents, after a count, such as "4 faktur dipilih". */
  noun: 'faktur',
  empty: 'Belum ada Faktur Penjualan.',
  emptyFiltered: 'Tidak ada Faktur Penjualan yang cocok dengan filter.',
  total: (total: number) => `${count(total)} Faktur Penjualan`,
  posted: (posted: number) => `${count(posted)} faktur diposting`,
  create: 'Buat Faktur Penjualan',
  voidPaidTitle: 'Faktur ini belum bisa dibatalkan',
  voidPaidHelp:
    'Sudah ada Penerimaan Pelanggan yang melunasinya. Void penerimaannya lebih dulu, atau kurangi tagihannya dengan Nota Kredit.',
  /** When Nota Kredit have cancelled every line, another is no way out. */
  voidPaidNothingLeftHelp:
    'Sudah ada Penerimaan Pelanggan yang melunasinya. Void penerimaannya lebih dulu.',
  voidPaidNotesHelp: 'Sebelum faktur bisa dibatalkan, Void juga Nota Kreditnya.',
  copy: 'Salin faktur',
  copiedFrom: (number: string) => `Disalin dari Faktur Penjualan ${number}`,
  copiedDate: (date: string) => `Tanggal faktur menjadi hari ini, ${date}.`,
  copiedNewDates: 'Tanggal dan Jatuh tempo baru',
  copiedReferenceShort: 'No. PO dikosongkan',
  copiedDueByTerm: 'Jatuh tempo mengikuti Termin pembayaran Pelanggan.',
  copiedDueUnset: 'Jatuh tempo terisi sesudah Pelanggan dipilih.',
  copiedReferenceCleared: (reference: string) =>
    `Referensi Pelanggan (No. PO) ${reference} dikosongkan.`,
  copiedMonth: (lines: string, moves: readonly (readonly [string, string])[]) =>
    `Deskripsi baris ${lines}: ${moves.map(([from, to]) => `${from} menjadi ${to}`).join(', ')}.`,
  copiedSubjectMonth: (moves: readonly (readonly [string, string])[]) =>
    `Hal: ${moves.map(([from, to]) => `${from} menjadi ${to}`).join(', ')}.`,
  copiedPeriod: (from: string, to: string) => `Periode jasa ${from} menjadi ${to}.`,
  copiedEmptied: 'Dikosongkan karena sudah nonaktif:',
  copiedUntaxed: (lines: string) => `Baris ${lines} dihitung tanpa PPN sampai Kode Pajak dipilih.`,
  copiedEmptiedRef: (label: string, name: string) => `${label} ${name}`,
  copiedEmptiedLines: emptiedOnLines,
  sourceNotFound:
    'Faktur Penjualan yang akan disalin tidak ditemukan. Bila masih Draf, mungkin sudah dihapus.',
  sourceLoadFailed:
    'Faktur Penjualan yang akan disalin gagal dimuat. Coba lagi beberapa saat lagi.',
  newTitle: 'Faktur Penjualan baru',
  editTitle: (code: string) => `Ubah Faktur Penjualan ${code}`,
  customerLabel: 'Pelanggan',
  allCustomers: 'Semua',
  invoiceDateLabel: 'Tanggal faktur',
  subjectLabel: 'Hal',
  servicePeriodLabel: 'Periode jasa',
  servicePeriodFromLabel: 'Periode jasa dari',
  servicePeriodToLabel: 'Periode jasa sampai',
  servicePeriodUnreadable: 'Tulis bulan seperti Okt 2026 atau 10/2026',
  servicePeriodFromRequired: 'Isi bulan awal',
  servicePeriodOrder: 'Bulan akhir tidak boleh sebelum bulan awal',
  // The list's heading, as short as its column (board Daftar).
  dateColumn: 'Tanggal',
  dueDateLabel: 'Jatuh tempo',
  dueFollowsTerm: (term: string) => `Mengikuti Termin ${term}`,
  termTitle: 'Termin pembayaran',
  ...customerBillText,
  termDue: (days: number) =>
    days === 0
      ? 'Jatuh tempo pada tanggal faktur.'
      : `Jatuh tempo ${String(days)} hari sesudah tanggal faktur.`,
  termDiscount: (percent: string, days: number) =>
    `Diskon ${percent}% bila dibayar paling lambat ${String(days)} hari sesudah tanggal faktur.`,
  invoiceDateFromLabel: 'Tanggal faktur dari',
  invoiceDateToLabel: 'Tanggal faktur sampai',
  dueDateFromLabel: 'Jatuh tempo dari',
  dueDateToLabel: 'Jatuh tempo sampai',
  itemLabel: 'Barang/Jasa',
  descriptionLabel: 'Deskripsi',
  quantityLabel: 'Kuantitas',
  unitLabel: 'Satuan',
  unitPriceLabel: 'Harga satuan',
  amountLabel: 'Jumlah',
  taxCodeLabel: 'Kode Pajak',
  noTax: 'Tanpa PPN',
  dppLabel: 'DPP',
  ppnLabel: 'PPN',
  revenueAccountLabel: 'Akun Pendapatan',
  costCenterLabel: 'Pusat Biaya',
  subtotalLabel: 'Subtotal',
  totalDppLabel: 'DPP Nilai Lain',
  totalPpnLabel: 'Total PPN',
  totalLabel: 'Total',
  estimatedPph23Label: 'Perkiraan PPh 23',
  estimatedPph23Help: 'Informasi saja; tidak mengurangi Total dan tidak dijurnal.',
  ...collectedPpnText('Subtotal'),
  depositCollectedBy: (byCustomer: boolean) =>
    byCustomer
      ? 'PPN uang muka ini dipungut Pelanggan, PPN faktur ini dipungut JSM.'
      : 'PPN uang muka ini dipungut JSM, PPN faktur ini dipungut Pelanggan.',
  collectedDepositsDiffer: (numbers: string) =>
    `PPN uang muka ${numbers} dipungut berbeda dari PPN faktur ini, sehingga ditolak saat diajukan. Samakan pilihan PPN dipungut atau lepaskan uang mukanya.`,
  customerRequired: 'Pilih Pelanggan',
  itemRequired: 'Pilih Barang/Jasa',
  invoiceDateRequired: 'Tanggal faktur wajib diisi',
  descriptionRequired: 'Deskripsi wajib diisi',
  quantityRequired: 'Kuantitas wajib diisi',
  quantityInvalid: 'Tulis kuantitas seperti 2,5',
  quantityPositive: 'Kuantitas harus lebih dari 0',
  priceRequired: 'Harga satuan wajib diisi',
  priceInvalid: 'Tulis harga seperti 1.500.000,50',
  tooManyDecimals: (decimals: number) => `Paling banyak ${String(decimals)} desimal`,
  amountRequired: 'Nominal wajib diisi',
  amountInvalid: 'Tulis nominal seperti 1.500.000,50',
  amountPositive: 'Nominal harus lebih dari 0',
  amountDecimals: (decimals: number, currency: string) =>
    `${currency} paling banyak ${String(decimals)} desimal`,
  depositsTitle: 'Potong uang muka',
  deductColumnLabel: 'Potong',
  deductDeposit: (number: string) => `Potong ${number}`,
  depositNumberLabel: 'Uang Muka Pelanggan',
  depositDateLabel: 'Tanggal uang muka',
  depositRemainingLabel: 'Sisa uang muka',
  depositAmountLabel: 'Nilai dipotong',
  depositAmountOf: (number: string) => `Nilai dipotong ${number}`,
  depositPpnLabel: 'PPN uang muka',
  totalDepositLabel: 'Uang muka dipotong',
  totalDepositPpnLabel: 'PPN uang muka dipotong',
  depositsUndeducted:
    'Pelanggan ini masih punya uang muka yang belum dipotong. Bila faktur ini memakainya, potong sebelum Ajukan.',
  depositUnpaid: 'Belum lunas',
  depositBookedAfter: (date: string) => `Bertanggal ${date}, sesudah tanggal faktur`,
  depositPaidAfter: (date: string) => `Baru lunas ${date}, sesudah tanggal faktur`,
  depositGone: 'Tidak bisa dipotong lagi. Lepaskan centangnya.',
  depositsFailed: 'Uang muka Pelanggan gagal dimuat. Coba lagi beberapa saat lagi.',
  saveFailed: 'Faktur Penjualan gagal disimpan. Coba lagi beberapa saat lagi.',
  notDraft: 'Hanya Faktur Penjualan berstatus Draf yang dapat diubah.',
  billedCustomerLabel: 'Ditagihkan kepada',
  billedNpwpLabel: 'NPWP',
  billedNitkuLabel: 'NITKU',
  ...taxInvoiceText,
  /** Under a line's Jumlah, what Nota Kredit have cancelled of it. */
  cancelledLine: (amount: string) => `dibatalkan ${amount}`,
  taxInvoiceHelp:
    'Salin nomor dan tanggal Faktur Pajak dari Coretax. Mencatat ini tidak menjurnal dan tidak mengubah status faktur; mencatat lagi mengganti yang sebelumnya.',
  taxInvoiceLate: (date: string) =>
    `Faktur Pajak dibuat sesudah bulan faktur (${date}). Bisa terkena denda 1% dari DPP.`,
  taxInvoiceLapsed: (date: string) =>
    `Faktur Pajak lewat 3 bulan dari tanggal faktur (${date}). Dianggap tidak dibuat, dan Pelanggan tidak bisa mengkreditkan PPN-nya.`,
  taxInvoiceConflict: 'Faktur Penjualan berubah. Muat ulang halaman ini.',
  optionsFailed:
    'Pilihan Pelanggan, Barang & Jasa, Kode Pajak, dan Pusat Biaya gagal dimuat. Coba lagi beberapa saat lagi.',
} as const;

/** What a posted invoice shows of its settlement by Penerimaan Pelanggan. */
export const settlement = {
  outstandingLabel: 'Sisa faktur',
  /** The column of a list of invoices or bills. */
  outstandingColumn: 'Sisa',
  status: { UNPAID: 'Belum lunas', PARTIAL: 'Lunas sebagian', PAID: 'Lunas' },
  noPayments: 'Belum ada Penerimaan Pelanggan yang diposting untuk faktur ini.',
  // Under the heading "Nota Kredit" of Dokumen terkait, which says the rest.
  noCreditNotes: 'Belum ada',
  noOldInvoicePayments:
    'Belum ada Penerimaan Pelanggan yang diposting untuk faktur di dokumen ini.',
  noOldBillPayments: 'Belum ada Pembayaran Vendor yang diposting untuk tagihan di dokumen ini.',
  /** Beside a document still Diajukan, listed under the posted ones (#825). */
  waiting: (status: string) => `${status}, belum diposting`,
  reducedInvoice: (amount: string) => `mengurangi sisa ${amount}`,
  paidOf: (invoice: string, amount: string) => `${invoice}: ${amount}`,
} as const;
