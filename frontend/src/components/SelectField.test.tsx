import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useForm } from 'react-hook-form';
import { describe, expect, it } from 'vitest';

import { deferred } from '../test/deferred';
import { retryButton } from '../test/retryButton';
import { SelectField, type SelectOption } from './SelectField';

const held: SelectOption = { value: 'b', label: 'Net 30' };
const failedMessage = 'Pilihan Termin gagal dimuat.';

function Harness({ load, message }: { load: () => Promise<SelectOption[]>; message?: string }) {
  const { control } = useForm({ defaultValues: { term_id: held.value } });
  const query = useQuery({ queryKey: ['options'], queryFn: load, retry: false });
  return (
    <SelectField
      control={control}
      idPrefix="harness"
      name="term_id"
      label="Termin"
      options={query.data ?? [held]}
      source={{ query, ...(message === undefined ? {} : { failedMessage: message }) }}
    />
  );
}

function renderField(load: () => Promise<SelectOption[]>, message?: string) {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Harness load={load} {...(message === undefined ? {} : { message })} />
    </QueryClientProvider>,
  );
  return userEvent.setup();
}

const field = () => screen.getByRole('combobox', { name: 'Termin' });
const expectBusy = (busy: boolean) => {
  expect(field()).toHaveAttribute('aria-busy', String(busy));
};

describe('SelectField', () => {
  it('terpasang dengan nilai yang dipegang dan sibuk selama pilihannya dimuat', async () => {
    const answer = deferred();
    renderField(async () => {
      await answer.promise;
      return [held];
    });

    expect(field()).toBeInTheDocument();
    expect(screen.getByTitle(held.label)).toBeInTheDocument();
    expectBusy(true);

    answer.resolve();

    await waitFor(() => {
      expectBusy(false);
    });
  });

  it('menulis pesan gagal dengan Coba lagi di bawah isian yang tetap terpasang, lalu memfokuskan isiannya sesudah berhasil', async () => {
    const answer = deferred();
    let calls = 0;
    const user = renderField(async () => {
      calls += 1;
      if (calls === 1) {
        throw new Error('gagal');
      }
      await answer.promise;
      return [held];
    }, failedMessage);

    expect(await screen.findByText(failedMessage)).toBeInTheDocument();
    expect(field()).toBeInTheDocument();
    expect(screen.getByTitle(held.label)).toBeInTheDocument();

    await user.click(retryButton());

    // TanStack Query drops the error while it loads again; the button stays, busy.
    expect(screen.getByText(failedMessage)).toBeInTheDocument();
    expect(retryButton()).toHaveFocus();

    answer.resolve();

    await waitFor(() => {
      expect(screen.queryByText(failedMessage)).not.toBeInTheDocument();
    });
    expect(field()).toHaveFocus();
  });

  it('tidak menulis pesan gagal bila isian lain dari query yang sama yang menulisnya', async () => {
    renderField(() => Promise.reject(new Error('gagal')));

    await waitFor(() => {
      expectBusy(false);
    });
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});
