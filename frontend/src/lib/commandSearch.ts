import type { Icon as PhosphorIcon } from '@phosphor-icons/react';

import { type NavModule, homePage } from './navigation';
import type { Destination } from './sourceDocuments';

export interface Command {
  label: string;
  Icon: PhosphorIcon;
  /** The module it belongs to; Beranda has none. */
  module?: string;
  to: Destination;
}

// The name typed in full comes first, then the names that begin with what was typed: "pelanggan"
// opens Pelanggan, not the Penerimaan Pelanggan listed before it.
function closeness(command: Command, typed: string): number {
  const label = command.label.toLowerCase();
  return label === typed ? 0 : label.startsWith(typed) ? 1 : 2;
}

function matching(commands: readonly Command[], query: string): Command[] {
  const typed = query.trim().toLowerCase();
  const words = typed.split(/\s+/);
  return commands
    .filter((command) => {
      const named = `${command.label} ${command.module ?? ''}`.toLowerCase();
      return words.every((word) => named.includes(word));
    })
    .sort((a, b) => closeness(a, typed) - closeness(b, typed));
}

/** The pages and the new documents of the catalogue whose name or module holds every word typed. */
export function findCommands(modules: readonly NavModule[], query: string) {
  const pages: Command[] = [homePage];
  const create: Command[] = [];
  for (const module of modules) {
    for (const page of module.pages) {
      pages.push({ label: page.label, Icon: page.Icon, module: module.label, to: page.to });
      if (page.create !== undefined) {
        create.push({
          label: page.create.label,
          Icon: page.Icon,
          module: module.label,
          to: page.create.to,
        });
      }
    }
  }
  return { pages: matching(pages, query), create: matching(create, query) };
}
