import { LockSimpleIcon } from '@phosphor-icons/react/dist/csr/LockSimple';

import { useMe } from '../hooks/useAuth';
import { useTakeLostFocus } from '../hooks/useTakeLostFocus';
import { messages } from '../lib/messages';
import { rolesSummary } from '../lib/roleForm';
import { ButtonLink } from './ButtonLink';
import { CenteredNotice } from './CenteredNotice';
import styles from './Forbidden.module.css';

const text = messages.forbidden;

export function Forbidden() {
  // A page takes this one's place when its Permission is revoked, along with what had the focus.
  const takeLostFocus = useTakeLostFocus();
  const roles = rolesSummary(useMe().data?.roles ?? []);
  return (
    <div ref={takeLostFocus} className={styles.page} data-alone>
      <CenteredNotice
        Icon={LockSimpleIcon}
        hint={
          <div className={styles.why}>
            <div>{text.description}</div>
            {roles !== undefined && <div>{text.roles(roles)}</div>}
          </div>
        }
        action={<ButtonLink to="/">{text.home}</ButtonLink>}
      >
        {text.title}
      </CenteredNotice>
    </div>
  );
}
