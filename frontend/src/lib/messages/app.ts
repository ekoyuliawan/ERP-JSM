export const appName = 'ERP-JSM';

export const rejected = 'Ditolak server';

export const noPermission =
  'Anda tidak memiliki izin untuk melakukan ini. Hubungi administrator bila izin ini Anda perlukan.';

export const retry = 'Coba lagi';

export const busy = 'memproses';

export const printLoadFailed = 'Halaman cetak gagal dimuat. Coba lagi beberapa saat lagi.';

export const sessionLoadFailed = 'Aplikasi gagal dimuat. Coba lagi beberapa saat lagi.';

/** After a save refused because someone else changed the record. */
export const openLatest = 'Buka versi terbaru';
export const openLatestQuestion = 'Buka versi terbaru?';
export const losesInput = 'Isian yang belum tersimpan akan hilang.';
/** Where the latest version cannot be loaded into the dialog itself. */
export const reopenForLatest = 'Tutup lalu buka kembali untuk melihat versi terbaru.';
/** A conflict message, naming who made the change where the latest version says so. */
export const changedBy = (message: string, name: string | undefined) =>
  name === undefined ? message : message.replace('orang lain', () => `oleh ${name}`);

export const unsavedChanges = {
  /** Names the page or dialog the input is on. */
  discardTitle: (on: string) => `Buang perubahan di “${on}”?`,
  saveTitle: (code: string) => `Simpan perubahan ${code}?`,
  saveNewTitle: (label: string) => `Simpan ${label} baru?`,
  body: 'Bila dibuang, isian yang sudah diketik hilang.',
  stay: 'Lanjut mengisi',
  discard: 'Buang perubahan',
} as const;

export const date = {
  // Under an isian as narrow as a date; elsewhere a date's own message names its label.
  required: 'Tanggal wajib diisi',
  /** Of a date before `month`, the first month still open: Posting would refuse it. */
  periodClosed: (month: string) => `Periode sudah ditutup; terbuka mulai ${month}`,
  unreadable: 'Contoh: 1/12/2026',
  // Said away from its isian, as in the list of a form's mistakes, where an example alone says
  // nothing of what is wrong.
  unreadableApart: 'Tanggal tidak terbaca, contoh 1/12/2026',
} as const;

/** Written for a chosen value that is not among its field's options, never the raw id. */
export const unknownChoice = 'Pilihan belum dikenal';

export const forbidden = {
  title: '403',
  description: 'Anda tidak memiliki izin untuk membuka halaman ini.',
  roles: (held: string) =>
    `Izin diatur Administrator di Pengaturan, bagian Role. Role Anda sekarang: ${held}.`,
  home: 'Kembali ke Beranda',
} as const;

/** A page that failed to draw itself. */
export const brokenPage = {
  title: 'Halaman ini gagal ditampilkan',
  hint: 'Data yang sudah disimpan tetap aman. Muat ulang halaman ini. Kalau masih gagal, beri tahu Administrator halaman apa yang dibuka.',
  reload: 'Muat ulang halaman',
} as const;

/** Written for a chosen value whose field is still loading its options. */
export const loadingChoice = 'Memuat…';

/** An address that names no page. */
export const unknownPage = {
  title: 'Halaman tidak ditemukan',
  hint: 'Alamatnya mungkin salah ketik, atau halamannya sudah dipindah.',
} as const;

export const health = {
  title: 'Kesehatan Sistem',
  healthy: 'Aplikasi dan database berjalan normal',
  unhealthy: 'Database tidak dapat dijangkau',
  unreachable: 'Server aplikasi tidak dapat dihubungi',
  applicationLabel: 'Aplikasi',
  databaseLabel: 'Database',
  statusLabel: {
    ok: 'Sehat',
    unavailable: 'Tidak tersedia',
  },
} as const;
