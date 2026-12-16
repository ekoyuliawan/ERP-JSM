// Production code may not import test support, so the tests gate (scripts/check-tests.mjs)
// can take every file under src/test as test support.
// want: no-restricted-imports
import { renderApp } from '../test/renderApp';

export const seed = renderApp;
