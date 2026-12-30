import { Card, Flex } from 'antd';
import type { ReactNode } from 'react';

import { messages } from '../lib/messages';
import { tabTitle } from '../lib/navigation';
import styles from './SignInFrame.module.css';

interface SignInFrameProps {
  title: string;
  children: ReactNode;
}

/** The screen before there is a Session: a sheet of paper on the canvas. */
export function SignInFrame({ title, children }: SignInFrameProps) {
  return (
    <>
      <title>{tabTitle(title)}</title>
      <Flex vertical justify="center" align="center" rootClassName={styles.frame ?? ''}>
        <main className={styles.column}>
          <p className={styles.brand}>{messages.appName}</p>
          <Card>
            <h1 className={styles.title}>{title}</h1>
            {children}
          </Card>
        </main>
      </Flex>
    </>
  );
}
