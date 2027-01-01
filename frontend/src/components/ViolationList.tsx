import { theme } from 'antd';

import type { FieldError } from '../lib/api/client';
import { asSentence, lineOfField } from '../lib/serverErrors';

/** Every rule a document breaks, each with the line it is on. */
export function ViolationList({
  fields,
  lineError,
}: {
  fields: readonly FieldError[];
  lineError: (line: number, message: string) => string;
}) {
  const { token } = theme.useToken();
  return (
    <ul style={{ margin: 0, paddingInlineStart: token.paddingLG }}>
      {fields.map(({ field, message }, index) => {
        const line = lineOfField(field);
        // One field may break more than one rule.
        return (
          <li key={`${String(index)}-${field}`}>
            {line === undefined ? asSentence(message) : lineError(line, message)}
          </li>
        );
      })}
    </ul>
  );
}
