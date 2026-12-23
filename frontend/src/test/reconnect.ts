import { onlineManager, type QueryClient } from '@tanstack/react-query';
import { act, waitFor } from '@testing-library/react';
import { expect } from 'vitest';

/** What reloads everything on screen without the User doing anything. */
export function reconnect() {
  act(() => {
    onlineManager.setOnline(false);
    onlineManager.setOnline(true);
  });
}

/** Reconnects, and returns once what was reloaded is on screen. */
export async function reconnectAndSettle(queryClient: QueryClient) {
  reconnect();
  await waitFor(() => {
    expect(queryClient.isFetching()).toBe(0);
  });
  // The cache is ahead of the screen by a tick.
  await act(() => new Promise((done) => setTimeout(done, 50)));
}
