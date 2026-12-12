import { screen } from '@testing-library/react';

/** The lines of a printed report's kop, top to bottom. */
export function kopLines(): string[] {
  return Array.from(screen.getByRole('banner').children, (line) => line.textContent);
}

/** The CSS the printed page is laid out by: its `@page` rule. */
export function pageRule(): string {
  const rule = Array.from(document.querySelectorAll('style'), (style) => style.textContent).find(
    (css) => css.includes('@page'),
  );
  if (rule === undefined) {
    throw new Error('no @page rule');
  }
  return rule;
}

/** The query of a link's href, to compare without caring for the order of its params. */
export function linkSearch(link: HTMLElement): Record<string, string> {
  const href = new URL(link.getAttribute('href') ?? '', 'http://localhost');
  return { path: href.pathname, ...Object.fromEntries(href.searchParams.entries()) };
}
