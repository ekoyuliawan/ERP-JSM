import { useContext, useEffect } from 'react';

import { PageSubjectContext } from '../lib/pageSubject';

/** Names the tab after what the page shows rather than the page of the menu it belongs to. */
export function usePageSubject(subject: string): void {
  const setSubject = useContext(PageSubjectContext);
  useEffect(() => {
    setSubject(subject);
    return () => {
      setSubject(undefined);
    };
  }, [setSubject, subject]);
}
