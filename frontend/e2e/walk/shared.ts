// What the walk (docs/agents/screen-walkthrough.md) signs in with. All of it is made up.
export const base = process.env.ERP_WALK_URL ?? 'http://localhost:8080';

export const password = 'uji-password-yang-panjang';

export const users = {
  admin: { email: 'admin@uji.test', name: 'Admin Uji', roles: [] },
  pengaju: {
    email: 'pengaju@uji.test',
    name: 'Rina Pengaju',
    roles: ['Staf Penjualan', 'Staf Kas & Bank', 'Staf Pembelian'],
  },
  akuntan: { email: 'akuntan@uji.test', name: 'Dewi Akuntan', roles: ['Akuntan'] },
  pemeriksa: { email: 'pemeriksa@uji.test', name: 'Bayu Pemeriksa', roles: ['Akuntan'] },
  // The built-in Pimpinan only reads until it is given the approve Permissions (#677).
  pimpinan: {
    email: 'pimpinan@uji.test',
    name: 'Hadi Pimpinan',
    roles: ['Pimpinan', 'Penyetuju Faktur'],
  },
} as const;

export type UserKey = keyof typeof users;
