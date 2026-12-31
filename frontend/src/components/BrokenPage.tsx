import { CompassIcon } from '@phosphor-icons/react/dist/csr/Compass';
import { WarningCircleIcon } from '@phosphor-icons/react/dist/csr/WarningCircle';
import { Button, Flex, theme } from 'antd';

import { useTakeLostFocus } from '../hooks/useTakeLostFocus';
import { messages } from '../lib/messages';
import { CenteredNotice } from './CenteredNotice';

/**
 * What stands where a page failed to draw itself. Both ways out load the application anew: what
 * broke the page may still be in its memory.
 */
export function BrokenPage() {
  const { token } = theme.useToken();
  const takeLostFocus = useTakeLostFocus();
  const text = messages.brokenPage;
  return (
    <div ref={takeLostFocus} role="alert">
      <CenteredNotice
        Icon={WarningCircleIcon}
        hint={text.hint}
        action={
          <Flex gap={token.marginXS} justify="center" wrap>
            <Button href="/">{messages.forbidden.home}</Button>
            <Button
              type="primary"
              onClick={() => {
                window.location.reload();
              }}
            >
              {text.reload}
            </Button>
          </Flex>
        }
      >
        {text.title}
      </CenteredNotice>
    </div>
  );
}

/** What an address that names no page opens. */
export function UnknownPage() {
  const takeLostFocus = useTakeLostFocus();
  const text = messages.unknownPage;
  return (
    <div ref={takeLostFocus}>
      <CenteredNotice
        Icon={CompassIcon}
        hint={text.hint}
        action={<Button href="/">{messages.forbidden.home}</Button>}
      >
        {text.title}
      </CenteredNotice>
    </div>
  );
}
