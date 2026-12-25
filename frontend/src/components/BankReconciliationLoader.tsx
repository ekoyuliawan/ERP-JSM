import type { ReactNode } from 'react';

import { useMe } from '../hooks/useAuth';
import { useBankReconciliation } from '../hooks/useBankReconciliations';
import { useLoadFailure } from '../hooks/useLoadFailure';
import type { BankReconciliation, Me } from '../lib/api/client';
import { PermissionDeniedError } from '../lib/api/errors';
import { messages } from '../lib/messages';
import { documentFailure } from '../lib/queryState';
import { Forbidden } from './Forbidden';
import type { Retriable } from './LoadFailed';
import { RequirePermission } from './RequirePermission';

const text = messages.bankReconciliations;

/** Why a reconciliation could not be loaded, and what Coba lagi loads. */
export interface LoadFailure {
  message: string;
  retry: readonly Retriable[];
}

interface BankReconciliationLoaderProps {
  id: string;
  /** What stands while there is nothing to show: it is loading, or `failure` says why it cannot be. */
  fallback: (failure: LoadFailure | undefined) => ReactNode;
  /** The loaded reconciliation, with why it could not be loaded again, if it could not. */
  children: (
    reconciliation: BankReconciliation,
    me: Me,
    reloadFailure: LoadFailure | undefined,
  ) => ReactNode;
}

/** Reads a reconciliation for whoever may read them, and shows why when it cannot be shown. */
export function BankReconciliationLoader(props: BankReconciliationLoaderProps) {
  return (
    <RequirePermission permission="bank_reconciliation.read">
      <Loaded {...props} />
    </RequirePermission>
  );
}

function Loaded({ id, fallback, children }: BankReconciliationLoaderProps) {
  const query = useBankReconciliation(id);
  const me = useMe();
  const error = useLoadFailure(query);
  if (query.error instanceof PermissionDeniedError) {
    return <Forbidden />;
  }
  const failure = error === null ? undefined : documentFailure(error, query, text);
  if (query.data === undefined || me.data === undefined) {
    return fallback(failure);
  }
  return children(query.data, me.data, failure);
}
