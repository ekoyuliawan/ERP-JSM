import { render } from '@testing-library/react';

import { App } from '../App';
import { createAppQueryClient } from '../lib/queryClient';

export function renderApp(path = '/') {
  window.history.pushState({}, '', path);
  const queryClient = createAppQueryClient({ retry: false });
  return render(<App queryClient={queryClient} />);
}
