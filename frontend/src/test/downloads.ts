import { onTestFinished, vi } from 'vitest';

/**
 * Records the filename of every file the app saves, in place of the browser's download.
 * jsdom has no object URLs, so they are stubbed until the test ends.
 */
export function captureDownloads(): string[] {
  const saved: string[] = [];
  const created = vi.fn(() => 'blob:report');
  const revoked = vi.fn(() => undefined);
  Object.defineProperty(URL, 'createObjectURL', {
    configurable: true,
    writable: true,
    value: created,
  });
  Object.defineProperty(URL, 'revokeObjectURL', {
    configurable: true,
    writable: true,
    value: revoked,
  });
  const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    saved.push(this.download);
  });
  onTestFinished(() => {
    click.mockRestore();
  });
  return saved;
}

/** An xlsx response the server would send, named filename. */
export function xlsxResponse(filename: string): Response {
  return new Response(new Blob(['xlsx']), {
    headers: {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename="${filename}"`,
    },
  });
}
