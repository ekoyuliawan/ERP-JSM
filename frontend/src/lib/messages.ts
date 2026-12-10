// Seluruh teks UI dipusatkan di sini agar kelak mudah dipindah ke library i18n.
export const messages = {
  appName: 'ERP-JSM',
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
