/**
 * Every text the page has drawn since now, also what was on screen for one drawing only, such as
 * a state the bar of a form takes back at once.
 */
export function recordDrawn() {
  const drawn: string[] = [];
  const take = (records: readonly MutationRecord[]) => {
    for (const { addedNodes, removedNodes } of records) {
      for (const node of [...addedNodes, ...removedNodes]) {
        drawn.push(node.textContent ?? '');
      }
    }
  };
  const observer = new MutationObserver(take);
  observer.observe(document.body, { childList: true, subtree: true });
  return () => {
    take(observer.takeRecords());
    observer.disconnect();
    return drawn.join('\n');
  };
}
