// Seluruh teks UI dipusatkan di sini agar kelak mudah dipindah ke library i18n.
const appName = 'ERP-JSM';

export const messages = {
  appName,
  auth: {
    title: `Masuk ke ${appName}`,
    emailLabel: 'Email',
    passwordLabel: 'Password',
    submit: 'Masuk',
    logout: 'Keluar',
    emailInvalid: 'Masukkan alamat email yang valid',
    passwordRequired: 'Password wajib diisi',
    invalidCredentials: 'Email atau password salah',
    loginFailed: 'Login gagal. Coba lagi beberapa saat lagi.',
  },
  nav: {
    health: 'Status Sistem',
    companySettings: 'Pengaturan Perusahaan',
  },
  forbidden: {
    title: '403',
    description: 'Anda tidak memiliki izin untuk membuka halaman ini.',
  },
  companySettings: {
    title: 'Pengaturan Perusahaan',
    legalNameLabel: 'Nama legal',
    npwpLabel: 'NPWP',
    nitkuLabel: 'NITKU',
    addressLabel: 'Alamat',
    baseCurrencyLabel: 'Mata uang dasar',
    baseCurrencyHelp: 'Ditetapkan saat Provisioning dan tidak dapat diubah.',
    loadFailed: 'Pengaturan Perusahaan gagal dimuat. Coba lagi beberapa saat lagi.',
    submit: 'Simpan',
    saved: 'Perubahan tersimpan.',
    saveFailed: 'Perubahan gagal disimpan. Coba lagi beberapa saat lagi.',
    conflict: 'Data sudah diubah orang lain. Muat ulang untuk melihat versi terbaru.',
    reload: 'Muat ulang',
    legalNameRequired: 'Nama legal wajib diisi',
    npwpInvalid: 'NPWP harus 16 digit angka',
    nitkuInvalid: 'NITKU harus 22 digit angka atau dikosongkan',
    updatedBy: (at: string, email: string) => `Terakhir diubah ${at} oleh ${email}`,
    provisionedAt: (at: string) => `Ditetapkan saat Provisioning, ${at}`,
  },
  health: {
    title: 'Status Sistem',
    healthy: 'Aplikasi dan database berjalan normal',
    unhealthy: 'Database tidak dapat dijangkau',
    unreachable: 'Server aplikasi tidak dapat dihubungi',
    applicationLabel: 'Aplikasi',
    databaseLabel: 'Database',
    statusLabel: {
      ok: 'Sehat',
      unavailable: 'Tidak tersedia',
    },
  },
} as const;
