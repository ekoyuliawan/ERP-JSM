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

const scrolledUnder =
  'Bukan cacat (#707): judul "Potong uang muka" sedang tergulir keluar dari kotak baris, dan pengukurnya masih menghitung isi yang tergulir.';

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
  { kind: 'jarak (tegak)', element: 'span.label | button.button', alasan: scrolledUnder },
  { kind: 'jarak (tegak)', element: 'span.digits | button.button', alasan: scrolledUnder },
  { kind: 'jarak (tegak)', element: 'span.cents | button.button', alasan: scrolledUnder },
  { kind: 'jarak (timpa)', element: 'h2.title.text | button.button>span', alasan: scrolledUnder },
  { kind: 'jarak (timpa)', element: 'h2.title.text | span.text', alasan: scrolledUnder },
  // The one isian, pointed at by its value and by its name.
  ...['«6301 —', '«Akun biaya transfer'].map((saat) => ({
    kind: 'jarak (ikon)',
    element: 'div.field',
    saat,
    alasan: 'Bukan cacat (#707): jarak ke kotak tombol hapus, bukan ke gambarnya.',
  })),
  // The pick itself, and the isian it is typed in: both say which isian is too narrow.
  ...['«PPN12-PPH23', '«Kode Pajak', '«OPS-JKT', '«Pusat Biaya'].map((saat) => ({
    kind: 'jarak (ikon)',
    element: 'div.field',
    saat,
    alasan: '#720: isian di kepala form memotong Kode Pajak atau Pusat Biaya.',
  })),
  {
    kind: 'jarak (kolom)',
    element: 'div.ant-table-content>table: Status | Tanggal terima',
    alasan: '#711 baris 2: "Menunggu diterima" terpotong di daftar Tanda Terima Faktur.',
  },
  {
    kind: 'salah sebelum diisi',
    element: 'Rekening tujuan tidak boleh sama dengan rekening asal',
    alasan:
      'Bukan cacat (#707): data uji memuat rekening sama di kedua sisi, yang tidak bisa disimpan.',
  },
];
