import { Card, ConfigProvider, Flex } from 'antd';
import type { ReactNode } from 'react';

import { messages } from '../lib/messages';
import { tabTitle } from '../lib/navigation';
import { contentTheme, frameTheme } from '../theme';
import { JsmMark } from './JsmMark';
import styles from './SignInFrame.module.css';

interface SignInFrameProps {
  title: string;
  children: ReactNode;
}

/** The screen before there is a Session: a sheet of paper in the graphite frame. */
export function SignInFrame({ title, children }: SignInFrameProps) {
  return (
    <ConfigProvider theme={frameTheme}>
      <title>{tabTitle(title)}</title>
      <Flex vertical justify="center" align="center" rootClassName={styles.frame ?? ''}>
        <div className={styles.column}>
          <p className={styles.brand}>
            <JsmMark className={styles.mark} />
            {messages.appName}
          </p>
          <ConfigProvider theme={contentTheme}>
            <Card>
              <h1 className={styles.title}>{title}</h1>
              {children}
            </Card>
          </ConfigProvider>
        </div>
      </Flex>
    </ConfigProvider>
  );
}
