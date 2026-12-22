import {
  AppstoreOutlined,
  ApartmentOutlined,
  AuditOutlined,
  BankOutlined,
  BookOutlined,
  CalculatorOutlined,
  CalendarOutlined,
  ClockCircleOutlined,
  ClusterOutlined,
  DollarOutlined,
  DashboardOutlined,
  ExportOutlined,
  FileDoneOutlined,
  FileSearchOutlined,
  FileTextOutlined,
  HourglassOutlined,
  ImportOutlined,
  LineChartOutlined,
  LinkOutlined,
  LogoutOutlined,
  PercentageOutlined,
  RollbackOutlined,
  SafetyCertificateOutlined,
  SettingOutlined,
  SwapOutlined,
  TeamOutlined,
  UserOutlined,
  WalletOutlined,
} from '@ant-design/icons';
import { Link, Outlet, useNavigate, useRouterState } from '@tanstack/react-router';
import {
  Button,
  Dropdown,
  Flex,
  Layout,
  Menu,
  Spin,
  Typography,
  theme,
  type MenuProps,
} from 'antd';

import { useLogout, useMe } from '../hooks/useAuth';
import type { Me } from '../lib/api/client';
import { messages } from '../lib/messages';
import { can, canAny, receivablesAgingPermissions } from '../lib/permissions';

// Wide enough for the longest entry label without truncation.
const sidebarWidth = 240;

type MenuItems = NonNullable<MenuProps['items']>;

// Entries the User has no Permission for are left out, not shown disabled.
function navigationItems(me: Me): MenuItems {
  const items: MenuItems = [
    {
      key: '/',
      icon: <DashboardOutlined aria-hidden />,
      label: <Link to="/">{messages.nav.health}</Link>,
    },
  ];
  if (can(me, 'company_settings.read')) {
    items.push({
      key: '/settings/company',
      icon: <SettingOutlined aria-hidden />,
      label: <Link to="/settings/company">{messages.nav.companySettings}</Link>,
    });
  }
  // Grouped modules come after the ungrouped entries, so no entry looks like part of a group.
  const sales: MenuItems = [];
  if (can(me, 'customer.read')) {
    sales.push({
      key: '/sales/customers',
      icon: <TeamOutlined aria-hidden />,
      label: <Link to="/sales/customers">{messages.nav.customers}</Link>,
    });
  }
  if (can(me, 'payment_term.read')) {
    sales.push({
      key: '/sales/payment-terms',
      icon: <ClockCircleOutlined aria-hidden />,
      label: <Link to="/sales/payment-terms">{messages.nav.paymentTerms}</Link>,
    });
  }
  if (can(me, 'item.read')) {
    sales.push({
      key: '/sales/items',
      icon: <AppstoreOutlined aria-hidden />,
      label: <Link to="/sales/items">{messages.nav.items}</Link>,
    });
  }
  if (can(me, 'sales_invoice.read')) {
    sales.push({
      key: '/sales/invoices',
      icon: <FileTextOutlined aria-hidden />,
      label: <Link to="/sales/invoices">{messages.nav.salesInvoices}</Link>,
    });
  }
  if (can(me, 'opening_receivable.read')) {
    sales.push({
      key: '/sales/opening-receivables',
      icon: <AuditOutlined aria-hidden />,
      label: <Link to="/sales/opening-receivables">{messages.nav.openingReceivables}</Link>,
    });
  }
  if (can(me, 'customer_payment.read')) {
    sales.push({
      key: '/sales/customer-payments',
      icon: <DollarOutlined aria-hidden />,
      label: <Link to="/sales/customer-payments">{messages.nav.customerPayments}</Link>,
    });
  }
  if (can(me, 'customer_refund.read')) {
    sales.push({
      key: '/sales/customer-refunds',
      icon: <WalletOutlined aria-hidden />,
      label: <Link to="/sales/customer-refunds">{messages.nav.customerRefunds}</Link>,
    });
  }
  if (can(me, 'credit_note.read')) {
    sales.push({
      key: '/sales/credit-notes',
      icon: <RollbackOutlined aria-hidden />,
      label: <Link to="/sales/credit-notes">{messages.nav.creditNotes}</Link>,
    });
  }
  if (can(me, 'withholding_certificate.read')) {
    sales.push({
      key: '/sales/withholding-certificates',
      icon: <SafetyCertificateOutlined aria-hidden />,
      label: (
        <Link to="/sales/withholding-certificates">{messages.nav.withholdingCertificates}</Link>
      ),
    });
  }
  if (sales.length > 0) {
    items.push({ type: 'group', key: 'sales', label: messages.nav.sales, children: sales });
  }
  const finance: MenuItems = [];
  if (can(me, 'account.read')) {
    finance.push({
      key: '/finance/accounts',
      icon: <ApartmentOutlined aria-hidden />,
      label: <Link to="/finance/accounts">{messages.nav.chartOfAccounts}</Link>,
    });
  }
  if (can(me, 'cost_center.read')) {
    finance.push({
      key: '/finance/cost-centers',
      icon: <ClusterOutlined aria-hidden />,
      label: <Link to="/finance/cost-centers">{messages.nav.costCenters}</Link>,
    });
  }
  if (can(me, 'tax_code.read')) {
    finance.push({
      key: '/finance/tax-codes',
      icon: <PercentageOutlined aria-hidden />,
      label: <Link to="/finance/tax-codes">{messages.nav.taxCodes}</Link>,
    });
  }
  if (can(me, 'fiscal_period.read')) {
    finance.push({
      key: '/finance/fiscal-years',
      icon: <CalendarOutlined aria-hidden />,
      label: <Link to="/finance/fiscal-years">{messages.nav.fiscalYears}</Link>,
    });
  }
  if (can(me, 'manual_journal.read')) {
    finance.push({
      key: '/finance/manual-journals',
      icon: <BookOutlined aria-hidden />,
      label: <Link to="/finance/manual-journals">{messages.nav.manualJournals}</Link>,
    });
  }
  if (can(me, 'account_mapping.read')) {
    finance.push({
      key: '/finance/account-mappings',
      icon: <LinkOutlined aria-hidden />,
      label: <Link to="/finance/account-mappings">{messages.nav.accountMappings}</Link>,
    });
  }
  // A group with no entry the User may open is left out altogether.
  if (finance.length > 0) {
    items.push({ type: 'group', key: 'finance', label: messages.nav.finance, children: finance });
  }
  const cashAndBank: MenuItems = [];
  if (can(me, 'cash_account.read')) {
    cashAndBank.push({
      key: '/cash-bank/accounts',
      icon: <BankOutlined aria-hidden />,
      label: <Link to="/cash-bank/accounts">{messages.nav.cashAccounts}</Link>,
    });
  }
  if (can(me, 'cash_disbursement.read')) {
    cashAndBank.push({
      key: '/cash-bank/disbursements',
      icon: <ExportOutlined aria-hidden />,
      label: <Link to="/cash-bank/disbursements">{messages.nav.cashDisbursements}</Link>,
    });
  }
  if (can(me, 'cash_receipt.read')) {
    cashAndBank.push({
      key: '/cash-bank/receipts',
      icon: <ImportOutlined aria-hidden />,
      label: <Link to="/cash-bank/receipts">{messages.nav.cashReceipts}</Link>,
    });
  }
  if (can(me, 'cash_transfer.read')) {
    cashAndBank.push({
      key: '/cash-bank/transfers',
      icon: <SwapOutlined aria-hidden />,
      label: <Link to="/cash-bank/transfers">{messages.nav.cashTransfers}</Link>,
    });
  }
  if (can(me, 'bank_reconciliation.read')) {
    cashAndBank.push({
      key: '/cash-bank/reconciliations',
      icon: <FileDoneOutlined aria-hidden />,
      label: <Link to="/cash-bank/reconciliations">{messages.nav.bankReconciliations}</Link>,
    });
  }
  if (cashAndBank.length > 0) {
    items.push({
      type: 'group',
      key: 'cash-bank',
      label: messages.nav.cashAndBank,
      children: cashAndBank,
    });
  }
  const reports: MenuItems = [];
  if (can(me, 'financial_report.read')) {
    reports.push(
      {
        key: '/finance/profit-and-loss',
        icon: <LineChartOutlined aria-hidden />,
        label: <Link to="/finance/profit-and-loss">{messages.nav.profitAndLoss}</Link>,
      },
      {
        key: '/finance/balance-sheet',
        icon: <BankOutlined aria-hidden />,
        label: <Link to="/finance/balance-sheet">{messages.nav.balanceSheet}</Link>,
      },
    );
  }
  if (can(me, 'journal_entry.read')) {
    reports.push(
      {
        key: '/finance/trial-balance',
        icon: <CalculatorOutlined aria-hidden />,
        label: <Link to="/finance/trial-balance">{messages.nav.trialBalance}</Link>,
      },
      {
        key: '/finance/general-ledger',
        icon: <FileSearchOutlined aria-hidden />,
        label: <Link to="/finance/general-ledger">{messages.nav.generalLedger}</Link>,
      },
    );
  }
  if (canAny(me, receivablesAgingPermissions)) {
    reports.push({
      key: '/sales/receivables-aging',
      icon: <HourglassOutlined aria-hidden />,
      label: <Link to="/sales/receivables-aging">{messages.nav.receivablesAging}</Link>,
    });
  }
  if (reports.length > 0) {
    items.push({ type: 'group', key: 'reports', label: messages.nav.reports, children: reports });
  }
  return items;
}

/** The menu entry a page belongs to: its own, or the entry its path is nested under. */
function selectedKey(pathname: string): string {
  const section = /^\/(?:finance|cash-bank)\/[^/]+/.exec(pathname);
  return section?.[0] ?? pathname;
}

export function AppShell() {
  const { token } = theme.useToken();
  const me = useMe();
  const logout = useLogout();
  const navigate = useNavigate();
  const pathname = useRouterState({ select: (state) => state.location.pathname });

  if (me.data === undefined) {
    return (
      <Flex justify="center" align="center" style={{ minHeight: '100vh' }}>
        <Spin />
      </Flex>
    );
  }

  const handleLogout = () => {
    logout.mutate(undefined, {
      onSuccess: () => {
        // No question about unsaved input: the Session it would be saved with has ended.
        void navigate({ to: '/login', ignoreBlocker: true });
      },
    });
  };

  return (
    <Layout style={{ minHeight: '100vh' }}>
      <Layout.Header
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          background: token.colorBgContainer,
        }}
      >
        <Typography.Text strong>{messages.appName}</Typography.Text>
        <Dropdown
          trigger={['click']}
          menu={{
            items: [
              {
                key: 'logout',
                icon: <LogoutOutlined />,
                label: messages.auth.logout,
                onClick: handleLogout,
              },
            ],
          }}
        >
          <Button type="text" icon={<UserOutlined />}>
            {me.data.email}
          </Button>
        </Dropdown>
      </Layout.Header>
      <Layout>
        <Layout.Sider theme="light" width={sidebarWidth} breakpoint="lg" collapsedWidth={0}>
          <Menu
            mode="inline"
            selectedKeys={[selectedKey(pathname)]}
            items={navigationItems(me.data)}
          />
        </Layout.Sider>
        {/* Focusable so a page can keep the focus here when what held it leaves it. */}
        <Layout.Content tabIndex={-1} style={{ padding: token.paddingLG, outline: 'none' }}>
          <Outlet />
        </Layout.Content>
      </Layout>
    </Layout>
  );
}
