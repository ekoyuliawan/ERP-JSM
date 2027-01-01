import { describe, expect, it } from 'vitest';

import { underDate } from './dateIsian';
import { messages } from './messages';
import { asSentence } from './serverErrors';

describe('underDate', () => {
  it('memendekkan pesan wajib diisi, juga yang dari server', () => {
    expect(underDate('Tanggal tagihan wajib diisi')).toBe(messages.date.required);
    expect(underDate(asSentence('wajib diisi'))).toBe(messages.date.required);
    expect(underDate('Tidak boleh sesudah tanggal dokumen')).toBe(
      'Tidak boleh sesudah tanggal dokumen',
    );
  });
});
