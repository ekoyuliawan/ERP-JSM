import { QueryClientProvider } from '@tanstack/react-query';
import { RouterProvider } from '@tanstack/react-router';
import { App as AntdApp, ConfigProvider } from 'antd';
import idID from 'antd/locale/id_ID';

import type { AppRuntime } from './appRuntime';
import { contentTheme } from './theme';

interface AppProps {
  runtime: AppRuntime;
}

export function App({ runtime }: AppProps) {
  return (
    <ConfigProvider
      locale={idID}
      theme={contentTheme}
      variant="underlined"
      // A page title in the larger serif turns to a second line instead of being cut off.
      card={{ styles: { title: { whiteSpace: 'normal' } } }}
    >
      <AntdApp className="app-theme">
        <QueryClientProvider client={runtime.queryClient}>
          <RouterProvider router={runtime.router} />
        </QueryClientProvider>
      </AntdApp>
    </ConfigProvider>
  );
}
