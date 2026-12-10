import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { messages } from '../lib/messages';
import { signedIn } from '../test/auth';
import { http, server } from '../test/server';
import { renderApp } from '../test/renderApp';

describe('halaman status sistem', () => {
  it('menampilkan aplikasi dan database sehat', async () => {
    server.use(
      signedIn,
      http.get('/healthz', ({ response }) => response(200).json({ status: 'ok', database: 'ok' })),
    );

    renderApp('/');

    expect(await screen.findByText(messages.health.healthy)).toBeInTheDocument();
    expect(screen.getByTestId('health-database')).toHaveTextContent(messages.health.statusLabel.ok);
  });

  it('menampilkan database tidak terjangkau saat API membalas 503', async () => {
    server.use(
      signedIn,
      http.get('/healthz', ({ response }) =>
        response(503).json({ status: 'ok', database: 'unavailable' }),
      ),
    );

    renderApp('/');

    expect(await screen.findByText(messages.health.unhealthy)).toBeInTheDocument();
    expect(screen.getByTestId('health-database')).toHaveTextContent(
      messages.health.statusLabel.unavailable,
    );
    expect(screen.getByTestId('health-application')).toHaveTextContent(
      messages.health.statusLabel.ok,
    );
  });

  it('menampilkan pesan gagal saat backend tidak dapat dihubungi', async () => {
    server.use(
      signedIn,
      http.get('/healthz', () => Response.error()),
    );

    renderApp('/');

    expect(await screen.findByText(messages.health.unreachable)).toBeInTheDocument();
  });
});
