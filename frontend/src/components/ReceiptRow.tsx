import { createLink } from '@tanstack/react-router';
import type { ComponentProps } from 'react';

import { messages } from '../lib/messages';
import { SideSection } from './SideSection';

function ReceiptAnchor(props: ComponentProps<'a'>) {
  return (
    <SideSection title={messages.officialReceipt.relatedTitle}>
      {/* The words drawn are within its name, which says what is printed. */}
      <a {...props} target="_blank" aria-label={messages.officialReceipt.print}>
        {messages.reports.print}
      </a>
    </SideSection>
  );
}

/** The Kuitansi among a document's related ones, whose print opens in a new tab. */
export const ReceiptRow = createLink(ReceiptAnchor);
