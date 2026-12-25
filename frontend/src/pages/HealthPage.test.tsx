import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { messages } from '../lib/messages';
import { healthy, signedIn, signedInAs, warehouseStaff } from '../test/auth';
import { menuEntry } from '../test/menu';
import { http, server } from '../test/server';
import { renderApp } from '../test/renderApp';

describe('halaman status sistem', () => {
  it('menampilkan aplikasi dan database sehat', async () => {
    server.use(
      signedIn,
      http.get('/healthz', ({ response }) => response(200).json({ status: 'ok', database: 'ok' })),
    );

    renderApp('/settings/health');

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

    renderApp('/settings/health');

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

    renderApp('/settings/health');

    expect(await screen.findByText(messages.health.unreachable)).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: messages.health.title })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: messages.retry })).toBeInTheDocument();
  });

  it('ada di menu Pengaturan bagi User tanpa izin apa pun', async () => {
    server.use(signedInAs(warehouseStaff), healthy);
    renderApp('/settings/health');

    const entry = await menuEntry(messages.nav.settings, messages.nav.health);
    expect(entry).toHaveAttribute('href', '/settings/health');
    expect(await screen.findByText(messages.health.healthy)).toBeInTheDocument();
  });
});
