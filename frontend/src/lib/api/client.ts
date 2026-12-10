import createClient from 'openapi-fetch';

import type { components, paths } from './schema';

export type Health = components['schemas']['Health'];

// The SPA is always served from the same origin as the API (ADR 0002 / ADR 0006).
// `fetch` is resolved per request rather than captured at import time, so interceptors
// installed later (MSW in tests) see every call.
export const api = createClient<paths>({
  baseUrl: window.location.origin,
  fetch: (request) => globalThis.fetch(request),
});
