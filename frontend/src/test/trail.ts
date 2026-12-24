import { screen, within } from '@testing-library/react';

import { messages } from '../lib/messages';

/**
 * One step of the Jejak Dokumen beside a document's sheet, such as "Diposting". Pages show
 * "Terakhir diubah" with the same moment and User as the latest step, so a test names the step it
 * means.
 */
export function trailStep(label: string): Element | null {
  const trail = screen.getByRole('region', { name: messages.sourceDocument('').trailTitle });
  return within(trail).getByText(label, { selector: 'strong' }).closest('li');
}
