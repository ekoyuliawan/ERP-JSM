import { ConfigProvider, Flex, theme } from 'antd';
import { type ReactNode, type Ref, useId } from 'react';

import { useMediaQuery } from '../hooks/useMediaQuery';
import { StickyOffsetContext, useStickyHead } from '../hooks/useStickyHead';
import type { DocumentStatus } from '../lib/api/client';
import { formatAmount } from '../lib/money';
import { frameTheme } from '../theme';
import { Amount } from './Amount';
import styles from './DocumentSheet.module.css';
import { PageIcon } from './PageIcon';

/** One of the figures a document is read for, under its number. */
export interface KeyFigure {
  label: string;
  value: ReactNode;
  /** What qualifies the value, such as the days left until a due date. */
  note?: ReactNode;
  /** The one the page is read for, written larger. */
  lead?: boolean;
  /** Written as wrong, such as a Selisih that is not 0. */
  wrong?: boolean;
}

/** A figure of money in the document's currency, struck through once the document is Dibatalkan. */
export function amountFigure(
  label: string,
  amount: string,
  document: { currency: { minor_unit: number }; status: DocumentStatus },
): KeyFigure {
  return {
    label,
    value: (
      <Amount
        shown={formatAmount(amount, document.currency.minor_unit)}
        struck={document.status === 'VOIDED'}
      />
    ),
  };
}

/** At most three (ADR 0018); a place holds undefined where the document's status has none. */
export type KeyFigures = readonly [
  (KeyFigure | undefined)?,
  (KeyFigure | undefined)?,
  (KeyFigure | undefined)?,
];

interface DocumentSheetProps {
  title: string;
  /** Given by a page that moves the focus to the title. */
  titleRef?: Ref<HTMLHeadingElement>;
  /** Under the title: where the document stands. */
  standing?: ReactNode;
  /** Beside where it stands: who the document is with. */
  party?: string | undefined;
  figures: KeyFigures;
  actions?: ReactNode;
  /** What the last action ended with, above the sheet. */
  notices?: ReactNode;
  /** Beside the sheet: what the document is related to and its Document Trail. */
  aside: ReactNode;
  /** Keeps the column under the head while the sheet scrolls, for one that is read with it. */
  asideStays?: boolean;
  /** The sheet itself: the document's header data, lines, and totals. */
  children: ReactNode;
}

/** Narrower, a head as tall as this would leave little of the window to read in (ADR 0018). */
const narrow = '(max-width: 1023.98px)';

/**
 * The arrangement of a Source Document's detail (#262): a head in the frame that stays at the top
 * with the number, status, figures, and actions, a sheet of paper, and a column beside it.
 */
export function DocumentSheet({
  title,
  titleRef,
  standing,
  party,
  figures,
  actions,
  notices,
  aside,
  asideStays = false,
  children,
}: DocumentSheetProps) {
  const { token } = theme.useToken();
  const [head, height] = useStickyHead(!useMediaQuery(narrow));
  const shown = figures.filter((figure) => figure !== undefined);
  return (
    <StickyOffsetContext value={height}>
      <ConfigProvider theme={frameTheme}>
        {/* An AntD component, or the frame's colours would not reach the head. */}
        <Flex vertical component="header" ref={head} rootClassName={styles.head ?? ''}>
          <div className={styles.top}>
            <PageIcon />
            <div className={styles.name}>
              <h1
                ref={titleRef}
                tabIndex={titleRef === undefined ? undefined : -1}
                className={styles.title}
              >
                {title}
              </h1>
              <Flex wrap align="center" gap="small" className={styles.standing ?? ''}>
                {standing}
                {party !== undefined && <div className={styles.party}>{party}</div>}
              </Flex>
            </div>
            <Flex wrap gap="small" className={styles.actions ?? ''}>
              {actions}
            </Flex>
          </div>
          {shown.length > 0 && (
            <div className={styles.figures}>
              {shown.map((figure) => (
                <Figure key={figure.label} {...figure} />
              ))}
            </div>
          )}
        </Flex>
      </ConfigProvider>
      {notices}
      <div className={styles.body}>
        <div className={styles.sheet}>{children}</div>
        <aside
          className={`${styles.aside ?? ''} ${asideStays ? (styles.stays ?? '') : ''}`}
          // Where it stops, under the head; without effect where it does not stay.
          style={asideStays ? { top: height + token.margin } : undefined}
        >
          {aside}
        </aside>
      </div>
    </StickyOffsetContext>
  );
}

function Figure({ label, value, note, lead = false, wrong = false }: KeyFigure) {
  const id = useId();
  return (
    <div role="group" aria-labelledby={id} className={lead ? styles.leadFigure : styles.figure}>
      <div id={id} className={styles.figureLabel}>
        {label}
      </div>
      <div className={styles.figureLine}>
        <span className={`${styles.figureValue ?? ''} ${wrong ? (styles.wrong ?? '') : ''}`}>
          {value}
        </span>
        {note !== undefined && <span className={styles.figureNote}>{note}</span>}
      </div>
    </div>
  );
}
