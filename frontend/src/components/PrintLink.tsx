import { PrinterIcon } from '@phosphor-icons/react/dist/csr/Printer';
import { createLink } from '@tanstack/react-router';
import { Button, type ButtonProps } from 'antd';

import { messages } from '../lib/messages';

function PrintButton(props: ButtonProps) {
  return (
    <Button {...props} target="_blank" icon={<PrinterIcon aria-hidden />}>
      {messages.reports.print}
    </Button>
  );
}

/** Opens a report's printed view in a new tab, with the search the report shows. */
export const PrintLink = createLink(PrintButton);
