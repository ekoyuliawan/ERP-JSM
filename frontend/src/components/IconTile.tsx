import type { Icon as PhosphorIcon } from '@phosphor-icons/react';

import { pictureWeight } from '../theme';
import styles from './IconTile.module.css';

/** An icon on a square of its own wash: beside a page's title, or smaller beside a part's or a row's. */
export function IconTile({ Icon, small = false }: { Icon: PhosphorIcon; small?: boolean }) {
  return (
    <span aria-hidden className={`${styles.tile ?? ''} ${small ? (styles.small ?? '') : ''}`}>
      <Icon weight={pictureWeight} size="58%" />
    </span>
  );
}
