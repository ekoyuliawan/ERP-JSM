import { Result } from 'antd';

import { useTakeLostFocus } from '../hooks/useTakeLostFocus';
import { messages } from '../lib/messages';

export function Forbidden() {
  // A page takes this one's place when its Permission is revoked, along with what had the focus.
  const takeLostFocus = useTakeLostFocus();
  return (
    <div ref={takeLostFocus}>
      <Result
        status="403"
        title={messages.forbidden.title}
        subTitle={messages.forbidden.description}
      />
    </div>
  );
}
