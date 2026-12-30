import type { RouterHistory } from '@tanstack/react-router';
import { act, screen, waitFor, within } from '@testing-library/react';
import type { UserEvent } from '@testing-library/user-event';
import { expect } from 'vitest';

import { messages } from '../lib/messages';

const text = messages.unsavedChanges;

// Found by what it says, not its accessible name: under test AntD gives every generated id the same
// value, so the dialog's name is whatever element on the page took that id first. A closed dialog
// stays in the page with its leave animation, which jsdom never ends.
function shownQuestion(): HTMLElement | null {
  const dialog = screen.queryByText(text.body)?.closest<HTMLElement>('[role="dialog"]') ?? null;
  return dialog?.classList.contains('ant-zoom-leave') === true ? null : dialog;
}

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

export async function answer(user: UserEvent, choice: 'stay' | 'discard' | 'save') {
  const name = choice === 'save' ? messages.documentForm.save : text[choice];
  await user.click(within(await unsavedQuestion()).getByRole('button', { name }));
}

/** Asks for another page, as a link, Ctrl K, or the browser's back button does. */
export function leave({ history }: { history: RouterHistory }, path: string) {
  act(() => {
    history.push(path);
  });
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
