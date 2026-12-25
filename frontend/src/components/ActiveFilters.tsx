import { Button, Flex, theme, Typography } from 'antd';

import { useKeepFocusInPage } from '../hooks/useKeepFocusInPage';
import { messages } from '../lib/messages';
import { UnlabelledField } from './FilterRow';
import styles from './FilterRow.module.css';

const text = messages.documentForm;

/** How many filters a list is narrowed by, and the way to lift them all; nothing while none is. */
export function ActiveFilters({ count, onClear }: { count: number; onClear: () => void }) {
  const { token } = theme.useToken();
  const keepFocus = useKeepFocusInPage();
  return (
    count > 0 && (
      // The button goes once pressed: the focus then stays in the page.
      <div ref={keepFocus}>
        <UnlabelledField>
          <Flex align="center" gap={token.marginXXS}>
            <Typography.Text type="secondary">{text.activeFilters(count)}</Typography.Text>
            <span aria-hidden>·</span>
            <Button type="link" className={styles.clear ?? ''} onClick={onClear}>
              {text.clearFilters}
            </Button>
          </Flex>
        </UnlabelledField>
      </div>
    )
  );
}
