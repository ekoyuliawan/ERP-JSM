export const journalEntry = {
  // Shown where an entry was made in another currency than its amounts read in.
  baseAmounts: 'Nominal dalam mata uang dasar.',
  lineNumberLabel: 'No.',
  accountLabel: 'Akun',
  costCenterLabel: 'Pusat Biaya',
  memoLabel: 'Keterangan',
  side: { DEBIT: 'Debit', CREDIT: 'Kredit' },
  refLabel: (code: string, name: string) => `${code} — ${name}`,
} as const;
