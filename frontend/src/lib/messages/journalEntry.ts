import { refLabel } from './shared.ts';

export const journalEntry = {
  // Shown where an entry was made in another currency than its amounts read in.
  baseAmounts: 'Nominal dalam mata uang dasar.',
  // Of an entry that says again what the document above it says.
  showLines: 'Tampilkan baris',
  hideLines: 'Sembunyikan baris',
  lineNumberLabel: 'No.',
  accountLabel: 'Akun',
  costCenterLabel: 'Pusat Biaya',
  memoLabel: 'Keterangan',
  side: { DEBIT: 'Debit', CREDIT: 'Kredit' },
  refLabel,
} as const;
