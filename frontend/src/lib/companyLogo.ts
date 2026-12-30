/** The most a logo may weigh; the server holds the rule, and this spares sending what it would refuse. */
export const MAX_LOGO_BYTES = 1024 * 1024;

/** How tall the logo is drawn, in the kop and in its preview; its width follows. */
export const LOGO_HEIGHT = 64;

/** The address of the logo at `version`, so a new one is never hidden by a cached one. */
export function companyLogoUrl(version: string): string {
  return `/api/v1/company-settings/logo?v=${encodeURIComponent(version)}`;
}

/** The same picture before there is a Session, at an address of its own. */
export function signInLogoUrl(version: string): string {
  return `/api/v1/sign-in-brand/logo?v=${encodeURIComponent(version)}`;
}
