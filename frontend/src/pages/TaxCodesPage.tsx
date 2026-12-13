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
import { Controller, useForm } from 'react-hook-form';

import { Forbidden } from '../components/Forbidden';
import { RequirePermission } from '../components/RequirePermission';
import { SaveErrors } from '../components/SaveErrors';
import { TextField } from '../components/TextField';
import { useMe } from '../hooks/useAuth';
import { useCreateTaxCode, useTaxCodes, useUpdateTaxCode } from '../hooks/useTaxCodes';
import type { TaxCode } from '../lib/api/client';
import { PermissionDeniedError } from '../lib/api/errors';
import { messages } from '../lib/messages';
import { can } from '../lib/permissions';
import { placeServerErrors } from '../lib/serverErrors';
import {
  type NewTaxCodeValues,
  type TaxCodeChangeValues,
  createTaxCodeRequest,
  newTaxCodeDefaults,
  newTaxCodeSchema,
  taxCodeChangeSchema,
} from '../lib/taxCodeForm';
import { taxCodePageSize, taxCodeStatuses } from '../lib/taxCodeSearch';
import { percentOfRate } from '../lib/taxRate';

const text = messages.taxCodes;
const route = getRouteApi('/shell/finance/tax-codes');

export function TaxCodesPage() {
  return (
    <RequirePermission permission="tax_code.read">
      <TaxCodesContent />
    </RequirePermission>
  );
}

/** Which Tax Code the dialog is open for: a new one, or an existing one. */
type Dialog = { mode: 'create' } | { mode: 'edit'; taxCode: TaxCode };

function dppOf({ dpp_numerator, dpp_denominator }: TaxCode): string {
  return `${String(dpp_numerator)}/${String(dpp_denominator)}`;
}

function TaxCodesContent() {
  const { token } = theme.useToken();
  const me = useMe();
  const search = route.useSearch();
  const navigate = route.useNavigate();
  const query = useTaxCodes(search);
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

  const canCreate = can(me.data, 'tax_code.create');
  const canUpdate = can(me.data, 'tax_code.update');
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

  const columns: TableColumnsType<TaxCode> = [
    { title: text.codeLabel, dataIndex: 'code', key: 'code' },
    { title: text.nameLabel, dataIndex: 'name', key: 'name' },
    { title: text.dppLabel, key: 'dpp', render: (_, taxCode) => dppOf(taxCode) },
    {
      title: text.ppnColumn,
      key: 'ppn',
      align: 'end',
      render: (_, { ppn_rate }) => text.percent(percentOfRate(ppn_rate)),
    },
    {
      title: text.pph23Column,
      key: 'pph23',
      align: 'end',
      render: (_, { pph23_rate }) => text.percent(percentOfRate(pph23_rate)),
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
      render: (_, taxCode) => (
        <Button
          size="small"
          onClick={() => {
            open({ mode: 'edit', taxCode });
          }}
        >
          {text.edit}
        </Button>
      ),
    });
  }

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
      <Flex align="center" gap={token.marginSM} style={{ marginBottom: token.marginMD }}>
        <span id="tax-code-status-filter">{text.filterLabel}</span>
        <Radio.Group
          aria-labelledby="tax-code-status-filter"
          optionType="button"
          value={search.status}
          onChange={(event) => {
            const status = taxCodeStatuses.find((candidate) => candidate === event.target.value);
            if (status !== undefined) {
              // A different filter has different pages, so it starts from the first.
              void navigate({ search: (prev) => ({ ...prev, status, page: 1 }) });
            }
          }}
          options={taxCodeStatuses.map((status) => ({
            value: status,
            label: text.filter[status],
          }))}
        />
      </Flex>
      <Table<TaxCode>
        rowKey="id"
        columns={columns}
        dataSource={query.data.items}
        loading={query.isFetching}
        locale={{ emptyText: search.status === 'all' ? text.empty : text.emptyFiltered }}
        pagination={{
          current: search.page,
          pageSize: taxCodePageSize,
          total: query.data.total,
          showSizeChanger: false,
          showTotal: (total) => text.total(total),
          onChange: (page) => {
            void navigate({ search: (prev) => ({ ...prev, page }) });
          },
        }}
      />
      {dialog?.mode === 'create' && <TaxCodeCreator onClose={close} onSaved={onSaved} />}
      {dialog?.mode === 'edit' && (
        <TaxCodeEditor
          key={dialog.taxCode.id}
          taxCode={dialog.taxCode}
          onClose={close}
          onSaved={onSaved}
        />
      )}
    </Card>
  );
}

interface DialogProps {
  onClose: () => void;
  onSaved: () => void;
}

const newTaxCodeFields = [
  'code',
  'name',
  'dpp_numerator',
  'dpp_denominator',
  'ppn_rate',
  'pph23_rate',
] as const;

function TaxCodeCreator({ onClose, onSaved }: DialogProps) {
  const { token } = theme.useToken();
  const create = useCreateTaxCode();
  const { control, handleSubmit, setError } = useForm<NewTaxCodeValues>({
    resolver: zodResolver(newTaxCodeSchema),
    mode: 'onTouched',
    defaultValues: newTaxCodeDefaults,
  });

  const onSubmit = handleSubmit(async (values) => {
    try {
      await create.mutateAsync(createTaxCodeRequest(values));
      onSaved();
    } catch (error) {
      placeServerErrors(error, newTaxCodeFields, setError);
    }
  });

  return (
    <Modal open title={text.addTitle} onCancel={onClose} footer={null} destroyOnHidden>
      <SaveErrors
        error={create.error}
        fields={newTaxCodeFields}
        conflictMessage={text.conflict}
        failedMessage={text.saveFailed}
      />
      <Form
        layout="vertical"
        aria-label={text.addTitle}
        onFinish={() => void onSubmit()}
        noValidate
      >
        <TextField control={control} idPrefix="tax-code" name="code" label={text.codeLabel} />
        <TextField control={control} idPrefix="tax-code" name="name" label={text.nameLabel} />
        <Flex gap={token.marginSM}>
          <TextField
            control={control}
            idPrefix="tax-code"
            name="dpp_numerator"
            label={text.dppNumeratorLabel}
          />
          <TextField
            control={control}
            idPrefix="tax-code"
            name="dpp_denominator"
            label={text.dppDenominatorLabel}
          />
        </Flex>
        <p style={{ color: token.colorTextSecondary, marginTop: 0 }}>{text.dppHelp}</p>
        <Flex gap={token.marginSM}>
          <TextField
            control={control}
            idPrefix="tax-code"
            name="ppn_rate"
            label={text.ppnRateLabel}
          />
          <TextField
            control={control}
            idPrefix="tax-code"
            name="pph23_rate"
            label={text.pph23RateLabel}
          />
        </Flex>
        <Flex justify="end" gap={token.marginSM}>
          <Button onClick={onClose}>{text.cancel}</Button>
          <Button type="primary" htmlType="submit" loading={create.isPending}>
            {text.submit}
          </Button>
        </Flex>
      </Form>
    </Modal>
  );
}

const taxCodeChangeFields = ['name', 'is_active'] as const;

interface TaxCodeEditorProps extends DialogProps {
  taxCode: TaxCode;
}

function TaxCodeEditor({ taxCode, onClose, onSaved }: TaxCodeEditorProps) {
  const { token } = theme.useToken();
  const update = useUpdateTaxCode();
  const { control, handleSubmit, setError } = useForm<TaxCodeChangeValues>({
    resolver: zodResolver(taxCodeChangeSchema),
    mode: 'onTouched',
    defaultValues: { name: taxCode.name, is_active: taxCode.is_active },
  });
  const title = text.editTitle(taxCode.code);

  const onSubmit = handleSubmit(async (values) => {
    try {
      await update.mutateAsync({ id: taxCode.id, body: { ...values, version: taxCode.version } });
      onSaved();
    } catch (error) {
      placeServerErrors(error, taxCodeChangeFields, setError);
    }
  });

  return (
    <Modal open title={title} onCancel={onClose} footer={null} destroyOnHidden>
      <SaveErrors
        error={update.error}
        fields={taxCodeChangeFields}
        conflictMessage={text.conflict}
        failedMessage={text.saveFailed}
      />
      <Form layout="vertical" aria-label={title} onFinish={() => void onSubmit()} noValidate>
        <Form.Item label={text.codeLabel} htmlFor="tax-code-code" extra={text.codeFixed}>
          <Input id="tax-code-code" value={taxCode.code} disabled />
        </Form.Item>
        <TextField control={control} idPrefix="tax-code" name="name" label={text.nameLabel} />
        <Flex gap={token.marginSM}>
          <Form.Item label={text.dppLabel} htmlFor="tax-code-dpp">
            <Input id="tax-code-dpp" value={dppOf(taxCode)} disabled />
          </Form.Item>
          <Form.Item label={text.ppnRateLabel} htmlFor="tax-code-ppn">
            <Input id="tax-code-ppn" value={percentOfRate(taxCode.ppn_rate)} disabled />
          </Form.Item>
          <Form.Item label={text.pph23RateLabel} htmlFor="tax-code-pph23">
            <Input id="tax-code-pph23" value={percentOfRate(taxCode.pph23_rate)} disabled />
          </Form.Item>
        </Flex>
        <p style={{ color: token.colorTextSecondary, marginTop: 0 }}>{text.ruleFixed}</p>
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
        <Flex justify="end" gap={token.marginSM}>
          <Button onClick={onClose}>{text.cancel}</Button>
          <Button type="primary" htmlType="submit" loading={update.isPending}>
            {text.submit}
          </Button>
        </Flex>
      </Form>
    </Modal>
  );
}
