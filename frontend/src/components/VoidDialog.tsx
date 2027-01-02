import { zodResolver } from '@hookform/resolvers/zod';
import { Alert, Button, Form, theme } from 'antd';
import { useForm } from 'react-hook-form';

import { useActionFocus } from '../hooks/useActionFocus';
import { useUnsavedChanges } from '../hooks/useUnsavedChanges';
import type { JournalEntry, JournalEntryLine } from '../lib/api/client';
import { today } from '../lib/dates';
import { isForeignEntry } from '../lib/journal';
import { messages } from '../lib/messages';
import { formatAmount } from '../lib/money';
import { placeServerErrors } from '../lib/serverErrors';
import { type VoidValues, voidFields, voidSchema } from '../lib/voidForm';
import { Amount } from './Amount';
import { DateField } from './DocumentFormFields';
import { DialogButtons } from './Dialog';
import { FormDialog } from './FormDialog';
import type { RecapRow } from './PostingRecap';
import { requiredMark } from './RequiredMark';
import { SaveErrors } from './SaveErrors';
import { SheetLines } from './SheetLines';
import { TextField } from './TextField';
import styles from './VoidDialog.module.css';

const text = messages.voidForm;
const voidDateId = 'void-date';

interface VoidDialogProps {
  /** Names the dialog, e.g. "Void Faktur Penjualan INV/2026/03/0001". */
  title: string;
  /** What a void does to this kind of document. */
  help: string;
  /** What is being voided, read back above the form. */
  summary: readonly RecapRow[];
  /** What the User still has to do elsewhere, e.g. for a recorded Faktur Pajak. */
  warning?: string | undefined;
  /** The Journal Entry the void reverses, and how the Jurnal Pembalik will read. */
  reversal?: { title: string; entry: JournalEntry; minorUnit: number } | undefined;
  confirmLabel: string;
  conflictMessage: string;
  failedMessage: string;
  /** Voids the document; the dialog closes once it resolves and shows why if it rejects. */
  onVoid: (values: VoidValues) => Promise<unknown>;
  pending: boolean;
  /** The last void's error, shown above the form. */
  error: Error | null;
  onClose: () => void;
}

interface NumberedLine extends JournalEntryLine {
  no: number;
}

/** Asks for the void date (today unless changed) and the reason, then voids a posted document. */
export function VoidDialog({
  title,
  help,
  summary,
  warning,
  reversal,
  confirmLabel,
  conflictMessage,
  failedMessage,
  onVoid,
  pending,
  error,
  onClose,
}: VoidDialogProps) {
  const { token } = theme.useToken();
  const { control, handleSubmit, setError, formState } = useForm<VoidValues>({
    resolver: zodResolver(voidSchema),
    mode: 'onTouched',
    defaultValues: { void_date: today(), reason: '' },
  });
  const unsaved = useUnsavedChanges(formState.isDirty);
  const { sentFrom, mayFocus } = useActionFocus();

  const onSubmit = handleSubmit(async (values) => {
    sentFrom();
    try {
      await onVoid(values);
      unsaved.saved(onClose);
    } catch (failure) {
      placeServerErrors(failure, voidFields, setError);
    }
  });

  return (
    <FormDialog title={title} unsaved={unsaved} onClose={onClose} wide>
      {(close) => (
        <>
          <dl className={styles.summary}>
            {summary.map(({ label, value }) => (
              <div key={label} className={styles.fact}>
                <dt className={styles.label}>{label}</dt>
                <dd className={styles.value}>{value}</dd>
              </div>
            ))}
          </dl>
          <p style={{ color: token.colorTextSecondary }}>{help}</p>
          {warning !== undefined && (
            <Alert
              type="warning"
              showIcon
              style={{ marginBottom: token.marginMD }}
              title={warning}
            />
          )}
          <SaveErrors
            error={error}
            fields={voidFields}
            conflictMessage={conflictMessage}
            failedMessage={failedMessage}
            mayFocus={mayFocus}
          />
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
              name="void_date"
              idPrefix="void"
              label={text.dateLabel}
              required
              id={voidDateId}
            />
            <TextField
              control={control}
              name="reason"
              idPrefix="void"
              label={text.reasonLabel}
              required
              multiline
            />
            {reversal !== undefined && <Reversal {...reversal} />}
            <DialogButtons>
              <Button onClick={close}>{text.cancel}</Button>
              <Button type="primary" danger htmlType="submit" loading={pending}>
                {confirmLabel}
              </Button>
            </DialogButtons>
          </Form>
        </>
      )}
    </FormDialog>
  );
}

/** Narrower than this, the Jurnal Pembalik scrolls sideways instead of squeezing its amounts. */
const reversalMinWidth = 480;

/** The Jurnal Pembalik a void will make: each line of the Journal Entry with its side swapped. */
function Reversal({
  title,
  entry,
  minorUnit,
}: {
  title: string;
  entry: JournalEntry;
  minorUnit: number;
}) {
  const journal = messages.journalEntry;
  const swapped: Record<JournalEntryLine['side'], JournalEntryLine['side']> = {
    DEBIT: 'CREDIT',
    CREDIT: 'DEBIT',
  };
  return (
    <div className={styles.reversal}>
      {isForeignEntry(entry) && <div className={styles.label}>{journal.baseAmounts}</div>}
      {/* A long entry shows its first lines, like the sheet, so the buttons stay near. */}
      <SheetLines<NumberedLine>
        rowKey="no"
        label={title}
        anchored={false}
        // Fixed columns, so that a long Akun turns to more lines instead of pushing a side out.
        tableLayout="fixed"
        minWidth={reversalMinWidth}
        dataSource={entry.lines.map((line, index) => ({ ...line, no: index + 1 }))}
        columns={[
          {
            title,
            key: 'account',
            className: styles.account ?? '',
            render: (_, { account }) => journal.refLabel(account.code, account.name),
          },
          ...(['DEBIT', 'CREDIT'] as const).map((side) => ({
            title: journal.side[side],
            key: side.toLowerCase(),
            align: 'right' as const,
            render: (_: unknown, line: JournalEntryLine) =>
              swapped[line.side] === side ? (
                <Amount shown={formatAmount(line.amount_base, minorUnit)} />
              ) : (
                '–'
              ),
          })),
        ]}
      />
    </div>
  );
}
