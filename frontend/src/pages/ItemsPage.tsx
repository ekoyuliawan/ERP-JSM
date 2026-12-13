import { zodResolver } from '@hookform/resolvers/zod';
import {
  Alert,
  Button,
  Card,
  Checkbox,
  Flex,
  Form,
  Input,
  Modal,
  Radio,
  Spin,
  Table,
  Tag,
  theme,
  type TableColumnsType,
} from 'antd';
import { getRouteApi } from '@tanstack/react-router';
import { useState } from 'react';
import { type Control, Controller, useForm } from 'react-hook-form';

import { Forbidden } from '../components/Forbidden';
import { RequirePermission } from '../components/RequirePermission';
import { SaveErrors } from '../components/SaveErrors';
import { SelectField } from '../components/SelectField';
import { TextField } from '../components/TextField';
import { useMe } from '../hooks/useAuth';
import { useCreateItem, useItemFormOptions, useItems, useUpdateItem } from '../hooks/useItems';
import type { Item, ItemFormOptions } from '../lib/api/client';
import { PermissionDeniedError } from '../lib/api/errors';
import {
  type ItemValues,
  createItemRequest,
  itemChoices,
  itemDefaults,
  itemSchema,
  newItemDefaults,
  refLabel,
  updateItemRequest,
} from '../lib/itemForm';
import { itemPageSize, itemStatuses } from '../lib/itemSearch';
import { messages } from '../lib/messages';
import { can } from '../lib/permissions';
import { placeServerErrors } from '../lib/serverErrors';

const text = messages.items;
const route = getRouteApi('/shell/sales/items');

export function ItemsPage() {
  return (
    <RequirePermission permission="item.read">
      <ItemsContent />
    </RequirePermission>
  );
}

/** Which Item the dialog is open for: a new one, or an existing one. */
type Dialog = { mode: 'create' } | { mode: 'edit'; item: Item };

function ItemsContent() {
  const { token } = theme.useToken();
  const me = useMe();
  const search = route.useSearch();
  const navigate = route.useNavigate();
  const query = useItems(search);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [saved, setSaved] = useState(false);

  if (query.error instanceof PermissionDeniedError) {
    return <Forbidden />;
  }
  if (query.isError) {
    return <Alert type="error" showIcon title={text.loadFailed} />;
  }
  if (query.data === undefined || me.data === undefined) {
    return (
      <Flex justify="center">
        <Spin />
      </Flex>
    );
  }

  const canCreate = can(me.data, 'item.create');
  const canUpdate = can(me.data, 'item.update');
  const open = (next: Dialog) => {
    setSaved(false);
    setDialog(next);
  };
  const close = () => {
    setDialog(null);
  };
  const onSaved = () => {
    setDialog(null);
    setSaved(true);
  };

  const columns: TableColumnsType<Item> = [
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
    {
      title: text.statusLabel,
      key: 'status',
      render: (_, { is_active }) =>
        is_active ? <Tag color="success">{text.active}</Tag> : <Tag>{text.inactive}</Tag>,
    },
  ];
  if (canUpdate) {
    columns.push({
      title: text.actionsLabel,
      key: 'actions',
      render: (_, item) => (
        <Button
          size="small"
          onClick={() => {
            open({ mode: 'edit', item });
          }}
        >
          {text.edit}
        </Button>
      ),
    });
  }
  const filtered = search.status !== 'all' || search.q !== '';

  return (
    <Card
      title={<h1 style={{ fontSize: token.fontSizeHeading4, margin: 0 }}>{text.title}</h1>}
      extra={
        canCreate && (
          <Button
            type="primary"
            onClick={() => {
              open({ mode: 'create' });
            }}
          >
            {text.add}
          </Button>
        )
      }
    >
      {saved && (
        <Alert
          type="success"
          showIcon
          style={{ marginBottom: token.marginMD }}
          title={text.saved}
        />
      )}
      <Flex align="center" gap={token.marginSM} wrap style={{ marginBottom: token.marginMD }}>
        <Input.Search
          // A new URL, such as the browser's back button, resets what is typed to it.
          key={search.q}
          aria-label={text.searchLabel}
          placeholder={text.searchPlaceholder}
          defaultValue={search.q}
          allowClear
          style={{ maxWidth: 320 }}
          onSearch={(typed) => {
            // A different search has different pages, so it starts from the first.
            void navigate({ search: (prev) => ({ ...prev, q: typed.trim(), page: 1 }) });
          }}
        />
        <span id="item-status-filter">{text.filterLabel}</span>
        <Radio.Group
          aria-labelledby="item-status-filter"
          optionType="button"
          value={search.status}
          onChange={(event) => {
            const status = itemStatuses.find((candidate) => candidate === event.target.value);
            if (status !== undefined) {
              void navigate({ search: (prev) => ({ ...prev, status, page: 1 }) });
            }
          }}
          options={itemStatuses.map((status) => ({ value: status, label: text.filter[status] }))}
        />
      </Flex>
      <Table<Item>
        rowKey="id"
        columns={columns}
        dataSource={query.data.items}
        loading={query.isFetching}
        locale={{ emptyText: filtered ? text.emptyFiltered : text.empty }}
        pagination={{
          current: search.page,
          pageSize: itemPageSize,
          total: query.data.total,
          showSizeChanger: false,
          showTotal: (total) => text.total(total),
          onChange: (page) => {
            void navigate({ search: (prev) => ({ ...prev, page }) });
          },
        }}
      />
      {dialog !== null && (
        <ItemDialog
          key={dialog.mode === 'edit' ? dialog.item.id : 'new'}
          item={dialog.mode === 'edit' ? dialog.item : undefined}
          onClose={close}
          onSaved={onSaved}
        />
      )}
    </Card>
  );
}

interface DialogProps {
  /** The Item being changed; none when adding one. */
  item: Item | undefined;
  onClose: () => void;
  onSaved: () => void;
}

const itemFields = [
  'code',
  'name',
  'unit',
  'revenue_account_id',
  'default_tax_code_id',
  'is_active',
] as const;

/** Loads what the form may choose before showing it. */
function ItemDialog({ item, onClose, onSaved }: DialogProps) {
  const options = useItemFormOptions();
  const title = item === undefined ? text.addTitle : text.editTitle(item.code);
  let body;
  if (options.isError) {
    body = <Alert type="error" showIcon title={text.optionsFailed} />;
  } else if (options.data === undefined) {
    body = (
      <Flex justify="center">
        <Spin />
      </Flex>
    );
  } else {
    body = (
      <ItemForm
        title={title}
        item={item}
        options={options.data}
        onClose={onClose}
        onSaved={onSaved}
      />
    );
  }
  return (
    <Modal open title={title} onCancel={onClose} footer={null} destroyOnHidden>
      {body}
    </Modal>
  );
}

interface ItemFormProps extends DialogProps {
  title: string;
  options: ItemFormOptions;
}

function ItemForm({ title, item, options, onClose, onSaved }: ItemFormProps) {
  const { token } = theme.useToken();
  const create = useCreateItem();
  const update = useUpdateItem();
  const saving = item === undefined ? create : update;
  const { control, handleSubmit, setError } = useForm<ItemValues>({
    resolver: zodResolver(itemSchema),
    mode: 'onTouched',
    defaultValues: item === undefined ? newItemDefaults : itemDefaults(item),
  });

  const onSubmit = handleSubmit(async (values) => {
    try {
      if (item === undefined) {
        await create.mutateAsync(createItemRequest(values));
      } else {
        await update.mutateAsync({ id: item.id, body: updateItemRequest(values, item.version) });
      }
      onSaved();
    } catch (error) {
      placeServerErrors(error, itemFields, setError);
    }
  });

  return (
    <>
      <SaveErrors
        error={saving.error}
        fields={itemFields}
        conflictMessage={text.conflict}
        failedMessage={text.saveFailed}
      />
      <Form layout="vertical" aria-label={title} onFinish={() => void onSubmit()} noValidate>
        {item === undefined ? (
          <TextField control={control} idPrefix="item" name="code" label={text.codeLabel} />
        ) : (
          <Form.Item label={text.codeLabel} htmlFor="item-code" extra={text.codeFixed}>
            <Input id="item-code" value={item.code} disabled />
          </Form.Item>
        )}
        <ItemFields control={control} options={itemChoices(options, item)} />
        {item !== undefined && <ActiveField control={control} />}
        <Flex justify="end" gap={token.marginSM}>
          <Button onClick={onClose}>{text.cancel}</Button>
          <Button type="primary" htmlType="submit" loading={saving.isPending}>
            {text.submit}
          </Button>
        </Flex>
      </Form>
    </>
  );
}

/** The fields a User fills in on both dialogs, everything but the code and status. */
function ItemFields({
  control,
  options,
}: {
  control: Control<ItemValues>;
  options: ReturnType<typeof itemChoices>;
}) {
  return (
    <>
      <TextField control={control} idPrefix="item" name="name" label={text.nameLabel} />
      <TextField control={control} idPrefix="item" name="unit" label={text.unitLabel} />
      <SelectField
        control={control}
        idPrefix="item"
        name="revenue_account_id"
        label={text.revenueAccountLabel}
        placeholder={text.revenueAccountPlaceholder}
        extra={text.revenueAccountHelp}
        options={options.revenueAccounts}
      />
      <SelectField
        control={control}
        idPrefix="item"
        name="default_tax_code_id"
        label={text.defaultTaxCodeLabel}
        placeholder={text.defaultTaxCodePlaceholder}
        extra={text.defaultTaxCodeHelp}
        options={options.taxCodes}
        allowClear
      />
    </>
  );
}

function ActiveField({ control }: { control: Control<ItemValues> }) {
  return (
    <Controller
      name="is_active"
      control={control}
      render={({ field }) => (
        <Form.Item>
          <Checkbox
            checked={field.value}
            onChange={(event) => {
              field.onChange(event.target.checked);
            }}
          >
            {text.activeLabel}
          </Checkbox>
        </Form.Item>
      )}
    />
  );
}
