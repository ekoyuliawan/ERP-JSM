import { PrinterIcon } from '@phosphor-icons/react/dist/csr/Printer';
import { createLink } from '@tanstack/react-router';
import { Button, type ButtonProps } from 'antd';
import type { Ref } from 'react';

import { messages } from '../lib/messages';

interface PrintButtonProps extends ButtonProps {
  ref?: Ref<HTMLAnchorElement>;
}

function PrintButton({ children = messages.reports.print, ...props }: PrintButtonProps) {
  return (
    <Button {...props} target="_blank" icon={<PrinterIcon aria-hidden />}>
      {children}
    </Button>
  );
}

/**
 * Opens a printed view in a new tab, with the search a report shows. Children name a print other
 * than the page's own, which is Cetak.
 */
export const PrintLink = createLink(PrintButton);
