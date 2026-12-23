import { createContext } from 'react';

/** How the page open now tells PageTitle what it shows, such as one document by its number. */
export const PageSubjectContext = createContext<(subject: string | undefined) => void>(
  () => undefined,
);
