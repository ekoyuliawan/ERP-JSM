import { Link } from '@tanstack/react-router';
import { useState } from 'react';

import type { Me } from '../lib/api/client';
import { companyLogoUrl } from '../lib/companyLogo';
import { whenFollowedHere } from '../lib/followedHere';
import { companyInitials } from '../lib/initials';
import { messages } from '../lib/messages';
import { homePage } from '../lib/navigation';
import styles from './BrandLink.module.css';

interface BrandLinkProps {
  company: Me['company'];
  /** Told when the link is followed in this tab. */
  onFollow: () => void;
}

/** The company's own logo, or its initials while it has none that can be shown; leads to Beranda. */
export function BrandLink({ company, onFollow }: BrandLinkProps) {
  // The version that could not be loaded; a logo uploaded after it is tried again.
  const [failed, setFailed] = useState<string>();
  const version = company.logo_version === failed ? undefined : company.logo_version;
  return (
    <Link
      {...homePage.to}
      className={styles.brand}
      aria-label={messages.nav.toHome(messages.appName)}
      title={company.legal_name}
      onClick={whenFollowedHere(onFollow)}
    >
      {version === undefined ? (
        <span data-initials={companyInitials(company.legal_name)} />
      ) : (
        <img
          src={companyLogoUrl(version)}
          alt=""
          className={styles.logo}
          onError={() => {
            setFailed(version);
          }}
        />
      )}
    </Link>
  );
}
