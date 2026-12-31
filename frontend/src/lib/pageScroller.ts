/** Below the narrowest width the rail and its panel are laid out for (ADR 0024). */
export const narrowScreen = '(max-width: 1023.98px)';

/** The page's content: from 1024px on it scrolls in this box, under the bar and beside the rail. */
export const contentId = 'isi';
export const contentSelector = `#${contentId}`;

/** On a page as tall as the window only the rows of its table scroll, in this box (ADR 0024). */
export const workScrollerId = 'baris';
export const workScrollerSelector = `#${workScrollerId}`;

/** A new result is read from its top, wherever the last one was scrolled to. */
export function scrollWorkToTop(): void {
  const sheet = document.getElementById(workScrollerId);
  if (sheet !== null) {
    sheet.scrollTop = 0;
  }
}
