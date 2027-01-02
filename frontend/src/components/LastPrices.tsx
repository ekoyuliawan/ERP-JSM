import { Link } from '@tanstack/react-router';
import { Button, Typography } from 'antd';

import { useRefreshOnReturn } from '../hooks/useRefreshOnReturn';
import type { LastPrice } from '../lib/api/client';
import { lastPriceOf } from '../lib/lastPrices';
import { messages } from '../lib/messages';
import { formatAmount } from '../lib/money';
import { shortDate } from '../lib/dates';
import { Amount } from './Amount';
import type { ChoiceTable } from './DocumentFormFields';
import { KeyHints } from './KeyHints';
import styles from './LastPrices.module.css';

const text = messages.lastPrice;

/** The last prices of the Pelanggan chosen, as the server answers or has not yet. */
export interface LastPricesAsked {
  data: readonly LastPrice[] | undefined;
  isError: boolean;
  refetch: () => unknown;
}

interface ItemTableProps {
  unitOf: (itemId: string) => string | undefined;
  /** Left out without a Pelanggan or the Permission, which leaves out the columns about prices. */
  prices: LastPricesAsked | undefined;
  minorUnit: number;
  footer: ChoiceTable['footer'];
  /** A window below 1366px, where the list has less room beside its column. */
  tight: boolean;
}

/** The Barang/Jasa choices with their unit, and what each was last billed to the Pelanggan at. */
export function itemChoiceTable({
  unitOf,
  prices,
  minorUnit,
  footer,
  tight,
}: ItemTableProps): ChoiceTable {
  const columns = [
    { title: messages.salesInvoices.itemLabel, track: 'minmax(0, 1fr)' },
    { title: text.unitColumn, track: '92px' },
  ];
  return {
    // With prices it ends inside a window of 1024px, and from 1366px the larger letters get more.
    width: prices === undefined ? 500 : tight ? 870 : 900,
    columns:
      prices === undefined
        ? columns
        : [
            ...columns,
            { title: text.priceColumn, track: '158px', align: 'end' },
            { title: text.invoiceColumn, track: '224px' },
          ],
    cells: (itemId, label) => {
      const unit = unitOf(itemId) ?? '';
      if (prices === undefined) {
        return [label, unit];
      }
      // Nothing is said of a price until the answer is in: "Belum pernah" would be a guess. A
      // failure is said once, under the choices.
      if (prices.data === undefined) {
        return [label, unit, '', ''];
      }
      const last = lastPriceOf(prices.data, itemId, unit);
      return last === undefined
        ? [label, unit, '–', text.never]
        : [
            label,
            unit,
            <Amount key="price" shown={formatAmount(last.unit_price, minorUnit)} />,
            text.invoiceOn(last.invoice_number, shortDate(last.invoice_date)),
          ];
    },
    footer,
  };
}

/** Under the choices: the keys that work there, and the way to a Barang/Jasa not yet there. */
export function ItemChoiceFooter({
  canCreate,
  retry,
}: {
  canCreate: boolean;
  /** Set when the last prices could not be asked for: asks again. */
  retry?: (() => void) | undefined;
}) {
  const refresh = useRefreshOnReturn('items');
  return (
    <>
      {retry !== undefined && (
        <Typography.Text type="danger">
          {text.failed}{' '}
          <Button
            type="link"
            size="small"
            // The list stays open while it is asked again.
            onMouseDown={(event) => {
              event.preventDefault();
            }}
            onClick={retry}
          >
            {text.retry}
          </Button>
        </Typography.Text>
      )}
      <KeyHints
        hints={[
          { keys: 'Enter', does: text.chooseKey },
          { keys: 'Esc', does: text.closeKey },
        ]}
      />
      {canCreate && (
        // Another tab, so the Draf being typed stays as it is.
        <Link to="/sales/items" target="_blank" onClick={refresh}>
          {text.createItem}
        </Link>
      )}
    </>
  );
}

interface LastPriceOfferProps {
  /** The line's number, from 1. */
  no: number;
  itemId: string;
  unit: string | undefined;
  prices: LastPricesAsked;
  minorUnit: number;
  /** Puts the price offered into the line: nothing else ever does. */
  onUse: (price: string) => void;
}

/** At an empty Harga satuan: what the Barang/Jasa was last billed to the Pelanggan at, to be used or not. */
export function LastPriceOffer({
  no,
  itemId,
  unit,
  prices,
  minorUnit,
  onUse,
}: LastPriceOfferProps) {
  const last =
    unit === undefined || prices.data === undefined
      ? undefined
      : lastPriceOf(prices.data, itemId, unit);
  const failed = prices.data === undefined && prices.isError;
  if (itemId === '' || (last === undefined && !failed)) {
    return null;
  }
  const price = last === undefined ? '' : formatAmount(last.unit_price, minorUnit);
  return (
    <div role="group" aria-label={text.offer(no)} className={styles.offer}>
      <Button
        // As low as it gets: over the first line the offer has only the column names' height.
        size="small"
        // The focus stays in the cell, which is what shows the offer: Safari gives a button none.
        onMouseDown={(event) => {
          event.preventDefault();
        }}
        onClick={() => {
          if (failed) {
            void prices.refetch();
          } else {
            onUse(price);
          }
        }}
      >
        {failed ? text.retry : text.use(price)}
      </Button>
      <Typography.Text type={failed ? 'danger' : 'secondary'}>
        {last === undefined
          ? text.failed
          : text.from(last.invoice_number, shortDate(last.invoice_date))}
      </Typography.Text>
    </div>
  );
}
