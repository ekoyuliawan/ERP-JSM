import { focusManager, QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useForm } from 'react-hook-form';
import { describe, expect, it } from 'vitest';

import { PermissionDeniedError } from '../lib/api/errors';
import { messages } from '../lib/messages';
import { deferred } from '../test/deferred';
import { retryButton } from '../test/retryButton';
import { SelectField, type SelectOption } from './SelectField';

const held: SelectOption = { value: 'b', label: 'Net 30' };
const failedMessage = 'Pilihan Termin gagal dimuat.';

interface HarnessProps {
  load: () => Promise<SelectOption[]>;
  message?: string | undefined;
  /** None on a form that adds a record. */
  holds: SelectOption | undefined;
}

function Harness({ load, message, holds }: HarnessProps) {
  const { control } = useForm({ defaultValues: { term_id: holds?.value ?? '' } });
  const query = useQuery({ queryKey: ['options'], queryFn: load, retry: false });
  return (
    <SelectField
      control={control}
      idPrefix="harness"
      name="term_id"
      label="Termin"
      options={query.data ?? (holds === undefined ? [] : [holds])}
      source={{ query, ...(message === undefined ? {} : { failedMessage: message }) }}
    />
  );
}

function renderField(props: Omit<HarnessProps, 'holds'>, holds: SelectOption | null = held) {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Harness {...props} holds={holds ?? undefined} />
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
    renderField({
      load: async () => {
        await answer.promise;
        return [held];
      },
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
    const user = renderField({
      load: async () => {
        calls += 1;
        if (calls === 1) {
          throw new Error('gagal');
        }
        await answer.promise;
        return [held];
      },
      message: failedMessage,
    });

    expect(await screen.findByText(failedMessage)).toBeInTheDocument();
    expect(field()).toBeInTheDocument();
    expect(screen.getByTitle(held.label)).toBeInTheDocument();

    await user.click(retryButton());

    // TanStack Query drops the error while it loads again; the button stays, busy.
    expect(screen.getByText(failedMessage)).toBeInTheDocument();
    expect(retryButton()).toHaveFocus();
    expect(retryButton()).toHaveAccessibleName(/^loading/);

    answer.resolve();

    await waitFor(() => {
      expect(screen.queryByText(failedMessage)).not.toBeInTheDocument();
    });
    expect(field()).toHaveFocus();
  });

  it('menyebut izin yang kurang tanpa Coba lagi bila ditolak, juga selagi dimuat ulang', async () => {
    const answer = deferred();
    let calls = 0;
    renderField({
      load: async () => {
        calls += 1;
        if (calls > 1) {
          await answer.promise;
        }
        throw new PermissionDeniedError();
      },
      message: failedMessage,
    });

    expect(await screen.findByText(messages.noPermission)).toBeInTheDocument();
    expect(screen.queryByText(failedMessage)).not.toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    expect(screen.getByTitle(held.label)).toBeInTheDocument();

    // A load this component did not ask for; this test's client runs one when the window is focused.
    focusManager.setFocused(false);
    focusManager.setFocused(true);
    await waitFor(() => {
      expectBusy(true);
    });

    expect(screen.getByText(messages.noPermission)).toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    answer.resolve();
    focusManager.setFocused(undefined);
  });

  it('memindahkan fokus ke pesannya bila Coba lagi yang ditekan ternyata ditolak', async () => {
    let calls = 0;
    const user = renderField({
      load: () => {
        calls += 1;
        return Promise.reject(calls === 1 ? new Error('gagal') : new PermissionDeniedError());
      },
      message: failedMessage,
    });
    await screen.findByText(failedMessage);

    await user.click(retryButton());

    expect(await screen.findByText(messages.noPermission)).toBeInTheDocument();
    // The button left with the focus on it; the message that replaced it takes the focus.
    expect(screen.getByRole('alert').closest('[data-load-failed]')).toHaveFocus();
  });

  // Choices that have not arrived are not an empty list.
  it.each([
    { state: 'dimuat', load: () => new Promise<SelectOption[]>(() => undefined), busy: true },
    { state: 'gagal', load: () => Promise.reject(new Error('gagal')), busy: false },
  ])('tidak menyebut pilihannya kosong selama $state', async ({ load, busy }) => {
    const user = renderField({ load }, null);
    await waitFor(() => {
      expectBusy(busy);
    });

    await user.click(field());

    expect(screen.queryByText('No data')).not.toBeInTheDocument();
  });

  it('tidak menulis pesan gagal bila isian lain dari query yang sama yang menulisnya', async () => {
    renderField({ load: () => Promise.reject(new Error('gagal')) });

    await waitFor(() => {
      expectBusy(false);
    });
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});
