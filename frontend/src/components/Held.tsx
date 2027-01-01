import { Card } from 'antd';
import type { ReactNode } from 'react';

import styles from './Held.module.css';
import { ContentOutline } from './LoadOutline';

/**
 * Parts that would move as each one's data arrives, shown together (#750): until then an outline
 * stands in their place. They are mounted meanwhile, so each asks for what it needs, and are
 * neither seen, focused, nor read out.
 */
export function Held({ held, children }: { held: boolean; children: ReactNode }) {
  return (
    <div className={styles.held}>
      {held && (
        <Card className={styles.outline ?? ''}>
          <ContentOutline />
        </Card>
      )}
      <div className={styles.content} style={held ? { visibility: 'hidden' } : undefined}>
        {children}
      </div>
    </div>
  );
}
