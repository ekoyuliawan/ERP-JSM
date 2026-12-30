import { z } from 'zod';

import type { AccountTreeNode } from './api/client';

// A hand-edited or stale URL falls back to the whole Chart of Accounts.
export const accountSearchSchema = z.object({
  unmapped: z.boolean().default(false).catch(false),
  // Not trimmed here: the address would take away a space while the User is still typing. A code
  // typed into the address by hand arrives as a number.
  q: z.union([z.string(), z.number()]).transform(String).default('').catch(''),
});

export type AccountSearch = z.infer<typeof accountSearchSchema>;

/** Left out of the URL, so a plain link and the whole chart look the same. */
export const accountSearchDefaults: AccountSearch = { unmapped: false, q: '' };

/** The word looked for, without the space around it and with no heed to capitals. */
export function accountWord(q: string): string {
  return q.trim().toLowerCase();
}

/**
 * The part of a chart a word finds: each Account whose code or name holds it, with every Account
 * above it, and everything below a header that matches. `count` leaves out those above, which are
 * there only to say where a result stands.
 */
export function searchAccounts(
  nodes: AccountTreeNode[],
  word: string,
): { nodes: AccountTreeNode[]; count: number } {
  const found: AccountTreeNode[] = [];
  let count = 0;
  for (const node of nodes) {
    const { code, name } = node.account;
    if ([code, name].some((value) => value.toLowerCase().includes(word))) {
      found.push(node);
      count += sizeOf(node);
      continue;
    }
    const below = searchAccounts(node.children, word);
    if (below.nodes.length > 0) {
      found.push({ account: node.account, children: below.nodes });
      count += below.count;
    }
  }
  return { nodes: found, count };
}

function sizeOf({ children }: AccountTreeNode): number {
  return children.reduce((total, child) => total + sizeOf(child), 1);
}
