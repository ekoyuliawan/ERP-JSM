import { type ReactNode, useState } from 'react';

import { tabTitle } from '../lib/navigation';
import { PageSubjectContext } from '../lib/pageSubject';

/**
 * The title of the browser's tab for what is inside: what the page itself shows (usePageSubject),
 * or the name its menu entry has.
 */
export function PageTitle({ name, children }: { name: string | undefined; children: ReactNode }) {
  const [subject, setSubject] = useState<string>();
  return (
    <PageSubjectContext value={setSubject}>
      <title>{tabTitle(subject ?? name)}</title>
      {children}
    </PageSubjectContext>
  );
}
