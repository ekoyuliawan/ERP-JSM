import { screen, waitFor } from '@testing-library/react';
import type { UserEvent } from '@testing-library/user-event';
import { expect } from 'vitest';

import { messages } from '../lib/messages';

/** Opens the confirmation of a button from the keyboard, which puts the focus on Batal. */
export async function askByKeyboard(user: UserEvent, trigger: HTMLElement) {
  trigger.focus();
  await user.keyboard('{Enter}');
  await waitFor(() => {
    expect(screen.getByRole('button', { name: messages.sourceDocument('').cancel })).toHaveFocus();
  });
}

/** Approves the open confirmation from the keyboard: Tab from Batal, then Enter. */
export async function approveByKeyboard(user: UserEvent) {
  await user.tab();
  await user.keyboard('{Enter}');
}
