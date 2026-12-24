import { screen, within } from '@testing-library/react';

import { messages } from '../lib/messages';

/**
 * The value cell of one trail row on a document page, such as "Diposting". Pages show "Terakhir
 * diubah" with the same moment and User as the latest step, so a test names the row it means.
 */
export function trailRow(label: string): Element | null {
  return screen.getByText(label, { selector: '.ant-descriptions-item-label' }).nextElementSibling;
}

/** One step of the Jejak Dokumen beside a document's sheet, such as "Diposting". */
export function trailStep(label: string): Element | null {
  const trail = screen.getByRole('region', { name: messages.sourceDocument('').trailTitle });
  return within(trail).getByText(label, { selector: 'strong' }).closest('li');
}
