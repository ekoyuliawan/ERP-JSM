import { LogoutOutlined, UserOutlined } from '@ant-design/icons';
import { Link, Outlet, useNavigate, useRouterState } from '@tanstack/react-router';
import { Breadcrumb, Button, ConfigProvider, Dropdown, Flex, Layout, Spin } from 'antd';
import { useRef } from 'react';

import { useLogout, useMe } from '../hooks/useAuth';
import { useMediaQuery } from '../hooks/useMediaQuery';
import { messages } from '../lib/messages';
import { findPage, homePage, modulesFor, navModules } from '../lib/navigation';
import { frameTheme } from '../theme';
import { DrawerMenu, TopMenu } from './AppMenu';
import styles from './AppShell.module.css';
import { PageTitle } from './PageTitle';

/** Below the narrowest width the menu across the top is laid out for (ADR 0018). */
const narrowScreen = '(max-width: 1023.98px)';
const contentId = 'isi';

export function AppShell() {
  const me = useMe();
  const logout = useLogout();
  const navigate = useNavigate();
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const narrow = useMediaQuery(narrowScreen);
  const content = useRef<HTMLElement>(null);

  if (me.data === undefined) {
    return (
      <Flex justify="center" align="center" style={{ minHeight: '100vh' }}>
        <Spin />
      </Flex>
    );
  }

  const handleLogout = () => {
    logout.mutate(undefined, {
      onSuccess: () => {
        // No question about unsaved input: the Session it would be saved with has ended.
        void navigate({ to: '/login', ignoreBlocker: true });
      },
    });
  };
  const focusContent = () => {
    content.current?.focus({ preventScroll: true });
  };

  const modules = modulesFor(me.data);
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
              <span className={styles.brand}>{messages.appName}</span>
              <Menu modules={modules} current={here?.page} onFollow={focusContent} />
              <Dropdown
                trigger={['click']}
                menu={{
                  items: [
                    {
                      key: 'logout',
                      icon: <LogoutOutlined />,
                      label: messages.auth.logout,
                      onClick: handleLogout,
                    },
                  ],
                }}
              >
                <Button type="text" className={styles.user ?? ''} icon={<UserOutlined />}>
                  {me.data.email}
                </Button>
              </Dropdown>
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
          <Outlet />
        </Layout.Content>
      </Layout>
    </PageTitle>
  );
}
