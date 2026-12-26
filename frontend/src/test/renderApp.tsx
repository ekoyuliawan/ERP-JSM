import { render } from '@testing-library/react';

import { App } from '../App';
import { createAppRuntime } from '../appRuntime';

interface RenderAppOptions {
  // How long cached data counts as fresh; raise it to prove a change invalidates what it affects.
  staleTime?: number | undefined;
  // Off unless a test is about which failures are asked again.
  retry?: number | false;
}

export function renderApp(path = '/', { staleTime, retry = false }: RenderAppOptions = {}) {
  window.history.pushState({}, '', path);
  const runtime = createAppRuntime({ retry, staleTime });
  return { ...render(<App runtime={runtime} />), ...runtime };
}
