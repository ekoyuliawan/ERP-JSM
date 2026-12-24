import { Alert, theme } from 'antd';

import { messages } from '../lib/messages';

const text = messages.salesInvoices;

/**
 * Above a Faktur Penjualan copied from another: where it comes from, what was changed on the way
 * (`changes`), and what was left empty (`emptied`), `untaxed` saying which lines that leaves
 * without PPN.
 */
export function InvoiceCopyNotice({
  from,
  changes,
  emptied,
  untaxed,
}: {
  /** The number of the invoice copied. */
  from: string;
  changes: readonly string[];
  emptied: readonly string[];
  untaxed: string | undefined;
}) {
  const { token } = theme.useToken();
  const title = text.copiedFrom(from);
  return (
    <section aria-label={title}>
      <Alert
        type={emptied.length === 0 ? 'info' : 'warning'}
        showIcon
        style={{ marginBottom: token.marginMD }}
        title={title}
        description={
          <>
            <div>{text.copiedUnsaved}</div>
            {changes.map((change) => (
              <div key={change}>{change}</div>
            ))}
            {emptied.length > 0 && (
              <>
                <div>{text.copiedEmptied}</div>
                <ul>
                  {emptied.map((what) => (
                    <li key={what}>{what}</li>
                  ))}
                </ul>
              </>
            )}
            {untaxed !== undefined && <div>{untaxed}</div>}
          </>
        }
      />
    </section>
  );
}
