import { documentNotFound } from './shared.ts';

export const documentStatus = {
  DRAFT: 'Draf',
  SUBMITTED: 'Diajukan',
  POSTED: 'Diposting',
  VOIDED: 'Dibatalkan',
} as const;

/** The cycle texts of one kind of Source Document, built from its Label UI (GLOSSARY). */
export const sourceDocument = (label: string) => ({
  detailTitle: (code: string) => `${label} ${code}`,
  /** The title of a Draf's form until its code is known. */
  editDocumentTitle: `Ubah ${label}`,
  backToList: 'Kembali ke daftar',
  codeLabel: 'Kode',
  statusLabel: 'Status',
  createdLabel: 'Dibuat',
  updatedLabel: 'Terakhir diubah',
  submittedLabel: 'Diajukan',
  /** A step of the Document Trail, and the status of a Diajukan one that has its Approval. */
  approvedLabel: 'Disetujui',
  postedLabel: 'Diposting',
  voidedLabel: 'Dibatalkan',
  voidDateLabel: 'Tanggal void',
  voidReasonShownLabel: 'Alasan void',
  returnedLabel: 'Dikembalikan',
  returnReasonShownLabel: 'Alasan dikembalikan',
  returnedBy: (name: string) => `Dikembalikan oleh ${name}.`,
  trailTitle: 'Jejak Dokumen',
  moreActions: 'Aksi lain',
  submit: 'Ajukan',
  returnToDraft: 'Kembalikan ke Draf',
  returnTitle: (code: string) => `Kembalikan ${code} ke Draf`,
  /** Who will read the reason, of a return by someone else than the submitter. */
  returnHelp: (submitter: string) => `${submitter} akan melihat alasan ini di atas formnya.`,
  returnHelpOnHome: (submitter: string) =>
    `${submitter} akan melihat alasan ini di atas formnya, dan dokumennya tercantum di Beranda.`,
  /** Of a submitter withdrawing their own, who need not say why. */
  returnOwnHelp:
    'Anda mengajukannya sendiri, jadi alasan boleh dikosongkan. Bila diisi, tampil di atas form sampai diajukan lagi.',
  returnReasonNote: 'Tercatat di Jejak Dokumen.',
  approve: 'Setujui',
  approveConfirm: (code: string) => `Setujui ${label} ${code}?`,
  approveHelp:
    'Sesudah disetujui, dokumen bisa diposting. Persetujuan gugur bila dikembalikan ke Draf.',
  confirmApprove: `Setujui ${label}`,
  approved: `${label} sudah disetujui.`,
  approveRejected: `${label} belum dapat disetujui`,
  approveFailed: `${label} gagal disetujui. Coba lagi beberapa saat lagi.`,
  /** In place of Setujui, for the one who submitted it. */
  ownApprovalNote: 'Ajuan Anda sendiri perlu disetujui orang lain.',
  /** In place of Posting, while it has no Approval. */
  waitingApprovalNote: 'Menunggu persetujuan sebelum bisa diposting.',
  /** In place of Posting, for the one who submitted it while that is forbidden (#591). */
  ownPostingNote: 'Anda yang mengajukan dokumen ini, jadi harus diposting orang lain.',
  /** In place of Setujui and Posting, where the submitter may do neither. */
  ownApprovalAndPostingNote: 'Ajuan Anda sendiri perlu disetujui dan diposting orang lain.',
  post: 'Posting',
  postConfirm: (code: string) => `Posting ${label} ${code}?`,
  postHelp:
    'Dokumen mendapat nomor resmi dan Entri Jurnal. Sesudahnya tidak bisa diubah atau dikembalikan ke Draf, hanya bisa dibatalkan lewat Void.',
  confirmPost: `Posting ${label}`,
  /** The date the Posting confirmation reads back. */
  recapDateLabel: 'Tanggal',
  void: 'Void',
  edit: 'Ubah',
  delete: 'Hapus',
  cancel: 'Batal',
  /** Of a dialog that only explains, where nothing was begun that could be cancelled. */
  close: 'Tutup',
  deleteConfirm: (code: string) => `Hapus ${label} ${code}?`,
  deleteHelp: 'Draf dan seluruh barisnya dihapus permanen.',
  confirmDelete: 'Hapus Draf',
  deleted: (code: string) => `${label} ${code} sudah dihapus.`,
  draftSaved: `Draf ${label} tersimpan.`,
  submitted: `${label} sudah diajukan.`,
  posted: (number: string) => `${label} sudah diposting dengan nomor ${number}.`,
  returned: `${label} sudah dikembalikan ke Draf.`,
  voided: `${label} sudah dibatalkan.`,
  submitRejected: `${label} belum dapat diajukan`,
  postRejected: `${label} belum dapat diposting`,
  submitFailed: `${label} gagal diajukan. Coba lagi beberapa saat lagi.`,
  returnFailed: `${label} gagal dikembalikan ke Draf. Coba lagi beberapa saat lagi.`,
  postFailed: `${label} gagal diposting. Coba lagi beberapa saat lagi.`,
  voidFailed: `${label} gagal dibatalkan. Coba lagi beberapa saat lagi.`,
  afterPostingTitle: 'Sesudah Posting',
  afterPostingHelp:
    'Nomor resmi diberikan dan isi dokumen terkunci. Untuk membatalkannya, gunakan Void.',
  relatedTitle: 'Dokumen terkait',
  ledgerLink: 'Lihat di Buku Besar',
  journalTotalLabel: 'Total',
  reversalPreviewTitle: 'Jurnal Pembalik',
  deleteFailed: `${label} gagal dihapus. Coba lagi beberapa saat lagi.`,
  conflict: `${label} ini sudah diubah orang lain. Buka ulang untuk melihat versi terbarunya.`,
  /** Of the form, which offers the latest version beside it. */
  changedByOther: `${label} ini sudah diubah orang lain.`,
  /** The same, once the page shows what the other one saved. */
  conflictReloaded: `${label} ini baru saja diubah orang lain. Yang tampil sudah versi terbarunya.`,
  notFound: documentNotFound(label),
  loadFailed: `${label} gagal dimuat. Coba lagi beberapa saat lagi.`,
  lineError: (line: number, message: string) => `Baris ${String(line)}: ${message}`,
  voidTitle: (number: string) => `Void ${label} ${number}`,
  voidHelp: `Jurnal Pembalik bertanggal void dibuat otomatis dengan menukar sisi setiap baris. Nomor resmi dan Entri Jurnal aslinya tetap utuh, dan ${label} hanya dapat dibatalkan sekali.`,
  confirmVoid: `Void ${label}`,
  journalEntryTitle: 'Entri Jurnal',
  reversalTitle: 'Jurnal Pembalik',
  reversalHelp: (date: string) =>
    `Dibuat saat void, bertanggal ${date}: setiap baris Entri Jurnal dengan sisi ditukar.`,
});

/** In the dialog of a Void, about a recorded Faktur Pajak: of ours, and of a Vendor. */
export const taxInvoiceVoid = {
  issued: (number: string) => `Faktur Pajak ${number} sudah tercatat. Batalkan juga di Coretax.`,
  received: (number: string) =>
    `Faktur Pajak ${number} dari Vendor sudah tercatat. Periksa pengkreditannya di Coretax.`,
} as const;

export const returnForm = {
  reasonLabel: 'Alasan dikembalikan',
  tooLong: (max: number) => `Paling banyak ${String(max)} karakter`,
} as const;

export const voidForm = {
  dateLabel: 'Tanggal void',
  dateRequired: 'Tanggal void wajib diisi',
  reasonLabel: 'Alasan',
  reasonRequired: 'Alasan wajib diisi',
  tooLong: (max: number) => `Paling banyak ${String(max)} karakter`,
  cancel: 'Batal',
} as const;
