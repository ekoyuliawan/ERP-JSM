import styles from './PageTable.module.css';

/** How a table that is the page's own content looks, as on a list and a report. */
export const pageTableLook = {
  className: styles.table ?? '',
  classNames: {
    header: { cell: styles.headCell ?? '' },
    body: { cell: styles.cell ?? '' },
    pagination: { root: styles.pager ?? '' },
  },
};

/** A name or description, which keeps its room and turns to the next line wherever it must. */
export const nameClass = styles.name ?? '';

/** A row of a final total, under whose figures stands a double rule. */
export const totalRowClass = styles.total ?? '';
