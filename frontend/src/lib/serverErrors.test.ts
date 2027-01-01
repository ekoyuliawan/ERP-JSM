import { describe, expect, it, vi } from 'vitest';

import { ServerValidationError } from './api/errors';
import { asSentence, placeServerErrors, wordsAfterName } from './serverErrors';

describe('placeServerErrors', () => {
  it('menaruh pesan server berhuruf kapital, dan menyimpan kalimat aslinya', () => {
    const setError = vi.fn();
    const error = new ServerValidationError([
      { field: 'name', message: 'sudah dipakai User lain, termasuk yang nonaktif' },
    ]);

    placeServerErrors<{ name: string }>(error, ['name'], setError);

    const placed: unknown = setError.mock.calls[0]?.[1];
    expect(placed).toMatchObject({
      message: 'Sudah dipakai User lain, termasuk yang nonaktif',
    });
    expect(wordsAfterName(placed)).toBe('sudah dipakai User lain, termasuk yang nonaktif');
  });

  it('membiarkan pesan yang bukan dari server', () => {
    expect(wordsAfterName({ message: 'Wajib diisi' })).toBe('Wajib diisi');
    expect(wordsAfterName(undefined)).toBeUndefined();
  });
});

describe('asSentence', () => {
  it('hanya mengubah huruf pertama', () => {
    expect(asSentence('tanggal 5 Mar 2026 tidak berada di Periode Fiskal')).toBe(
      'Tanggal 5 Mar 2026 tidak berada di Periode Fiskal',
    );
    expect(asSentence('')).toBe('');
  });
});
