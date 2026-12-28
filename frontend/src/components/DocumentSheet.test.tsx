import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router';
import { act, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { useStickyOffset } from '../hooks/useStickyHead';
import { DocumentSheet } from './DocumentSheet';

/** A ResizeObserver a test fires, for a head whose height jsdom cannot lay out. */
function resizing(height: number) {
  const fired: (() => void)[] = [];
  // Set up once by test/setup.ts as writable, so it is assigned rather than redefined.
  window.ResizeObserver = class {
    constructor(callback: ResizeObserverCallback) {
      fired.push(() => {
        callback([], this);
      });
    }
    observe() {
      return undefined;
    }
    unobserve() {
      return undefined;
    }
    disconnect() {
      return undefined;
    }
  };
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(height);
  return () => {
    act(() => {
      for (const callback of fired) {
        callback();
      }
    });
  };
}

function Offset() {
  return <p>{`offset ${String(useStickyOffset())}`}</p>;
}

function sheet() {
  return (
    <DocumentSheet
      title="Faktur Penjualan INV/1"
      standing={<span>Diposting</span>}
      party="PT Sinar Jaya"
      figures={[
        { label: 'Sisa faktur', value: '1.000', note: '45% dilunasi', lead: true },
        undefined,
        { label: 'Jatuh tempo', value: '10 Apr 2026' },
      ]}
      actions={<button type="button">Cetak</button>}
      aside={<p>jejak</p>}
    >
      <Offset />
    </DocumentSheet>
  );
}

/** Opened at a page, whose icon stands beside the title. */
async function renderSheet() {
  const router = createRouter({
    routeTree: createRootRoute({ component: sheet }),
    history: createMemoryHistory({ initialEntries: ['/sales/invoices/1'] }),
  });
  const view = render(<RouterProvider router={router} />);
  await screen.findByRole('banner');
  return view;
}

const unobserved = window.ResizeObserver;

afterEach(() => {
  window.ResizeObserver = unobserved;
  vi.restoreAllMocks();
});

describe('DocumentSheet', () => {
  it('menaruh judul, status, pihak, angka kunci, dan aksi di kepala, isi di lembar, dan sisanya di samping', async () => {
    await renderSheet();

    const head = within(screen.getByRole('banner'));
    expect(
      head.getByRole('heading', { level: 1, name: 'Faktur Penjualan INV/1' }),
    ).toBeInTheDocument();
    expect(head.getByText('Diposting')).toBeInTheDocument();
    expect(head.getByText('PT Sinar Jaya')).toBeInTheDocument();
    expect(head.getByRole('button', { name: 'Cetak' })).toBeInTheDocument();
    expect(head.getByRole('group', { name: 'Sisa faktur' })).toHaveTextContent('1.000');
    expect(head.getByRole('group', { name: 'Sisa faktur' })).toHaveTextContent('45% dilunasi');
    expect(head.getByRole('group', { name: 'Jatuh tempo' })).toHaveTextContent('10 Apr 2026');
    expect(head.getAllByRole('group')).toHaveLength(2);
    expect(within(screen.getByRole('complementary')).getByText('jejak')).toBeInTheDocument();
    expect(head.queryByText('jejak')).not.toBeInTheDocument();
  });

  it('memberi tahu isi setinggi apa kepala yang menempel, dan menggeser fokus ke bawahnya', async () => {
    const resize = resizing(200);
    const { unmount } = await renderSheet();
    resize();

    expect(screen.getByText('offset 200')).toBeInTheDocument();
    expect(document.documentElement.style.scrollPaddingTop).toBe('200px');

    unmount();
    expect(document.documentElement.style.scrollPaddingTop).toBe('');
  });

  it('tidak menempel di layar sempit, jadi tidak ada yang digeser', async () => {
    const media = window.matchMedia.bind(window);
    vi.spyOn(window, 'matchMedia').mockImplementation((query) =>
      Object.defineProperty(media(query), 'matches', { value: true }),
    );
    const resize = resizing(200);
    await renderSheet();
    resize();

    expect(screen.getByText('offset 0')).toBeInTheDocument();
    expect(document.documentElement.style.scrollPaddingTop).toBe('');
  });
});
