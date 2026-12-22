import { createLink } from '@tanstack/react-router';
import { Button, type ButtonProps } from 'antd';

// No `type`: createLink drops a prop of that name from whatever it wraps, without an error.
interface LinkButtonProps extends Omit<ButtonProps, 'type'> {
  /** The main button of its screen. */
  primary?: boolean;
}

function LinkButton({ primary = false, children, ...props }: LinkButtonProps) {
  return (
    // `type` only when asked for: AntD lets any `type` override `variant` and `color`.
    <Button {...props} {...(primary && { type: 'primary' })}>
      {children}
    </Button>
  );
}

/** A router link that looks like an AntD Button: Button renders an <a> once it has an href. */
export const ButtonLink = createLink(LinkButton);
