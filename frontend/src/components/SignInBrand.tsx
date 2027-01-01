import { useState } from 'react';

import { useSignInBrand } from '../hooks/useSignInBrand';
import { signInLogoUrl } from '../lib/companyLogo';
import { messages } from '../lib/messages';
import styles from './SignInBrand.module.css';

/** The logo on a white tile, so that one made for paper shows on purple. */
function Logo({ version }: { version: string }) {
  const [state, setState] = useState<'loading' | 'loaded' | 'failed'>('loading');
  if (state === 'failed') {
    return null;
  }
  return (
    // No tile before its picture: an empty white square says nothing.
    <div className={styles.tile} style={state === 'loading' ? { visibility: 'hidden' } : undefined}>
      <img
        src={signInLogoUrl(version)}
        alt=""
        className={styles.logo}
        onLoad={() => {
          setState('loaded');
        }}
        onError={() => {
          setState('failed');
        }}
      />
    </div>
  );
}

/**
 * The company's logo and name over the application's. It keeps its room while the answer is on its
 * way, and when there is none.
 */
export function SignInBrand() {
  const { data: brand, isPending, failureCount } = useSignInBrand();
  // Under a company's name it would move as that arrives, so it waits for the answer (#750).
  const awaited = isPending && failureCount === 0;
  return (
    <div className={styles.brand}>
      {brand?.logo_version !== undefined && (
        <Logo key={brand.logo_version} version={brand.logo_version} />
      )}
      {brand !== undefined && <p className={styles.company}>{brand.legal_name}</p>}
      <p className={styles.application} style={awaited ? { visibility: 'hidden' } : undefined}>
        {messages.appName}
      </p>
    </div>
  );
}
