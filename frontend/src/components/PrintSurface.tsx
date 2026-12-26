import { Outlet, useRouterState } from '@tanstack/react-router';
import { App, ConfigProvider } from 'antd';

import { useMe } from '../hooks/useAuth';
import { useLoadFailure } from '../hooks/useLoadFailure';
import { useSignOut } from '../hooks/useSignOut';
import { UnauthenticatedError } from '../lib/api/client';
import { messages } from '../lib/messages';
import { findPage, navModules } from '../lib/navigation';
import { ForcedPasswordChange } from './ForcedPasswordChange';
import { LoadFailed } from './LoadFailed';
import { PageTitle } from './PageTitle';
import { PrintedLoading, PrintedNotice } from './PrintedPage';

/**
 * Printed pages keep AntD's own look, not the application's theme: what fits on a sheet, and
 * where it breaks, stays as it was.
 */
export function PrintSurface() {
  // A printed page's path is that of the page it prints, under /print.
  const printed = useRouterState({
    select: (state) => state.location.pathname.replace(/^\/print/, ''),
  });
  const label = findPage(navModules, printed)?.page.label;
  const title = label ?? messages.reports.print;
  // Every print reads the Session first, and shows nothing without it.
  const me = useMe();
  const failure = useLoadFailure(me);
  const signOut = useSignOut();
  // A lost Session is not a failure to show: the User is on the way to /login.
  const failed = failure !== null && !(failure instanceof UnauthenticatedError);
  const waiting = failed ? (
    <PrintedNotice title={title}>
      <LoadFailed message={messages.printLoadFailed} retry={[me]} />
    </PrintedNotice>
  ) : (
    <PrintedLoading title={title} />
  );
  if (me.data?.must_change_password === true) {
    return <ForcedPasswordChange onLogout={signOut} />;
  }
  return (
    <ConfigProvider theme={{ inherit: false }} variant="outlined">
      <App>
        <PageTitle name={label}>
          {/* Where the focus lands when a Coba lagi that held it is gone. */}
          <main tabIndex={-1}>{me.data === undefined ? waiting : <Outlet />}</main>
        </PageTitle>
      </App>
    </ConfigProvider>
  );
}
