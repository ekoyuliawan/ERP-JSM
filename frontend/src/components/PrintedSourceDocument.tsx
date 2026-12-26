import { Alert, Flex, Spin, theme } from 'antd';
import type { ReactNode } from 'react';

import { useMe } from '../hooks/useAuth';
import { useLoadFailure } from '../hooks/useLoadFailure';
import { usePageSubject } from '../hooks/usePageSubject';
import { useSourceDocument } from '../hooks/useSourceDocument';
import type { Me } from '../lib/api/client';
import { PermissionDeniedError } from '../lib/api/errors';
import { messages } from '../lib/messages';
import { formatAmount } from '../lib/money';
import { documentFailure } from '../lib/queryState';
import {
  type SourceDocumentAdapter,
  cycleText,
  documentPermission,
  isPrintable,
} from '../lib/sourceDocuments';
import type { CycleDocument } from './SourceDocumentPage';
import { Forbidden } from './Forbidden';
import { LoadFailed } from './LoadFailed';
import { PrintedNotice } from './PrintedPage';
import { RequirePermission } from './RequirePermission';

/** What the print of a document says when it cannot be printed. */
export interface PrintedDocumentText {
  title: string;
  notFound: string;
  loadFailed: string;
  notPrintable: string;
}

interface PrintedSourceDocumentProps<Document extends CycleDocument> {
  document: SourceDocumentAdapter<Document>;
  id: string;
  text: PrintedDocumentText;
  /** The page itself, drawn once the document is loaded and printable. */
  children: (document: Document, company: Me['company']) => ReactNode;
}

/**
 * The print of a posted or voided Source Document, which stands alone without the shell: it
 * loads the document and answers for one that is missing, not allowed, or not yet printable.
 */
export function PrintedSourceDocument<Document extends CycleDocument>(
  props: PrintedSourceDocumentProps<Document>,
) {
  return (
    <RequirePermission permission={documentPermission(props.document, 'read')}>
      <LoadedDocument {...props} />
    </RequirePermission>
  );
}

function LoadedDocument<Document extends CycleDocument>({
  document,
  id,
  text,
  children,
}: PrintedSourceDocumentProps<Document>) {
  const query = useSourceDocument(document, id);
  const me = useMe();
  const error = useLoadFailure(query);
  const code = query.data?.number ?? query.data?.draft_code;
  usePageSubject(code === undefined ? undefined : cycleText(document).detailTitle(code));

  if (query.error instanceof PermissionDeniedError) {
    return <Forbidden />;
  }
  if (error !== null) {
    return (
      <PrintedNotice title={text.title}>
        <LoadFailed {...documentFailure(error, query, text)} />
      </PrintedNotice>
    );
  }
  if (query.data === undefined || me.data === undefined) {
    return (
      <Flex justify="center">
        <Spin />
      </Flex>
    );
  }
  if (!isPrintable(query.data)) {
    return <Alert type="warning" showIcon title={text.notPrintable} />;
  }
  return children(query.data, me.data.company);
}

/** The kop of a printed document: the company's name, NPWP and address. */
export function CompanyLetterhead({ company }: { company: Me['company'] }) {
  const { token } = theme.useToken();
  return (
    <header style={{ marginBottom: token.marginLG }}>
      <div style={{ fontSize: token.fontSizeLG, fontWeight: token.fontWeightStrong }}>
        {company.legal_name}
      </div>
      <div>{messages.reports.printNpwp(company.npwp)}</div>
      <div style={{ whiteSpace: 'pre-line' }}>{company.address}</div>
    </header>
  );
}

/** The labelled facts at the head of a printed voucher: number, date, who, and the like. */
export function VoucherHeading({ items }: { items: readonly { label: string; value: string }[] }) {
  const { token } = theme.useToken();
  return (
    <dl
      style={{
        display: 'grid',
        gridTemplateColumns: 'auto 1fr',
        columnGap: token.marginSM,
        margin: `${String(token.marginMD)}px 0`,
      }}
    >
      {items.map(({ label, value }) => (
        <div key={label} style={{ display: 'contents' }}>
          <dt>{label}</dt>
          <dd style={{ margin: 0, whiteSpace: 'pre-line' }}>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** The signature boxes closing a printed voucher, one per role, left to right. */
export function SignatureRow({ signers }: { signers: readonly string[] }) {
  const { token } = theme.useToken();
  return (
    <Flex justify="space-between" gap={token.marginLG} style={{ marginTop: token.marginLG }}>
      {signers.map((role) => (
        <div key={role} style={{ flex: 1, textAlign: 'center' }}>
          <div>{role}</div>
          {/* Room for the signature. */}
          <div style={{ height: 80 }} />
          <div style={{ borderTop: `1px solid ${token.colorText}` }} />
        </div>
      ))}
    </Flex>
  );
}

interface PrintedTotalsProps {
  /** Names the block for assistive technology; it is not drawn. */
  id: string;
  title: string;
  rows: readonly { label: string; amount: string }[];
  minorUnit: number;
}

/** The totals closing the lines of a printed document: a label and an amount each, to the right. */
export function PrintedTotals({ id, title, rows, minorUnit }: PrintedTotalsProps) {
  const { token } = theme.useToken();
  return (
    <Flex justify="end">
      <section aria-labelledby={id} style={{ marginTop: token.marginMD }}>
        <h2 id={id} style={{ position: 'absolute', left: -10000 }}>
          {title}
        </h2>
        <table>
          <tbody>
            {rows.map(({ label, amount }) => (
              <tr key={label}>
                <th scope="row" style={{ textAlign: 'left', paddingRight: token.paddingLG }}>
                  {label}
                </th>
                <td style={{ textAlign: 'right' }}>{formatAmount(amount, minorUnit)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </Flex>
  );
}

/** The mark across a printed document that has been voided. */
export function VoidedStamp({ children }: { children: ReactNode }) {
  const { token } = theme.useToken();
  return (
    <div
      style={{
        display: 'inline-block',
        marginTop: token.marginXS,
        padding: `0 ${String(token.paddingXS)}px`,
        border: `2px solid ${token.colorError}`,
        color: token.colorError,
        fontSize: token.fontSizeHeading4,
        fontWeight: token.fontWeightStrong,
        letterSpacing: 2,
      }}
    >
      {children}
    </div>
  );
}
