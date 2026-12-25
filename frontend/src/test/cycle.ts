import { screen, waitFor, within } from '@testing-library/react';
import type { UserEvent } from '@testing-library/user-event';
import { expect } from 'vitest';

import { messages } from '../lib/messages';

/** Posts the Diajukan document on screen: Posting asks first, and only the confirmation sends it. */
export async function confirmPosting(user: UserEvent) {
  const text = messages.sourceDocument('');
  // A button that was busy before keeps AntD's "loading" icon label under jsdom.
  await user.click(
    await screen.findByRole('button', { name: (accessible) => accessible.endsWith(text.post) }),
  );
  await user.click(await screen.findByRole('button', { name: text.confirmPost }));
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
