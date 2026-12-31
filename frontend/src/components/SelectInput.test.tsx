import { render, screen } from '@testing-library/react';
import { createRef } from 'react';
import { describe, expect, it } from 'vitest';

import { messages } from '../lib/messages';
import { type SelectHandle, SelectInput } from './SelectInput';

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
    expect(screen.getByText('Semua')).toBeInTheDocument();
    expect(screen.queryByText(messages.unknownChoice)).not.toBeInTheDocument();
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

  it('tidak menampilkan id mentah untuk nilai yang pilihannya belum ada, lalu labelnya saat datang', () => {
    const id = '0190f1d2-0000-7000-8000-000000000001';
    const select = (choices: typeof options) => (
      <SelectInput aria-label="Status" value={id} placeholder="Semua" options={choices} />
    );
    const { container, rerender } = render(select([]));

    for (const choices of [[], options]) {
      rerender(select(choices));
      expect(screen.getByText(messages.unknownChoice)).toBeInTheDocument();
      expect(screen.getByTitle(messages.unknownChoice)).toBeInTheDocument();
      expect(screen.queryByText(id)).not.toBeInTheDocument();
      expect(screen.queryByTitle(id)).not.toBeInTheDocument();
      expect(combobox()).toHaveAccessibleDescription(messages.unknownChoice);
    }

    rerender(select([{ value: id, label: 'PT Sinar Jaya' }]));
    expect(screen.getByTitle('PT Sinar Jaya')).toBeInTheDocument();
    expect(container).not.toHaveTextContent(messages.unknownChoice);
    expect(combobox()).toHaveAccessibleDescription('PT Sinar Jaya');
  });

  it('menyebut nilai yang pilihannya masih dimuat sebagai sedang dimuat', () => {
    render(
      <SelectInput aria-label="Status" value="0190f1d2" loading placeholder="Semua" options={[]} />,
    );

    expect(screen.getByText(messages.loadingChoice)).toBeInTheDocument();
    expect(combobox()).toHaveAccessibleDescription(messages.loadingChoice);
    expect(screen.queryByText(messages.unknownChoice)).not.toBeInTheDocument();
  });

  // react-hook-form focuses through a timer, which may fire once the form is gone.
  it('tidak melempar bila pemanggil memfokuskannya sesudah dilepas', () => {
    const ref = createRef<SelectHandle>();
    const { unmount } = render(
      <SelectInput ref={ref} aria-label="Status" value={null} options={options} />,
    );
    const handle = ref.current;
    handle?.focus();
    expect(combobox()).toHaveFocus();
    handle?.blur();
    expect(combobox()).not.toHaveFocus();

    unmount();

    expect(() => handle?.focus()).not.toThrow();
    expect(() => handle?.blur()).not.toThrow();
  });
});
