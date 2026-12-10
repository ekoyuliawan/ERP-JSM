import { z } from 'zod';

// Only same-origin paths may be used as a post-login destination, so /login cannot be
// turned into an open redirect (`//evil.example`, `/\evil.example` and absolute URLs all
// resolve to another origin).
export const internalPath = z
  .string()
  .refine(
    (path) =>
      path.startsWith('/') &&
      new URL(path, window.location.origin).origin === window.location.origin,
  );

export const loginSearchSchema = z.object({
  redirect: internalPath.optional().catch(undefined),
});
