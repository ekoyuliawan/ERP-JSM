import { KeyIcon } from '@phosphor-icons/react/dist/csr/Key';
import { MagnifyingGlassIcon } from '@phosphor-icons/react/dist/csr/MagnifyingGlass';
import { QuestionIcon } from '@phosphor-icons/react/dist/csr/Question';
import { SignOutIcon } from '@phosphor-icons/react/dist/csr/SignOut';
import { Link, Outlet, useNavigate, useRouter, useRouterState } from '@tanstack/react-router';
import {
  Avatar,
  Breadcrumb,
  Button,
  ConfigProvider,
  Dropdown,
  Flex,
  Layout,
  Spin,
  Typography,
} from 'antd';
import { type MouseEvent, useRef, useState } from 'react';

import { useMe } from '../hooks/useAuth';
import { useLoadFailure } from '../hooks/useLoadFailure';
import { useMediaQuery } from '../hooks/useMediaQuery';
import { useScreenShortcutLists } from '../hooks/useScreenShortcuts';
import { useShortcutKeys } from '../hooks/useShortcutKeys';
import { useSignOut } from '../hooks/useSignOut';
import { UnauthenticatedError } from '../lib/api/client';
import { messages } from '../lib/messages';
import { findPage, homePage, modulesFor, navModules } from '../lib/navigation';
import { ScreenShortcutsContext, searchKeys } from '../lib/shortcuts';
import type { Destination } from '../lib/sourceDocuments';
import { frameTheme, instantTheme } from '../theme';
import { DrawerMenu, TopMenu } from './AppMenu';
import styles from './AppShell.module.css';
import { ChangePasswordDialog } from './ChangePasswordDialog';
import { CommandSearch } from './CommandSearch';
import { ForcedPasswordChange } from './ForcedPasswordChange';
import { JsmMark } from './JsmMark';
import { LoadFailed } from './LoadFailed';
import { Page } from './Page';
import { PageTitle } from './PageTitle';
import { ShortcutsDialog } from './ShortcutsDialog';

/** Below the narrowest width the menu across the top is laid out for (ADR 0018). */
const narrowScreen = '(max-width: 1023.98px)';
/**
 * Where the modules of the menu across the top leave room for the search as its icon only: at the
 * narrowest, and from where each module has its icon until there is room for both.
 */
const crowdedMenu =
  '(min-width: 1024px) and (max-width: 1199.98px), (min-width: 1320px) and (max-width: 1439.98px)';
const contentId = 'isi';

export function AppShell() {
  const me = useMe();
  const handleLogout = useSignOut();
  const navigate = useNavigate();
  const router = useRouter();
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const narrow = useMediaQuery(narrowScreen);
  const crowded = useMediaQuery(crowdedMenu) && !narrow;
  const content = useRef<HTMLElement>(null);
  const userButton = useRef<HTMLButtonElement>(null);
  const [searching, setSearching] = useState(false);
  const [listing, setListing] = useState(false);
  const [changingPassword, setChangingPassword] = useState(false);
  const [screenShortcuts, addScreenShortcuts] = useScreenShortcutLists();
  // Counts the pages opened from the search: the menu starts over with each.
  const [openedBySearch, setOpenedBySearch] = useState(0);
  const failure = useLoadFailure(me);
  // Without the User there is nothing to search or list: a key pressed then must not open a
  // dialog over the failure, nor once the Session is read after all.
  // Nor over the change of a Temporary Password, which stands in for the whole application.
  const forced = me.data?.must_change_password === true;
  const signedIn = me.data !== undefined && !forced;
  useShortcutKeys({
    search: () => {
      setSearching(signedIn);
    },
    list: () => {
      setListing(signedIn);
    },
  });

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
    // Neither the list of shortcuts nor the drawer the search was opened over stays on the page.
    setListing(false);
    setOpenedBySearch((count) => count + 1);
    const from = pathname;
    void navigate(chosen).then(() => {
      // Told to stay, the router resolves this only at a later navigation, such as a filter or
      // the one after a save: the focus is moved only for the page chosen.
      const to = router.state.location.pathname;
      if (to !== from && to === chosen.to) {
        focusContent();
      }
    });
  };
  const handleSearchClick = (event: MouseEvent<HTMLElement>) => {
    // Safari does not focus a clicked button, and the search gives the focus back to what had it.
    event.currentTarget.focus();
    setSearching(true);
  };

  const modules = me.data === undefined ? [] : modulesFor(me.data);
  const searchName = `${messages.search.button} ${messages.search.buttonRest}`;
  const here = findPage(modules, pathname);
  const Menu = narrow ? DrawerMenu : TopMenu;
  // A page me may not open still names its tab.
  const name =
    pathname === homePage.to.to ? homePage.label : findPage(navModules, pathname)?.page.label;

  return (
    <PageTitle name={name}>
      <Layout style={{ minHeight: '100vh' }}>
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
        <ConfigProvider theme={frameTheme}>
          <Flex vertical rootClassName={styles.frame ?? ''}>
            <header className={styles.bar}>
              <span className={styles.brand}>
                <JsmMark className={styles.mark} />
                {messages.appName}
              </span>
              {me.data !== undefined && (
                <>
                  <Menu
                    key={openedBySearch}
                    modules={modules}
                    current={here?.page}
                    onFollow={focusContent}
                  />
                  <Flex align="center" gap="small" className={styles.tools ?? ''}>
                    <Button
                      type="text"
                      className={styles.search ?? ''}
                      icon={<MagnifyingGlassIcon aria-hidden />}
                      aria-haspopup="dialog"
                      aria-keyshortcuts={searchKeys().aria}
                      // With its words gone, the icon keeps them as its name.
                      {...(crowded && { 'aria-label': searchName, title: searchName })}
                      onClick={handleSearchClick}
                    >
                      {crowded ? null : (
                        <span>
                          {messages.search.button}{' '}
                          <span className={styles.searchRest}>{messages.search.buttonRest}</span>
                        </span>
                      )}
                      {crowded ? null : (
                        <Typography.Text keyboard className={styles.searchKeys ?? ''}>
                          {searchKeys().label}
                        </Typography.Text>
                      )}
                    </Button>
                    <Button
                      type="text"
                      shape="circle"
                      icon={<QuestionIcon aria-hidden />}
                      aria-label={messages.shortcuts.title}
                      title={messages.shortcuts.title}
                      aria-haspopup="dialog"
                      aria-keyshortcuts="?"
                      onClick={(event) => {
                        // As for the search: the dialog gives the focus back to what had it.
                        event.currentTarget.focus();
                        setListing(true);
                      }}
                    />
                    <Dropdown
                      trigger={['click']}
                      menu={{
                        items: [
                          {
                            key: 'user',
                            type: 'group',
                            label: (
                              <div className={styles.account}>
                                <div className={styles.accountName}>{me.data.name}</div>
                                <div>{me.data.email}</div>
                              </div>
                            ),
                            children: [
                              {
                                key: 'shortcuts',
                                icon: <QuestionIcon aria-hidden />,
                                label: messages.shortcuts.title,
                                extra: '?',
                                onClick: () => {
                                  // The item closes with its menu: the focus goes back to the button.
                                  userButton.current?.focus();
                                  setListing(true);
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
                        shape="circle"
                        aria-label={me.data.name}
                        title={me.data.name}
                      >
                        <Avatar aria-hidden className={styles.initial ?? ''}>
                          {Array.from(me.data.name)[0]?.toUpperCase()}
                        </Avatar>
                      </Button>
                    </Dropdown>
                  </Flex>
                </>
              )}
            </header>
            {here?.nested === true && (
              <Breadcrumb
                className={styles.crumbs ?? ''}
                aria-label={messages.nav.breadcrumb}
                items={[
                  { title: here.module.label },
                  { title: <Link {...here.page.to}>{here.page.label}</Link> },
                ]}
              />
            )}
          </Flex>
        </ConfigProvider>
        {/* Focusable so a page can keep the focus here when what held it leaves it. */}
        <Layout.Content ref={content} id={contentId} tabIndex={-1} className={styles.content ?? ''}>
          <ScreenShortcutsContext value={addScreenShortcuts}>
            {me.data === undefined ? (
              <Page title={name ?? messages.appName}>
                <LoadFailed message={messages.sessionLoadFailed} retry={[me]} />
              </Page>
            ) : (
              <Outlet />
            )}
          </ScreenShortcutsContext>
        </Layout.Content>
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
            onClose={() => {
              setSearching(false);
            }}
            onClosed={handleSearchClosed}
          />
          <ShortcutsDialog
            open={listing}
            screenLists={screenShortcuts}
            onClose={() => {
              setListing(false);
            }}
            onClosed={keepFocusInPage}
          />
        </ConfigProvider>
      </Layout>
    </PageTitle>
  );
}
