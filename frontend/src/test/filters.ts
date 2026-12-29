import { screen, within } from '@testing-library/react';
import type userEvent from '@testing-library/user-event';

import { messages } from '../lib/messages';

const text = messages.documentList;

async function openPanel(
  user: ReturnType<typeof userEvent.setup>,
  button: string | RegExp,
  panel: string,
): Promise<HTMLElement> {
  if (screen.queryByRole('dialog', { name: panel }) === null) {
    await user.click(await screen.findByRole('button', { name: button }));
  }
  return screen.findByRole('dialog', { name: panel });
}

/** Opens Saring of a list, unless it is open, and returns its panel. */
export const openFilters = (user: ReturnType<typeof userEvent.setup>) =>
  openPanel(user, text.filter, text.filterTitle);

/** Opens the button of the list's date range named `label`, and returns its panel. */
export const openDates = (user: ReturnType<typeof userEvent.setup>, label: string) =>
  openPanel(user, new RegExp(`^${label}: `), label);

/** Opens Kolom dan jarak baris of a list, and returns its panel. */
export const openView = (user: ReturnType<typeof userEvent.setup>) =>
  openPanel(user, text.view, text.view);

/** Chooses the queue named `name` as a pointer does, by its words. */
export async function chooseQueue(user: ReturnType<typeof userEvent.setup>, name: string) {
  await user.click(
    within(screen.getByRole('radiogroup', { name: text.queues })).getByText(name, { exact: true }),
  );
}
