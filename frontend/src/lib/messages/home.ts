import { count } from './shared.ts';

export const home = {
  cash: 'Posisi kas',
  cashAsOf: (date: string, currency: string) =>
    `Posisi kas per ${date}, dalam ${currency === 'IDR' ? 'Rupiah' : currency}`,
  otherAccounts: (total: number) => `Lainnya, ${count(total)} rekening`,
  otherInactiveAccounts: (total: number) => `Lainnya, ${count(total)} rekening nonaktif`,
  noCashAccounts: 'Belum ada Rekening Kas/Bank.',
  noHeldAccounts: 'Tidak ada Rekening Kas/Bank yang aktif atau bersaldo.',
  cashLoadFailed: 'Posisi kas gagal dimuat. Coba lagi beberapa saat lagi.',
  overdueInvoices: 'Faktur Penjualan yang lewat jatuh tempo',
  seeInvoices: (total: number) => `Lihat ${count(total)} faktur`,
  noOverdueInvoices: 'Tidak ada Faktur Penjualan yang lewat jatuh tempo.',
  overdueLoadFailed:
    'Faktur Penjualan yang lewat jatuh tempo gagal dimuat. Coba lagi beberapa saat lagi.',
  /** Before the link: what else is past due, which the list above does not hold. */
  otherOverdue: (kinds: readonly string[]) => `${kinds.join(' dan ')} yang lewat: `,
  otherOverdueTotal: (total: number, amount: string) => `${count(total)} dokumen, ${amount}`,
  agingBoth: 'Umur Piutang dan Utang',
  aging: 'Umur Piutang',
  payables: 'Umur Utang',
  agingNote: 'Batang: bagian dari total masing-masing',
  ageColumn: 'Umur',
  receivableColumn: 'Piutang',
  payableColumn: 'Utang',
  shareColumn: (side: string) => `Bagian dari total ${side}`,
  notApplicable: '–',
  agingTotal: 'Total',
  openAging: 'Buka laporan',
  noReceivables: 'Tidak ada piutang terbuka.',
  agingLoadFailed: 'Umur Piutang gagal dimuat. Coba lagi beberapa saat lagi.',
  noPayables: 'Tidak ada utang terbuka.',
  payablesLoadFailed: 'Umur Utang gagal dimuat. Coba lagi beberapa saat lagi.',
  duePayables: 'Utang jatuh tempo 7 hari ke depan',
  noDuePayables: 'Tidak ada tagihan yang jatuh tempo dalam 7 hari ke depan.',
  moreDuePayables: (total: number) => `${count(total)} tagihan lagi di Umur Utang`,
  dueColumn: 'Tanggal',
  todo: 'Menunggu Anda',
  working: 'Dikerjakan',
  awaitingApproval: 'Menunggu persetujuan',
  awaitingPost: 'Diperiksa dan diposting',
  tax: 'Pajak',
  returned: 'Dikembalikan ke Draf',
  myDrafts: 'Draf saya',
  unreversedJournals: 'Jurnal Umum belum dibalik',
  nothingToDo: 'Tidak ada pekerjaan yang menunggu.',
  waitingApproval: (document: string) => `${document} menunggu persetujuan`,
  waitingPost: (document: string) => `${document} menunggu Posting`,
  documentCount: (document: string, total: number) => `${document} (${count(total)})`,
  missingTaxInvoice: 'Faktur Penjualan tanpa Faktur Pajak',
  missingDepositTaxInvoice: 'Uang Muka Pelanggan tanpa Faktur Pajak',
  unreceivedCertificates: 'Bukti Potong belum diterima',
  /** A few are named; when the server is down they all fail, and two names say enough. */
  todoLoadFailed: (kinds: readonly string[]) => {
    const said =
      kinds.length > 3
        ? `${kinds.slice(0, 2).join(', ')}, dan ${String(kinds.length - 2)} daftar lain`
        : kinds.join(', ');
    return `Gagal dimuat: ${said}. Coba lagi beberapa saat lagi.`;
  },
  createDocument: 'Buat dokumen',
  pages: 'Halaman yang bisa Anda buka',
} as const;

/** The card of what is owed, on the page of a Pelanggan or of a Vendor (#538). */
export const partyDebts = {
  receivable: 'Piutang',
  payable: 'Utang',
  unpaid: 'Belum lunas',
  overdue: 'Lewat jatuh tempo',
  credit: 'Kredit Pelanggan',
  invoices: (total: number) => `${count(total)} faktur`,
  bills: (total: number) => `${count(total)} tagihan`,
  invoicesOnly: 'Dari Faktur Penjualan saja. Saldo Awal Piutang dan Uang Muka ada di Umur Piutang.',
  billsOnly: 'Dari Tagihan Vendor saja. Saldo Awal Utang dan Uang Muka ada di Umur Utang.',
  loadFailed: 'Angkanya gagal dimuat. Coba lagi beberapa saat lagi.',
} as const;
