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
import {
  Controller,
  type FieldValues,
  type Path,
  type UseFormSetError,
  useForm,
} from 'react-hook-form';

import { Forbidden } from '../components/Forbidden';
import { RequirePermission } from '../components/RequirePermission';
import { TextField } from '../components/TextField';
import { useMe } from '../hooks/useAuth';
import { useCostCenters, useCreateCostCenter, useUpdateCostCenter } from '../hooks/useCostCenters';
import type { CostCenter } from '../lib/api/client';
import {
  PermissionDeniedError,
  ServerValidationError,
  VersionConflictError,
} from '../lib/api/errors';
import {
  type CostCenterChangeValues,
  type NewCostCenterValues,
  costCenterChangeSchema,
  newCostCenterSchema,
} from '../lib/costCenterForm';
import { costCenterPageSize, costCenterStatuses } from '../lib/costCenterSearch';
import { messages } from '../lib/messages';
import { can } from '../lib/permissions';

const text = messages.costCenters;
const route = getRouteApi('/shell/finance/cost-centers');

export function CostCentersPage() {
  return (
    <RequirePermission permission="cost_center.read">
      <CostCentersContent />
    </RequirePermission>
  );
}

/** Which Cost Center the dialog is open for: a new one, or an existing one. */
type Dialog = { mode: 'create' } | { mode: 'edit'; costCenter: CostCenter };

function CostCentersContent() {
  const { token } = theme.useToken();
  const me = useMe();
  const search = route.useSearch();
  const navigate = route.useNavigate();
  const query = useCostCenters(search);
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

  const canCreate = can(me.data, 'cost_center.create');
  const canUpdate = can(me.data, 'cost_center.update');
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

  const columns: TableColumnsType<CostCenter> = [
    { title: text.codeLabel, dataIndex: 'code', key: 'code' },
    { title: text.nameLabel, dataIndex: 'name', key: 'name' },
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
      render: (_, costCenter) => (
        <Button
          size="small"
          onClick={() => {
            open({ mode: 'edit', costCenter });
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
        <span id="cost-center-status-filter">{text.filterLabel}</span>
        <Radio.Group
          aria-labelledby="cost-center-status-filter"
          optionType="button"
          value={search.status}
          onChange={(event) => {
            const status = costCenterStatuses.find((candidate) => candidate === event.target.value);
            if (status !== undefined) {
              // A different filter has different pages, so it starts from the first.
              void navigate({ search: (prev) => ({ ...prev, status, page: 1 }) });
            }
          }}
          options={costCenterStatuses.map((status) => ({
            value: status,
            label: text.filter[status],
          }))}
        />
      </Flex>
      <Table<CostCenter>
        rowKey="id"
        columns={columns}
        dataSource={query.data.items}
        loading={query.isFetching}
        locale={{ emptyText: search.status === 'all' ? text.empty : text.emptyFiltered }}
        pagination={{
          current: search.page,
          pageSize: costCenterPageSize,
          total: query.data.total,
          showSizeChanger: false,
          showTotal: (total) => text.total(total),
          onChange: (page) => {
            void navigate({ search: (prev) => ({ ...prev, page }) });
          },
        }}
      />
      {dialog?.mode === 'create' && <CostCenterCreator onClose={close} onSaved={onSaved} />}
      {dialog?.mode === 'edit' && (
        <CostCenterEditor
          key={dialog.costCenter.id}
          costCenter={dialog.costCenter}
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

// Server errors land on the field they name when the form has it; others show above it.
function placeServerErrors<Values extends FieldValues>(
  error: unknown,
  fields: readonly Path<Values>[],
  setError: UseFormSetError<Values>,
) {
  if (!(error instanceof ServerValidationError)) {
    return;
  }
  for (const { field, message } of error.fields) {
    const name = fields.find((candidate) => candidate === field);
    if (name !== undefined) {
      setError(name, { message });
    }
  }
}

function SaveErrors({ error, fields }: { error: Error | null; fields: readonly string[] }) {
  const { token } = theme.useToken();
  const style = { marginBottom: token.marginMD };
  if (error === null) {
    return null;
  }
  if (error instanceof VersionConflictError) {
    return <Alert type="warning" showIcon style={style} title={text.conflict} />;
  }
  if (error instanceof ServerValidationError) {
    return error.fields
      .filter(({ field }) => !fields.includes(field))
      .map(({ field, message }) => (
        <Alert key={field} type="error" showIcon style={style} title={message} />
      ));
  }
  return <Alert type="error" showIcon style={style} title={text.saveFailed} />;
}

const newCostCenterFields = ['code', 'name'] as const;

function CostCenterCreator({ onClose, onSaved }: DialogProps) {
  const { token } = theme.useToken();
  const create = useCreateCostCenter();
  const { control, handleSubmit, setError } = useForm<NewCostCenterValues>({
    resolver: zodResolver(newCostCenterSchema),
    mode: 'onTouched',
    defaultValues: { code: '', name: '' },
  });

  const onSubmit = handleSubmit(async (values) => {
    try {
      await create.mutateAsync(values);
      onSaved();
    } catch (error) {
      placeServerErrors(error, newCostCenterFields, setError);
    }
  });

  return (
    <Modal open title={text.addTitle} onCancel={onClose} footer={null} destroyOnHidden>
      <SaveErrors error={create.error} fields={newCostCenterFields} />
      <Form
        layout="vertical"
        aria-label={text.addTitle}
        onFinish={() => void onSubmit()}
        noValidate
      >
        <TextField control={control} idPrefix="cost-center" name="code" label={text.codeLabel} />
        <TextField control={control} idPrefix="cost-center" name="name" label={text.nameLabel} />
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

const costCenterChangeFields = ['name', 'is_active'] as const;

function CostCenterEditor({
  costCenter,
  onClose,
  onSaved,
}: DialogProps & { costCenter: CostCenter }) {
  const { token } = theme.useToken();
  const update = useUpdateCostCenter();
  const { control, handleSubmit, setError } = useForm<CostCenterChangeValues>({
    resolver: zodResolver(costCenterChangeSchema),
    mode: 'onTouched',
    defaultValues: { name: costCenter.name, is_active: costCenter.is_active },
  });
  const title = text.editTitle(costCenter.code);

  const onSubmit = handleSubmit(async (values) => {
    try {
      await update.mutateAsync({
        id: costCenter.id,
        body: { ...values, version: costCenter.version },
      });
      onSaved();
    } catch (error) {
      placeServerErrors(error, costCenterChangeFields, setError);
    }
  });

  return (
    <Modal open title={title} onCancel={onClose} footer={null} destroyOnHidden>
      <SaveErrors error={update.error} fields={costCenterChangeFields} />
      <Form layout="vertical" aria-label={title} onFinish={() => void onSubmit()} noValidate>
        <Form.Item label={text.codeLabel} htmlFor="cost-center-code" extra={text.codeFixed}>
          <Input id="cost-center-code" value={costCenter.code} disabled />
        </Form.Item>
        <TextField control={control} idPrefix="cost-center" name="name" label={text.nameLabel} />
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
