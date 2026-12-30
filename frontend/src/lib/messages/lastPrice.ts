/** Harga terakhir (GLOSSARY: Last Price), where an invoice is filled in. */
export const lastPrice = {
  unitColumn: 'Satuan',
  priceColumn: 'Harga terakhir',
  invoiceColumn: 'Dari faktur',
  never: 'Belum pernah',
  createItem: 'Buat barang/jasa baru',
  chooseKey: 'pilih',
  closeKey: 'tutup',
  offer: (no: number) => `Harga terakhir baris ${String(no)}`,
  failed: 'Harga terakhir gagal dimuat.',
  retry: 'Coba lagi',
  from: (number: string, date: string) => `Terakhir di ${number}, ${date}`,
  use: (price: string) => `Pakai ${price}`,
  invoiceOn: (number: string, date: string) => `${number}, ${date}`,
} as const;
