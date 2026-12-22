import { QueryClientProvider, type UseQueryResult } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import { HttpResponse, http } from 'msw';
import type { PropsWithChildren } from 'react';
import { describe, expect, it } from 'vitest';

import { createAppQueryClient } from '../lib/queryClient';
import { sinar } from '../test/fixtures';
import { server } from '../test/server';
import { useInvoiceLines } from '../hooks/useCreditNotes';
import { useOpenInvoices } from '../hooks/useCustomerPayments';

/**
 * What the buttons that fill a document's lines (LoadLines) read from their queries: no data is
 * not zero rows, so a button that waits for data never replaces lines for lack of an answer.
 */
describe.each([
  {
    hook: 'useInvoiceLines',
    path: '/api/v1/credit-notes/invoice-lines',
    useAsked: (): UseQueryResult<unknown[]> => useInvoiceLines('faktur'),
    useUnasked: [(): UseQueryResult<unknown[]> => useInvoiceLines('')],
  },
  {
    hook: 'useOpenInvoices',
    path: '/api/v1/customer-payments/open-invoices',
    useAsked: (): UseQueryResult<unknown[]> => useOpenInvoices(sinar.id, '2026-12-10'),
    useUnasked: [
      (): UseQueryResult<unknown[]> => useOpenInvoices('', '2026-12-10'),
      (): UseQueryResult<unknown[]> => useOpenInvoices(sinar.id, ''),
    ],
  },
])('$hook', ({ path, useAsked, useUnasked }) => {
  /** Answers `rows`, or 500 while `failing`; `asked` counts the requests. */
  function serve({ failing = false, rows = [{}] }: { failing?: boolean; rows?: object[] } = {}) {
    const answer = { failing, asked: 0 };
    server.use(
      http.get(`${window.location.origin}${path}`, () => {
        answer.asked += 1;
        return answer.failing
          ? new HttpResponse(null, { status: 500 })
          : HttpResponse.json({ items: rows });
      }),
    );
    return answer;
  }

  function render(useQueried: () => UseQueryResult<unknown[]>) {
    // The app's own retry stays on, so it is the query that must not ask again.
    const client = createAppQueryClient({ onUnauthenticated: () => undefined });
    function Provider({ children }: PropsWithChildren) {
      return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
    }
    return renderHook(useQueried, { wrapper: Provider }).result;
  }

  it('tidak meminta apa pun, dan tidak punya data, sebelum pilihannya lengkap', () => {
    const answer = serve();
    for (const useQueried of useUnasked) {
      const result = render(useQueried);

      expect(result.current.fetchStatus).toBe('idle');
      expect(result.current.data).toBeUndefined();
    }
    expect(answer.asked).toBe(0);
  });

  it('tidak punya data, bukan daftar kosong, bila gagal dimuat, dan tidak mencoba lagi sendiri', async () => {
    const answer = serve({ failing: true });
    const result = render(useAsked);

    await waitFor(() => {
      expect(result.current.isError).toBe(true);
    });
    expect(result.current.data).toBeUndefined();
    expect(answer.asked).toBe(1);
  });

  it('punya daftar kosong bila server menjawab nol baris', async () => {
    serve({ rows: [] });
    const result = render(useAsked);

    await waitFor(() => {
      expect(result.current.data).toEqual([]);
    });
  });

  it('mempertahankan data sebelumnya bila memuat ulangnya gagal', async () => {
    const answer = serve();
    const result = render(useAsked);
    await waitFor(() => {
      expect(result.current.data).toEqual([{}]);
    });

    answer.failing = true;
    const reloaded = await result.current.refetch();

    expect(reloaded.isError).toBe(true);
    expect(reloaded.data).toEqual([{}]);
  });
});
