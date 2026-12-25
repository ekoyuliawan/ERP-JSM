import {
  Outlet,
  RouterProvider,
  createRootRoute,
  createRoute,
  createRouter,
} from '@tanstack/react-router';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent, { type UserEvent } from '@testing-library/user-event';
import { Button } from 'antd';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { useUnsavedChanges } from '../hooks/useUnsavedChanges';
import { answer, expectNoQuestion, unsavedQuestion } from '../test/unsavedChanges';
import { FormDialog } from './FormDialog';

const onClose = vi.fn();

function Holder() {
  const [changed, setChanged] = useState(false);
  const unsaved = useUnsavedChanges(changed);
  return (
    <FormDialog title="Isian" unsaved={unsaved} onClose={onClose}>
      {(close) => (
        <>
          <input
            type="checkbox"
            aria-label="diubah"
            checked={changed}
            onChange={(event) => {
              setChanged(event.target.checked);
            }}
          />
          <Button onClick={close}>Batal</Button>
        </>
      )}
    </FormDialog>
  );
}

async function open() {
  onClose.mockClear();
  window.history.replaceState({}, '', '/');
  const rootRoute = createRootRoute({ component: Outlet });
  const router = createRouter({
    routeTree: rootRoute.addChildren([
      createRoute({ getParentRoute: () => rootRoute, path: '/', component: Holder }),
      createRoute({
        getParentRoute: () => rootRoute,
        path: '/lain',
        component: () => <p>halaman lain</p>,
      }),
    ]),
  });
  render(<RouterProvider router={router} />);
  const user = userEvent.setup();
  await screen.findByRole('checkbox', { name: 'diubah' });
  return { user, router };
}

const change = (user: UserEvent) => user.click(screen.getByRole('checkbox', { name: 'diubah' }));

const closings: { way: string; close: (user: UserEvent) => Promise<void> }[] = [
  { way: 'Batal', close: (user) => user.click(screen.getByRole('button', { name: 'Batal' })) },
  {
    way: 'tombol tutup',
    close: (user) => user.click(screen.getByRole('button', { name: 'Close' })),
  },
  {
    way: 'Escape',
    close: async (user) => {
      await user.click(screen.getByRole('checkbox', { name: 'diubah' }));
      await user.click(screen.getByRole('checkbox', { name: 'diubah' }));
      await user.keyboard('{Escape}');
    },
  },
];

describe('FormDialog', () => {
  it.each(closings)('bertanya pada $way sebelum isiannya hilang', async ({ close }) => {
    const { user } = await open();
    await change(user);

    await close(user);
    await answer(user, 'stay');

    await waitFor(expectNoQuestion);
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByRole('checkbox', { name: 'diubah' })).toBeChecked();

    await close(user);
    await answer(user, 'discard');

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it.each(closings)('langsung menutup pada $way bila belum diubah', async ({ close }) => {
    const { user } = await open();

    await close(user);

    expect(onClose).toHaveBeenCalledTimes(1);
    expectNoQuestion();
  });

  it('bertanya sebelum pindah halaman selama terbuka dengan isian yang diubah', async () => {
    const { user, router } = await open();
    await change(user);

    act(() => {
      router.history.push('/lain');
    });
    expect(await unsavedQuestion()).toBeInTheDocument();
    await answer(user, 'discard');

    expect(await screen.findByText('halaman lain')).toBeInTheDocument();
  });
});
