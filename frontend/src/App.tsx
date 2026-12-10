import { QueryClientProvider } from '@tanstack/react-query';
import { RouterProvider } from '@tanstack/react-router';
import { App as AntdApp, ConfigProvider } from 'antd';
import idID from 'antd/locale/id_ID';

import type { AppRuntime } from './appRuntime';

interface AppProps {
  runtime: AppRuntime;
}

export function App({ runtime }: AppProps) {
  return (
    <ConfigProvider locale={idID}>
      <AntdApp>
        <QueryClientProvider client={runtime.queryClient}>
          <RouterProvider router={runtime.router} />
        </QueryClientProvider>
      </AntdApp>
    </ConfigProvider>
  );
}
