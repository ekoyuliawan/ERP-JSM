import { Button, Typography } from 'antd';
import { useId, useState } from 'react';

/**
 * Help too long to stand above what it is about: closed until asked for. In a row that wraps, the
 * text opens on a line of its own under the button.
 */
export function FoldedHelp({ label, help }: { label: string; help: readonly string[] }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <>
      <Button
        type="link"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => {
          setOpen(!open);
        }}
      >
        {label}
      </Button>
      <div id={id} hidden={!open}>
        {help.map((paragraph) => (
          <Typography.Paragraph key={paragraph} type="secondary">
            {paragraph}
          </Typography.Paragraph>
        ))}
      </div>
    </>
  );
}
