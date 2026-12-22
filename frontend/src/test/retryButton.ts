import { screen } from '@testing-library/react';

import { messages } from '../lib/messages';

/** The one Coba lagi on screen; a busy button's name starts with the label of AntD's spinner. */
export function retryButton(): HTMLElement {
  return screen.getByRole('button', { name: (name) => name.endsWith(messages.retry) });
}
