import { describe, expect, it } from 'vitest';

import { wholeLinesError } from './errorFocus';

describe('wholeLinesError', () => {
  it('membaca penolakan atas seluruh baris, juga milik grid kedua', () => {
    const errors = { deductions: { root: { message: 'Paling banyak 500 baris' } } };

    expect(wholeLinesError(errors, 'deductions')).toBe('Paling banyak 500 baris');
    expect(wholeLinesError(errors)).toBeUndefined();
  });
});
