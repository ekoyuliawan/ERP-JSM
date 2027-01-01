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

/** The heading of a section of a statement. */
export const sectionClass = styles.section ?? '';

/** The Kode or Nomor that opens a record, heavier than the words beside it. */
export const codeClass = styles.code ?? '';

/** A name that stands beside another in its row and asks for less room. */
export const shortNameClass = styles.shortName ?? '';

/** The same on one line of a report, ending in an ellipsis. */
export const shortSheetNameClass = styles.shortSheetName ?? '';

/** A date, never broken over two lines. */
export const wholeClass = styles.whole ?? '';

/** A row of a final total, under whose figures stands a double rule. */
export const totalRowClass = styles.total ?? '';

/** A button in a row, which keeps the row as high as its line of text. */
export const rowActionClass = styles.action ?? '';

/** The column of a row's buttons and links, head and cells, which paper leaves out. */
export const actionsColumnClass = 'row-actions';
/** What heads the rows under it in a printed report, which a sheet does not end on. */
export const groupHeadClass = 'group-head';

/** A short part of a page, which paper keeps on one sheet under its name. */
export const keptOnSheetClass = styles.keptOnSheet ?? '';

/** A row that no longer counts for new work: a Dibatalkan document, a Nonaktif record. */
export const mutedRowClass = styles.muted ?? '';
