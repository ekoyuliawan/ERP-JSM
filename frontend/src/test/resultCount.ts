/** What the page announces of how many results its list has: the region kept for it. */
export function resultAnnouncement(): HTMLElement {
  const region = document.querySelector<HTMLElement>('[data-result-count]');
  if (region?.getAttribute('role') !== 'status') {
    throw new Error('the page has no region for the number of results');
  }
  return region;
}
