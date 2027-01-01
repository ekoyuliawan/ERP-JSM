import { Flex, theme } from 'antd';
import { type ReactNode, type Ref, useId } from 'react';

import { useMediaQuery } from '../hooks/useMediaQuery';
import { StickyOffsetContext, useStickyHead } from '../hooks/useStickyHead';
import type { DocumentStatus } from '../lib/api/client';
import { formatAmount } from '../lib/money';
import { narrowScreen } from '../lib/pageScroller';
import { Amount } from './Amount';
import { Held } from './Held';
import styles from './DocumentSheet.module.css';
import pageHead from './PageHead.module.css';

/** One thing a document is read for, in the strip under its number. */
export interface DocumentFact {
  label: string;
  value: ReactNode;
  /** What qualifies the value, such as the days left until a due date. */
  note?: ReactNode;
  /** A figure of money: at the end of the strip and larger. */
  money?: boolean;
  /** The one read back before a Posting. */
  lead?: boolean;
  /** Written as wrong, such as a Selisih that is not 0. */
  wrong?: boolean;
}

/** A figure of money in the document's currency, struck through once the document is Dibatalkan. */
export function amountFigure(
  label: string,
  amount: string,
  document: { currency: { minor_unit: number }; status: DocumentStatus },
): DocumentFact {
  return {
    label,
    money: true,
    value: (
      <Amount
        shown={formatAmount(amount, document.currency.minor_unit)}
        struck={document.status === 'VOIDED'}
      />
    ),
  };
}

/** What a document is about, under its party; a part it does not have has no value. */
export interface DocumentAbout {
  label: string;
  value: string | undefined;
}

/**
 * The facts of a document, at most five beside its party (spec #518); a place holds undefined where
 * the document's status has none.
 */
export type DocumentFacts = readonly (DocumentFact | undefined)[];

interface DocumentSheetProps {
  title: string;
  /** What the title says before the number, read out but not drawn: the bar above names it. */
  kind?: string | undefined;
  /** Given by a page that moves the focus to the title. */
  titleRef?: Ref<HTMLHeadingElement>;
  /** The id of what is read out with the title, such as the notice of how the page was reached. */
  titleDescribedBy?: string | undefined;
  /** Beside the title: where the document stands. */
  standing?: ReactNode;
  /** Who the document is with, first in the strip. */
  party?: { label: string; name: string; about?: readonly DocumentAbout[] } | undefined;
  facts: DocumentFacts;
  actions?: ReactNode;
  /** What the last action ended with, above the sheet. */
  notices?: ReactNode;
  /** Beside the sheet: what to look at, what is related, and the Document Trail. */
  aside: ReactNode;
  /** Keeps the column under the head while the sheet scrolls, for one that is read with it. */
  asideStays?: boolean;
  /** Set while the column carries something to decide by, so it leads once the columns stack. */
  asideLeads?: boolean;
  /** Set while what stands under the head would still move, as its data arrives (#750). */
  held?: boolean;
  /** A card above the sheet, as wide as it, read before the lines. */
  above?: ReactNode;
  /** The sheet itself: the document's lines and what is read with them. */
  children: ReactNode;
  /** Cards under the sheet, as wide as it, such as the Journal Entry. */
  below?: ReactNode;
}

/**
 * The arrangement of a Source Document's detail (spec #518, ADR 0024): a head that stays at the top
 * with the number, status, actions, and the strip of facts, then the sheet and what stands under it
 * beside a column of cards.
 */
export function DocumentSheet({
  title,
  kind,
  titleRef,
  titleDescribedBy,
  standing,
  party,
  facts,
  actions,
  notices,
  aside,
  asideStays = false,
  asideLeads = false,
  held = false,
  above,
  children,
  below,
}: DocumentSheetProps) {
  const { token } = theme.useToken();
  // Narrower, a head as tall as this would leave little of the window to read in (ADR 0018).
  const [head, height] = useStickyHead(!useMediaQuery(narrowScreen));
  const shown = facts.filter((fact) => fact !== undefined);
  // Money closes the strip, however a page lists its facts.
  const ordered = [...shown.filter((fact) => !fact.money), ...shown.filter((fact) => fact.money)];
  const main = (
    <div key="main" className={styles.main}>
      {above}
      <div className={styles.sheet}>{children}</div>
      {below}
    </div>
  );
  const column = (
    <aside
      key="aside"
      className={`${styles.aside ?? ''} ${asideStays ? (styles.stays ?? '') : ''}`}
      // Where it stops, under the head; without effect where it does not stay.
      style={asideStays ? { top: height + token.margin } : undefined}
    >
      {aside}
    </aside>
  );
  return (
    <StickyOffsetContext value={height}>
      <header ref={head} className={`${pageHead.head ?? ''} ${styles.head ?? ''}`}>
        <div className={styles.top}>
          <Flex wrap align="center" gap="small" className={styles.name ?? ''}>
            <h1
              ref={titleRef}
              tabIndex={titleRef === undefined ? undefined : -1}
              aria-describedby={titleDescribedBy}
              className={styles.title}
            >
              {kind !== undefined && <span className={styles.unseen}>{kind}</span>}
              {/* The space outside the hidden part, so that the name keeps the two words apart. */}
              {kind !== undefined && ' '}
              {title}
            </h1>
            <div className={styles.standing}>{standing}</div>
          </Flex>
          <Flex wrap gap="small" className={styles.actions ?? ''}>
            {actions}
          </Flex>
        </div>
        {(party !== undefined || ordered.length > 0) && (
          <div className={styles.strip}>
            {party !== undefined && (
              <Fact label={party.label} value={party.name} about={party.about} party />
            )}
            {ordered.map((fact) => (
              <Fact key={fact.label} {...fact} />
            ))}
          </div>
        )}
      </header>
      {notices}
      <Held held={held}>
        <div className={`${styles.body ?? ''} ${asideLeads ? (styles.leads ?? '') : ''}`}>
          {/* What there is to decide by is read, and tabbed through, before the lines. */}
          {asideLeads ? [column, main] : [main, column]}
        </div>
      </Held>
    </StickyOffsetContext>
  );
}

/** The parts side by side, under the party's name; a long one is whole on hover and on focus. */
function About({ parts }: { parts: readonly DocumentAbout[] }) {
  const written = parts.flatMap(({ label, value }) =>
    value === undefined ? [] : [{ label, value }],
  );
  if (written.length === 0) {
    return null;
  }
  return (
    <div className={styles.about}>
      {written.map(({ label, value }) => (
        <span
          key={label}
          className={styles.aboutPart}
          title={value}
          {...(value.length > partyClampedFrom && { tabIndex: 0 })}
        >
          <span className={styles.factLabel}>{label}</span> {value}
        </span>
      ))}
    </div>
  );
}

/** From about this many characters a fact can be cut, so it takes the focus to be read whole. */
const clampedFrom = 40;
/** The same for the party, which has more room. */
const partyClampedFrom = 70;

function Fact({
  label,
  value,
  note,
  money = false,
  wrong = false,
  party = false,
  about = [],
}: DocumentFact & { party?: boolean; about?: readonly DocumentAbout[] | undefined }) {
  const id = useId();
  const kind = party ? styles.party : money ? styles.money : styles.fact;
  return (
    <div role="group" aria-labelledby={id} className={kind}>
      <div id={id} className={styles.factLabel}>
        {label}
      </div>
      <div
        className={`${styles.factValue ?? ''} ${wrong ? (styles.wrong ?? '') : ''}`}
        // A name or reference of any length, of which the head has room for a few lines.
        {...(typeof value === 'string' && !money && { title: value })}
        {...(typeof value === 'string' &&
          value.length > (party ? partyClampedFrom : clampedFrom) && { tabIndex: 0 })}
      >
        {value}
        {note !== undefined && <span className={styles.factNote}> ({note})</span>}
      </div>
      <About parts={about} />
    </div>
  );
}
