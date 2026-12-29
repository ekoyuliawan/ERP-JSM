import { TrayIcon } from '@phosphor-icons/react/dist/csr/Tray';
import { Button } from 'antd';

import { useKeepFocusInPage } from '../hooks/useKeepFocusInPage';
import { messages } from '../lib/messages';
import { CenteredNotice } from './CenteredNotice';

const text = messages.documentList;

/** A page that no longer holds a row while earlier ones do, with the way to the last of them. */
export function PastEndNotice({ onLastPage }: { onLastPage: () => void }) {
  // The button leaves with the notice.
  const keepFocus = useKeepFocusInPage();
  return (
    <CenteredNotice
      Icon={TrayIcon}
      action={
        <span ref={keepFocus}>
          <Button onClick={onLastPage}>{text.lastPage}</Button>
        </span>
      }
    >
      {text.emptyPage}
    </CenteredNotice>
  );
}
