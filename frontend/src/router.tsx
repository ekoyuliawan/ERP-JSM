import type { QueryClient } from '@tanstack/react-query';
import {
  Outlet,
  createRootRouteWithContext,
  createRoute,
  createRouter,
  stripSearchParams,
} from '@tanstack/react-router';

import { AppShell } from './components/AppShell';
import { costCenterSearchDefaults, costCenterSearchSchema } from './lib/costCenterSearch';
import { fiscalYearSearchDefaults, fiscalYearSearchSchema } from './lib/fiscalYearSearch';
import { loginSearchSchema } from './lib/redirect';
import { ChartOfAccountsPage } from './pages/ChartOfAccountsPage';
import { CompanySettingsPage } from './pages/CompanySettingsPage';
import { CostCentersPage } from './pages/CostCentersPage';
import { FiscalYearsPage } from './pages/FiscalYearsPage';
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

const costCentersRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/finance/cost-centers',
  validateSearch: costCenterSearchSchema,
  search: { middlewares: [stripSearchParams(costCenterSearchDefaults)] },
  component: CostCentersPage,
});

const fiscalYearsRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/finance/fiscal-years',
  validateSearch: fiscalYearSearchSchema,
  search: { middlewares: [stripSearchParams(fiscalYearSearchDefaults)] },
  component: FiscalYearsPage,
});

const routeTree = rootRoute.addChildren([
  loginRoute,
  shellRoute.addChildren([
    indexRoute,
    companySettingsRoute,
    chartOfAccountsRoute,
    costCentersRoute,
    fiscalYearsRoute,
  ]),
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
