import { HttpResponse } from 'msw';
import { createOpenApiHttp } from 'openapi-msw';
import { setupServer } from 'msw/node';

import type { paths } from '../lib/api/schema';

// Handlers are typed from the OpenAPI contract, so a mock can never drift from the API.
export const http = createOpenApiHttp<paths>({ baseUrl: window.location.origin });

// Every screen without a Session asks whose it is. Unless a test says, it gets no answer it can
// show, so what a test reads there is only what it put there.
const noSignInBrand = http.get('/api/v1/sign-in-brand', ({ response }) =>
  response.untyped(new HttpResponse(null, { status: 500 })),
);

export const server = setupServer(noSignInBrand);
