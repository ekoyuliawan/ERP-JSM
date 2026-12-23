import { Outlet } from '@tanstack/react-router';
import { App, ConfigProvider } from 'antd';

/**
 * Printed pages keep AntD's own look, not the application's theme: what fits on a sheet, and
 * where it breaks, stays as it was.
 */
export function PrintSurface() {
  return (
    <ConfigProvider theme={{ inherit: false }} variant="outlined">
      <App>
        <Outlet />
      </App>
    </ConfigProvider>
  );
}
