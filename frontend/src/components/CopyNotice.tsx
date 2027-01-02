import { Alert, Button, theme } from 'antd';
import { useRef, useState } from 'react';
import { flushSync } from 'react-dom';

import { isianOf } from '../lib/formKeys';
import { messages } from '../lib/messages';
import styles from './CopyNotice.module.css';
import { PanelButton } from './PanelButton';

const text = messages.documentForm;

/**
 * Above a document copied from another, on one line: where it comes from (`title`) and what that
 * comes to (`summary`). The rest opens over the form: what was changed on the way, what was left
 * empty (`emptied`, under `emptiedTitle`), and what that leads to. Where something was left empty
 * it is a warning, with the rest open from the start (#773).
 */
export function CopyNotice({
  title,
  summary,
  changes,
  emptiedTitle,
  emptied,
  consequence,
}: {
  title: string;
  summary: string;
  changes: readonly string[];
  emptiedTitle: string;
  emptied: readonly string[];
  consequence?: string | undefined;
}) {
  const { token } = theme.useToken();
  const warns = emptied.length > 0;
  const [open, setOpen] = useState(warns);
  const [closed, setClosed] = useState(false);
  const notice = useRef<HTMLElement>(null);
  if (closed) {
    return null;
  }
  const details = (
    <>
      <div>{text.copiedUnsaved}</div>
      {changes.map((change) => (
        <div key={change}>{change}</div>
      ))}
      {warns && (
        <>
          <div>{emptiedTitle}</div>
          <ul className={styles.list}>
            {emptied.map((what) => (
              <li key={what}>{what}</li>
            ))}
          </ul>
        </>
      )}
      {consequence !== undefined && <div>{consequence}</div>}
    </>
  );
  // The focus goes on into the form, which the notice stood above.
  const close = () => {
    const page = notice.current?.closest('main');
    flushSync(() => {
      setClosed(true);
    });
    const form = page?.querySelector('form');
    if (form) {
      isianOf(form)[0]?.focus();
    }
  };
  return (
    <section ref={notice} aria-label={title} className={styles.notice}>
      <Alert
        type={warns ? 'warning' : 'info'}
        showIcon
        // The head of the form under it keeps its own 8px, and every pixel is a row's.
        style={{ paddingBlock: token.paddingXXS - token.lineWidth }}
        title={
          <>
            <div className={styles.line}>
              {title}. {summary}
            </div>
            {warns && open && <div className={styles.details}>{details}</div>}
          </>
        }
        action={
          warns ? (
            <Button
              type="link"
              size="small"
              aria-expanded={open}
              onClick={() => {
                setOpen(!open);
              }}
            >
              {text.copyDetails}
            </Button>
          ) : (
            <PanelButton type="link" size="small" label={text.copyDetails} panel={details}>
              {text.copyDetails}
            </PanelButton>
          )
        }
        closable={{ 'aria-label': text.closeCopyNotice, onClose: close }}
      />
    </section>
  );
}
