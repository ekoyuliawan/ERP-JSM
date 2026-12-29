import { z } from 'zod';

// What a User opened last, for Ctrl K. It is kept in their browser, holding only a name and an
// address, never an amount, and is dropped when they sign out (#537).

const recentSchema = z.array(z.object({ path: z.string(), name: z.string() }));

export type RecentlyOpened = z.infer<typeof recentSchema>[number];

const kept = 6;

const keyOf = (userId: string) => `erp-jsm.recent.${userId}`;

/** The newest first; none when nothing, or nothing readable, is kept. */
export function readRecentlyOpened(userId: string): RecentlyOpened[] {
  try {
    const stored: unknown = JSON.parse(window.localStorage.getItem(keyOf(userId)) ?? '[]');
    return recentSchema.catch([]).parse(stored).slice(0, kept);
  } catch {
    // Not JSON, or a browser that keeps nothing.
    return [];
  }
}

export function rememberOpened(userId: string, opened: RecentlyOpened): void {
  const others = readRecentlyOpened(userId).filter(({ path }) => path !== opened.path);
  try {
    window.localStorage.setItem(keyOf(userId), JSON.stringify([opened, ...others].slice(0, kept)));
  } catch {
    // A browser that keeps nothing: the search only loses its shortcut.
  }
}

export function forgetRecentlyOpened(userId: string): void {
  try {
    window.localStorage.removeItem(keyOf(userId));
  } catch {
    // Nothing was kept.
  }
}
