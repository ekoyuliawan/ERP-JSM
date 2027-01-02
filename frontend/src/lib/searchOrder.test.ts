import { describe, expect, it } from 'vitest';

import { byWordStart } from './searchOrder';

const choices = [
  '1113 — Bank BCA Tabungan Bisnis',
  '6110 — Beban Gaji dan Tunjangan',
  '7102 — Pendapatan Bunga Jasa Giro',
  '2130 — Utang Gaji',
  '8100 — Beban Bunga/Provisi',
];

/** What a search list holds for `typed`: what contains it, in the order the choices are ranked. */
const found = (typed: string) =>
  choices
    .filter((label) => label.toLowerCase().includes(typed.toLowerCase()))
    .map((label) => ({ label }))
    .sort((a, b) => byWordStart(a, b, { searchValue: typed }))
    .map(({ label }) => label.slice(0, 4));

describe('byWordStart', () => {
  it('puts a word that begins with what was typed before one that only holds it', () => {
    expect(found('bunga')).toEqual(['7102', '8100', '1113']);
  });

  it('finds a code by its beginning', () => {
    expect(found('6110')).toEqual(['6110']);
    expect(found('11')).toEqual(['1113', '6110']);
  });

  it('keeps the order within each group', () => {
    expect(found('gaji')).toEqual(['6110', '2130']);
    expect(found('')).toEqual(['1113', '6110', '7102', '2130', '8100']);
  });

  it('takes capitals as they come', () => {
    expect(found('BUNGA')).toEqual(['7102', '8100', '1113']);
  });

  it('finds several words from the start of the first', () => {
    expect(found('bunga jasa')).toEqual(['7102']);
    expect(found('bca tab')).toEqual(['1113']);
  });

  it('ranks nothing when nothing holds it', () => {
    expect(found('tidak ada')).toEqual([]);
  });
});
