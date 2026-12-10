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
