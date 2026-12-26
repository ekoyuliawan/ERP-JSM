import { IconContext } from '@phosphor-icons/react/dist/lib/context';
import { QueryClientProvider } from '@tanstack/react-query';
import { RouterProvider } from '@tanstack/react-router';
import { App as AntdApp, ConfigProvider } from 'antd';
import idID from 'antd/locale/id_ID';

import type { AppRuntime } from './appRuntime';
import { alertIcons } from './components/noticeIcons';
import { appearance, iconDefaults } from './theme';

interface AppProps {
  runtime: AppRuntime;
}

export function App({ runtime }: AppProps) {
  return (
    <ConfigProvider {...appearance} alert={alertIcons} locale={idID}>
      <IconContext value={iconDefaults}>
        <AntdApp className="app-theme">
          <QueryClientProvider client={runtime.queryClient}>
            <RouterProvider router={runtime.router} />
          </QueryClientProvider>
        </AntdApp>
      </IconContext>
    </ConfigProvider>
  );
}
