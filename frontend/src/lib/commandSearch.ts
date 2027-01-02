import type { Icon as PhosphorIcon } from '@phosphor-icons/react';
import { BuildingsIcon } from '@phosphor-icons/react/dist/csr/Buildings';
import { FileTextIcon } from '@phosphor-icons/react/dist/csr/FileText';
import { ListMagnifyingGlassIcon } from '@phosphor-icons/react/dist/csr/ListMagnifyingGlass';
import { ArrowClockwiseIcon } from '@phosphor-icons/react/dist/csr/ArrowClockwise';
import { PlusIcon } from '@phosphor-icons/react/dist/csr/Plus';
import { UsersThreeIcon } from '@phosphor-icons/react/dist/csr/UsersThree';

import type { Me, SearchDocument, SearchParty, SearchResults } from './api/client';
import { formatDate } from './dates';
import { messages } from './messages';
import { formatAmount } from './money';
import { findPage, homePage, type NavModule } from './navigation';
import { can } from './permissions';
import type { RecentlyOpened } from './recentlyOpened';
import {
  documentKinds,
  mayCreate,
  type PartyKind,
  partyKindOrder,
  partyKinds,
} from './searchKinds';
import { apBills, customerPayments, type Destination, salesInvoices } from './sourceDocuments';

const text = messages.search;

export interface Command {
  label: string;
  /** The module it belongs to; Beranda has none. */
  module?: string;
  /** Of a new document, the name of the page it is made on. */
  page?: string;
  icon: PhosphorIcon;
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
  const pages: Command[] = [{ ...homePage, icon: homePage.Icon }];
  const create: Command[] = [];
  for (const module of modules) {
    for (const page of module.pages) {
      pages.push({ label: page.label, module: module.label, icon: page.Icon, to: page.to });
      if (page.create !== undefined) {
        const { label, to } = page.create;
        create.push({ label, module: module.label, page: page.label, icon: PlusIcon, to });
      }
    }
  }
  return { pages: matching(pages, query), create: matching(create, query) };
}

/** One thing the search offers, opened with Enter or a click. */
export interface Entry {
  key: string;
  icon: PhosphorIcon;
  label: string;
  detail?: string;
  /** A document's, which stands in a column of its own. */
  date?: string;
  /** As formatAmount writes it. */
  amount?: string;
  /** Where it leads; an entry without it searches again. */
  to?: Destination;
  /** Drawn as a link, not as a thing found. */
  link?: boolean;
  /** The amount no longer counts: the document is Dibatalkan. */
  struck?: boolean;
}

export interface Section {
  id: string;
  /** None for a section that is only a way on, such as searching again. */
  title?: string;
  entries: Entry[];
}

/** What the server has said of the word typed, as far as it has. */
export interface Found {
  results: SearchResults | undefined;
  failed: boolean;
}

// The new documents offered before anything is typed, as far as the User may make them.
const firstCreated: readonly Destination[] = [
  salesInvoices.routes.create,
  customerPayments.routes.create,
  apBills.routes.create,
];
const offeredCreates = 3;

function commandEntry(command: Command, label: string, detail: string | undefined): Entry {
  return {
    key: `${command.icon === PlusIcon ? 'create' : 'page'}:${command.to.to}`,
    icon: command.icon,
    label,
    ...(detail !== undefined && { detail }),
    to: command.to,
  };
}

function recentEntry(modules: readonly NavModule[], opened: RecentlyOpened): Entry | undefined {
  const found = findPage(modules, opened.path);
  if (found === undefined) {
    return undefined;
  }
  const { page, nested } = found;
  return {
    key: `recent:${opened.path}`,
    icon: nested && page.group === 'documents' ? FileTextIcon : page.Icon,
    label: opened.name,
    detail: nested ? page.label : text.report,
    // An address the app itself wrote down: navigate takes it as it is.
    to: { to: opened.path as Destination['to'] },
  };
}

/** Before anything is typed: what was opened last, then the new documents used most. */
export function startingSections(
  modules: readonly NavModule[],
  recent: readonly RecentlyOpened[],
): Section[] {
  const rank = (command: Command) => {
    const at = firstCreated.findIndex(({ to }) => to === command.to.to);
    return at === -1 ? firstCreated.length : at;
  };
  const create = findCommands(modules, '')
    .create.sort((a, b) => rank(a) - rank(b))
    .slice(0, offeredCreates);
  return [
    {
      id: 'recent',
      title: text.recent,
      entries: recent.flatMap((opened) => recentEntry(modules, opened) ?? []),
    },
    {
      id: 'create',
      title: text.createDocument,
      entries: create.map((command) =>
        commandEntry(command, command.page ?? command.label, undefined),
      ),
    },
  ].filter((section) => section.entries.length > 0);
}

const partyIcons = { CUSTOMER: UsersThreeIcon, VENDOR: BuildingsIcon };

function isParty(kind: string): kind is PartyKind {
  return kind === 'CUSTOMER' || kind === 'VENDOR';
}

function documentEntry(found: SearchDocument): Entry | undefined {
  if (isParty(found.kind)) {
    return undefined;
  }
  const kind = documentKinds[found.kind];
  // A voided one says so first: the end of a long line is cut off.
  const detail = [found.voided ? text.voided : '', kind.label, found.subject]
    .filter((part) => part !== '')
    .join(', ');
  return {
    key: `document:${found.id}`,
    icon: FileTextIcon,
    label: found.code,
    detail,
    date: formatDate(found.date),
    amount: formatAmount(found.total, found.currency.minor_unit),
    struck: found.voided,
    to: kind.detail(found.id),
  };
}

function partyEntry(me: Me, kind: PartyKind, found: SearchParty): Entry {
  const { update, record, list } = partyKinds[kind];
  return {
    key: `party:${found.id}`,
    icon: partyIcons[kind],
    label: found.name,
    detail: found.is_active ? found.code : `${found.code}, ${text.inactive}`,
    to: can(me, update) ? record(found.id) : list(found.code),
  };
}

function seeAll(results: SearchResults, word: string, party: PartyKind | undefined): Entry[] {
  return results.counts.flatMap(({ kind, count }) => {
    if (party === undefined ? isParty(kind) : kind !== party) {
      return [];
    }
    const listed = [...results.parties, ...results.documents].filter((item) => item.kind === kind);
    if (count <= listed.length) {
      return [];
    }
    const { label, list } = isParty(kind) ? partyKinds[kind] : documentKinds[kind];
    return {
      key: `all:${kind}`,
      icon: ListMagnifyingGlassIcon,
      label: text.all(count, label),
      to: list(word),
      link: true,
    };
  });
}

// The one Pelanggan or Vendor meant: the only one found, or the one whose name or code was typed
// in full. A new document is offered for it, if it is still active.
function meantParty(results: SearchResults, word: string): SearchParty | undefined {
  const [first] = results.parties;
  if (first === undefined) {
    return undefined;
  }
  const typed = word.toLowerCase();
  const all = results.counts
    .filter(({ kind }) => isParty(kind))
    .reduce((sum, { count }) => sum + count, 0);
  const meant =
    all === 1 || first.name.toLowerCase() === typed || first.code.toLowerCase() === typed;
  return meant && first.is_active ? first : undefined;
}

function foundSections(me: Me, results: SearchResults, word: string): Section[] {
  const parties = partyKindOrder.map((kind) => ({
    id: kind,
    title: partyKinds[kind].group,
    entries: [
      ...results.parties
        .filter((party) => party.kind === kind)
        .map((party) => partyEntry(me, kind, party)),
      ...seeAll(results, word, kind),
    ],
  }));
  const documents = {
    id: 'documents',
    title: text.documents,
    entries: [
      ...results.documents.flatMap((found) => documentEntry(found) ?? []),
      ...seeAll(results, word, undefined),
    ],
  };
  const party = meantParty(results, word);
  const createFor: Section[] =
    party !== undefined && isParty(party.kind)
      ? [
          {
            id: 'create-for',
            title: partyKinds[party.kind].createTitle,
            entries: mayCreate(me, party.kind).map((create) => ({
              key: `create-for:${create.label}`,
              icon: PlusIcon,
              label: create.label,
              to: create.to(party.id),
            })),
          },
        ]
      : [];
  return [...parties, documents, ...createFor];
}

/**
 * What is offered for a word typed: the pages and new documents first, which are there at once, then
 * what the server found, which arrives below them without moving what is chosen.
 */
export function typedSections(
  modules: readonly NavModule[],
  me: Me,
  word: string,
  { results, failed }: Found,
): Section[] {
  const commands = findCommands(modules, word);
  const sections: Section[] = [
    {
      id: 'pages',
      title: text.pages,
      entries: commands.pages.map((command) =>
        commandEntry(command, command.label, command.module),
      ),
    },
    {
      id: 'create',
      title: text.create,
      entries: commands.create.map((command) =>
        commandEntry(command, command.label, command.module),
      ),
    },
    ...(results === undefined ? [] : foundSections(me, results, word)),
    ...(failed
      ? [
          {
            id: 'retry',
            title: text.failed,
            entries: [{ key: 'retry', icon: ArrowClockwiseIcon, label: text.retry }],
          },
        ]
      : []),
  ];
  return sections.filter((section) => section.entries.length > 0);
}

/** The lists a User may go to when nothing was found: the ones most looked in first. */
export function listsToTry(me: Me): Section[] {
  const invoices = { ...documentKinds.SALES_INVOICE, to: salesInvoices.routes.list };
  const bills = { ...documentKinds.AP_BILL, to: apBills.routes.list };
  const rest = Object.values(documentKinds)
    .filter(({ label }) => label !== invoices.label && label !== bills.label)
    .map((kind) => ({ ...kind, to: kind.list('') }));
  const parties = Object.values(partyKinds).map((kind) => ({ ...kind, to: kind.list('') }));
  const offered = [invoices, bills, ...parties, ...rest]
    .filter(({ read }) => can(me, read))
    .slice(0, offeredCreates);
  const entries = offered.map((kind) => ({
    key: `try:${kind.label}`,
    icon: ListMagnifyingGlassIcon,
    label: text.openList(kind.label),
    to: kind.to,
    link: true,
  }));
  return entries.length === 0 ? [] : [{ id: 'try', title: text.tryThis, entries }];
}
