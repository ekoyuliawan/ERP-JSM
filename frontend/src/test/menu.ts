import { screen, within } from '@testing-library/react';
import userEvent, { type UserEvent } from '@testing-library/user-event';
import { HttpResponse, http as anyRequest } from 'msw';

import { messages } from '../lib/messages';

/** The navigation landmark of the menu, once the shell has its User. */
export function findMainMenu() {
  return screen.findByRole('navigation', { name: messages.nav.menu });
}

/** Opens a module's panel from the menu and answers it. */
export async function openModule(user: UserEvent, module: string) {
  const menu = await findMainMenu();
  await user.click(within(menu).getByRole('button', { name: module }));
  return within(menu).getByRole('group', { name: module });
}

/** Follows the menu to one page. */
export async function visit(user: UserEvent, module: string, page: string) {
  const panel = await openModule(user, module);
  await user.click(within(panel).getByRole('link', { name: page }));
}

/** The menu's link to a page, or null when the menu does not offer it, opening its module first. */
export async function menuEntry(module: string, page: string) {
  const menu = await findMainMenu();
  const button = within(menu).queryByRole('button', { name: module });
  if (button === null) {
    return null;
  }
  if (button.getAttribute('aria-expanded') !== 'true') {
    await userEvent.setup().click(button);
  }
  return within(within(menu).getByRole('group', { name: module })).queryByRole('link', {
    name: page,
  });
}

/** For a test of the shell itself: what a page asks its server for is answered "not found". */
export const pagesWithoutData = anyRequest.get('*/api/v1/*', ({ request }) =>
  new URL(request.url).pathname === '/api/v1/me'
    ? undefined
    : HttpResponse.json(
        { type: 'about:blank', title: 'Not Found', status: 404, code: 'NOT_FOUND' },
        { status: 404 },
      ),
);
