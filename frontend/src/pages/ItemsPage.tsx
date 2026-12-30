import { zodResolver } from '@hookform/resolvers/zod';
import { getRouteApi } from '@tanstack/react-router';

import type { MasterFieldsProps } from '../components/MasterRecordDialog';
import { type MasterRecordDeclaration, MasterRecordPage } from '../components/MasterRecordPage';
import { nameColumn } from '../components/documentColumns';
import { SelectField } from '../components/SelectField';
import { TextField } from '../components/TextField';
import { itemApi, useItemFormOptions, useItems } from '../hooks/useItems';
import type { CreateItemRequest, Item, UpdateItemRequest } from '../lib/api/client';
import {
  type ItemValues,
  createItemRequest,
  itemChoices,
  itemDefaults,
  itemFields,
  itemSchema,
  updateItemRequest,
} from '../lib/itemForm';
import { refLabel } from '../lib/messages/shared';
import { messages } from '../lib/messages';

const text = messages.items;
const route = getRouteApi('/shell/sales/items');

/** The name and unit, then the Revenue Account and default Tax Code, chosen once they load. */
function ItemFields({ form: { control }, record }: MasterFieldsProps<Item, ItemValues>) {
  const options = useItemFormOptions();
  const { revenueAccounts, taxCodes } = itemChoices(options.data, record);
  return (
    <>
      <TextField control={control} idPrefix="item" name="name" label={text.nameLabel} required />
      <TextField control={control} idPrefix="item" name="unit" label={text.unitLabel} required />
      <SelectField
        control={control}
        idPrefix="item"
        name="revenue_account_id"
        label={text.revenueAccountLabel}
        placeholder={text.revenueAccountPlaceholder}
        extra={text.revenueAccountHelp}
        options={revenueAccounts}
        source={{ query: options }}
        required
      />
      {/* One load feeds both choices, so one message says it failed, after the pair. */}
      <SelectField
        control={control}
        idPrefix="item"
        name="default_tax_code_id"
        label={text.defaultTaxCodeLabel}
        placeholder={text.defaultTaxCodePlaceholder}
        extra={text.defaultTaxCodeHelp}
        options={taxCodes}
        source={{ query: options, failedMessage: text.optionsFailed }}
        allowClear
      />
    </>
  );
}

const items: MasterRecordDeclaration<
  Item,
  ItemValues,
  CreateItemRequest,
  Omit<UpdateItemRequest, 'version'>
> = {
  entity: 'items',
  api: itemApi,
  text,
  permissions: 'item',
  idPrefix: 'item',
  searchable: true,
  codeLocked: true,
  columns: [
    {
      key: 'type',
      title: text.typeLabel,
      width: 'date',
      yields: 3,
      render: ({ item_type }) => text.type[item_type],
    },
    nameColumn<Item>('unit', text.unitLabel, (item) => item.unit, { width: 'count', yields: 1 }),
    nameColumn<Item>('revenue_account', text.revenueAccountLabel, ({ revenue_account }) =>
      revenue_account === undefined
        ? text.noRevenueAccount
        : refLabel(revenue_account.code, revenue_account.name),
    ),
    {
      key: 'default_tax_code',
      title: text.defaultTaxCodeLabel,
      width: 'reference',
      yields: 2,
      render: ({ default_tax_code }) =>
        default_tax_code === undefined ? text.noTaxCode : default_tax_code.code,
    },
  ],
  resolver: () => zodResolver(itemSchema),
  defaults: itemDefaults,
  fields: itemFields,
  toCreate: createItemRequest,
  toUpdate: updateItemRequest,
  Fields: ItemFields,
};

export function ItemsPage() {
  const search = route.useSearch();
  const navigate = route.useNavigate();
  return (
    <MasterRecordPage
      master={items}
      search={search}
      onSearch={(change) => void navigate({ search: (prev) => ({ ...prev, ...change }) })}
      query={useItems(search)}
    />
  );
}
