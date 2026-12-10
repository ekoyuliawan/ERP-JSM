import { Result } from 'antd';

import { messages } from '../lib/messages';

export function Forbidden() {
  return (
    <Result
      status="403"
      title={messages.forbidden.title}
      subTitle={messages.forbidden.description}
    />
  );
}
