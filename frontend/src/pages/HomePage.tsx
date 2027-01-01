import { PlusIcon } from '@phosphor-icons/react/dist/csr/Plus';
import { useMemo } from 'react';

import { AgingSummary } from '../components/AgingSummary';
import { CashPosition } from '../components/CashPosition';
import { DuePayables } from '../components/DuePayables';
import { Held } from '../components/Held';
import { HomeLinks } from '../components/HomeLinks';
import { HomeColumns } from '../components/HomeSection';
import { MoreActions } from '../components/MoreActions';
import { OverdueInvoices, overdueShown } from '../components/OverdueInvoices';
import { Page } from '../components/Page';
import { usePageHelp } from '../hooks/useScreenShortcuts';
import { PendingWork } from '../components/PendingWork';
import { useMe } from '../hooks/useAuth';
import { useEveryCashAccount } from '../hooks/useCashAccounts';
import { answered, useHasArrived } from '../hooks/useHasArrived';
import { usePayablesAging, useReceivablesAging } from '../hooks/useReports';
import { useOverdueSalesInvoices } from '../hooks/useSalesInvoices';
import {
  approvesWork,
  documentsInMenuOrder,
  readsWork,
  usePendingWork,
} from '../hooks/usePendingWork';
import type { Me } from '../lib/api/client';
import { today } from '../lib/dates';
import { messages } from '../lib/messages';
import { navModules } from '../lib/navigation';
import {
  can,
  canAny,
  payablesAgingPermissions,
  receivablesAgingPermissions,
} from '../lib/permissions';
import { documentPermission } from '../lib/sourceDocuments';

/** The one button of Beranda: a new document of any kind the User may make. */
function CreateDocument({ me }: { me: Me }) {
  return (
    <MoreActions
      primary
      icon={<PlusIcon aria-hidden />}
      label={messages.home.createDocument}
      actions={documentsInMenuOrder
        .filter((document) => can(me, documentPermission(document, 'create')))
        .map((document) => ({
          key: document.type,
          label: document.label,
          link: document.routes.create,
          // The module whose list it is in.
          group: navModules.find(({ pages }) =>
            pages.some(({ to }) => to.to === document.routes.list.to),
          )?.label,
        }))}
    />
  );
}

/** Beranda: what the company has and what waits, each part only for who may read its source. */
export function HomePage() {
  const me = useMe().data;
  const waiting = me !== undefined && readsWork(me);
  const approves = me !== undefined && approvesWork(me);
  const creates =
    me !== undefined &&
    documentsInMenuOrder.some((document) => can(me, documentPermission(document, 'create')));
  const figures =
    me !== undefined &&
    (can(me, 'cash_account.read') ||
      canAny(me, receivablesAgingPermissions) ||
      canAny(me, payablesAgingPermissions));
  const help = useMemo(() => {
    const asked = messages.help.home;
    return [
      ...(waiting ? [asked.waiting] : []),
      ...(approves ? [asked.approve] : []),
      ...(creates ? [asked.create] : []),
      ...(figures ? [asked.figures] : []),
    ];
  }, [waiting, approves, creates, figures]);
  usePageHelp(help);
  if (me === undefined) {
    return null;
  }
  return (
    <Page title={messages.nav.home} actions={<CreateDocument me={me} />} paper={false}>
      <HomeContent me={me} />
    </Page>
  );
}

/**
 * What Beranda is made of that comes from the server: each part is asked for here too, so that all
 * of them are shown together once each is answered or has failed (#750).
 */
function useHomeAnswered(me: Me): boolean {
  const cash = can(me, 'cash_account.read');
  const overdue = can(me, 'sales_invoice.read');
  const receivables = canAny(me, receivablesAgingPermissions);
  const payables = canAny(me, payablesAgingPermissions);
  const asOf = today();
  const parts = [
    [cash, useEveryCashAccount({ enabled: cash })],
    [overdue, useOverdueSalesInvoices(overdueShown, { enabled: overdue })],
    [receivables, useReceivablesAging({ as_of: asOf }, { enabled: receivables })],
    [payables, usePayablesAging({ as_of: asOf }, { enabled: payables })],
  ] as const;
  const { loading } = usePendingWork(me);
  return !loading && parts.every(([asked, query]) => !asked || answered(query));
}

function HomeContent({ me }: { me: Me }) {
  const arrived = useHasArrived(useHomeAnswered(me));
  const cash = can(me, 'cash_account.read');
  const work = readsWork(me);
  const overdue = can(me, 'sales_invoice.read');
  const receivables = canAny(me, receivablesAgingPermissions);
  const payables = canAny(me, payablesAgingPermissions);
  return (
    <Held held={!arrived}>
      {cash && <CashPosition ledger={can(me, 'journal_entry.read')} />}
      {work || overdue || receivables || payables ? (
        <HomeColumns
          wide={
            <>
              {overdue && <OverdueInvoices />}
              {(receivables || payables) && (
                <AgingSummary receivables={receivables} payables={payables} />
              )}
            </>
          }
          narrow={
            <>
              {work && <PendingWork me={me} />}
              {payables && <DuePayables />}
            </>
          }
        />
      ) : (
        !cash && <HomeLinks me={me} />
      )}
    </Held>
  );
}
