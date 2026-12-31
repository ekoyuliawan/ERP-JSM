import { ListIcon } from '@phosphor-icons/react/dist/csr/List';
import { PlusIcon } from '@phosphor-icons/react/dist/csr/Plus';
import { XIcon } from '@phosphor-icons/react/dist/csr/X';
import { Link } from '@tanstack/react-router';
import { Button, ConfigProvider, Drawer, Flex } from 'antd';
import {
  type KeyboardEvent,
  type MouseEventHandler,
  type ReactNode,
  type Ref,
  useId,
  useImperativeHandle,
  useRef,
  useState,
} from 'react';
import { flushSync } from 'react-dom';

import { useContentTheme } from '../hooks/useContentTheme';
import { useStartOver } from '../hooks/useStartOver';
import type { Me } from '../lib/api/client';
import { whenFollowedHere } from '../lib/followedHere';
import { messages } from '../lib/messages';
import {
  type NavColour,
  type NavGroup,
  type NavModule,
  type NavPage,
  homePage,
} from '../lib/navigation';
import { frameTheme, moduleIcon, pageIconSize } from '../theme';
import styles from './AppMenu.module.css';
import { BrandLink } from './BrandLink';
import { ButtonLink } from './ButtonLink';

const nav = messages.nav;

export interface MenuProps {
  modules: readonly NavModule[];
  /** The page open now, or the one it is nested under. */
  current: NavPage | undefined;
  /** Told when a link of the menu is followed in this tab. */
  onFollow: () => void;
}

function holds(module: NavModule, page: NavPage | undefined) {
  return module.pages.some((entry) => entry === page);
}

// Only the page itself is "the current page"; the one it is nested under is marked as current.
const exactPage = { exact: true, includeSearch: false };

const groupOrder: readonly NavGroup[] = [
  'documents',
  'masters',
  'statements',
  'balances',
  'company',
];

/** One module's pages under their headings, then the reports of another module its people read. */
function ModulePages({
  module,
  current,
  onFollow,
}: Omit<MenuProps, 'modules'> & { module: NavModule }) {
  const startOver = useStartOver();
  const shown = [
    ...groupOrder.map((group) => ({
      title: nav.groups[group],
      pages: module.pages.filter((page) => page.group === group),
    })),
    { title: nav.related, pages: module.related },
  ].filter(({ pages }) => pages.length > 0);
  return shown.map(({ title, pages }) => (
    <div key={title}>
      <p className={styles.groupTitle} aria-hidden>
        {title}
      </p>
      <ul className={styles.pages} aria-label={title}>
        {pages.map((page) => (
          <li key={page.label} className={styles.entry}>
            <Link
              {...page.to}
              activeOptions={exactPage}
              aria-current={page === current ? 'true' : undefined}
              className={styles.page}
              data-page=""
              onClick={whenFollowedHere(onFollow)}
            >
              <page.Icon aria-hidden size={pageIconSize} className={styles.pageIcon} />
              {page.label}
            </Link>
            {page.create !== undefined && (
              <ButtonLink
                {...startOver(page.create.to)}
                variant="text"
                color="default"
                className={styles.create ?? ''}
                icon={<PlusIcon aria-hidden />}
                aria-label={page.create.label}
                title={page.create.label}
                onClick={whenFollowedHere(onFollow)}
              />
            )}
          </li>
        ))}
      </ul>
    </div>
  ));
}

const colours: Record<NavColour, string | undefined> = {
  home: styles.home,
  sales: styles.sales,
  purchasing: styles.purchasing,
  cash: styles.cash,
  finance: styles.finance,
  reports: styles.reports,
  settings: styles.settings,
};

/** What an entry of the rail shows; the hexagon in its module's colour stands behind an open one. */
function RailFace({
  entry: { Icon, colour, label },
}: {
  entry: Pick<NavModule, 'Icon' | 'colour' | 'label'>;
}) {
  return (
    <>
      <span className={styles.symbol}>
        <svg
          aria-hidden
          viewBox="0 0 36 36"
          className={`${styles.hexagon ?? ''} ${colours[colour] ?? ''}`}
        >
          <path
            d="M18 4.5 30 11.2v13.6L18 31.5 6 24.8V11.2z"
            fill="currentColor"
            stroke="currentColor"
            strokeWidth="5"
            strokeLinejoin="round"
          />
        </svg>
        <Icon aria-hidden {...moduleIcon} className={styles.moduleIcon} />
      </span>
      {label}
    </>
  );
}

/** Moves the focus to the page above or below the one that has it, around at the ends. */
function movePage(event: KeyboardEvent<HTMLElement>) {
  if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') {
    return;
  }
  const pages = [...event.currentTarget.querySelectorAll<HTMLElement>('[data-page]')];
  const at = pages.findIndex((page) => page.closest('li')?.contains(document.activeElement));
  const next = event.key === 'ArrowDown' ? at + 1 : (at === -1 ? pages.length : at) - 1;
  event.preventDefault();
  pages.at(next % pages.length)?.focus();
}

function focusModule(module: Element | null) {
  module?.querySelector('button')?.focus();
}

/** The pages of one module beside the rail, in the look of the pages rather than the rail's. */
function ModulePanel({
  id,
  label,
  onClose,
  children,
}: {
  id: string;
  label: string;
  onClose: MouseEventHandler<HTMLElement>;
  children: ReactNode;
}) {
  return (
    <ConfigProvider theme={useContentTheme()}>
      {/* Focusable so a click between its links keeps the focus, and so the panel, here. */}
      <Flex
        vertical
        id={id}
        role="group"
        aria-label={label}
        tabIndex={-1}
        rootClassName={styles.panel ?? ''}
      >
        <p className={styles.panelTitle} aria-hidden>
          {label}
        </p>
        {children}
        {/* Last, so that Tab goes from the module to its pages; drawn beside the title. */}
        <Button
          type="text"
          className={styles.close ?? ''}
          icon={<XIcon aria-hidden />}
          aria-label={nav.closePanel}
          title={nav.closePanel}
          onClick={onClose}
        />
      </Flex>
    </ConfigProvider>
  );
}

export interface RailHandle {
  /** Opens the panel of the module called label, with the focus on its open page. */
  openPanel: (label: string) => void;
}

interface RailMenuProps extends MenuProps {
  company: Me['company'];
  ref?: Ref<RailHandle>;
}

/**
 * The rail at the left (ADR 0024): the way home, then one button for each module that opens the
 * panel of its pages beside the rail.
 */
export function RailMenu({ modules, current, onFollow, company, ref }: RailMenuProps) {
  const panelId = useId();
  const rail = useRef<HTMLElement>(null);
  /** The label of the module whose panel is open. */
  const [open, setOpen] = useState<string>();
  useImperativeHandle(
    ref,
    () => ({
      openPanel: (label) => {
        flushSync(() => {
          setOpen(label);
        });
        const pages = '[data-page]';
        (
          rail.current?.querySelector<HTMLElement>(`${pages}[aria-current]`) ??
          rail.current?.querySelector<HTMLElement>(pages)
        )?.focus();
      },
    }),
    [],
  );
  return (
    <ConfigProvider theme={frameTheme}>
      <Flex
        vertical
        component="nav"
        ref={rail}
        aria-label={nav.menu}
        rootClassName={styles.rail ?? ''}
      >
        <BrandLink company={company} onFollow={onFollow} />
        <Link
          {...homePage.to}
          activeOptions={exactPage}
          className={styles.item}
          onClick={whenFollowedHere(onFollow)}
        >
          <RailFace entry={homePage} />
        </Link>
        {modules.map((module) => {
          const { label } = module;
          const expanded = open === label;
          return (
            <div
              key={label}
              data-module=""
              className={module.colour === 'settings' ? styles.last : undefined}
              // Leaving the module, by keyboard or by a click elsewhere, closes its panel.
              onBlur={(event) => {
                if (expanded && !event.currentTarget.contains(event.relatedTarget)) {
                  setOpen(undefined);
                }
              }}
              onKeyDown={(event) => {
                if (!expanded) {
                  return;
                }
                if (event.key === 'Escape') {
                  setOpen(undefined);
                  focusModule(event.currentTarget);
                  return;
                }
                movePage(event);
              }}
            >
              <button
                type="button"
                className={styles.item}
                aria-expanded={expanded}
                aria-controls={expanded ? panelId : undefined}
                aria-current={holds(module, current) ? 'true' : undefined}
                onClick={(event) => {
                  // Safari does not focus a clicked button, and the panel closes when focus leaves.
                  event.currentTarget.focus();
                  setOpen(expanded ? undefined : label);
                }}
              >
                <RailFace entry={module} />
              </button>
              {expanded && (
                <ModulePanel
                  id={panelId}
                  label={label}
                  onClose={(event) => {
                    focusModule(event.currentTarget.closest('[data-module]'));
                    setOpen(undefined);
                  }}
                >
                  <ModulePages
                    module={module}
                    current={current}
                    onFollow={() => {
                      setOpen(undefined);
                      onFollow();
                    }}
                  />
                </ModulePanel>
              )}
            </div>
          );
        })}
      </Flex>
    </ConfigProvider>
  );
}

/** The whole menu behind one button, for a viewport too narrow for the rail and its panel. */
export function DrawerMenu({ modules, current, onFollow }: MenuProps) {
  const [open, setOpen] = useState(false);
  const menu = useRef<HTMLElement>(null);
  // AntD gives the focus back to the button when the drawer closes, which after following a link
  // would leave it on the menu instead of the page.
  const [followedLink, setFollowedLink] = useState(false);
  const follow = () => {
    setFollowedLink(true);
    setOpen(false);
  };
  return (
    <nav aria-label={nav.menu}>
      <Button
        icon={<ListIcon aria-hidden />}
        aria-haspopup="dialog"
        onClick={() => {
          setFollowedLink(false);
          setOpen(true);
        }}
      >
        {nav.menuButton}
      </Button>
      <Drawer
        open={open}
        placement="left"
        title={nav.menuButton}
        destroyOnHidden
        onClose={() => {
          setOpen(false);
        }}
        focusable={{ focusTriggerAfterClose: !followedLink }}
        afterOpenChange={(shown) => {
          if (shown) {
            // The menu is longer than the window: it opens at the page the User is on.
            menu.current?.querySelector('a[aria-current]')?.scrollIntoView({ block: 'center' });
          }
          if (!shown && followedLink) {
            onFollow();
          }
        }}
      >
        {/* The drawer is drawn outside the page's own `nav`, so it is one itself. */}
        <nav ref={menu} className={styles.drawerMenu} aria-label={nav.menu}>
          <Link
            {...homePage.to}
            activeOptions={exactPage}
            className={styles.page}
            onClick={whenFollowedHere(follow)}
          >
            <homePage.Icon aria-hidden {...moduleIcon} className={styles.pageIcon} />
            {homePage.label}
          </Link>
          {modules.map((module) => (
            <section key={module.label}>
              <h2
                className={styles.moduleTitle}
                aria-current={holds(module, current) ? 'true' : undefined}
              >
                <module.Icon aria-hidden {...moduleIcon} />
                {module.label}
              </h2>
              <ModulePages module={module} current={current} onFollow={follow} />
            </section>
          ))}
        </nav>
      </Drawer>
    </nav>
  );
}
