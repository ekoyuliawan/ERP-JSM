import { Flex, Form, Typography } from 'antd';
import { Fragment, type ReactNode } from 'react';

import styles from './DateFilter.module.css';
import invalidFocus from './InvalidFocus.module.css';

interface RangeBoxProps {
  label: string;
  /** The id of the first input, which the label names. */
  htmlFor: string;
  /** The two inputs, borderless, each with the class that gives its width. */
  ends: readonly { id: string; className: string | undefined; input: ReactNode }[];
  /** Why the ends are wrong, written under both; a message said twice is written once. */
  messages: readonly (string | undefined)[];
  /** The id of the message, which a wrong input is described by. */
  helpId: string;
  /** The names of the form's fields the ends are, where they are a form's (DocumentFormPage). */
  fields?: readonly string[];
}

/** The two ends of a range as one isian, under one label. */
export function RangeBox({ label, htmlFor, ends, messages, helpId, fields }: RangeBoxProps) {
  const shown = [...new Set(messages.flatMap((message) => message ?? []))];
  const invalid = shown.length > 0;
  return (
    <Form.Item label={label} htmlFor={htmlFor} data-field={fields?.join(' ')}>
      <Flex
        align="center"
        gap="small"
        className={`${styles.ends ?? ''} ${invalidFocus.range ?? ''}`}
        data-invalid={invalid}
        // The box draws the one edge around both inputs, so it is marked and they are not.
        data-marks-invalid
      >
        {ends.map(({ id, className, input }, index) => (
          <Fragment key={id}>
            {index > 0 && (
              <span className={styles.dash} aria-hidden>
                –
              </span>
            )}
            <div className={className}>{input}</div>
          </Fragment>
        ))}
      </Flex>
      {invalid && (
        <Typography.Text
          id={helpId}
          type="danger"
          className={styles.message ?? ''}
          // A message of what is wrong, as AntD's own (FoldedFields).
          data-field-error
        >
          {shown.join(' ')}
        </Typography.Text>
      )}
    </Form.Item>
  );
}
