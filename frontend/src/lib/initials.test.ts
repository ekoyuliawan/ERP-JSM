import { describe, expect, it } from 'vitest';

import { companyInitials, personInitials } from './initials';

describe('inisial perusahaan', () => {
  it.each([
    ['PT Jaya Sentosa Makmur', 'JSM'],
    ['PT Perusahaan Perdagangan Indonesia (Persero) Tbk', 'PPI'],
    ['PT. 3M Indonesia', '3I'],
    ['CV Wijaya', 'WIJ'],
    ['UD. Mekar-Wangi', 'MW'],
    ['PT', 'PT'],
  ])('%s menjadi %s', (name, initials) => {
    expect(companyInitials(name)).toBe(initials);
  });
});

describe('inisial User', () => {
  it.each([
    ['Siti Rahma', 'SR'],
    ['  siti   rahma ', 'SR'],
    ['Prof. Dr. Ir. H. Muhammad Taufiqurrahman, S.E., M.Ak.', 'MT'],
    ['M. Rizky', 'MR'],
    ['Hj. Dewi', 'D'],
    ['H.', 'H'],
    ['admin@jsm.co.id', 'A'],
    ['王秀英', '王'],
    ['👩🏽‍💻 Priya', '👩🏽‍💻P'],
  ])('%s menjadi %s', (name, initials) => {
    expect(personInitials(name)).toBe(initials);
  });
});
