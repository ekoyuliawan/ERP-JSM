import { zodResolver } from '@hookform/resolvers/zod';
import { getRouteApi } from '@tanstack/react-router';
import { Alert, Flex, Spin } from 'antd';

import type { MasterFieldsProps } from '../components/MasterRecordDialog';
import { type MasterRecordDeclaration, MasterRecordPage } from '../components/MasterRecordPage';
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
  refLabel,
  updateItemRequest,
} from '../lib/itemForm';
import { messages } from '../lib/messages';

const text = messages.items;
const route = getRouteApi('/shell/sales/items');

/** The name and unit, then the Revenue Account and default Tax Code once their choices load. */
function ItemFields({ form: { control }, record }: MasterFieldsProps<Item, ItemValues>) {
  const options = useItemFormOptions();
  let choices;
  if (options.isError) {
    choices = <Alert type="error" showIcon title={text.optionsFailed} />;
  } else if (options.data === undefined) {
    choices = (
      <Flex justify="center">
        <Spin />
      </Flex>
    );
  } else {
    const { revenueAccounts, taxCodes } = itemChoices(options.data, record);
    choices = (
      <>
        <SelectField
          control={control}
          idPrefix="item"
          name="revenue_account_id"
          label={text.revenueAccountLabel}
          placeholder={text.revenueAccountPlaceholder}
          extra={text.revenueAccountHelp}
          options={revenueAccounts}
        />
        <SelectField
          control={control}
          idPrefix="item"
          name="default_tax_code_id"
          label={text.defaultTaxCodeLabel}
          placeholder={text.defaultTaxCodePlaceholder}
          extra={text.defaultTaxCodeHelp}
          options={taxCodes}
          allowClear
        />
      </>
    );
  }
  return (
    <>
      <TextField control={control} idPrefix="item" name="name" label={text.nameLabel} />
      <TextField control={control} idPrefix="item" name="unit" label={text.unitLabel} />
      {choices}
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
    { title: text.codeLabel, dataIndex: 'code', key: 'code' },
    { title: text.nameLabel, dataIndex: 'name', key: 'name' },
    { title: text.typeLabel, key: 'type', render: (_, { item_type }) => text.type[item_type] },
    { title: text.unitLabel, dataIndex: 'unit', key: 'unit' },
    {
      title: text.revenueAccountLabel,
      key: 'revenue_account',
      render: (_, { revenue_account }) =>
        revenue_account === undefined ? text.noRevenueAccount : refLabel(revenue_account),
    },
    {
      title: text.defaultTaxCodeLabel,
      key: 'default_tax_code',
      render: (_, { default_tax_code }) =>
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
