import { screen, waitFor, within } from '@testing-library/react';
import { expect } from 'vitest';

/** The head of the document on screen (DocumentSheet): its number, status, figures, and actions. */
export function head() {
  const header = screen.getByRole('heading', { level: 1 }).closest('header');
  if (header === null) {
    throw new Error('the document has no head');
  }
  return within(header);
}

/** One key figure of the head, named by its label. */
export const figure = (label: string) => head().queryByRole('group', { name: label });

/** The column beside the sheet: related documents and the Jejak Dokumen. */
export const aside = () => within(screen.getByRole('complementary'));

/**
 * Waits until what stands under the head is shown: a Diajukan document holds it back, unseen by
 * queries by role, until its journal preview and review are answered, later than the head is (#769).
 */
export async function sheetArrived() {
  await waitFor(() => {
    expect(document.querySelector('[aria-busy="true"]')).toBeNull();
  });
}
