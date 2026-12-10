import { QueryClientProvider, type QueryClient } from '@tanstack/react-query';
import { RouterProvider } from '@tanstack/react-router';
import { App as AntdApp, ConfigProvider } from 'antd';
import idID from 'antd/locale/id_ID';
import { useState } from 'react';

import { createAppRouter } from './router';

interface AppProps {
  queryClient: QueryClient;
}

export function App({ queryClient }: AppProps) {
  const [router] = useState(() => createAppRouter(queryClient));
  return (
    <ConfigProvider locale={idID}>
      <AntdApp>
        <QueryClientProvider client={queryClient}>
          <RouterProvider router={router} />
        </QueryClientProvider>
      </AntdApp>
    </ConfigProvider>
  );
}
