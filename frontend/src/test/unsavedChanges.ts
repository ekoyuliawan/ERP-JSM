import { screen, waitFor, within } from '@testing-library/react';
import type { UserEvent } from '@testing-library/user-event';
import { expect } from 'vitest';

import { messages } from '../lib/messages';

const text = messages.unsavedChanges;

// Found by its title, not its accessible name: under test AntD gives every generated id the same
// value, so the dialog's name is whatever element on the page took that id first. A closed dialog
// stays in the page with its leave animation, which jsdom never ends.
function shownQuestion(): HTMLElement | null {
  const dialog = screen.queryByText(text.title)?.closest<HTMLElement>('[role="dialog"]') ?? null;
  return dialog?.classList.contains('ant-zoom-leave') === true ? null : dialog;
}

/** The question about unsaved input, once it is asked. */
export async function unsavedQuestion(): Promise<HTMLElement> {
  return waitFor(() => {
    const dialog = shownQuestion();
    if (dialog === null) {
      throw new Error('the question about unsaved input is not asked');
    }
    return dialog;
  });
}

export function expectNoQuestion() {
  expect(shownQuestion()).toBeNull();
}

/** Answers the question asked. */
export async function answer(user: UserEvent, choice: 'stay' | 'discard') {
  await user.click(within(await unsavedQuestion()).getByRole('button', { name: text[choice] }));
}

/** Focuses and leaves every amount and quantity input, which formats what it holds anew. */
export async function visitAmounts(user: UserEvent) {
  const amounts = screen
    .getAllByRole('textbox')
    .filter((input) => input.getAttribute('inputmode') === 'decimal');
  expect(amounts).not.toHaveLength(0);
  for (const amount of amounts) {
    await user.click(amount);
    await user.tab();
  }
}

/** Whether closing the tab now would ask first. */
export function unloadPrevented(): boolean {
  const event = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
}
