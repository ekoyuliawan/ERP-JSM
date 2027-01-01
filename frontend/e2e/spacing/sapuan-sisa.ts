// What `npm run sweep -- --periksa` leaves be: one row for a finding, by its kind and element as the
// report writes them. A row names no page, since one look is tried on the first three pages alone and
// those can change. `alasan` is the number of the issue that will fix it, or why it is no fault.
// An element as bare as `div.field` is shared by many parts, so its row takes `saat` too: words of
// the finding's detail, without which another part's fault would pass as this one.
// A finding that comes and goes between runs is a fault of the sweep: mend the sweep, list nothing.
export interface Sisa {
  kind: string;
  element: string;
  saat?: string;
  alasan: string;
}

export const sisa: Sisa[] = [
  {
    kind: 'jarak (tepi)',
    element: 'dd.does dalam aside.panel',
    alasan:
      'Bukan cacat (#697, PR 706): baris di tepi panel yang bergulir; di ujung gulir terbaca.',
  },
  {
    kind: 'jarak (kotak)',
    element: 'button.item | button.item',
    alasan:
      'Bukan cacat (#697, PR 706): sama dengan papan 4B Menu; entri tidak berkotak saat diam.',
  },
  // The one isian, pointed at by its value and by its name.
  ...['«Beban Administrasi Bank', '«Akun biaya transfer'].map((saat) => ({
    kind: 'jarak (ikon)',
    element: 'div.field',
    saat,
    alasan: 'Bukan cacat (#707): jarak ke kotak tombol hapus, bukan ke gambarnya.',
  })),
  {
    kind: 'salah sebelum diisi',
    element: 'Rekening tujuan tidak boleh sama dengan rekening asal',
    alasan:
      'Bukan cacat (#707): data uji memuat rekening sama di kedua sisi, yang tidak bisa disimpan.',
  },
  // What #715 began to measure.
  {
    kind: 'bergeser saat memuat',
    element: 'form.sheet.form>div.bar>div.standing',
    alasan: '#730: isi bergeser saat data datang.',
  },
  {
    kind: 'bergeser saat memuat',
    element: 'form.sheet.form>div.bar>div.end',
    alasan: '#730: isi bergeser saat data datang.',
  },
  {
    kind: 'bergeser saat memuat',
    element: 'div.bar>div.standing>div.note',
    alasan: '#730: isi bergeser saat data datang.',
  },
  {
    kind: 'bergeser saat memuat',
    element: 'div.fill>form.sheet.form>div.strip',
    alasan: '#730: isi bergeser saat data datang.',
  },
  {
    kind: 'bergeser saat memuat',
    element: 'form.sheet.form>div.strip>button.shortcutsLink.button',
    alasan: '#730: isi bergeser saat data datang.',
  },
  {
    kind: 'bergeser saat memuat',
    element: 'div.through>div.work>div.under',
    alasan: '#730: isi bergeser saat data datang.',
  },
];
