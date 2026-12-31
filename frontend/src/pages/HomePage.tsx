import { PlusIcon } from '@phosphor-icons/react/dist/csr/Plus';
import { useMemo } from 'react';

import { AgingSummary } from '../components/AgingSummary';
import { CashPosition } from '../components/CashPosition';
import { DuePayables } from '../components/DuePayables';
import { HomeLinks } from '../components/HomeLinks';
import { HomeColumns } from '../components/HomeSection';
import { MoreActions } from '../components/MoreActions';
import { OverdueInvoices } from '../components/OverdueInvoices';
import { Page } from '../components/Page';
import { usePageHelp } from '../hooks/useScreenShortcuts';
import { PendingWork } from '../components/PendingWork';
import { useMe } from '../hooks/useAuth';
import { documentsInMenuOrder, readsWork } from '../hooks/usePendingWork';
import type { Me } from '../lib/api/client';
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
  const approves =
    me !== undefined &&
    documentsInMenuOrder.some(
      (document) =>
        can(me, documentPermission(document, 'read')) &&
        can(me, documentPermission(document, 'approve')),
    );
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
  const cash = can(me, 'cash_account.read');
  const work = readsWork(me);
  const overdue = can(me, 'sales_invoice.read');
  const receivables = canAny(me, receivablesAgingPermissions);
  const payables = canAny(me, payablesAgingPermissions);
  return (
    <Page title={messages.nav.home} actions={<CreateDocument me={me} />} paper={false}>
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
    </Page>
  );
}
