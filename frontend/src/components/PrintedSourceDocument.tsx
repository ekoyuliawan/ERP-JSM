import { Alert, Flex, theme } from 'antd';
import { type ReactNode, useContext, useId } from 'react';

import { useMe } from '../hooks/useAuth';
import { useLoadFailure } from '../hooks/useLoadFailure';
import { usePageSubject } from '../hooks/usePageSubject';
import { useSettlesPrint } from '../hooks/useSettlesPrint';
import { useSourceDocument } from '../hooks/useSourceDocument';
import type { Me } from '../lib/api/client';
import { PermissionDeniedError } from '../lib/api/errors';
import { formatAmount } from '../lib/money';
import { PrintBatchContext } from '../lib/printBatch';
import { documentFailure } from '../lib/queryState';
import {
  type SourceDocumentAdapter,
  cycleText,
  documentPermission,
  isPrintable,
} from '../lib/sourceDocuments';
import { SIGNING_ROOM } from './CompanySignature';
import type { CycleDocument } from './SourceDocumentPage';
import { Forbidden } from './Forbidden';
import { LoadFailed } from './LoadFailed';
import { PrintedLoading, PrintedNotice } from './PrintedPage';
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
  // Among several, the tab is named after them all.
  const alone = useContext(PrintBatchContext) === undefined;
  usePageSubject(alone && code !== undefined ? cycleText(document).detailTitle(code) : undefined);
  useSettlesPrint(query.data !== undefined || error !== null ? id : undefined);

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
    return <PrintedLoading title={text.title} />;
  }
  if (!isPrintable(query.data)) {
    return <Alert type="warning" showIcon title={text.notPrintable} />;
  }
  return children(query.data, me.data.company);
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
        margin: `${String(token.marginSM)}px 0`,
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

interface SignatureRowProps {
  signers: readonly string[];
  /** The role whose box names who approved the document; no name leaves the box for the pen. */
  approval: { role: string; name: string | undefined };
}

/** The signature boxes closing a printed voucher, one per role, left to right. */
export function SignatureRow({ signers, approval }: SignatureRowProps) {
  const { token } = theme.useToken();
  return (
    <Flex
      justify="space-between"
      gap={token.marginLG}
      // Its labels and its lines are never parted by a page break.
      style={{ marginTop: token.margin, breakInside: 'avoid' }}
    >
      {signers.map((role) => (
        <div key={role} style={{ flex: 1, textAlign: 'center' }}>
          <div>{role}</div>
          {/* Room for the signature. */}
          <div style={{ height: SIGNING_ROOM }} />
          <div style={{ borderTop: `1px solid ${token.colorText}` }} />
          {role === approval.role && approval.name !== undefined && (
            // A long name wraps within its box instead of widening it.
            <div
              style={{
                marginTop: token.marginXXS,
                fontWeight: token.fontWeightStrong,
                overflowWrap: 'anywhere',
                textWrap: 'balance',
              }}
            >
              {approval.name}
            </div>
          )}
        </div>
      ))}
    </Flex>
  );
}

interface PrintedTotalsProps {
  /** Names the block for assistive technology; it is not drawn. */
  id: string;
  title: string;
  /** The row marked `due` is the amount the document is about, and stands out among the others. */
  rows: readonly { label: string; amount: string; due?: boolean }[];
  minorUnit: number;
}

/** The totals closing the lines of a printed document: a label and an amount each, to the right. */
export function PrintedTotals({ id, title, rows, minorUnit }: PrintedTotalsProps) {
  const { token } = theme.useToken();
  // Several documents on one page each name their own block.
  const headingId = `${id}-${useId()}`;
  const dueLook = useDueLook();
  return (
    <Flex justify="end">
      {/* Never parted by a page break: a sheet that ended on Total would read as the amount due. */}
      <section
        aria-labelledby={headingId}
        style={{ marginTop: token.marginSM, breakInside: 'avoid' }}
      >
        <h2 id={headingId} style={{ position: 'absolute', left: -10000 }}>
          {title}
        </h2>
        <table style={{ borderCollapse: 'collapse' }}>
          <tbody>
            {rows.map(({ label, amount, due = false }) => {
              const look = due ? dueLook : { fontWeight: 'normal' };
              return (
                <tr key={label}>
                  <th
                    scope="row"
                    style={{ ...look, textAlign: 'left', paddingRight: token.paddingLG }}
                  >
                    {label}
                  </th>
                  <td style={{ ...look, textAlign: 'right' }}>{formatAmount(amount, minorUnit)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>
    </Flex>
  );
}

/** The total closing a printed table, which stands out as the amount the document is about. */
export function DueFigure({ children }: { children: ReactNode }) {
  return <span style={useDueLook()}>{children}</span>;
}

/** Heavier, and one size up from whatever stands around it. */
function useDueLook() {
  const { token } = theme.useToken();
  return { fontWeight: token.fontWeightStrong, fontSize: 'larger' };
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
