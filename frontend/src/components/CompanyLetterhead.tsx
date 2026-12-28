import { theme } from 'antd';
import { useState } from 'react';

import type { Me } from '../lib/api/client';
import { companyLogoUrl, LOGO_HEIGHT } from '../lib/companyLogo';
import { messages } from '../lib/messages';

interface CompanyLetterheadProps {
  company: Me['company'];
  /** Told the logo version once its image has loaded, or cannot. */
  onLogoSettled: (version: string) => void;
}

/** The kop of a printed document: the company's logo, name, NPWP, address and contact. */
export function CompanyLetterhead({ company, onLogoSettled }: CompanyLetterheadProps) {
  const { token } = theme.useToken();
  const [failed, setFailed] = useState<string>();
  const version = company.logo_version === failed ? undefined : company.logo_version;
  const lines = (
    <>
      <div style={{ fontSize: token.fontSizeLG, fontWeight: token.fontWeightStrong }}>
        {company.legal_name}
      </div>
      <div>{messages.reports.printNpwp(company.npwp)}</div>
      <div style={{ whiteSpace: 'pre-line' }}>{company.address}</div>
      {company.phone !== undefined && <div>{messages.reports.printPhone(company.phone)}</div>}
      {company.email !== undefined && <div>{messages.reports.printEmail(company.email)}</div>}
    </>
  );
  if (version === undefined) {
    return <header style={{ marginBottom: token.marginLG }}>{lines}</header>;
  }
  return (
    <header
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: token.margin,
        marginBottom: token.marginLG,
      }}
    >
      <img
        src={companyLogoUrl(version)}
        alt={messages.companySettings.logoAlt}
        onLoad={() => {
          onLogoSettled(version);
        }}
        onError={() => {
          setFailed(version);
          onLogoSettled(version);
        }}
        // A very wide logo is scaled down rather than crowding the name off the page.
        style={{ height: LOGO_HEIGHT, maxWidth: '40%', objectFit: 'contain' }}
      />
      {/* A long unbroken name or email wraps instead of running off the paper. */}
      <div style={{ minWidth: 0, overflowWrap: 'anywhere' }}>{lines}</div>
    </header>
  );
}
