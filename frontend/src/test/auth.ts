import { http } from './server';

export const admin = { id: '0190f1d2-7a3b-7c4d-8e5f-6a7b8c9d0e1f', email: 'admin@jsm.co.id' };

export const signedIn = http.get('/api/v1/me', ({ response }) => response(200).json(admin));

export const unauthenticated = {
  type: 'about:blank',
  title: 'Unauthorized',
  status: 401,
  code: 'UNAUTHENTICATED',
} as const;

export const signedOut = http.get('/api/v1/me', ({ response }) =>
  response(401).json(unauthenticated),
);

export const healthy = http.get('/healthz', ({ response }) =>
  response(200).json({ status: 'ok', database: 'ok' }),
);
