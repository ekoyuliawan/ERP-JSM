import { describe, expect, it } from 'vitest';

import { percentOfRate, rateOfPercent } from './taxRate';

describe('tarif pajak', () => {
  it.each([
    ['12', '0.12'],
    ['2', '0.02'],
    ['0', '0'],
    ['11,5', '0.115'],
    ['0,0001', '0.000001'],
    [' 99,9999 ', '0.999999'],
    ['10,50', '0.105'],
  ])('membaca persen %s sebagai tarif %s', (typed, rate) => {
    expect(rateOfPercent(typed)).toBe(rate);
  });

  it.each(['', '100', '-2', '12.5', '1,23456', 'dua belas', '12%'])(
    'menolak %s sebagai persen',
    (typed) => {
      expect(rateOfPercent(typed)).toBeNull();
    },
  );

  it.each([
    ['0.120000', '12'],
    ['0.02', '2'],
    ['0', '0'],
    ['0.115000', '11,5'],
    ['0.000001', '0,0001'],
  ])('menampilkan tarif %s sebagai persen %s', (rate, percent) => {
    expect(percentOfRate(rate)).toBe(percent);
  });
});
