import { screen } from '@testing-library/react';
import type { UserEvent } from '@testing-library/user-event';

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
