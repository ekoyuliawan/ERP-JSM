import { render } from '@testing-library/react';

import { App } from '../App';
import { createAppRuntime } from '../appRuntime';

interface RenderAppOptions {
  // How long cached data counts as fresh; raise it to prove a change invalidates what it affects.
  staleTime?: number | undefined;
}

export function renderApp(path = '/', { staleTime }: RenderAppOptions = {}) {
  window.history.pushState({}, '', path);
  const runtime = createAppRuntime({ retry: false, staleTime });
  return { ...render(<App runtime={runtime} />), ...runtime };
}
