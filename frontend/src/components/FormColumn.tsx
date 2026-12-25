import { Col, Row } from 'antd';
import type { ReactNode } from 'react';

/** Holds a form to part of a wide sheet: fields as wide as the sheet are hard to scan. */
export function FormColumn({ children }: { children: ReactNode }) {
  return (
    <Row>
      <Col xs={24} xl={16}>
        {children}
      </Col>
    </Row>
  );
}
