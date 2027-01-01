import { theme } from 'antd';

import type { FieldError } from '../lib/api/client';
import { lineOfField } from '../lib/serverErrors';

const capitalized = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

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
            {/* The server writes its reasons to stand after a field's name. */}
            {line === undefined ? capitalized(message) : lineError(line, message)}
          </li>
        );
      })}
    </ul>
  );
}
