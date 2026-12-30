import { count } from './shared.ts';

export const documentQueue = {
  label: 'Antrean menunggu Posting',
  position: (at: number, of: number) => `${count(at)} dari ${count(of)} menunggu`,
  previous: 'Dokumen menunggu sebelumnya',
  next: 'Dokumen menunggu berikutnya',
  opening: (draft: string, number: string, next: string) =>
    `${draft} diposting sebagai ${number}. Sekarang membuka ${next}.`,
  done: (draft: string, number: string) => `${draft} diposting sebagai ${number}. Antrean selesai.`,
  see: (noun: string) => `Lihat ${noun}`,
  toList: 'Ke daftar',
} as const;
