import { Col, Form, Row, theme } from 'antd';
import type { ReactNode } from 'react';

import styles from './FieldPair.module.css';

/** Isian that are read together: side by side over the whole width, with what is said of both. */
export function FieldPair({ hint, children }: { hint: string; children: ReactNode[] }) {
  const { token } = theme.useToken();
  return (
    <Form.Item extra={hint} className={styles.pair ?? ''}>
      <Row gutter={token.marginSM}>
        {children.map((child, index) => (
          <Col key={index} flex="1 1 0" className={styles.side ?? ''}>
            {child}
          </Col>
        ))}
      </Row>
    </Form.Item>
  );
}
