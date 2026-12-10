import { createOpenApiHttp } from 'openapi-msw';
import { setupServer } from 'msw/node';

import type { paths } from '../lib/api/schema';

// Handlers are typed from the OpenAPI contract, so a mock can never drift from the API.
export const http = createOpenApiHttp<paths>({ baseUrl: window.location.origin });

export const server = setupServer();
