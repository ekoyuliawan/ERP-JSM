import { act, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { useStickyOffset } from '../hooks/useStickyHead';
import { contentId } from '../lib/pageScroller';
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

/** In the box the page scrolls in (AppShell). */
function sheet() {
  return (
    <main id={contentId}>
      <DocumentSheet
        title="Faktur Penjualan INV/1"
        standing={<span>Diposting</span>}
        party={{ label: 'Pelanggan', name: 'PT Sinar Jaya' }}
        facts={[
          { label: 'Sisa faktur', value: '1.000', money: true },
          undefined,
          { label: 'Jatuh tempo', value: '10 Apr 2026', note: '21 hari lagi' },
        ]}
        actions={<button type="button">Cetak</button>}
        aside={<p>jejak</p>}
      >
        <Offset />
      </DocumentSheet>
    </main>
  );
}

const unobserved = window.ResizeObserver;

afterEach(() => {
  window.ResizeObserver = unobserved;
  vi.restoreAllMocks();
});

describe('DocumentSheet', () => {
  it('menaruh judul, status, pihak, fakta, dan aksi di kepala, angka paling akhir, isi di lembar, dan sisanya di samping', () => {
    render(sheet());

    const head = within(screen.getByRole('banner'));
    expect(
      head.getByRole('heading', { level: 1, name: 'Faktur Penjualan INV/1' }),
    ).toBeInTheDocument();
    expect(head.getByText('Diposting')).toBeInTheDocument();
    expect(head.getByRole('button', { name: 'Cetak' })).toBeInTheDocument();
    expect(head.getByRole('group', { name: 'Pelanggan' })).toHaveTextContent('PT Sinar Jaya');
    expect(head.getByRole('group', { name: 'Sisa faktur' })).toHaveTextContent('1.000');
    expect(head.getByRole('group', { name: 'Jatuh tempo' })).toHaveTextContent(
      '10 Apr 2026 (21 hari lagi)',
    );
    // Money closes the strip, though the page listed it first.
    expect(head.getAllByRole('group').map((group) => group.textContent)).toEqual([
      'PelangganPT Sinar Jaya',
      'Jatuh tempo10 Apr 2026 (21 hari lagi)',
      'Sisa faktur1.000',
    ]);
    expect(within(screen.getByRole('complementary')).getByText('jejak')).toBeInTheDocument();
    expect(head.queryByText('jejak')).not.toBeInTheDocument();
  });

  it('memberi tahu isi setinggi apa kepala yang menempel, dan menggeser fokus ke bawahnya', () => {
    const resize = resizing(200);
    const { rerender } = render(sheet());
    resize();
    const page = screen.getByRole('main');

    expect(screen.getByText('offset 200')).toBeInTheDocument();
    expect(page.style.scrollPaddingTop).toBe('200px');

    rerender(<main id={contentId} />);
    expect(page.style.scrollPaddingTop).toBe('');
  });

  it('tidak menempel di layar sempit, jadi tidak ada yang digeser', () => {
    const media = window.matchMedia.bind(window);
    vi.spyOn(window, 'matchMedia').mockImplementation((query) =>
      Object.defineProperty(media(query), 'matches', { value: true }),
    );
    const resize = resizing(200);
    render(sheet());
    resize();

    expect(screen.getByText('offset 0')).toBeInTheDocument();
    expect(screen.getByRole('main').style.scrollPaddingTop).toBe('');
  });
});
