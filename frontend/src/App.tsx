import { IconContext } from '@phosphor-icons/react/dist/lib/context';
import { QueryClientProvider } from '@tanstack/react-query';
import { RouterProvider } from '@tanstack/react-router';
import { App as AntdApp, ConfigProvider } from 'antd';
import idID from 'antd/locale/id_ID';

import type { AppRuntime } from './appRuntime';
import { alertIcons, busyIcon } from './components/noticeIcons';
import { NoData } from './components/Page';
import { useContentTheme } from './hooks/useContentTheme';
import { SessionExpiryContext } from './lib/sessionExpiry';
import { appearance, iconDefaults } from './theme';

interface AppProps {
  runtime: AppRuntime;
}

/** What AntD draws where one of its components has nothing and was given no words for it. */
const emptyState = (componentName?: string) => <NoData small={componentName !== 'Table'} />;

export function App({ runtime }: AppProps) {
  return (
    <ConfigProvider
      {...appearance}
      theme={useContentTheme()}
      alert={alertIcons}
      button={{ ...appearance.button, loadingIcon: busyIcon }}
      locale={idID}
      renderEmpty={emptyState}
    >
      <IconContext value={iconDefaults}>
        <AntdApp className="app-theme">
          <QueryClientProvider client={runtime.queryClient}>
            <SessionExpiryContext value={runtime.sessionExpiry}>
              <RouterProvider router={runtime.router} />
            </SessionExpiryContext>
          </QueryClientProvider>
        </AntdApp>
      </IconContext>
    </ConfigProvider>
  );
}
