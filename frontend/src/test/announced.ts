import { typingPause } from '../hooks/useSettled';

/**
 * What the live regions on the page come to hold from now on, each change in turn. Only the
 * regions there now are heard: one that arrives with its words is not read out.
 */
export function listenToRegions(): () => string[] {
  const said: string[] = [];
  for (const region of document.querySelectorAll('[role="status"]:not(output), [role="alert"]')) {
    new MutationObserver(() => {
      if (region.textContent !== '') {
        said.push(region.textContent);
      }
    }).observe(region, { subtree: true, childList: true, characterData: true });
  }
  return () => [...said];
}

/**
 * Waits long enough for a warning that is on its way to be on screen, ahead of expecting that
 * there is none.
 */
export function pastTypingPause(): Promise<void> {
  return new Promise((done) => setTimeout(done, typingPause + 100));
}
