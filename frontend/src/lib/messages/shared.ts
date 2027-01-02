/** How many there are, such as 12.840. */
export const count = (total: number) => counts.format(total);

export const counts = new Intl.NumberFormat('id-ID');

/** A Kode and the name it stands for, written one way everywhere. */
export const refLabel = (code: string, name: string) => `${code} — ${name}`;

/** A record a copy left empty, with the lines that lose it. */
export const emptiedOnLines = (label: string, name: string, lines: string) =>
  `${label} ${name} (baris ${lines})`;

/** What closes a letter, above its signature. */
export const regards = 'Hormat kami,';

/** The one label of a cancelled value, on the Nota Kredit, its print and the Faktur Penjualan. */
export const cancelledValueLabel = 'Nilai dibatalkan';

export const creditSourceKind = {
  CUSTOMER_PAYMENT: 'Penerimaan Pelanggan',
  CREDIT_NOTE: 'Nota Kredit',
};

/** A document's address that answers nothing: only a Draf can be deleted, so a posted one is never gone. */
export const documentNotFound = (label: string) =>
  `${label} tidak ditemukan. Bila masih Draf, mungkin sudah dihapus.`;

/** The refusal to print a document that has no official number yet. */
export const documentNotPrintable = (label: string) =>
  `Hanya ${label} yang sudah diposting atau dibatalkan yang dapat dicetak.`;

/** A Termin written short, the same wherever a document shows the one it froze. */
export const paymentTermNet = (days: number) => `Net ${String(days)}`;

export const paymentTermDiscount = (percent: string, days: number, net: number) =>
  `${percent}/${String(days)} n/${String(net)}`;

export const taxInvoiceText = {
  recordTaxInvoice: 'Catat Faktur Pajak',
  taxInvoiceNumberLabel: 'Nomor Faktur Pajak',
  taxInvoiceDateLabel: 'Tanggal Faktur Pajak',
  taxInvoiceRecordedLabel: 'Faktur Pajak dicatat',
  taxInvoiceRecordedBy: (at: string, name: string) => `${at} oleh ${name}`,
  taxInvoiceNumberRequired: 'Nomor Faktur Pajak wajib diisi',
  taxInvoiceNumberInvalid: 'Nomor Faktur Pajak harus 17 angka tanpa pemisah',
  taxInvoiceDateRequired: 'Tanggal Faktur Pajak wajib diisi',
  taxInvoiceFirstDateLabel: 'Tanggal Faktur Pajak yang diganti',
  taxInvoiceFirstDateHelp: 'Tanggal faktur berkode 00.',
  taxInvoiceFirstDateKept: (date: string) => `Kosong berarti tetap ${date}.`,
  taxInvoiceFirstDateRequired: 'Tanggal Faktur Pajak yang diganti wajib diisi',
  taxInvoiceFirstDateAfter: 'Tidak boleh sesudah tanggal Faktur Pajak Pengganti',
  taxInvoiceReplaces: (date: string) => `Faktur pertama: ${date}`,
  taxInvoiceColumn: 'Faktur Pajak',
  saveTaxInvoice: 'Simpan',
  cancelTaxInvoice: 'Batal',
  taxInvoiceFailed: 'Faktur Pajak gagal dicatat. Coba lagi beberapa saat lagi.',
};

/**
 * What a bill of a Pemungut PPN says, `governmentBase` being the figure the limit of an instansi
 * pemerintah is read from.
 */
export const collectedPpnText = (governmentBase: 'Subtotal' | 'Nominal') => ({
  ppnCollectedChoiceLabel: 'PPN dipungut oleh Pelanggan',
  ppnCollectedLabel: 'PPN dipungut Pelanggan',
  netTotalLabel: 'Tagihan bersih',
  fakturCodeLabel: 'Kode Faktur Pajak',
  fakturCodeNote: (code: string) => `Faktur Pajak memakai kode ${code}.`,
  governmentLimit: (amount: string) =>
    `Instansi pemerintah memungut PPN bila ${governmentBase}, belum termasuk PPN, di atas Rp${amount}. Periksa pilihan PPN dipungut.`,
  otherCollectorLimit: (amount: string) =>
    `BUMN atau pemungut lain memungut PPN bila Total, termasuk PPN, di atas Rp${amount}. Periksa pilihan PPN dipungut.`,
  collectedNotCollector:
    'Pelanggan ini bukan pemungut PPN, sehingga PPN dipungut oleh Pelanggan ditolak saat diajukan.',
});

/** What the bills of a Customer, a Faktur Penjualan and a Uang Muka Pelanggan, say alike. */
export const customerBillText = {
  termNoCustomer: 'Pilih Pelanggan untuk melihat Termin pembayarannya.',
  termInactiveCustomer: 'Pelanggan ini nonaktif, sehingga Termin pembayarannya tidak tampil.',
  customerReferenceLabel: 'Referensi Pelanggan (No. PO)',
  notesLabel: 'Catatan',
  currencyLabel: 'Mata uang',
  currencyValue: (code: string, rate: string) => `${code}, kurs ${rate}`,
  dueIn: (days: number) => `${String(days)} hari lagi`,
  dueToday: 'hari ini',
  overdueBy: (days: number) => `lewat ${String(days)} hari`,
  paidShare: (percent: string, total: string) => `${percent}% dilunasi dari ${total}`,
  paidShareUnderOne: (total: string) => `kurang dari 1% dilunasi dari ${total}`,
  paymentTermNet,
  paymentTermDiscount,
  taxInvoiceMissing: 'Belum dicatat',
};

/** What the Vendor's own bill says, on a Tagihan Vendor and on a Uang Muka Vendor alike. */
export const vendorBillText = {
  vendorLabel: 'Vendor',
  allVendors: 'Semua',
  billNumberLabel: 'No. tagihan Vendor',
  billDateLabel: 'Tanggal tagihan',
  postingDateLabel: 'Tanggal pembukuan',
  postingDateFromLabel: 'Tanggal pembukuan dari',
  postingDateToLabel: 'Tanggal pembukuan sampai',
  dueDateLabel: 'Jatuh tempo',
  dueDateFromLabel: 'Jatuh tempo dari',
  dueDateToLabel: 'Jatuh tempo sampai',
  termTitle: 'Termin pembayaran',
  termNoVendor: 'Pilih Vendor untuk melihat Termin pembayarannya.',
  termInactiveVendor: 'Vendor ini nonaktif, sehingga Termin pembayarannya tidak tampil.',
  termDue: (days: number) =>
    days === 0
      ? 'Jatuh tempo pada tanggal tagihan.'
      : `Jatuh tempo ${String(days)} hari sesudah tanggal tagihan.`,
  termDiscount: (percent: string, days: number) =>
    `Diskon ${percent}% bila dibayar paling lambat ${String(days)} hari sesudah tanggal tagihan.`,
  noNpwpHelp: 'Vendor tanpa NPWP: PPh 23 dipotong dua kali tarif.',
  ppnCreditableLabel: 'PPN dapat dikreditkan',
  ppnNotCredited: 'PPN tidak dikreditkan',
  restorePpn: 'Kembalikan PPN ke hitungan',
  restorePph23: 'Kembalikan PPh 23 ke hitungan',
  /** What the link under a tax shows; its name says which tax of which line. */
  restore: 'Kembalikan',
  ppnDiffers: (computed: string) => `PPN hitungan ${computed}`,
  pph23Differs: (computed: string) => `PPh 23 hitungan ${computed}`,
  pph23Individual: 'Jasa perorangan umumnya dipotong PPh 21, bukan PPh 23',
  taxInvalid: 'Tulis angka seperti 1.100.000',
  taxWholeUnit: 'Tulis rupiah penuh, tanpa sen',
  pph23OverLine: 'PPh 23 tidak boleh melebihi Jumlah baris',
  deductionsTitle: 'Baris pengurang',
  addDeduction: 'Tambah baris pengurang',
  deductionRemoved: (no: number) => `Baris pengurang ${String(no)} dihapus.`,
  removeDeduction: (no: number) => `Hapus baris pengurang ${String(no)}`,
  deductionAccountLabel: 'Akun pengurang',
  deductionDescriptionLabel: 'Keterangan pengurang',
  deductionCostCenterLabel: 'Pusat Biaya pengurang',
  deductionAmountLabel: 'Nominal',
  amountRequired: 'Nominal wajib diisi',
  amountInvalid: 'Tulis nominal seperti 1.500.000,50',
  amountPositive: 'Nominal harus lebih dari 0',
  amountDecimals: (decimals: number, currency: string) =>
    `${currency} paling banyak ${String(decimals)} desimal`,
  notPkpHelp: 'Vendor bukan PKP: baris hanya memakai Kode Pajak tanpa PPN.',
  notPkpTax: 'Vendor bukan PKP tidak memungut PPN; pilih Kode Pajak tanpa PPN',
  notesLabel: 'Catatan',
  currencyLabel: 'Mata uang',
  currencyValue: (code: string, rate: string) => `${code}, kurs ${rate}`,
  paymentTermNet,
  paymentTermDiscount,
  descriptionLabel: 'Keterangan',
  accountLabel: 'Akun',
  quantityLabel: 'Kuantitas',
  unitPriceLabel: 'Harga satuan',
  taxCodeLabel: 'Kode Pajak',
  noTax: 'Tanpa pajak',
  costCenterLabel: 'Pusat Biaya',
  dppLabel: 'DPP',
  ppnLabel: 'PPN',
  pph23Label: 'PPh 23',
  subtotalLabel: 'Subtotal',
  totalDppLabel: 'Total DPP',
  totalPpnLabel: 'Total PPN',
  totalLabel: 'Total tagihan',
  totalPph23Label: 'PPh 23 dipotong',
  netPayableLabel: 'Utang ke Vendor',
  previewHelp: 'Pratinjau; angka final dihitung server saat disimpan.',
  vendorRequired: 'Pilih Vendor',
  billNumberMissing: 'No. tagihan Vendor belum diisi',
  provisionalNetPayableLabel: 'Utang ke Vendor sementara',
  billDateRequired: 'Tanggal tagihan wajib diisi',
  postingDateRequired: 'Tanggal pembukuan wajib diisi',
  dueDateRequired: 'Jatuh tempo wajib diisi',
  postingBeforeBill: 'Tanggal pembukuan tidak boleh lebih awal dari tanggal tagihan',
  dueBeforeBill: 'Jatuh tempo tidak boleh lebih awal dari tanggal tagihan',
  accountRequired: 'Pilih Akun',
  descriptionRequired: 'Keterangan wajib diisi',
  quantityRequired: 'Kuantitas wajib diisi',
  quantityInvalid: 'Tulis kuantitas seperti 2,5',
  quantityPositive: 'Kuantitas harus lebih dari 0',
  priceRequired: 'Harga satuan wajib diisi',
  priceInvalid: 'Tulis harga seperti 1.500.000,50',
  tooManyDecimals: (decimals: number) => `Paling banyak ${String(decimals)} desimal`,
  duplicateTitle: 'Vendor ini sudah punya tagihan dengan nomor yang sama',
  duplicateUnderField: 'Nomor ini juga ada di:',
  duplicateItem: (code: string, status: string) => `${code} (${status})`,
  billedVendorLabel: 'Vendor',
  billedNpwpLabel: 'NPWP',
  billedNitkuLabel: 'NITKU',
  noNpwp: 'Tanpa NPWP',
  outstandingLabel: 'Sisa tagihan',
  voidPaidHelp: 'Sudah ada Pembayaran Vendor yang melunasinya. Void pembayarannya lebih dulu.',
  ...taxInvoiceText,
  taxInvoiceHelp:
    'Salin nomor dan tanggal dari Faktur Pajak Vendor. Mencatat ini tidak menjurnal dan tidak mengubah status tagihan; mencatat lagi mengganti yang sebelumnya.',
  taxInvoicePlaceholder: 'Boleh menyusul',
  taxInvoiceMissing: 'Belum diterima',
};

/** The columns Umur Piutang and Umur Utang share. */
export const agingColumns = {
  dueDateLabel: 'Jatuh tempo',
  daysOverdueLabel: 'Hari lewat',
  current: 'Belum jatuh tempo',
  days1To30: '1–30 hari',
  days31To60: '31–60 hari',
  days61To90: '61–90 hari',
  over90: '> 90 hari',
  amountLabel: 'Jumlah',
};

/** "3", "3 dan 5", "3, 5, dan 8". */
export function joinWithDan(words: readonly string[]): string {
  const last = words.at(-1) ?? '';
  if (words.length < 2) {
    return last;
  }
  const first = words.slice(0, -1).join(', ');
  return words.length === 2 ? `${first} dan ${last}` : `${first}, dan ${last}`;
}
