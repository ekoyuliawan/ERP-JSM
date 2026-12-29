import { Input } from 'antd';
import type { ComponentProps } from 'react';

import { useFoldedText } from '../hooks/useFoldedText';

/** A text area of one line until it is typed in: see useFoldedText. */
export function FoldedTextArea({
  value,
  onBlur,
  ...props
}: Omit<ComponentProps<typeof Input.TextArea>, 'value' | 'onFocus'> & { value: string }) {
  const folded = useFoldedText(value);
  return (
    <Input.TextArea
      {...props}
      rows={1}
      title={value}
      value={value}
      onFocus={folded.onFocus}
      onBlur={(event) => {
        folded.onBlur(event);
        onBlur?.(event);
      }}
    />
  );
}
