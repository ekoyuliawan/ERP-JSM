import type { QueryClient } from '@tanstack/react-query';
import {
  Outlet,
  createRootRouteWithContext,
  createRoute,
  createRouter,
} from '@tanstack/react-router';

import { AppShell } from './components/AppShell';
import { loginSearchSchema } from './lib/redirect';
import { ChartOfAccountsPage } from './pages/ChartOfAccountsPage';
import { CompanySettingsPage } from './pages/CompanySettingsPage';
import { HealthPage } from './pages/HealthPage';
import { LoginPage } from './pages/LoginPage';

export interface RouterContext {
  queryClient: QueryClient;
}

const rootRoute = createRootRouteWithContext<RouterContext>()({
  component: Outlet,
});

const loginRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/login',
  validateSearch: loginSearchSchema,
  component: LoginPage,
});

// Every route under the shell requires a Session; the shell loads /me and a 401 there
// sends the User to /login.
const shellRoute = createRoute({
  getParentRoute: () => rootRoute,
  id: 'shell',
  component: AppShell,
});

const indexRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/',
  component: HealthPage,
});

const companySettingsRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/settings/company',
  component: CompanySettingsPage,
});

const chartOfAccountsRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/finance/accounts',
  component: ChartOfAccountsPage,
});

const routeTree = rootRoute.addChildren([
  loginRoute,
  shellRoute.addChildren([indexRoute, companySettingsRoute, chartOfAccountsRoute]),
]);

export type AppRouter = ReturnType<typeof createAppRouter>;

export function createAppRouter(queryClient: QueryClient) {
  return createRouter({ routeTree, context: { queryClient }, defaultPreloadStaleTime: 0 });
}

declare module '@tanstack/react-router' {
  interface Register {
    router: AppRouter;
  }
}
