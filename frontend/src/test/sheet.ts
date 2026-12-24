import { screen, within } from '@testing-library/react';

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
