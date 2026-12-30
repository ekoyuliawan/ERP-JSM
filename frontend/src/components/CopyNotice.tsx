import { Alert, theme } from 'antd';

import { messages } from '../lib/messages';

/**
 * Above a document copied from another: where it comes from (`title`), what was changed on the
 * way (`changes`), what was left empty (`emptied`, under `emptiedTitle`), and what that leads to.
 */
export function CopyNotice({
  title,
  changes,
  emptiedTitle,
  emptied,
  consequence,
}: {
  title: string;
  changes: readonly string[];
  emptiedTitle: string;
  emptied: readonly string[];
  consequence?: string | undefined;
}) {
  const { token } = theme.useToken();
  return (
    <section aria-label={title}>
      <Alert
        type={emptied.length === 0 ? 'info' : 'warning'}
        showIcon
        style={{ marginBottom: token.marginMD }}
        title={title}
        description={
          <>
            <div>{messages.documentForm.copiedUnsaved}</div>
            {changes.map((change) => (
              <div key={change}>{change}</div>
            ))}
            {emptied.length > 0 && (
              <>
                <div>{emptiedTitle}</div>
                <ul>
                  {emptied.map((what) => (
                    <li key={what}>{what}</li>
                  ))}
                </ul>
              </>
            )}
            {consequence !== undefined && <div>{consequence}</div>}
          </>
        }
      />
    </section>
  );
}
