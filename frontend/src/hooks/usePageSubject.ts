import { useContext, useEffect } from 'react';

import { PageSubjectContext } from '../lib/pageSubject';

/**
 * Names the tab after what the page shows rather than the page of the menu it belongs to. With
 * nothing to name yet, the tab keeps the page's name.
 */
export function usePageSubject(subject: string | undefined): void {
  const setSubject = useContext(PageSubjectContext);
  useEffect(() => {
    // Or one with nothing to name would take away what another has named, on a page of several.
    if (subject === undefined) {
      return;
    }
    setSubject(subject);
    return () => {
      setSubject(undefined);
    };
  }, [setSubject, subject]);
}
