import { zodResolver } from '@hookform/resolvers/zod';
import { useNavigate } from '@tanstack/react-router';
import { Alert, Button, Form, theme } from 'antd';
import { useForm } from 'react-hook-form';

import { useActionFocus } from '../hooks/useActionFocus';
import { useCreateAccrualReversal } from '../hooks/useManualJournals';
import { useUnsavedChanges } from '../hooks/useUnsavedChanges';
import {
  type AccrualReversalValues,
  accrualReversalFields,
  accrualReversalSchema,
} from '../lib/accrualReversalForm';
import type { ManualJournal } from '../lib/api/client';
import { AccrualReversalExistsError } from '../lib/api/errors';
import { firstOfNextMonth, formatDate } from '../lib/dates';
import { messages } from '../lib/messages';
import { placeServerErrors } from '../lib/serverErrors';
import { documentPage, manualJournals } from '../lib/sourceDocuments';
import { DateField } from './DocumentFormFields';
import { DialogButtons } from './Dialog';
import { DocumentNumber } from './DocumentNumber';
import { FailureMessage } from './FailureMessage';
import { FormDialog } from './FormDialog';
import { requiredMark } from './RequiredMark';
import { SaveErrors } from './SaveErrors';

const text = messages.manualJournals;
const idPrefix = 'accrual-reversal';

/**
 * Asks for the date of the accrual reversal of a posted journal, the first of the month after it
 * unless changed, makes the Draf and opens it.
 */
export function AccrualReversalDialog({
  journal,
  onClose,
}: {
  journal: ManualJournal;
  onClose: () => void;
}) {
  const { token } = theme.useToken();
  const navigate = useNavigate();
  const create = useCreateAccrualReversal(journal.id);
  const { control, handleSubmit, setError, formState } = useForm<AccrualReversalValues>({
    resolver: zodResolver(accrualReversalSchema(journal.journal_date)),
    mode: 'onTouched',
    defaultValues: { journal_date: firstOfNextMonth(journal.journal_date) },
  });
  const existing =
    create.error instanceof AccrualReversalExistsError ? create.error.existing : undefined;
  // Once there is one already, what was typed has nothing left to be saved to.
  const unsaved = useUnsavedChanges(formState.isDirty && existing === undefined);
  const { sentFrom, mayFocus } = useActionFocus();
  const number = journal.number ?? journal.draft_code;
  const title = text.reverseTitle(number);

  const onSubmit = handleSubmit(async ({ journal_date }) => {
    sentFrom();
    try {
      const made = await create.mutateAsync(journal_date);
      if (!unsaved.saved(onClose)) {
        void navigate({
          ...manualJournals.routes.detail(made.id),
          state: { saveOutcome: 'saved' },
          ignoreBlocker: true,
        });
      }
    } catch (failure) {
      placeServerErrors(failure, accrualReversalFields, setError);
    }
  });

  return (
    <FormDialog title={title} unsaved={unsaved} onClose={onClose}>
      {(close) => (
        <>
          <p style={{ color: token.colorTextSecondary }}>
            {text.reverseHelp(number, formatDate(journal.journal_date))}
          </p>
          {existing === undefined ? (
            <SaveErrors
              error={create.error}
              fields={accrualReversalFields}
              conflictMessage={text.reverseConflict}
              failedMessage={text.reverseFailed}
              mayFocus={mayFocus}
            />
          ) : (
            <FailureMessage failure={create.error} mayFocus={mayFocus}>
              <Alert
                type="error"
                showIcon
                style={{ marginBottom: token.marginMD }}
                title={text.reverseExists}
                description={
                  <DocumentNumber page={documentPage(manualJournals, existing.id)}>
                    {text.reverseOpenExisting(existing.code)}
                  </DocumentNumber>
                }
              />
            </FailureMessage>
          )}
          <Form
            layout="vertical"
            requiredMark={requiredMark}
            aria-label={title}
            onFinish={() => void onSubmit()}
            noValidate
          >
            <DateField
              posts
              control={control}
              name="journal_date"
              idPrefix={idPrefix}
              label={text.reverseDateLabel}
              required
              id={`${idPrefix}-date`}
            />
            <DialogButtons>
              <Button onClick={close}>{text.reverseCancel}</Button>
              {/* Asking again could only be refused again. */}
              {existing === undefined && (
                <Button type="primary" htmlType="submit" loading={create.isPending}>
                  {text.reverseConfirm}
                </Button>
              )}
            </DialogButtons>
          </Form>
        </>
      )}
    </FormDialog>
  );
}
