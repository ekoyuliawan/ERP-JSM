import { screen, waitFor, within } from '@testing-library/react';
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

/**
 * The open question of `title`. By its words, not its accessible name: in tests AntD gives every
 * title one id, which a list of the page under it may already hold (test/setup.ts).
 */
export async function findQuestion(title: string): Promise<HTMLElement> {
  const words = await screen.findByText(title, { selector: '.ant-modal-title' });
  const question = words.closest<HTMLElement>('[role="dialog"]');
  if (question === null) {
    throw new Error(`"${title}" is not in a dialog`);
  }
  return question;
}

/** Buka versi terbaru on a conflict where typed input is on the line, and yes to its question. */
export async function takeLatest(user: UserEvent) {
  await user.click(screen.getByRole('button', { name: messages.openLatest }));
  const question = await findQuestion(messages.openLatestQuestion);
  await user.click(within(question).getByRole('button', { name: messages.openLatest }));
}
