import { Outlet, useRouterState } from '@tanstack/react-router';
import { App, ConfigProvider } from 'antd';

import { findPage, navModules } from '../lib/navigation';
import { PageTitle } from './PageTitle';

/**
 * Printed pages keep AntD's own look, not the application's theme: what fits on a sheet, and
 * where it breaks, stays as it was.
 */
export function PrintSurface() {
  // A printed page's path is that of the page it prints, under /print.
  const printed = useRouterState({
    select: (state) => state.location.pathname.replace(/^\/print/, ''),
  });
  return (
    <ConfigProvider theme={{ inherit: false }} variant="outlined">
      <App>
        <PageTitle name={findPage(navModules, printed)?.page.label}>
          <Outlet />
        </PageTitle>
      </App>
    </ConfigProvider>
  );
}
