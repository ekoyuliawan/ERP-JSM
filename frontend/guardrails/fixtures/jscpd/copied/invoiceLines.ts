// A line check copied between two documents, the Slice 3 shape (Faktur Penjualan copied
// Jurnal Umum). jscpd must report the pair as a new clone.
export interface Line {
  code: string;
  name: string;
  amount: string;
  notes: string;
}

export function checkLines(lines: Line[]): string[] {
  const errors: string[] = [];
  const seen = new Set<string>();
  lines.forEach((line, index) => {
    const code = line.code.trim();
    if (code === '') errors.push(`Baris ${String(index + 1)}: kode wajib diisi`);
    if (seen.has(code)) errors.push(`Baris ${String(index + 1)}: kode berulang`);
    seen.add(code);
    if (line.name.trim() === '' || line.name.length > 200) errors.push(`Baris ${String(index + 1)}: nama wajib, maksimal 200 karakter`);
    if (!/^\d{1,15}(\.\d{1,2})?$/.test(line.amount)) errors.push(`Baris ${String(index + 1)}: jumlah tidak valid`);
    if (line.notes.length > 500) errors.push(`Baris ${String(index + 1)}: catatan maksimal 500 karakter`);
  });
  return errors;
}
