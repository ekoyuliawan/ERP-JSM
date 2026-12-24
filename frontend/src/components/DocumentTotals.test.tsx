import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { DocumentTotals } from './DocumentTotals';

const isFinal = (label: string) =>
  screen.getByRole('status', { name: label }).closest('[data-final]') !== null;

describe('DocumentTotals', () => {
  // A form writes what follows from the Total under it, which is not a total itself.
  it('memberi garis total akhir pada baris yang ditandai, bukan pada baris terakhir', () => {
    render(
      <DocumentTotals
        minorUnit={2}
        rows={[
          { id: 'subtotal', label: 'Subtotal', amount: '100' },
          { id: 'total', label: 'Total', amount: '112', final: true },
          { id: 'credit', label: 'Kredit Pelanggan terbentuk', amount: '12' },
        ]}
      />,
    );

    expect(isFinal('Total')).toBe(true);
    expect(isFinal('Subtotal')).toBe(false);
    expect(isFinal('Kredit Pelanggan terbentuk')).toBe(false);
  });
});
