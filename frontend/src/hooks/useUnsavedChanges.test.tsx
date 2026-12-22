import {
  Outlet,
  RouterProvider,
  createRootRoute,
  createRoute,
  createRouter,
} from '@tanstack/react-router';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { useUnsavedChanges } from './useUnsavedChanges';

const onClose = vi.fn();

/** A page holding input that a checkbox marks as changed, with something to close. */
function Holder() {
  const [changed, setChanged] = useState(false);
  const { asking, stay, discard, guard } = useUnsavedChanges(changed);
  return (
    <>
      <input
        type="checkbox"
        aria-label="diubah"
        checked={changed}
        onChange={(event) => {
          setChanged(event.target.checked);
        }}
      />
      <button
        type="button"
        onClick={() => {
          guard(onClose);
        }}
      >
        tutup
      </button>
      {asking && (
        <>
          <button type="button" onClick={stay}>
            lanjut
          </button>
          <button type="button" onClick={discard}>
            buang
          </button>
        </>
      )}
    </>
  );
}

async function openHolder() {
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
  await screen.findByRole('checkbox');
  const leave = () => {
    act(() => {
      router.history.push('/lain');
    });
  };
  return { user, leave };
}

/** Whether closing the tab now would ask first. */
function unloadPrevented() {
  const event = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
}

describe('useUnsavedChanges', () => {
  it('bertanya sebelum pindah halaman, dan lanjut mengisi membatalkan perpindahan', async () => {
    const { user, leave } = await openHolder();
    await user.click(screen.getByRole('checkbox'));

    leave();
    await user.click(await screen.findByRole('button', { name: 'lanjut' }));

    expect(screen.queryByRole('button', { name: 'lanjut' })).not.toBeInTheDocument();
    expect(screen.queryByText('halaman lain')).not.toBeInTheDocument();
    expect(window.location.pathname).toBe('/');
  });

  it('meneruskan perpindahan sesudah isian dibuang', async () => {
    const { user, leave } = await openHolder();
    await user.click(screen.getByRole('checkbox'));

    leave();
    await user.click(await screen.findByRole('button', { name: 'buang' }));

    expect(await screen.findByText('halaman lain')).toBeInTheDocument();
    expect(window.location.pathname).toBe('/lain');
  });

  it('tidak bertanya selama belum diubah', async () => {
    const { leave } = await openHolder();

    leave();

    expect(await screen.findByText('halaman lain')).toBeInTheDocument();
  });

  it('menahan penutupan yang dijaga sampai isian dibuang', async () => {
    const { user } = await openHolder();
    await user.click(screen.getByRole('checkbox'));

    await user.click(screen.getByRole('button', { name: 'tutup' }));
    await user.click(screen.getByRole('button', { name: 'lanjut' }));
    expect(onClose).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'tutup' }));
    await user.click(screen.getByRole('button', { name: 'buang' }));

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('button', { name: 'buang' })).not.toBeInTheDocument();
  });

  it('langsung menutup selama belum diubah', async () => {
    const { user } = await openHolder();

    await user.click(screen.getByRole('button', { name: 'tutup' }));

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('button', { name: 'buang' })).not.toBeInTheDocument();
  });

  it('meminta peramban bertanya saat tab ditutup hanya saat sudah diubah', async () => {
    const { user } = await openHolder();
    expect(unloadPrevented()).toBe(false);

    await user.click(screen.getByRole('checkbox'));
    await waitFor(() => {
      expect(unloadPrevented()).toBe(true);
    });
    await user.click(screen.getByRole('checkbox'));

    await waitFor(() => {
      expect(unloadPrevented()).toBe(false);
    });
  });
});
