import { createLink } from '@tanstack/react-router';
import { Button } from 'antd';

/** A router link that looks like an AntD Button: Button renders an <a> once it has an href. */
export const ButtonLink = createLink(Button);
