import { messages } from '../lib/messages';
import styles from './SheetDetails.module.css';

/** One of a document's own dates, terms, and references, beside what the strip of facts says. */
export interface SheetFact {
  label: string;
  /** Left out while the document has none. */
  value: string | undefined;
}

/** The facts that close every sheet's: the currency, and the Kode once the title carries a number. */
export function closingFacts(
  text: { currencyLabel: string; currencyValue: (code: string, rate: string) => string },
  documentLabel: string,
  document: {
    currency: { code: string };
    exchange_rate: string;
    number?: string | undefined;
    draft_code: string;
  },
): SheetFact[] {
  return [
    {
      label: text.currencyLabel,
      value: text.currencyValue(document.currency.code, document.exchange_rate),
    },
    // Before Posting the title carries the Kode itself.
    {
      label: messages.sourceDocument(documentLabel).codeLabel,
      value: document.number === undefined ? undefined : document.draft_code,
    },
  ];
}

/**
 * At the foot of a document's sheet, beside its totals: who it is addressed to, if that says more
 * than the strip of facts, and the facts the strip leaves out.
 */
export function SheetDetails({
  party,
  facts,
}: {
  party?: React.ReactNode;
  facts: readonly SheetFact[];
}) {
  return (
    <>
      {party}
      <dl className={styles.facts}>
        {facts.map(
          ({ label, value }) =>
            value !== undefined && (
              <div key={label} className={styles.fact}>
                <dt className={styles.label}>{label}</dt>
                <dd className={styles.value}>{value}</dd>
              </div>
            ),
        )}
      </dl>
    </>
  );
}

/**
 * What a document is about, at the head of its sheet, above the lines, such as the Hal of a bill;
 * nothing while it says nothing. The head of the page stays on screen, so it is not there.
 */
export function SheetAbout({ facts }: { facts: readonly SheetFact[] }) {
  return facts.every(({ value }) => value === undefined) ? null : (
    <div className={styles.about}>
      <SheetDetails facts={facts} />
    </div>
  );
}
