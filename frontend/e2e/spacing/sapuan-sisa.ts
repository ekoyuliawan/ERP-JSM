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
  // What #715 began to measure.
  {
    kind: 'huruf kecil',
    element: 'button.search.button>span.searchKeys.text>kbd',
    alasan: '#711 baris 10: nama tombol 12,6px.',
  },
  {
    kind: 'huruf kecil',
    element: 'div.hints>span.text>kbd',
    alasan: '#711 baris 10: nama tombol 12,6px.',
  },
  {
    kind: 'huruf kecil',
    element: 'span.ant-input-suffix>span.text>kbd',
    alasan: '#711 baris 10: nama tombol 12,6px.',
  },
  {
    kind: 'petunjuk tidak bekerja',
    element: 'daftar',
    alasan: '#711 baris 8: panah bawah tidak memilih baris pertama.',
  },
  {
    kind: 'terpotong',
    element: 'td.ant-table-cell>span.status>span.name',
    alasan: '#711 baris 2: "Menunggu diterima".',
  },
  {
    kind: 'terpotong',
    element: 'tr.ant-table-row>td.ant-table-cell>span.cut',
    saat: 'PT Mitra Teknik Utama',
    alasan: '#711 baris 3: nama Vendor 21 huruf di daftar.',
  },
  {
    kind: 'terpotong',
    element: 'div.bounded>a.whole>span.cut',
    saat: 'TV/',
    alasan: '#711 baris 4: nomor di Umur Utang.',
  },
  {
    kind: 'tidak sebaris',
    element: 'li.holding>a.account>span.accountName',
    alasan: '#711 baris 5: rekening di Beranda.',
  },
  {
    kind: 'tidak sebaris',
    element: 'li.holding>a.account>span.accountBalance',
    alasan: '#711 baris 5: rekening di Beranda.',
  },
  {
    kind: 'tidak sebaris',
    element: 'a.account>span.accountBalance>span.cents',
    alasan: '#711 baris 5: rekening di Beranda.',
  },
  {
    kind: 'kepala tabel tertutup',
    element: 'div.ant-table-content>thead.ant-table-thead>th.headCell',
    saat: 'Aksi',
    alasan: '#711 baris 6: "Aksi" di Tahun Fiskal.',
  },
  {
    kind: 'bergeser saat memuat',
    element: 'div.queues>label.ant-radio-button-wrapper>span.ant-radio-button',
    alasan: '#711 baris 1: tab dan angka daftar datang belakangan.',
  },
  {
    kind: 'terpotong',
    element: 'div.ant-form-item-control-input-content>div.field>div.ant-select-content',
    saat: 'PPN12-PPH23',
    alasan: '#720: isian kepala form memotong Kode Pajak atau nama rekening.',
  },
  {
    kind: 'terpotong',
    element: 'div.ant-form-item-control-input-content>div.field>div.ant-select-content',
    saat: 'MANDIRIGIRO1',
    alasan: '#720: isian kepala form memotong Kode Pajak atau nama rekening.',
  },
  {
    kind: 'terpotong',
    element:
      'div.ant-select-dropdown-list-holder-inner>div.ant-select-item>div.ant-select-item-option-content',
    saat: 'PPN12-PPH23',
    alasan: '#720: isian kepala form memotong Kode Pajak atau nama rekening.',
  },
  {
    kind: 'kertas',
    element: 'nomor a.code>span.cut>bdi',
    alasan: '#712 baris 3: nomor dokumen patah.',
  },
  {
    kind: 'kertas',
    element: 'nomor td.ant-table-cell>a.code>span.cut',
    alasan: '#712 baris 3: nomor dokumen patah.',
  },
  {
    kind: 'kertas',
    element: 'centang',
    alasan: '#712 baris 1 (Role, pengaturan); #730 (Pelanggan, Vendor).',
  },
  {
    kind: 'kertas',
    element: 'tombol div.end>div.actions>button.button',
    saat: '«Simpan»',
    alasan: '#712 baris 1 (Pengaturan Perusahaan); #730 (Pelanggan, Vendor).',
  },
  {
    kind: 'kertas',
    element: 'tombol div.ant-upload>span.ant-upload>button.button',
    alasan: '#712 baris 1: tombol halaman pengaturan.',
  },
  {
    kind: 'kertas',
    element: 'tombol div.content>form.row.form>button.action.button',
    alasan: '#730: "Simpan" di Pemetaan Akun tercetak.',
  },
  {
    kind: 'kertas',
    element: 'tombol tr.ant-table-row>td.cell>button.ant-table-row-expand-icon',
    alasan: '#730: tombol buka-tutup baris di Bagan Akun tercetak.',
  },
  {
    kind: 'terpotong',
    element: 'div.ant-form-item-control-input-content>div.field>div.ant-select-content',
    saat: 'Seragam',
    alasan: '#730: pilihan di form terpotong.',
  },
  {
    kind: 'terpotong',
    element: 'div.ant-form-item-control-input-content>div.field>div.ant-select-content',
    saat: 'INV/',
    alasan: '#730: pilihan di form terpotong.',
  },
  {
    kind: 'terpotong',
    element:
      'div.ant-select-dropdown-list-holder-inner>div.ant-select-item>div.ant-select-item-option-content',
    saat: 'INV/',
    alasan: '#730: pilihan di form terpotong.',
  },
  {
    kind: 'terpotong',
    element:
      'div.ant-select-dropdown-list-holder-inner>div.ant-select-item>div.ant-select-item-option-content',
    saat: 'SINAR — ',
    alasan: '#730: pilihan di form terpotong.',
  },
  {
    kind: 'terpotong',
    element:
      'div.ant-select-dropdown-list-holder-inner>div.ant-select-item>div.ant-select-item-option-content',
    saat: 'OPS-JKT',
    alasan: '#730: pilihan di form terpotong.',
  },
  {
    kind: 'terpotong',
    element: 'div.ant-form-item-control-input>div.ant-form-item-control-input-content>input.field',
    saat: '"Kuantitas"',
    alasan: '#730: petunjuk isian "Kuantitas" terpotong.',
  },
  {
    kind: 'terpotong',
    element: 'div.field>div.ant-select-content>div.ant-select-placeholder',
    saat: 'Pusat Biaya pengurang',
    alasan: '#730: petunjuk isian terpotong.',
  },
  {
    kind: 'terpotong',
    element: 'td.grow.cell>div.name>span.cut',
    saat: 'SINAR',
    alasan: '#730: nama Pelanggan di daftar Bukti Potong.',
  },
  {
    kind: 'berubah saat fokus',
    element: 'div.ant-form-item-control-input>div.ant-form-item-control-input-content>input.field',
    saat: '184.5px',
    alasan: '#730: isian Hal melebar saat difokus.',
  },
  {
    kind: 'menutupi saat fokus',
    element: 'div.ant-form-item-control-input>div.ant-form-item-control-input-content>input.field',
    saat: 'input.field «»',
    alasan: '#730: isian Hal menutupi No. PO.',
  },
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
  {
    kind: 'bergeser saat memuat',
    element: 'div.body.leads>div.main>div.sheet',
    alasan: '#730: isi bergeser saat data datang.',
  },
  {
    kind: 'bergeser saat memuat',
    element: 'div.body.leads>aside.aside>section.card',
    alasan: '#730: isi bergeser saat data datang.',
  },
  {
    kind: 'bergeser saat memuat',
    element: 'aside.aside>section.card>div.foot',
    alasan: '#730: isi bergeser saat data datang.',
  },
  {
    kind: 'bergeser saat memuat',
    element: 'div.ant-table-content>thead.ant-table-thead>th.headCell',
    alasan: '#730: isi bergeser saat data datang.',
  },
  {
    kind: 'bergeser saat memuat',
    element: 'div.ant-table-content>thead.ant-table-thead>th.grow.headCell',
    alasan: '#730: isi bergeser saat data datang.',
  },
  {
    kind: 'bergeser saat memuat',
    element: 'div.ant-table-content>thead.ant-table-thead>th.grow.ledger.headCell',
    alasan: '#730: isi bergeser saat data datang.',
  },
  {
    kind: 'bergeser saat memuat',
    element: 'div.ant-table-content>thead.ant-table-thead>th.ant-table-cell',
    alasan: '#730: isi bergeser saat data datang.',
  },
  {
    kind: 'bergeser saat memuat',
    element: 'div.mark>div.brand>p.application',
    alasan: '#730: isi bergeser saat data datang.',
  },
  {
    kind: 'bergeser saat memuat',
    element: 'div.page>div.stage>div.columns',
    alasan: '#730: isi bergeser saat data datang.',
  },
  {
    kind: 'bergeser saat memuat',
    element: 'div.column>section.section>div.ant-card',
    alasan: '#730: isi bergeser saat data datang.',
  },
  {
    kind: 'bergeser saat memuat',
    element: 'div.padded',
    alasan: '#730: isi bergeser saat data datang.',
  },
  {
    kind: 'bergeser saat memuat',
    element: 'ul.work>button.task.choice>span.count',
    alasan: '#730: isi bergeser saat data datang.',
  },
];
