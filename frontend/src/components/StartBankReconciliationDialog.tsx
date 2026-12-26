import { zodResolver } from '@hookform/resolvers/zod';
import { Button, Flex, Form, Input, theme } from 'antd';
import { useForm } from 'react-hook-form';

import {
  useBankReconciliationFormOptions,
  useStartBankReconciliation,
} from '../hooks/useBankReconciliations';
import { useUnsavedChanges } from '../hooks/useUnsavedChanges';
import {
  type StartReconciliationValues,
  cashAccountOptions,
  parseSignedAmount,
  startReconciliationDefaults,
  startReconciliationFields,
  startReconciliationSchema,
} from '../lib/bankReconciliation';
import { messages } from '../lib/messages';
import { placeServerErrors } from '../lib/serverErrors';
import { DateField } from './DocumentFormFields';
import { FormDialog } from './FormDialog';
import { FormField } from './FormField';
import { requiredMark } from './RequiredMark';
import { SaveErrors } from './SaveErrors';
import { SelectField } from './SelectField';

const text = messages.bankReconciliations;
const idPrefix = 'bank-reconciliation';

interface StartBankReconciliationDialogProps {
  onClose: () => void;
  /**
   * Called with the id of the Draf that was started, after `onClose`, unless the User chose to
   * go elsewhere meanwhile. The navigation it makes must pass `ignoreBlocker`: what was typed is
   * saved.
   */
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
  const unsaved = useUnsavedChanges(form.formState.isDirty);

  const save = async (values: StartReconciliationValues) => {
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
      if (!unsaved.saved(onClose)) {
        onStarted(started.id);
      }
    } catch (error) {
      placeServerErrors(error, startReconciliationFields, setError);
    }
  };
  const onSubmit = handleSubmit(save);

  return (
    <FormDialog title={text.startTitle} unsaved={unsaved} onClose={onClose}>
      {(close) => (
        <>
          <SaveErrors
            error={start.error}
            fields={startReconciliationFields}
            conflictMessage={text.conflict}
            failedMessage={text.startFailed}
          />
          <Form
            layout="vertical"
            requiredMark={requiredMark}
            aria-label={text.startTitle}
            onFinish={() => void onSubmit()}
            noValidate
          >
            <SelectField
              control={control}
              idPrefix={idPrefix}
              name="cash_account_id"
              label={text.cashAccountLabel}
              required
              placeholder={text.cashAccountPlaceholder}
              options={cashAccountOptions(options.data?.cash_accounts ?? [])}
              source={{ query: options, failedMessage: text.optionsFailed }}
            />
            <DateField
              control={control}
              idPrefix={idPrefix}
              name="statement_date"
              label={text.statementDateLabel}
              required
              id={`${idPrefix}-statement-date`}
            />
            <FormField
              control={control}
              name="statement_balance"
              idPrefix={idPrefix}
              label={text.statementBalanceLabel}
              required
              id={`${idPrefix}-statement-balance`}
            >
              {(field, describedBy) => (
                <Input
                  ref={field.ref}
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
              <Button onClick={close}>{text.cancel}</Button>
              <Button type="primary" htmlType="submit" loading={start.isPending}>
                {text.startSubmit}
              </Button>
            </Flex>
          </Form>
        </>
      )}
    </FormDialog>
  );
}
