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
const onSaved = vi.fn<(leavingOrGone: boolean) => void>();
// A save asked for while the input was on the screen, answered whenever a test says.
let finishSave: () => void = () => undefined;

/** A page holding input that a checkbox marks as changed, with something to close. */
function Holder({ onRemove }: { onRemove: () => void }) {
  const [changed, setChanged] = useState(false);
  const [savedInPlace, setSavedInPlace] = useState(false);
  const { asking, stay, discard, guard, saved } = useUnsavedChanges(changed, { savedInPlace });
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
      <button type="button" onClick={onRemove}>
        hilang
      </button>
      <button
        type="button"
        onClick={() => {
          onSaved(saved());
        }}
      >
        tersimpan
      </button>
      <button
        type="button"
        onClick={() => {
          finishSave = () => {
            onSaved(saved(onClose));
          };
        }}
      >
        mulai simpan
      </button>
      <button
        type="button"
        onClick={() => {
          setSavedInPlace(true);
          setChanged(false);
        }}
      >
        tersimpan di tempat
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

/** The Holder until it removes itself, as a dialog does once it is saved. */
function Page() {
  const [shown, setShown] = useState(true);
  return shown ? (
    <Holder
      onRemove={() => {
        setShown(false);
      }}
    />
  ) : (
    <p>tanpa isian</p>
  );
}

async function openHolder() {
  onClose.mockClear();
  onSaved.mockClear();
  window.history.replaceState({}, '', '/');
  const rootRoute = createRootRoute({ component: Outlet });
  const router = createRouter({
    routeTree: rootRoute.addChildren([
      createRoute({ getParentRoute: () => rootRoute, path: '/', component: Page }),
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

/**
 * Whether closing the tab now would ask first. Its own, as src/test/unsavedChanges has one: the
 * lint rules of src/hooks bar every file there, tests included, from importing src/test.
 */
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

  it('meneruskan perpindahan yang ditahan bila pemegang isiannya hilang', async () => {
    const { user, leave } = await openHolder();
    await user.click(screen.getByRole('checkbox'));
    leave();
    await screen.findByRole('button', { name: 'buang' });

    await user.click(screen.getByRole('button', { name: 'hilang' }));

    expect(await screen.findByText('halaman lain')).toBeInTheDocument();
  });

  it('meneruskan perpindahan yang ditahan bila isiannya tersimpan, dan memberi tahu pemanggil', async () => {
    const { user, leave } = await openHolder();
    await user.click(screen.getByRole('checkbox'));
    leave();
    await screen.findByRole('button', { name: 'buang' });

    await user.click(screen.getByRole('button', { name: 'tersimpan' }));

    expect(await screen.findByText('halaman lain')).toBeInTheDocument();
    expect(onSaved).toHaveBeenCalledWith(true);
  });

  it('memberi tahu pemanggil bahwa Pengguna tetap di tempat bila tidak ada yang ditahan', async () => {
    const { user } = await openHolder();

    await user.click(screen.getByRole('button', { name: 'tersimpan' }));

    expect(onSaved).toHaveBeenCalledWith(false);
  });

  it('menutup yang diminta bila isiannya tersimpan selagi masih di layar', async () => {
    const { user } = await openHolder();
    await user.click(screen.getByRole('button', { name: 'mulai simpan' }));

    act(() => {
      finishSave();
    });

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onSaved).toHaveBeenCalledWith(false);
  });

  it('tidak menutup apa pun bila pemegang isiannya sudah hilang saat tersimpan', async () => {
    const { user } = await openHolder();
    await user.click(screen.getByRole('button', { name: 'mulai simpan' }));
    await user.click(screen.getByRole('button', { name: 'hilang' }));

    act(() => {
      finishSave();
    });

    expect(onClose).not.toHaveBeenCalled();
    expect(onSaved).toHaveBeenCalledWith(true);
  });

  it('meneruskan perpindahan yang ditahan begitu isiannya tersimpan di tempat', async () => {
    const { user, leave } = await openHolder();
    await user.click(screen.getByRole('checkbox'));
    leave();
    await screen.findByRole('button', { name: 'buang' });

    await user.click(screen.getByRole('button', { name: 'tersimpan di tempat' }));

    expect(await screen.findByText('halaman lain')).toBeInTheDocument();
  });
});
