import {
  Outlet,
  RouterProvider,
  createRootRoute,
  createRoute,
  createRouter,
} from '@tanstack/react-router';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent, { type UserEvent } from '@testing-library/user-event';
import { Button } from 'antd';
import { type ReactNode, useState } from 'react';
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

/** Opened by its button, with a locked Kode above the isian where `lockedFirst`. */
function Opener({ lockedFirst = false }: { lockedFirst?: boolean }) {
  const [opened, setOpened] = useState(false);
  const unsaved = useUnsavedChanges(false);
  return (
    <>
      <Button
        onClick={() => {
          setOpened(true);
        }}
      >
        Buka
      </Button>
      {opened && (
        <FormDialog
          title="Isian"
          unsaved={unsaved}
          onClose={() => {
            setOpened(false);
          }}
        >
          {(close) => (
            <>
              {lockedFirst && <input aria-label="Kode" disabled />}
              <input aria-label="Nama" />
              <input aria-label="Alamat" />
              <Button onClick={close}>Batal</Button>
            </>
          )}
        </FormDialog>
      )}
    </>
  );
}

function renderPage(page: () => ReactNode) {
  window.history.replaceState({}, '', '/');
  const rootRoute = createRootRoute({ component: Outlet });
  const router = createRouter({
    routeTree: rootRoute.addChildren([
      createRoute({ getParentRoute: () => rootRoute, path: '/', component: page }),
      createRoute({
        getParentRoute: () => rootRoute,
        path: '/lain',
        component: () => <p>halaman lain</p>,
      }),
    ]),
  });
  render(<RouterProvider router={router} />);
  return { user: userEvent.setup(), router };
}

async function open() {
  onClose.mockClear();
  const page = renderPage(Holder);
  await screen.findByRole('checkbox', { name: 'diubah' });
  return page;
}

const change = (user: UserEvent) => user.click(screen.getByRole('checkbox', { name: 'diubah' }));

const closings: { way: string; close: (user: UserEvent) => Promise<void> }[] = [
  { way: 'Batal', close: (user) => user.click(screen.getByRole('button', { name: 'Batal' })) },
  {
    way: 'tombol tutup',
    // The question before input is lost has a close button of its own, and stays in jsdom
    // after it is answered: the form's dialog opened first, so its button comes first.
    close: (user) => {
      const [button] = screen.getAllByRole('button', { name: 'Close' });
      if (button === undefined) {
        throw new Error('no close button');
      }
      return user.click(button);
    },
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
  it.each([
    { opened: 'biasa', lockedFirst: false },
    { opened: 'dengan isian pertama terkunci', lockedFirst: true },
  ])('dibuka $opened dengan fokus di isian aktif pertama', async ({ lockedFirst }) => {
    const { user } = renderPage(() => <Opener lockedFirst={lockedFirst} />);

    await user.click(await screen.findByRole('button', { name: 'Buka' }));

    await waitFor(() => {
      expect(screen.getByRole('textbox', { name: 'Nama' })).toHaveFocus();
    });
  });

  it('tidak berbuat apa-apa bila dilepas segera setelah dibuka', async () => {
    const { user } = renderPage(() => <Opener />);
    const opener = await screen.findByRole('button', { name: 'Buka' });
    await user.click(opener);

    // Without user-event, which waits a tick: the dialog leaves before its focus is due.
    fireEvent.click(screen.getByRole('button', { name: 'Batal' }));
    await new Promise((resolve) => setTimeout(resolve));

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(opener).toHaveFocus();
  });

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
