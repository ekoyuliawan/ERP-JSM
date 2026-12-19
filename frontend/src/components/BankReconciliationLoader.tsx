import { Alert, Flex, Spin } from 'antd';
import type { ReactNode } from 'react';

import { useMe } from '../hooks/useAuth';
import { useBankReconciliation } from '../hooks/useBankReconciliations';
import type { BankReconciliation, Me } from '../lib/api/client';
import { NotFoundError, PermissionDeniedError } from '../lib/api/errors';
import { messages } from '../lib/messages';
import { Forbidden } from './Forbidden';
import { RequirePermission } from './RequirePermission';

const text = messages.bankReconciliations;

interface BankReconciliationLoaderProps {
  id: string;
  children: (reconciliation: BankReconciliation, me: Me) => ReactNode;
}

/** Reads a reconciliation for whoever may read them, and shows why when it cannot be shown. */
export function BankReconciliationLoader({ id, children }: BankReconciliationLoaderProps) {
  return (
    <RequirePermission permission="bank_reconciliation.read">
      <Loaded id={id}>{children}</Loaded>
    </RequirePermission>
  );
}

function Loaded({ id, children }: BankReconciliationLoaderProps) {
  const query = useBankReconciliation(id);
  const me = useMe();
  if (query.error instanceof PermissionDeniedError) {
    return <Forbidden />;
  }
  if (query.isError) {
    return (
      <Alert
        type="error"
        showIcon
        title={query.error instanceof NotFoundError ? text.notFound : text.loadFailed}
      />
    );
  }
  if (query.data === undefined || me.data === undefined) {
    return (
      <Flex justify="center">
        <Spin />
      </Flex>
    );
  }
  return children(query.data, me.data);
}
