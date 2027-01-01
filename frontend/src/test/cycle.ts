import { screen, waitFor, within } from '@testing-library/react';
import type { UserEvent } from '@testing-library/user-event';
import { expect } from 'vitest';

import { messages } from '../lib/messages';

/** Posts the Diajukan document on screen: Posting asks first, and only the confirmation sends it. */
export async function confirmPosting(user: UserEvent) {
  const text = messages.sourceDocument('');
  await user.click(await screen.findByRole('button', { name: text.post }));
  const question = within(
    await screen.findByRole('dialog', { name: new RegExp(`^${text.post} \\S`) }),
  );
  // Named by the document, whose label this helper need not know.
  await user.click(question.getByRole('button', { name: new RegExp(`^${text.post} \\S`) }));
}

/** Returns the Diajukan document on screen: its button opens the dialog, and the dialog sends. */
export async function confirmReturn(user: UserEvent) {
  const text = messages.sourceDocument('');
  await user.click(await screen.findByRole('button', { name: text.returnToDraft }));
  const dialog = within(await screen.findByRole('dialog'));
  await user.click(dialog.getByRole('button', { name: text.returnToDraft }));
}

/**
 * Opens a menu and waits until it has the focus. AntD moves it there some frames after opening, so
 * on a slow machine a dialog opened from the menu earlier loses the focus back to it mid-typing.
 */
async function openMenu(user: UserEvent, trigger: HTMLElement) {
  await user.click(trigger);
  const menu = await screen.findByRole('menu');
  await waitFor(() => {
    expect(menu.contains(document.activeElement)).toBe(true);
  });
}

/** Chooses an action of the document on screen, from its own button or from Aksi lain. */
export async function chooseAction(user: UserEvent, name: string) {
  const button = screen.queryByRole('button', { name });
  if (button !== null) {
    await user.click(button);
    return;
  }
  await openMenu(
    user,
    screen.getByRole('button', { name: messages.sourceDocument('').moreActions }),
  );
  // An action that goes to a page is its link, which in a browser covers the whole item.
  const item = screen.getByRole('menuitem', { name });
  await user.click(within(item).queryByRole('link') ?? item);
}

/** What Aksi lain of the document on screen offers: nothing when it has no such menu. */
export async function moreActions(user: UserEvent): Promise<string[]> {
  const trigger = screen.queryByRole('button', { name: messages.sourceDocument('').moreActions });
  if (trigger === null) {
    return [];
  }
  await openMenu(user, trigger);
  return screen.getAllByRole('menuitem').map((item) => item.textContent);
}
