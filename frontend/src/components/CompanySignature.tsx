import { Flex, theme } from 'antd';
import { useId } from 'react';

import type { Me } from '../lib/api/client';
import { formatLongDate } from '../lib/dates';
import { messages } from '../lib/messages';

const text = messages.companySignature;

/** The height left to sign and stamp in, on every printed document: about 17 mm. */
export const SIGNING_ROOM = 64;

/** Whether Company Settings hold anything of a signature block: a signatory or the signing city. */
export function hasSignatureDetails(company: Me['company']): boolean {
  return (
    company.signatory_name !== undefined ||
    company.signatory_title !== undefined ||
    company.signing_city !== undefined
  );
}

interface CompanySignatureProps {
  company: Me['company'];
  /** The document's date, written after the signing city. */
  date: string;
}

/**
 * The signature block closing a printed letter to another party. With no signatory and no city
 * it is the plain closing: Hormat kami, room to sign, the company.
 */
export function CompanySignature({ company, date }: CompanySignatureProps) {
  const { token } = theme.useToken();
  const id = useId();
  const signed = hasSignatureDetails(company);
  const strong = { fontWeight: token.fontWeightStrong };
  const room = <div style={{ height: SIGNING_ROOM }} />;
  return (
    <Flex justify="end">
      <section
        aria-labelledby={id}
        style={{ marginTop: token.margin, maxWidth: '100%', breakInside: 'avoid' }}
      >
        {company.signing_city !== undefined && (
          <div>{text.signedAt(company.signing_city, formatLongDate(date))}</div>
        )}
        <h2 id={id} style={{ fontSize: token.fontSize, ...strong, margin: 0 }}>
          {text.regards}
        </h2>
        {signed ? (
          <>
            <div>{company.legal_name}</div>
            {room}
            <div style={strong}>{company.signatory_name}</div>
            <div>{company.signatory_title}</div>
          </>
        ) : (
          <>
            {room}
            <div style={strong}>{company.legal_name}</div>
          </>
        )}
      </section>
    </Flex>
  );
}
