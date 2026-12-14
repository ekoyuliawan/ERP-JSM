import { describe, expect, it } from 'vitest';

import { terbilangRupiah } from './terbilang';

describe('terbilang Rupiah', () => {
  it.each([
    ['0', 'Nol rupiah'],
    ['0.00', 'Nol rupiah'],
    ['1', 'Satu rupiah'],
    ['10', 'Sepuluh rupiah'],
    ['11', 'Sebelas rupiah'],
    ['15', 'Lima belas rupiah'],
    ['19', 'Sembilan belas rupiah'],
    ['20', 'Dua puluh rupiah'],
    ['99', 'Sembilan puluh sembilan rupiah'],
    ['100', 'Seratus rupiah'],
    ['101', 'Seratus satu rupiah'],
    ['111', 'Seratus sebelas rupiah'],
    ['250', 'Dua ratus lima puluh rupiah'],
    ['1000', 'Seribu rupiah'],
    ['1100', 'Seribu seratus rupiah'],
    ['2000', 'Dua ribu rupiah'],
    ['11000', 'Sebelas ribu rupiah'],
    ['100000', 'Seratus ribu rupiah'],
    ['1000000', 'Satu juta rupiah'],
    ['13320000.00', 'Tiga belas juta tiga ratus dua puluh ribu rupiah'],
    ['1000001', 'Satu juta satu rupiah'],
    ['1000000000', 'Satu miliar rupiah'],
    ['2500000000', 'Dua miliar lima ratus juta rupiah'],
    ['1000000000000', 'Satu triliun rupiah'],
    [
      '9999999999999999',
      'Sembilan ribu sembilan ratus sembilan puluh sembilan triliun sembilan ratus sembilan puluh sembilan miliar sembilan ratus sembilan puluh sembilan juta sembilan ratus sembilan puluh sembilan ribu sembilan ratus sembilan puluh sembilan rupiah',
    ],
    ['1500000.5', 'Satu juta lima ratus ribu rupiah dan lima puluh sen'],
    [
      '377502.79',
      'Tiga ratus tujuh puluh tujuh ribu lima ratus dua rupiah dan tujuh puluh sembilan sen',
    ],
    ['0.01', 'Nol rupiah dan satu sen'],
    ['12.10', 'Dua belas rupiah dan sepuluh sen'],
  ])('mengeja %s sebagai "%s"', (amount, words) => {
    expect(terbilangRupiah(amount)).toBe(words);
  });

  it.each(['', '-1', '1,5', '1.234', '12a', '1e6'])('menolak %s', (amount) => {
    expect(() => terbilangRupiah(amount)).toThrow();
  });
});
