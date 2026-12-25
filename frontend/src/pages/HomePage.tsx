import { PlusIcon } from '@phosphor-icons/react/dist/csr/Plus';

import { AgingSummary } from '../components/AgingSummary';
import { ButtonLink } from '../components/ButtonLink';
import { CashPosition } from '../components/CashPosition';
import { HomeLinks } from '../components/HomeLinks';
import { HomeParts } from '../components/HomeSection';
import { Page } from '../components/Page';
import { PendingWork } from '../components/PendingWork';
import { useMe } from '../hooks/useAuth';
import { readsWork } from '../hooks/usePendingWork';
import { messages } from '../lib/messages';
import { can, canAny, receivablesAgingPermissions } from '../lib/permissions';
import { salesInvoices } from '../lib/sourceDocuments';

/** Beranda: what the company has and what waits, each part only for who may read its source. */
export function HomePage() {
  const me = useMe().data;
  if (me === undefined) {
    return null;
  }
  const cash = can(me, 'cash_account.read');
  const work = readsWork(me);
  const aging = canAny(me, receivablesAgingPermissions);
  return (
    <Page
      title={messages.nav.home}
      actions={
        can(me, 'sales_invoice.create') ? (
          <ButtonLink {...salesInvoices.routes.create} primary icon={<PlusIcon aria-hidden />}>
            {messages.salesInvoices.create}
          </ButtonLink>
        ) : undefined
      }
      band={cash ? <CashPosition ledger={can(me, 'journal_entry.read')} /> : undefined}
    >
      {cash || work || aging ? (
        <HomeParts>
          {work && <PendingWork me={me} />}
          {aging && <AgingSummary />}
        </HomeParts>
      ) : (
        <HomeLinks me={me} />
      )}
    </Page>
  );
}
