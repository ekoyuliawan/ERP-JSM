import { Row, Typography, theme } from 'antd';
import type { ReactNode } from 'react';

/** The fields of a form above its lines, on 24 columns: each in a `Col` of its width. */
export function HeaderFields({ children }: { children: ReactNode }) {
  const { token } = theme.useToken();
  return <Row gutter={[token.marginLG, token.marginXS]}>{children}</Row>;
}

/** Fields of a form that stand apart under a name of their own, such as a transfer's fee. */
export function FormSection({
  title,
  help,
  children,
}: {
  title: string;
  help: string;
  children: ReactNode;
}) {
  const { token } = theme.useToken();
  return (
    <>
      <Typography.Title level={2} style={{ fontSize: token.fontSizeHeading5 }}>
        {title}
      </Typography.Title>
      <Typography.Paragraph type="secondary">{help}</Typography.Paragraph>
      {children}
    </>
  );
}
