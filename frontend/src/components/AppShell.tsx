import { CaretDownIcon } from '@phosphor-icons/react/dist/csr/CaretDown';
import { KeyIcon } from '@phosphor-icons/react/dist/csr/Key';
import { MagnifyingGlassIcon } from '@phosphor-icons/react/dist/csr/MagnifyingGlass';
import { QuestionIcon } from '@phosphor-icons/react/dist/csr/Question';
import { SignOutIcon } from '@phosphor-icons/react/dist/csr/SignOut';
import { Outlet, useNavigate, useRouter, useRouterState } from '@tanstack/react-router';
import { Avatar, Button, ConfigProvider, Dropdown, Flex, Layout, Spin, Typography } from 'antd';
import { type MouseEvent, useRef, useState } from 'react';

import { useMe } from '../hooks/useAuth';
import { useLoadFailure } from '../hooks/useLoadFailure';
import { useMediaQuery } from '../hooks/useMediaQuery';
import { useRememberOpened } from '../hooks/useRememberOpened';
import { usePageHelpLists, useScreenShortcutLists } from '../hooks/useScreenShortcuts';
import { useScrollKeys } from '../hooks/useScrollKeys';
import { useSessionExpiry } from '../hooks/useSessionExpiry';
import { useShortcutKeys } from '../hooks/useShortcutKeys';
import { useSignOut } from '../hooks/useSignOut';
import { useStartOver, useStartOverKey } from '../hooks/useStartOver';
import { UnauthenticatedError } from '../lib/api/client';
import { enabledInputs } from '../lib/formKeys';
import { personInitials } from '../lib/initials';
import { messages } from '../lib/messages';
import { OpenHelpContext, PageHelpContext } from '../lib/pageHelp';
import { findPage, homePage, modulesFor, navModules } from '../lib/navigation';
import { contentId, narrowScreen } from '../lib/pageScroller';
import { rolesSummary } from '../lib/roleForm';
import { ScreenShortcutsContext, searchKeys } from '../lib/shortcuts';
import type { Destination } from '../lib/sourceDocuments';
import { instantTheme } from '../theme';
import { DrawerMenu, type RailHandle, RailMenu } from './AppMenu';
import styles from './AppShell.module.css';
import { BrandLink } from './BrandLink';
import { ChangePasswordDialog } from './ChangePasswordDialog';
import { CommandSearch } from './CommandSearch';
import { ForcedPasswordChange } from './ForcedPasswordChange';
import { LoadFailed } from './LoadFailed';
import { HelpDrawer, HelpPanel, isUnderHelp } from './HelpPanel';
import { OpenPeriod } from './OpenPeriod';
import { Page } from './Page';
import { PageTitle } from './PageTitle';
import { PageTrail } from './PageTrail';
import { SessionExpiredDialog } from './SessionExpiredDialog';

export function AppShell() {
  // Someone else signing in over the screen starts it over: nothing typed by the other is theirs.
  const { generation } = useSessionExpiry();
  return <Shell key={generation} />;
}

function Shell() {
  const me = useMe();
  const handleLogout = useSignOut();
  const navigate = useNavigate();
  const router = useRouter();
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const narrow = useMediaQuery(narrowScreen);
  const shell = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLElement>(null);
  const rail = useRef<RailHandle>(null);
  const userButton = useRef<HTMLButtonElement>(null);
  const [searching, setSearching] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [changingPassword, setChangingPassword] = useState(false);
  const [screenShortcuts, addScreenShortcuts] = useScreenShortcutLists();
  const [pageHelp, addPageHelp] = usePageHelpLists();
  // Counts the pages opened from the search: the menu starts over with each.
  const [openedBySearch, setOpenedBySearch] = useState(0);
  const failure = useLoadFailure(me);
  const startOver = useStartOver();
  const pageKey = useStartOverKey();
  useScrollKeys(shell, content);
  // Without the User there is nothing to search or list: a key pressed then must not open a
  // dialog over the failure, nor once the Session is read after all.
  // Nor over the change of a Temporary Password, which stands in for the whole application.
  const temporary = me.data?.must_change_password === true;
  const session = useSessionExpiry(me.data !== undefined && !temporary);
  // One set while the User was in the middle of the page is replaced over it, not in place of it.
  const forced = temporary && !session.expired;
  const signedIn = me.data !== undefined && !forced;
  // Nor over the question to sign in again, which nothing may stand in front of.
  const answering = signedIn && !session.expired;
  useShortcutKeys({
    search: () => {
      setSearching(answering);
    },
    help: () => {
      // Over a dialog it would open behind it, and take the focus out of it.
      const inDialog = document.activeElement?.closest('[role="dialog"]') !== null;
      setHelpOpen((open) => answering && !open && !inDialog);
    },
  });

  const modules = me.data === undefined ? [] : modulesFor(me.data);
  const here = findPage(modules, pathname);
  // A report is opened again from Ctrl K by its name; a document remembers itself by its number.
  const report =
    here !== undefined && !here.nested && ['statements', 'balances'].includes(here.page.group)
      ? here.page.label
      : undefined;
  useRememberOpened(report === undefined ? undefined : pathname, report);

  // A lost Session is not a failure to show: the User is on the way to /login.
  if (me.data === undefined && (failure === null || failure instanceof UnauthenticatedError)) {
    return (
      <Flex justify="center" align="center" style={{ minHeight: '100vh' }}>
        <Spin />
      </Flex>
    );
  }

  if (forced) {
    return <ForcedPasswordChange onLogout={handleLogout} />;
  }

  const roles = rolesSummary(me.data?.roles ?? []);

  const openHelp = () => {
    setHelpOpen(true);
  };
  const focusContent = () => {
    content.current?.focus({ preventScroll: true });
  };
  // What held the focus before a dialog may be gone, such as a link of a menu panel since closed.
  const keepFocusInPage = () => {
    if (document.activeElement === document.body) {
      focusContent();
    }
  };
  // The page is opened only once the search is closed, so a question about unsaved input gets the
  // focus and gives it back to the field it was taken from.
  const handleSearchClosed = (chosen: Destination | undefined) => {
    if (chosen === undefined) {
      keepFocusInPage();
      return;
    }
    // Neither Bantuan over a narrow page nor the drawer the search was opened over stays on it.
    if (narrow) {
      setHelpOpen(false);
    }
    setOpenedBySearch((count) => count + 1);
    const from = pathname;
    const chosenPath = router.buildLocation(chosen).pathname;
    void navigate(startOver(chosen)).then(() => {
      // Told to stay, the router resolves this only at a later navigation, such as a filter or
      // the one after a save: the focus is moved only for the page chosen.
      const to = router.state.location.pathname;
      // A form at hand has its first isian in focus by now, and keeps it.
      const started =
        document.activeElement?.matches(enabledInputs) === true &&
        content.current?.contains(document.activeElement) === true;
      if (to !== from && to === chosenPath && !started) {
        focusContent();
      }
    });
  };
  const handleSearchClick = (event: MouseEvent<HTMLElement>) => {
    // Safari does not focus a clicked button, and the search gives the focus back to what had it.
    event.currentTarget.focus();
    setSearching(true);
  };

  // A page me may not open still names its tab.
  const name =
    pathname === homePage.to.to ? homePage.label : findPage(navModules, pathname)?.page.label;

  return (
    <PageTitle name={name}>
      <Layout className={styles.window ?? ''}>
        <a
          className={styles.skip}
          href={`#${contentId}`}
          onClick={(event) => {
            // The address is the router's: only the focus moves.
            event.preventDefault();
            content.current?.focus();
          }}
        >
          {messages.nav.skip}
        </a>
        <div ref={shell} className={styles.shell}>
          {me.data !== undefined && !narrow && (
            <RailMenu
              ref={rail}
              modules={modules}
              current={here?.page}
              onFollow={focusContent}
              company={me.data.company}
            />
          )}
          <div className={styles.column}>
            <header className={styles.bar}>
              {me.data !== undefined && (
                <>
                  {narrow && (
                    <>
                      <DrawerMenu
                        key={openedBySearch}
                        modules={modules}
                        current={here?.page}
                        onFollow={focusContent}
                      />
                      <BrandLink company={me.data.company} onFollow={focusContent} />
                    </>
                  )}
                  <PageTrail
                    home={pathname === homePage.to.to}
                    here={here}
                    {...(!narrow && {
                      onOpenModule: (label: string) => {
                        rail.current?.openPanel(label);
                      },
                    })}
                  />
                  <Flex align="center" gap="small" className={styles.tools ?? ''}>
                    <OpenPeriod me={me.data} />
                    <Button
                      className={styles.search ?? ''}
                      icon={<MagnifyingGlassIcon aria-hidden />}
                      aria-haspopup="dialog"
                      aria-keyshortcuts={searchKeys().aria}
                      // With its words gone, the icon keeps them as its name.
                      {...(narrow && {
                        'aria-label': messages.search.button,
                        title: messages.search.button,
                      })}
                      onClick={handleSearchClick}
                    >
                      {narrow ? null : <span>{messages.search.button} </span>}
                      {narrow ? null : (
                        <Typography.Text keyboard className={styles.searchKeys ?? ''}>
                          {searchKeys().label}
                        </Typography.Text>
                      )}
                    </Button>
                    <Button
                      type="text"
                      shape="circle"
                      icon={<QuestionIcon aria-hidden />}
                      aria-label={messages.help.title}
                      title={messages.help.title}
                      aria-expanded={helpOpen}
                      aria-keyshortcuts="?"
                      onClick={(event) => {
                        // As for the search: Bantuan gives the focus back to what had it.
                        event.currentTarget.focus();
                        setHelpOpen((open) => !open);
                      }}
                    />
                    <Dropdown
                      trigger={['click']}
                      classNames={{ root: styles.accountMenu ?? '' }}
                      menu={{
                        items: [
                          {
                            key: 'user',
                            type: 'group',
                            label: (
                              <div className={styles.account}>
                                <div className={styles.accountName}>{me.data.name}</div>
                                {/* In full here: the bar cuts a long one. */}
                                {roles !== undefined && <div>{roles}</div>}
                                <div>{me.data.email}</div>
                              </div>
                            ),
                            children: [
                              {
                                key: 'help',
                                icon: <QuestionIcon aria-hidden />,
                                label: messages.help.title,
                                extra: '?',
                                onClick: () => {
                                  // The item closes with its menu: the focus goes back to the button.
                                  userButton.current?.focus();
                                  setHelpOpen(true);
                                },
                              },
                              {
                                key: 'password',
                                icon: <KeyIcon aria-hidden />,
                                label: messages.password.title,
                                onClick: () => {
                                  userButton.current?.focus();
                                  setChangingPassword(true);
                                },
                              },
                              {
                                key: 'logout',
                                icon: <SignOutIcon aria-hidden />,
                                label: messages.auth.logout,
                                onClick: handleLogout,
                              },
                            ],
                          },
                        ],
                      }}
                    >
                      <Button
                        ref={userButton}
                        type="text"
                        className={styles.user ?? ''}
                        // The Role is read with the name, as it is written under it.
                        aria-label={
                          roles === undefined ? me.data.name : `${me.data.name}, ${roles}`
                        }
                        title={me.data.name}
                      >
                        <Avatar aria-hidden size="small" className={styles.initials ?? ''}>
                          <span data-initials={personInitials(me.data.name)} />
                        </Avatar>
                        <span className={styles.who}>
                          <span className={styles.userName}>{me.data.name}</span>{' '}
                          <span className={styles.userRoles}>{roles}</span>
                        </span>
                        <CaretDownIcon aria-hidden size="1em" />
                      </Button>
                    </Dropdown>
                  </Flex>
                </>
              )}
            </header>
            <div className={styles.stage}>
              {/* Focusable so a page can keep the focus here when what held it leaves it. */}
              <Layout.Content
                ref={content}
                id={contentId}
                data-scroll-restoration-id={contentId}
                tabIndex={-1}
                className={styles.content ?? ''}
                onFocus={({ target }) => {
                  if (helpOpen && isUnderHelp(target)) {
                    setHelpOpen(false);
                  }
                }}
              >
                <div className={styles.page}>
                  <OpenHelpContext value={openHelp}>
                    <PageHelpContext value={addPageHelp}>
                      <ScreenShortcutsContext value={addScreenShortcuts}>
                        {me.data === undefined ? (
                          <Page title={name ?? messages.appName}>
                            <LoadFailed message={messages.sessionLoadFailed} retry={[me]} />
                          </Page>
                        ) : (
                          <Outlet key={pageKey} />
                        )}
                      </ScreenShortcutsContext>
                    </PageHelpContext>
                  </OpenHelpContext>
                </div>
              </Layout.Content>
              {helpOpen && !narrow && (
                <HelpPanel
                  help={pageHelp.flat()}
                  screenLists={screenShortcuts}
                  onClose={() => {
                    setHelpOpen(false);
                  }}
                />
              )}
            </div>
          </div>
        </div>
        {session.expired && me.data !== undefined && (
          <SessionExpiredDialog me={me.data} onSignedIn={session.renew} />
        )}
        {changingPassword && (
          <ChangePasswordDialog
            onClose={() => {
              setChangingPassword(false);
            }}
          />
        )}
        <ConfigProvider theme={instantTheme}>
          <CommandSearch
            open={searching}
            modules={modules}
            me={me.data}
            onClose={() => {
              setSearching(false);
            }}
            onClosed={handleSearchClosed}
          />
          {narrow && (
            <HelpDrawer
              open={helpOpen}
              help={pageHelp.flat()}
              screenLists={screenShortcuts}
              onClose={() => {
                setHelpOpen(false);
              }}
            />
          )}
        </ConfigProvider>
      </Layout>
    </PageTitle>
  );
}
