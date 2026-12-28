import { CaretDownIcon } from '@phosphor-icons/react/dist/csr/CaretDown';
import { ListIcon } from '@phosphor-icons/react/dist/csr/List';
import { PlusIcon } from '@phosphor-icons/react/dist/csr/Plus';
import { Link } from '@tanstack/react-router';
import { Button, Drawer } from 'antd';
import { type KeyboardEvent, type MouseEvent, useId, useState } from 'react';

import { messages } from '../lib/messages';
import { type NavModule, type NavPage, homePage } from '../lib/navigation';
import { pictureWeight } from '../theme';
import { ButtonLink } from './ButtonLink';
import styles from './AppShell.module.css';

const nav = messages.nav;

export interface MenuProps {
  modules: readonly NavModule[];
  /** The page open now, or the one it is nested under. */
  current: NavPage | undefined;
  /** Told when a link of the menu is followed in this tab. */
  onFollow: () => void;
}

// A link's click handler. A click that opens the link elsewhere leaves this page, and the menu, as
// they are.
function whenFollowedHere(onFollow: () => void) {
  return (event: MouseEvent) => {
    if (
      event.button === 0 &&
      !event.ctrlKey &&
      !event.metaKey &&
      !event.shiftKey &&
      !event.altKey
    ) {
      onFollow();
    }
  };
}

function holds(module: NavModule, page: NavPage | undefined) {
  return module.pages.some((entry) => entry === page);
}

// Only the page itself is "the current page"; the one it is nested under is marked as current.
const exactPage = { exact: true, includeSearch: false };

function HomeLink({ onFollow }: { onFollow: () => void }) {
  return (
    <Link
      {...homePage.to}
      activeOptions={exactPage}
      className={styles.tab}
      onClick={whenFollowedHere(onFollow)}
    >
      <homePage.Icon aria-hidden weight={pictureWeight} className={styles.tabIcon} />
      {homePage.label}
    </Link>
  );
}

const groups = [
  { kind: 'document', title: nav.documents },
  { kind: 'master', title: nav.masters },
] as const;

/** One module's pages, documents before masters, each with its way to a new one. */
function ModulePages({
  module,
  current,
  onFollow,
}: Omit<MenuProps, 'modules'> & { module: NavModule }) {
  const shown = groups
    .map((group) => ({ ...group, pages: module.pages.filter((page) => page.kind === group.kind) }))
    .filter((group) => group.pages.length > 0);
  return (
    <div className={styles.groups}>
      {shown.map(({ kind, title, pages }) => (
        <div key={kind}>
          {shown.length > 1 && (
            <p className={styles.groupTitle} aria-hidden>
              {title}
            </p>
          )}
          <ul className={styles.pages} aria-label={shown.length > 1 ? title : module.label}>
            {pages.map((page) => (
              <li key={page.label} className={styles.entry}>
                <Link
                  {...page.to}
                  activeOptions={exactPage}
                  aria-current={page === current ? 'true' : undefined}
                  className={styles.page}
                  onClick={whenFollowedHere(onFollow)}
                >
                  <page.Icon aria-hidden weight={pictureWeight} className={styles.pageIcon} />
                  {page.label}
                </Link>
                {page.create !== undefined && (
                  <ButtonLink
                    {...page.create.to}
                    variant="text"
                    color="default"
                    size="small"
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
      ))}
    </div>
  );
}

/** The menu across the top: Beranda, then one button for each module that opens its panel. */
export function TopMenu({ modules, current, onFollow }: MenuProps) {
  const [open, setOpen] = useState<string>();
  const panelId = useId();
  const close = (label: string) => {
    setOpen((shown) => (shown === label ? undefined : shown));
  };
  return (
    <nav className={styles.menu} aria-label={nav.menu}>
      <HomeLink onFollow={onFollow} />
      {modules.map((module) => {
        const expanded = open === module.label;
        return (
          <div
            key={module.label}
            className={styles.module}
            // Leaving the module, by keyboard or by a click elsewhere, closes its panel.
            onBlur={(event) => {
              if (!event.currentTarget.contains(event.relatedTarget)) {
                close(module.label);
              }
            }}
            onKeyDown={(event: KeyboardEvent<HTMLDivElement>) => {
              if (event.key === 'Escape' && expanded) {
                close(module.label);
                event.currentTarget.querySelector('button')?.focus();
              }
            }}
          >
            <button
              type="button"
              className={styles.tab}
              aria-expanded={expanded}
              aria-controls={expanded ? panelId : undefined}
              aria-current={holds(module, current) ? 'true' : undefined}
              onClick={(event) => {
                // Safari does not focus a clicked button, and the panel closes when focus leaves.
                event.currentTarget.focus();
                setOpen(expanded ? undefined : module.label);
              }}
            >
              <module.Icon aria-hidden weight={pictureWeight} className={styles.tabIcon} />
              {module.label}
              <CaretDownIcon aria-hidden size="1em" className={styles.caret} />
            </button>
            {expanded && (
              // Focusable so a click between its links keeps the focus, and so the panel, here.
              <div
                id={panelId}
                role="group"
                aria-label={module.label}
                tabIndex={-1}
                className={styles.panel}
              >
                <ModulePages
                  module={module}
                  current={current}
                  onFollow={() => {
                    close(module.label);
                    onFollow();
                  }}
                />
              </div>
            )}
          </div>
        );
      })}
    </nav>
  );
}

/** The whole menu behind one button, for a viewport too narrow for the one across the top. */
export function DrawerMenu({ modules, current, onFollow }: MenuProps) {
  const [open, setOpen] = useState(false);
  // AntD gives the focus back to the button when the drawer closes, which after following a link
  // would leave it on the menu instead of the page.
  const [followedLink, setFollowedLink] = useState(false);
  const follow = () => {
    setFollowedLink(true);
    setOpen(false);
  };
  return (
    <nav className={styles.menu} aria-label={nav.menu}>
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
          if (!shown && followedLink) {
            onFollow();
          }
        }}
      >
        {/* The drawer is drawn outside the frame's own `nav`, so it is one itself. */}
        <nav className={styles.drawerMenu} aria-label={nav.menu}>
          <HomeLink onFollow={follow} />
          {modules.map((module) => (
            <section key={module.label}>
              <h2
                className={styles.moduleTitle}
                aria-current={holds(module, current) ? 'true' : undefined}
              >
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
