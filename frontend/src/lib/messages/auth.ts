export const auth = {
  title: 'Masuk',
  emailLabel: 'Email',
  passwordLabel: 'Password',
  submit: 'Masuk',
  logout: 'Keluar',
  emailRequired: 'Email wajib diisi',
  emailInvalid: 'Masukkan alamat email yang valid',
  passwordRequired: 'Password wajib diisi',
  invalidCredentials: 'Email atau password salah',
  loginFailed: 'Login gagal. Coba lagi beberapa saat lagi.',
  forgotPassword: 'Lupa password? Hubungi administrator.',
} as const;

/** The question over a screen whose Session has ended. */
export const sessionExpired = {
  title: 'Sesi Anda sudah habis',
  body: 'Masuk lagi untuk melanjutkan. Halaman ini dan isiannya masih ada di belakang kotak ini.',
  /** Beside the change of a Temporary Password asked for there. */
  kept: 'Halaman dan isiannya masih ada di belakang kotak ini.',
  otherUser: 'Masuk dengan akun lain akan membuang isian itu.',
  submit: 'Masuk lagi',
} as const;

export const password = {
  title: 'Ganti password',
  current: 'Password lama',
  new: 'Password baru',
  repeat: 'Ulangi password baru',
  // Each field as its eye button names it.
  currentToggle: 'password lama',
  newToggle: 'password baru',
  repeatToggle: 'ulangan password baru',
  show: (field: string) => `Tampilkan ${field}`,
  hide: (field: string) => `Sembunyikan ${field}`,
  requirements:
    '12–128 karakter, berbeda dari password lama, bukan password yang umum dipakai, dan bukan email atau nama Anda.',
  currentRequired: 'Password lama wajib diisi',
  newRequired: 'Password baru wajib diisi',
  repeatRequired: 'Ulangi password baru wajib diisi',
  mismatch: 'Tidak sama dengan password baru',
  submit: 'Ganti password',
  cancel: 'Batal',
  failed: 'Password gagal diganti. Coba lagi beberapa saat lagi.',
  changed: 'Password sudah diganti. Perangkat lain sudah dikeluarkan.',
  done: 'Selesai',
  temporaryHelp:
    'Anda masuk dengan Password sementara. Ganti sebelum memakai aplikasi: isikan Password sementara itu sebagai Password lama.',
} as const;
