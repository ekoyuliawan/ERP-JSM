import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';

import { useMe } from '../hooks/useAuth';
import { can } from '../lib/permissions';
import type { DocumentPage } from '../lib/sourceDocuments';

/**
 * The number of another document: a link to its page for a User who may open it, and words for one
 * who may not, rather than a link that ends on 403.
 */
export function DocumentNumber({
  page,
  className,
  children,
}: {
  page: DocumentPage;
  className?: string | undefined;
  children: ReactNode;
}) {
  const me = useMe();
  if (me.data !== undefined && can(me.data, page.permission)) {
    return (
      <Link {...page.link} {...(className !== undefined && { className })}>
        {children}
      </Link>
    );
  }
  return className === undefined ? children : <span className={className}>{children}</span>;
}
