import { render } from '@testing-library/react';

import { App } from '../App';
import { createAppRuntime } from '../appRuntime';

export function renderApp(path = '/') {
  window.history.pushState({}, '', path);
  const runtime = createAppRuntime({ retry: false });
  return { ...render(<App runtime={runtime} />), ...runtime };
}
