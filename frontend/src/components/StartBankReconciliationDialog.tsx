import { zodResolver } from '@hookform/resolvers/zod';
import { Alert, Button, Flex, Form, Input, Modal, Spin, theme } from 'antd';
import { useForm } from 'react-hook-form';

import {
  useBankReconciliationFormOptions,
  useStartBankReconciliation,
} from '../hooks/useBankReconciliations';
import {
  type StartReconciliationValues,
  parseSignedAmount,
  startReconciliationDefaults,
  startReconciliationFields,
  startReconciliationSchema,
} from '../lib/bankReconciliation';
import { messages } from '../lib/messages';
import { placeServerErrors } from '../lib/serverErrors';
import { DateField } from './DocumentFormFields';
import { FormField } from './FormField';
import { SaveErrors } from './SaveErrors';
import { SelectField } from './SelectField';

const text = messages.bankReconciliations;
const idPrefix = 'bank-reconciliation';

interface StartBankReconciliationDialogProps {
  onClose: () => void;
  /** Called with the id of the Draf that was started. */
  onStarted: (id: string) => void;
}

/** Starts the Draf of a Rekening Kas/Bank: the account, and the date and balance of its statement. */
export function StartBankReconciliationDialog({
  onClose,
  onStarted,
}: StartBankReconciliationDialogProps) {
  const { token } = theme.useToken();
  const options = useBankReconciliationFormOptions();
  const start = useStartBankReconciliation();
  const form = useForm<StartReconciliationValues>({
    resolver: zodResolver(startReconciliationSchema),
    mode: 'onTouched',
    defaultValues: startReconciliationDefaults,
  });
  const { control, handleSubmit, setError } = form;

  const onSubmit = handleSubmit(async (values) => {
    const statementBalance = parseSignedAmount(values.statement_balance);
    if (statementBalance === null) {
      return;
    }
    try {
      const started = await start.mutateAsync({
        cash_account_id: values.cash_account_id,
        statement_date: values.statement_date,
        statement_balance: statementBalance,
      });
      onStarted(started.id);
    } catch (error) {
      placeServerErrors(error, startReconciliationFields, setError);
    }
  });

  let accountField;
  if (options.isError) {
    accountField = <Alert type="error" showIcon title={text.optionsFailed} />;
  } else if (options.data === undefined) {
    accountField = (
      <Flex justify="center">
        <Spin />
      </Flex>
    );
  } else {
    accountField = (
      <SelectField
        control={control}
        idPrefix={idPrefix}
        name="cash_account_id"
        label={text.cashAccountLabel}
        placeholder={text.cashAccountPlaceholder}
        options={options.data.cash_accounts.map(({ id, code, name }) => ({
          value: id,
          label: `${code} - ${name}`,
        }))}
      />
    );
  }
  return (
    <Modal open title={text.startTitle} onCancel={onClose} footer={null} destroyOnHidden>
      <SaveErrors
        error={start.error}
        fields={startReconciliationFields}
        conflictMessage={text.conflict}
        failedMessage={text.startFailed}
      />
      <Form
        layout="vertical"
        aria-label={text.startTitle}
        onFinish={() => void onSubmit()}
        noValidate
      >
        {accountField}
        <DateField
          control={control}
          idPrefix={idPrefix}
          name="statement_date"
          label={text.statementDateLabel}
          id={`${idPrefix}-statement-date`}
        />
        <FormField
          control={control}
          name="statement_balance"
          idPrefix={idPrefix}
          label={text.statementBalanceLabel}
          id={`${idPrefix}-statement-balance`}
        >
          {(field, describedBy) => (
            <Input
              id={`${idPrefix}-statement-balance`}
              inputMode="decimal"
              style={{ textAlign: 'right' }}
              value={field.value}
              onChange={field.onChange}
              onBlur={field.onBlur}
              {...describedBy}
            />
          )}
        </FormField>
        <p style={{ color: token.colorTextSecondary, marginTop: -token.marginXS }}>
          {text.statementBalanceHelp}
        </p>
        <Flex justify="end" gap={token.marginSM}>
          <Button onClick={onClose}>{text.cancel}</Button>
          <Button type="primary" htmlType="submit" loading={start.isPending}>
            {text.startSubmit}
          </Button>
        </Flex>
      </Form>
    </Modal>
  );
}
