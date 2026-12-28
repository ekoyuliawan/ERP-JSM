// The Klasik look (#263): the only place a colour, spacing, radius or font is written down.
// Components read these through `theme.useToken()`, style sheets through `var(--ant-…)`.
import { type ConfigProviderProps, type ThemeConfig, theme } from 'antd';

import invalidFocus from './components/InvalidFocus.module.css';

// The palette (#263). Content is ink on paper; the frame is the reverse, with brass for accent.
const ink = '#211e1c';
const muted = '#5f5952';
const paper = '#ffffff';
const rowTint = '#f7f6f4';
const hairline = '#e2dfdb';
const edge = '#8f8982';
const teal = '#125b6b';
const tealWash = '#e2eff1';
const cream = '#f8f5f1';
const sand = '#c4bbb1';
const raised = '#2e2a27';
const frameRule = '#4a443f';
const frameError = '#f5a89c';
const brass = '#dcbd84';

const fonts = {
  fontFamily: "'Source Sans 3 Variable', system-ui, sans-serif",
  // Not an AntD token: theme.css gives it to headings. Numbers without a unit are strings,
  // or their CSS variable would get one.
  fontFamilyHeading: "'Source Serif 4 Variable', Georgia, serif",
};

const headings = {
  fontWeightPageTitle: '480',
  fontWeightSectionTitle: '560',
  // Not AntD tokens: the figures a document is read for, the lead one larger (#263).
  fontSizeFigure: 32,
  fontSizeFigureMinor: 19,
  fontWeightFigureMinor: '500',
  letterSpacingTitle: '-0.012em',
  fontSizeHeading4: 28,
  lineHeightHeading4: 1.25,
  fontSizeHeading5: 18,
};

const shape = {
  fontSize: 15,
  borderRadius: 5,
  borderRadiusLG: 6,
  borderRadiusSM: 3,
  controlHeight: 38,
  // Not an AntD token: the margin of a page at the widths it is designed for (AppShell, and
  // Page, which reaches back over it).
  pagePadding: 40,
  // Not AntD tokens: how wide the column beside a document's sheet is, how thick the double
  // rule under a final total is, and how thick the bar of what is paid is.
  sideColumnWidth: 300,
  totalRuleWidth: 4,
  meterHeight: 4,
  totalsWidth: 320,
  // Not AntD tokens: how wide a name or description may run in a list before it wraps, how wide
  // the search in the bar is, and how wide the filters of a list are, so they stand in one row.
  listTextWidth: 320,
  lineNameWidth: 200,
  // Not an AntD token: the room of a second, shorter name in the same row, as a Pusat Biaya.
  shortNameWidth: 120,
  // Not an AntD token: how wide the question before a Posting is, so a Total is read on one line.
  recapWidth: 360,
  lineNoteWidth: 88,
  searchWidth: 270,
  // Not an AntD token: the column of a line's number in a line grid.
  lineNumberWidth: 44,
  // The columns of a document's line grid. An amount's holds 13 digits and the sen.
  amountColumnWidth: 150,
  nameColumnWidth: 208,
  quantityColumnWidth: 88,
  codeColumnWidth: 92,
  // On a grid with many amounts, such as a Penerimaan's: an amount's column below 1200px, and the
  // column of a deduction, which holds an amount under 1.000.000.000 whole, and from 1440px one
  // under 10.000.000.000.
  figureColumnWidth: 130,
  deductionColumnWidth: 112,
  wideDeductionColumnWidth: 128,
  unitColumnWidth: 64,
  dateColumnWidth: 160,
  filterRefWidth: 200,
  filterAccountWidth: 280,
  filterStatusWidth: 120,
  filterDateWidth: 120,
  motionDurationFast: '220ms',
  motionDurationMid: '220ms',
  motionDurationSlow: '220ms',
};

const primary = {
  colorPrimary: '#17697a',
  colorPrimaryHover: '#115565',
  colorPrimaryActive: '#0d4552',
};

const button = {
  ...primary,
  fontWeight: 600,
  primaryColor: paper,
  primaryShadow: 'none',
  defaultShadow: 'none',
  dangerShadow: 'none',
  paddingInline: 16,
};

const panelShadow = '0 0 0 1px rgb(33 30 28 / 8%), 0 20px 48px rgb(33 30 28 / 20%)';

const field = {
  activeBorderColor: primary.colorPrimary,
  hoverBorderColor: muted,
};

const frameSizes = { signInWidth: 380 };

// Not an AntD token: what marks the page open now, the brand and the User. darkAlgorithm dims
// colorLink, a seed, so it cannot say this.
const frameAccent = { colorFrameAccent: brass };
// Not an AntD token either: a figure that is wrong, such as a Selisih that is not 0.
const frameAlert = { colorFrameError: frameError };

/** How wide the options of a list's filter open: the isian cuts a long name short. */
export const filterPopupWidth = 320;

/** Icons are Phosphor's, the size of the text beside them (#263). */
export const iconDefaults = { size: 17, weight: 'regular' } as const;

// Not AntD tokens: the colour of each Document Status, and of its icon where that is not the
// colour of its words.
const statusColors = {
  colorStatusDraft: muted,
  colorStatusSubmitted: '#8a4b08',
  colorStatusPosted: '#2e6236',
  colorStatusVoided: muted,
  colorStatusIcon: 'currentColor',
};
// In the frame the words are the frame's text and the icon its accent.
const frameStatusColors = {
  colorStatusDraft: cream,
  colorStatusSubmitted: cream,
  colorStatusPosted: cream,
  colorStatusVoided: cream,
  colorStatusIcon: brass,
};

/** Paper, cards and tables: the content of every screen. */
export const contentTheme: ThemeConfig = {
  // Nothing of the frame around it reaches the content.
  inherit: false,
  token: {
    ...fonts,
    ...headings,
    ...shape,
    ...primary,
    ...statusColors,
    colorPrimaryBorder: primary.colorPrimary,
    colorInfo: teal,
    colorInfoBg: tealWash,
    colorLink: teal,
    colorLinkHover: ink,
    colorSuccess: '#2e6236',
    colorSuccessBg: '#e8f1e8',
    colorWarning: '#8a4b08',
    colorWarningBg: '#fbeeda',
    colorError: '#a32a21',
    colorErrorBg: '#faebe8',
    colorText: ink,
    colorTextHeading: ink,
    colorTextSecondary: muted,
    colorTextTertiary: muted,
    colorTextDescription: muted,
    colorTextQuaternary: muted,
    colorTextPlaceholder: muted,
    colorFillTertiary: 'transparent',
    colorFillSecondary: hairline,
    colorBgLayout: '#f0efed',
    colorBgContainer: paper,
    colorBorder: edge,
    colorBorderSecondary: hairline,
    controlItemBgActive: tealWash,
    controlItemBgHover: rowTint,
    boxShadow: panelShadow,
    boxShadowSecondary: panelShadow,
  },
  components: {
    Button: {
      ...button,
      defaultBorderColor: edge,
      defaultHoverColor: ink,
      defaultHoverBorderColor: ink,
      defaultActiveColor: ink,
      defaultActiveBorderColor: ink,
    },
    Table: {
      headerBg: paper,
      headerColor: muted,
      headerSplitColor: 'transparent',
      headerBorderRadius: 0,
      rowHoverBg: rowTint,
      // AntD's own is so dark that a status colour on it cannot be read.
      rowSelectedHoverBg: tealWash,
      // A row of one line of text is 44px, whatever the size of its table.
      cellPaddingBlock: 10,
      cellPaddingInline: 10,
      cellPaddingBlockSM: 10,
      cellPaddingInlineSM: 10,
      borderColor: hairline,
    },
    // The tags without a status colour, such as an inactive record's.
    Tag: { defaultBg: '#eeecea', defaultColor: muted },
    Form: { labelFontSize: 14, labelColor: muted },
    Select: { ...field, optionSelectedBg: tealWash, optionSelectedColor: ink },
    Input: field,
    DatePicker: field,
    Alert: { borderRadiusLG: 5 },
    Pagination: { itemActiveBg: tealWash },
  },
};

/** The graphite frame around the content. */
export const frameTheme: ThemeConfig = {
  inherit: false,
  algorithm: theme.darkAlgorithm,
  token: {
    ...fonts,
    ...headings,
    ...shape,
    ...primary,
    colorPrimaryBorder: brass,
    colorLink: brass,
    colorText: cream,
    colorTextHeading: cream,
    colorTextSecondary: sand,
    colorTextDescription: sand,
    colorTextPlaceholder: sand,
    colorBgLayout: ink,
    colorBgContainer: raised,
    colorBgElevated: raised,
    colorBorder: sand,
    colorBorderSecondary: frameRule,
    colorError: frameError,
    ...frameSizes,
    ...frameStatusColors,
    ...frameAccent,
    ...frameAlert,
  },
  components: {
    // darkAlgorithm dims colorPrimary, so the primary button states it again.
    Button: {
      ...button,
      defaultBg: 'transparent',
      defaultColor: cream,
      defaultBorderColor: sand,
      defaultHoverBg: raised,
      defaultHoverColor: cream,
      defaultHoverBorderColor: cream,
      defaultActiveBg: frameRule,
      defaultActiveColor: cream,
      defaultActiveBorderColor: cream,
    },
    // darkAlgorithm dims colorPrimary below what shows on the frame.
    Spin: { colorPrimary: brass },
    // The User's initial in the bar.
    Avatar: { containerSize: 32 },
    // The same for a dangerous item of a menu, such as Void under Aksi lain: darkAlgorithm dims
    // it below what reads on the menu, and hovering it writes on it.
    Dropdown: { colorError: frameError, colorTextLightSolid: ink },
  },
};

/** A document's lines on its sheet: seven columns and more beside a column of 300px. */
export const sheetLinesTheme: ThemeConfig = {
  components: { Table: { cellPaddingInlineSM: 4 } },
};

/** A line grid: its isian stand in cells, with nothing kept below them for a message. */
export const lineGridTheme: ThemeConfig = {
  token: { controlPaddingHorizontal: 8 },
  components: {
    Form: { itemMarginBottom: 0 },
    Input: { paddingInline: 8 },
    Select: { paddingSM: 8 },
  },
};

/** A row of filters: nothing is kept under an isian for a message it does not have. */
export const filterTheme: ThemeConfig = {
  components: { Form: { itemMarginBottom: 0, verticalLabelPadding: 0 } },
};

/**
 * For a dialog a key opens: it is there at once, gone at once with the focus given back, and above
 * whatever is open, such as the confirmation of a Posting (1060).
 */
export const instantTheme: ThemeConfig = { token: { motion: false, zIndexPopupBase: 1100 } };

/** Marks a focused isian that is wrong, which the underlined look leaves alike (#324). */
const invalidFocusConfig = { classNames: { root: invalidFocus.field ?? '' } };

/** How the application is set up: the content theme, and the look AntD takes as a prop. */
export const appearance: ConfigProviderProps = {
  theme: contentTheme,
  variant: 'underlined',
  input: invalidFocusConfig,
  textArea: invalidFocusConfig,
  inputNumber: invalidFocusConfig,
  inputPassword: invalidFocusConfig,
  select: invalidFocusConfig,
  datePicker: invalidFocusConfig,
  // A page title in the larger serif turns to a second line instead of being cut off.
  card: { styles: { title: { whiteSpace: 'normal' } } },
};
