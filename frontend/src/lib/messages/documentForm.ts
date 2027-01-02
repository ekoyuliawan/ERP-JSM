import { documentChecks } from './documentChecks.ts';
import { joinWithDan, refLabel } from './shared.ts';

/** The form and list of every Source Document with lines, whatever its kind. */
export const documentForm = {
  /** Under the title of the notice above a copied document's form. */
  copiedUnsaved: 'Belum tersimpan. Periksa isinya, lalu simpan.',
  /** The parts of the one line that says what a copy changed. */
  copiedSummary: (parts: readonly string[]) => `${parts.join(', ')}.`,
  copiedNewDate: 'Tanggal baru',
  copiedMonthsShort: 'nama bulan disesuaikan',
  copiedEmptiedShort: 'ada isian yang dikosongkan',
  linesTitle: 'Baris',
  showAllLines: (count: number) => `Tampilkan semua ${String(count)} baris`,
  lineNumberLabel: 'No.',
  inLine: (label: string, line: number) => `${label} baris ${String(line)}`,
  errorInRow: (title: string, row: number, message: string) =>
    `${title}, baris ${String(row)}: ${message}`,
  refLabel,
  addLine: 'Tambah baris',
  /** Opens Bantuan where the keys of the form are too many to stand beside the lines. */
  shortcutsLink: 'Pintasan',
  removeLine: (line: number) => `Hapus baris ${String(line)}`,
  lineRemoved: (line: number) => `Baris ${String(line)} dihapus.`,
  lineCount: (count: number) => `${String(count)} baris`,
  lineMenu: (line: number) => `Menu baris ${String(line)}`,
  copyLine: 'Salin baris',
  insertLine: 'Sisipkan di atas',
  moveLineUp: 'Naikkan',
  moveLineDown: 'Turunkan',
  deleteLine: 'Hapus',
  lineCopied: (line: number) => `Baris ${String(line)} disalin.`,
  lineInserted: (line: number) => `Baris ${String(line)} disisipkan.`,
  lineMoved: (from: number, to: number) => `Baris ${String(from)} dipindah ke baris ${String(to)}.`,
  cellCopied: (from: number, to: number) =>
    `Isi baris ${String(from)} disalin ke baris ${String(to)}.`,
  /** The one word in a cell that is still empty; its whole message is read once it is focused. */
  wrongEmpty: 'Wajib',
  wrongUnchosen: 'Pilih…',
  notesFilled: 'sudah diisi',
  /** Folds the isian of a header that are seldom filled in, such as a Faktur Pajak that may come later. */
  moreFields: 'Lainnya',
  draftSaved: (time: string) => `Draf tersimpan pukul ${time}`,
  readyToSubmit: 'Siap diajukan',
  /** At the foot of a form, beside the first warning; all of them show on hover and focus. */
  moreNotes: (count: number) => `dan ${String(count)} lainnya`,
  /** Beside a warning cut short where it is the only one. */
  wholeNote: 'selengkapnya',
  warningCount: (count: number) => `${String(count)} peringatan`,
  /** Opens what a copy changed and left empty. */
  copyDetails: 'Rincian',
  closeCopyNotice: 'Tutup pemberitahuan salinan',
  submitRefused: (draft: string) => `Belum diajukan, tersimpan sebagai ${draft}`,
  unchangedSinceReturn: 'Belum ada perubahan sejak dikembalikan',
  readyToSave: 'Siap disimpan',
  incomplete: 'Belum lengkap',
  notSubmittable: 'Belum bisa diajukan',
  noLines: 'Belum ada baris',
  /** A Draf saved before it is complete (ADR 0019). */
  provisionalTotalLabel: 'Total sementara',
  provisionalNetTotalLabel: 'Tagihan bersih sementara',
  incompleteLabel: 'Belum lengkap',
  draftStillSaves: 'Draf tetap bisa disimpan',
  /** Under the count of wrong isian: what else Ajukan will not take, which they would hide. */
  lackingToSubmit: (lacking: string) => `Untuk diajukan: ${lacking}`,
  incompleteLines: (lines: readonly number[]) =>
    lines.length > 3
      ? `${String(lines.length)} baris belum lengkap`
      : `Baris ${joinWithDan(lines.map(String))} belum lengkap`,
  /** Under a picked row whose document the list of open ones no longer holds. */
  notOpen: 'Tidak terbuka pada tanggal ini',
  /** In the bar, which names the row: the table may have scrolled it out of sight. */
  lineNotOpen: (name: string) => `${name} tidak terbuka`,
  linesNotOpen: (count: number) => `${String(count)} baris tidak terbuka`,
  /** `others` counts the further rows that also pay more than is left. */
  lineOver: (name: string, amount: string, others = 0) =>
    `${name} lebih ${amount}${others > 0 ? `, dan ${String(others)} baris lain` : ''}`,
  cashShortOf: (amount: string) => `Tunai diterima kurang ${amount}`,
  creditOver: (amount: string) => `Kredit dipakai lebih ${amount}`,
  /** The note the checker gets, told to whoever fills the form in. */
  untaxedLines: (lines: readonly number[]) =>
    lines.length > 3
      ? `${documentChecks.untaxed}: ${String(lines.length)} baris`
      : `${documentChecks.untaxed}: baris ${joinWithDan(lines.map(String))}`,
  errorsLabel: 'Yang perlu diperbaiki',
  errorPosition: (at: number, count: number) => `${String(at)} dari ${String(count)}`,
  previousError: 'Kesalahan sebelumnya',
  nextError: 'Kesalahan berikutnya',
  allErrors: 'Lihat semua',
  errorInHeader: (message: string) => `Kepala form: ${message}`,
  // A message of the head that does not name its field, such as the server's "wajib diisi".
  errorInField: (label: string, message: string) => `${label}: ${message}`,
  errorInAllLines: (message: string) => `Semua baris: ${message}`,
  errorOnLine: (line: number, message: string) => `Baris ${String(line)}: ${message}`,
  errorOnNamedLine: (name: string, message: string) => `${name}: ${message}`,
  unpicked: (name: string) => `${name} tidak dicentang.`,
  allUnpicked: 'Semua centang dilepas.',
  noneFound: 'Tidak ada yang cocok dengan pencarian.',
  undo: 'Urungkan',
  barLabel: 'Total dan simpan',
  errorCount: (count: number) => `${String(count)} isian perlu diperbaiki`,
  tooLong: (max: number) => `Paling banyak ${String(max)} karakter`,
  tooManyLines: (max: number) => `Paling banyak ${String(max)} baris`,
  save: 'Simpan draf',
  saveAndSubmit: 'Simpan & ajukan',
  statusChanged:
    'Status dokumen ini sudah berubah, jadi isian di sini tidak bisa disimpan. Salin yang masih diperlukan sebelum meninggalkan halaman ini.',
  openChangedDocument: 'Buka dokumennya',
  allStatuses: 'Semua',
  invalidRange: 'Tanggal akhir tidak boleh sebelum tanggal awal.',
  clearFilters: 'Hapus semua filter',
  rangeFrom: 'dari',
  /** In the empty isian of a Kuantitas, whose column is too narrow for its name. */
  quantityPlaceholder: '0',
  rangeTo: 'sampai',
  thisMonth: 'Bulan ini',
  lastMonth: 'Bulan lalu',
} as const;
