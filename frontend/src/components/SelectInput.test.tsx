import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { SelectInput } from './SelectInput';

const options = [
  { value: 'DRAFT', label: 'Draf' },
  { value: 'SUBMITTED', label: 'Diajukan' },
];

const combobox = () => screen.getByRole('combobox', { name: 'Status' });

const status = (value: string | null) => (
  <SelectInput aria-label="Status" value={value} placeholder="Semua" options={options} />
);

describe('SelectInput', () => {
  it('menyebut nilai terpilih sebagai keterangan isiannya, juga sesudah diganti', () => {
    const { rerender } = render(status('DRAFT'));
    expect(combobox()).toHaveAccessibleDescription('Draf');

    rerender(status('SUBMITTED'));
    expect(combobox()).toHaveAccessibleDescription('Diajukan');
  });

  it('menyebut teks pengganti selagi kosong', () => {
    render(status(null));

    expect(combobox()).toHaveAccessibleDescription('Semua');
  });

  // "Akun" in the empty "Akun baris 1" would be heard as an Akun already chosen.
  it('tidak menyebut teks pengganti yang hanya mengulang nama isiannya', () => {
    render(
      <SelectInput aria-label="Akun baris 1" value={null} placeholder="Akun" options={options} />,
    );

    expect(screen.getByRole('combobox')).not.toHaveAccessibleDescription();
  });

  it('menyebut nilainya lebih dulu, lalu pesan salah milik pemanggil', () => {
    render(
      <>
        <SelectInput
          aria-label="Status"
          value="DRAFT"
          options={options}
          aria-invalid
          aria-describedby="status-help"
        />
        <span id="status-help">Pilih status lain.</span>
      </>,
    );

    expect(combobox()).toHaveAccessibleDescription('Draf Pilih status lain.');
    expect(combobox()).toHaveAttribute('aria-invalid', 'true');
  });

  it('tidak menyebut apa pun untuk nilai yang pilihannya belum ada', () => {
    render(status('0190f1d2-0000-7000-8000-000000000001'));

    expect(combobox()).not.toHaveAccessibleDescription();
  });
});
