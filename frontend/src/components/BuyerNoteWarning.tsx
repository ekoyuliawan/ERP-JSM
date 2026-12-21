import { Alert, theme } from 'antd';

import { messages } from '../lib/messages';

const text = messages.creditNotes;

/**
 * What a Nota Kredit over an invoice with PPN still lacks of the buyer's cancellation note, as a
 * warning: submitting is allowed, only Posting waits for it. Nothing is shown when nothing is lacking.
 */
export function BuyerNoteWarning({ gaps }: { gaps: readonly string[] }) {
  const { token } = theme.useToken();
  if (gaps.length === 0) {
    return null;
  }
  return (
    <Alert
      type="warning"
      showIcon
      aria-label={text.buyerNoteIncomplete}
      title={text.buyerNoteIncomplete}
      description={
        <>
          <ul style={{ margin: 0, paddingInlineStart: token.paddingLG }}>
            {gaps.map((gap) => (
              <li key={gap}>{gap}</li>
            ))}
          </ul>
          {text.buyerNoteIncompleteHelp}
        </>
      }
      style={{ marginBottom: token.marginMD }}
    />
  );
}
