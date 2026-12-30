import { Result } from 'antd';

import { useMe } from '../hooks/useAuth';
import { useTakeLostFocus } from '../hooks/useTakeLostFocus';
import { messages } from '../lib/messages';
import { rolesSummary } from '../lib/roleForm';
import { ButtonLink } from './ButtonLink';

const text = messages.forbidden;

export function Forbidden() {
  // A page takes this one's place when its Permission is revoked, along with what had the focus.
  const takeLostFocus = useTakeLostFocus();
  const roles = rolesSummary(useMe().data?.roles ?? []);
  return (
    <div ref={takeLostFocus}>
      <Result
        status="403"
        title={text.title}
        subTitle={
          <>
            <div>{text.description}</div>
            {roles !== undefined && <div>{text.roles(roles)}</div>}
          </>
        }
        extra={<ButtonLink to="/">{text.home}</ButtonLink>}
      />
    </div>
  );
}
