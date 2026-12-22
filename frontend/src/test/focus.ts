import { screen, waitFor } from '@testing-library/react';
import { expect } from 'vitest';

/**
 * Waits until the focus is on the failure message saying `message`. The message is looked up
 * again on every try, as a save that fails again draws it anew.
 */
export async function expectFocusedMessage(message: string) {
  await waitFor(() => {
    expect(screen.getByText(message).closest('[tabindex="-1"]')).toHaveFocus();
  });
}
