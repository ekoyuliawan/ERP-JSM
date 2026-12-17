import { screen } from '@testing-library/react';

/**
 * The value cell of one trail row on a document page, such as "Diposting". Pages show "Terakhir
 * diubah" with the same moment and User as the latest step, so a test names the row it means.
 */
export function trailRow(label: string): Element | null {
  return screen.getByText(label, { selector: '.ant-descriptions-item-label' }).nextElementSibling;
}
