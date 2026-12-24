import { Alert, theme } from 'antd';

import { useFocusWhenShown } from '../hooks/useFocusWhenShown';

/**
 * Says that an action went through. It takes the focus, which the action's button may have left
 * behind, without becoming a stop for the Tab key.
 */
export function SuccessMessage({ message }: { message: string }) {
  const { token } = theme.useToken();
  const ref = useFocusWhenShown<HTMLDivElement>(message);
  return (
    <div ref={ref} role="status" tabIndex={-1} style={{ marginBottom: token.marginMD }}>
      <Alert type="success" showIcon role="none" title={message} />
    </div>
  );
}
