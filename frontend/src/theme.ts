// The 4B look (ADR 0024): the only place a colour, spacing, radius or font is written down.
// Components read these through `theme.useToken()`, style sheets through `var(--ant-…)`.
import type { ConfigProviderProps, ThemeConfig } from 'antd';

import fieldMessage from './components/FieldMessage.module.css';
import invalidFocus from './components/InvalidFocus.module.css';
import look from './components/Appearance.module.css';
import popups from './components/Popups.module.css';
import primaryButton from './components/PrimaryButton.module.css';

// The palette. Purple marks what is chosen or focused, and links; yellow is the one next step;
// green, orange and red are states.
const ink = '#1d1828';
const muted = '#5b5269';
const hairline = '#e3dfea';
const edge = '#857b95';
const canvas = '#f1eff5';
const paper = '#ffffff';
const band = '#f7f5fa';
const faded = '#b4abc2';
const bone = '#e6e1ee';
const purple = '#5b34c9';
const purpleDeep = '#47279f';
const purpleWash = '#f0ebfc';
const purpleFaint = '#a99bdd';
const purpleSoft = '#cfc3f5';
const rowTint = '#f3effb';
const yellow = '#ffc83d';
const yellowDeep = '#f2b51c';
const yellowEdge = '#a87a00';
const red = '#b3261e';
const redDeep = '#8f1c15';
const redWash = '#fdf0ee';
const redEdge = '#e9b4af';
const redBar = '#d65a50';
const green = '#13713d';
const greenWash = '#eaf5ee';
const greenEdge = '#a9d3b9';
const orange = '#9a4b00';
const orangeWash = '#fff5e4';
const orangeEdge = '#e5c68f';
const blue = '#1c5dbe';

const fontFamily = "'Instrument Sans Variable', system-ui, sans-serif";
// The keys of a shortcut are set in the font of the text too.
const fonts = { fontFamily, fontFamilyCode: fontFamily };

// Five sizes: 13, 14, 16, 20 and 28. Numbers without a unit are strings, or their CSS variable
// would get one.
const text = {
  fontSize: 14,
  lineHeight: 20 / 14,
  fontSizeSM: 13,
  lineHeightSM: 18 / 13,
  fontSizeLG: 16,
  lineHeightLG: 1.5,
  fontSizeXL: 20,
  fontSizeHeading1: 28,
  fontSizeHeading2: 20,
  fontSizeHeading3: 20,
  fontSizeHeading4: 20,
  lineHeightHeading4: 1.4,
  fontSizeHeading5: 16,
  fontWeightStrong: 600,
  // Not AntD tokens: the weight between text and strong, and the figures a document is read for,
  // the lead one larger.
  fontWeightMedium: '500',
  fontSizeFigure: 28,
  fontSizeFigureMinor: 16,
  letterSpacingTitle: '-0.01em',
};

const shape = {
  borderRadius: 6,
  borderRadiusLG: 10,
  borderRadiusSM: 4,
  controlHeight: 36,
  // Not an AntD token: the form a User signs in with.
  signInWidth: 380,
  // Not AntD tokens: on the sheet before a Session, the tile of the company's logo, and the room
  // kept for its mark, so the form stays put when the answer arrives: the tile, a name of three
  // lines, and the application's. Both smaller where the mark stands over the form.
  signInLogoHeight: 96,
  signInLogoHeightNarrow: 64,
  signInBrandHeight: 224,
  signInBrandHeightNarrow: 192,
  // Not an AntD token: the room of the sheet with its complaints, so it grows downwards in it.
  signInSheetHeight: 400,
  // Not AntD tokens: the frame of every page. The rail of modules, the panel one opens, the bar
  // above the page, and the margin at a page's sides.
  railWidth: 96,
  panelWidth: 288,
  railItemHeight: 56,
  barHeight: 48,
  pagePadding: 16,
  // Not an AntD token: an icon and its word, such as a status's.
  iconGap: 6,
  // Not AntD tokens: what stands in the bar. The search, and the name of the User before it is cut.
  searchWidth: 200,
  accountWidth: 160,
  // Not an AntD token: each of the two lines of the User's button, which with its room keeps the
  // bar as tall as it is.
  accountLineHeight: 16,
  // Not an AntD token: Bantuan beside the page.
  helpWidth: 340,
  // Not AntD tokens: how thick the double rule under a final total is, and how thick the bar of
  // what is paid is.
  totalRuleWidth: 4,
  meterHeight: 8,
  totalsWidth: 320,
  // Not an AntD token: the width from which the wider column of Beranda turns to its own row.
  recapWidth: 360,
  lineNoteWidth: 88,
  // Not an AntD token: the least room a document's party keeps in the strip of facts.
  partyWidth: 208,
  // Not an AntD token: how wide the words and facts beside a document's totals may run.
  aboutWidth: 420,
  // Not an AntD token: the column of a line's number in a line grid.
  lineNumberWidth: 44,
  // Not an AntD token: the least a line grid is wide, so its names keep a column on a narrow window.
  lineGridMinWidth: 900,
  // Not AntD tokens: the fields above a form's lines, each as wide as what it holds; how far a name
  // may stretch; the height of the label over them; and the folded Catatan once it is open.
  fieldNameMaxWidth: 480,
  fieldLabelHeight: 20,
  notesWidth: 360,
  // Not AntD tokens: the buttons at the end of a line.
  lineButtonWidth: 28,
  // On a grid with many amounts, such as a Penerimaan's: an amount's column below 1200px, which
  // holds 11 digits and the sen, and the column of a deduction, which holds an amount under
  // 1.000.000.000 whole, and wider one under 10.000.000.000.
  figureColumnWidth: 122,
  tightDeductionColumnWidth: 110,
  deductionColumnWidth: 124,
  wideDeductionColumnWidth: 137,
  // Not AntD tokens: the column heads and the foot of a list, and the panels its buttons open.
  listHeadHeight: 32,
  // The letters of a list on paper, a sheet of which is half as wide as the window (#778).
  listPrintFontSize: 12,
  // What a longer text keeps on paper beside the names: about sixteen letters (#814).
  listPrintWordsRoom: 130,
  // Two lines of a column name fit in the head.
  headLineHeight: 16,
  listFootHeight: 40,
  listPanelWidth: 300,
  // Not AntD tokens: how wide the filters of a list are, so they stand in one row.
  filterAccountWidth: 280,
  // What a statement is compared with, under its longest choice.
  filterCompareWidth: 240,
  filterDateWidth: 100,
  monthEndWidth: 84,
  motionDurationFast: '120ms',
  motionDurationMid: '160ms',
  motionDurationSlow: '200ms',
};

/** The sizes of a window that change how much room things take, as media queries. */
export const windowQueries = {
  short: '(max-height: 760px)',
  below1240: '(max-width: 1239.98px)',
  below1366: '(max-width: 1365.98px)',
  below1440: '(max-width: 1439.98px)',
  below1600: '(max-width: 1599.98px)',
  from1680: '(min-width: 1680px)',
} as const;

export type WindowSize = Record<keyof typeof windowQueries, boolean>;

/** A window too narrow for a page's usual arrangement, as the style sheets write it. */
export const below1200Query = '(max-width: 1199.98px)';

/** A short window, such as a laptop's browser, from the width where a form is as tall as it. */
export const shortFormQuery = `(min-width: 1024px) and ${windowQueries.short}`;

/**
 * The isian above a form's lines in such a window: lower, and with the room of one line of a
 * message under them, so more lines show (#569).
 */
export const shortHeadTheme: ThemeConfig = {
  token: { controlHeight: 32 },
  components: { Form: { itemMarginBottom: 24 } },
};

const gridPadding = ({ below1240, below1366 }: Pick<WindowSize, 'below1240' | 'below1366'>) =>
  below1240 ? 6 : below1366 ? 8 : 10;

/** A line of a grid, its rule included, as a row of a list. */
const gridRowHeight = (short: boolean) => (short ? 30 : 36);

// Not AntD tokens: how tall a page's title and the bar at the foot of a form are, the gap between
// the parts of a page, how wide the column beside a document's sheet is, how wide a name or
// description may run in a list before it wraps, and the least room it keeps. Then a document's line
// grid, whose text is a size smaller where its many columns would not fit: the text, the room at the
// sides of a cell, and the columns. An amount's holds 13 digits and the sen.
function sized({ short, below1240, below1366, below1440, from1680 }: WindowSize) {
  return {
    // The lane under a line grid: a line of isian with the same room above and under it, and below
    // 1680px a second one under it for what is said of the taxes, there also while nothing is (#773).
    // Beside the isian, two amounts of some hundred million do not fit a window of 1536px.
    laneHeight: gridRowHeight(short) + (short ? 14 : 20) + (from1680 ? 0 : 26),
    // The fields above a form's lines, each as wide as what it holds: narrower where the window is,
    // so a form keeps them on as few lines, and no name is left alone on one.
    fieldNameWidth: below1240 ? 200 : below1366 ? 220 : 240,
    // A Pelanggan beside many fields; from 1280px its name of 25 letters is whole (#735). Its least,
    // from which it grows into what the line has left: from 1240 to 1365px it is small enough that
    // the line of a Faktur still holds Catatan.
    fieldPartyWidth: below1240 ? 340 : below1366 ? 212 : 280,
    // The Hal of a Faktur, a sentence of 30 to 60 letters (#748).
    fieldSubjectWidth: 480,
    // The longest label of a number, a Pelanggan's No. PO, holds it wider than these.
    fieldNumberWidth: below1240 ? 160 : below1440 ? 176 : 190,
    fieldAmountWidth: 184,
    // A Rekening Kas/Bank chosen above the lines: the company's longest name, of 30 characters in
    // capitals, is whole from 1240px, and from 1366px on a Penerimaan. Wider letters are cut (#806).
    fieldCashAccountWidth: below1240 ? 200 : 296,
    // The Akun of a fee, beside its Nominal: a name such as BIAYA ADM. BANK PERMATA is whole in it
    // from 1240px (#720).
    fieldPairedAccountWidth: below1240 ? 200 : 256,
    // A Kode Pajak of 11 letters and its name, such as PPN12-PPH23 — PPN 12%, whole from 1240px;
    // below it the fields of a Uang Muka have no room left to give (#720).
    fieldCodeWidth: below1240 ? 160 : 216,
    fieldDateWidth: below1240 ? 132 : 148,
    fieldReadWidth: below1366 ? 88 : 104,
    titleHeight: short ? 48 : 56,
    listBarHeight: short ? 44 : 48,
    stripHeight: short ? 32 : 44,
    gridRowHeight: gridRowHeight(short),
    footHeight: short ? 48 : 60,
    pageGap: short ? 12 : from1680 ? 20 : 16,
    sideColumnWidth: below1240 ? 288 : below1440 ? 304 : from1680 ? 400 : 336,
    listTextWidth: below1240 ? 240 : 320,
    filterRefWidth: below1240 ? 172 : 184,
    lineNameWidth: below1240 ? 160 : 200,
    // Barang/Jasa of a Faktur, a name of 25 letters whole. Below 1240px a share of the table would
    // leave the Deskripsi none.
    itemColumnWidth: below1240 ? 'auto' : '18%',
    // Not an AntD token: the room of a second, shorter name in the same row, as a Pusat Biaya.
    shortNameWidth: below1240 ? 104 : 120,
    gridFontSize: below1366 ? '13px' : '14px',
    gridCellPadding: gridPadding({ below1240, below1366 }),
    amountColumnWidth: below1240 ? 148 : below1366 ? 152 : 166,
    // On a grid of rows to check: the document a row is about, which stays in sight when the
    // amounts are scrolled sideways, its due date, and a deduction, such as a Diskon pelunasan.
    // Below 1440px a deduction holds an amount under 10.000.000.000 whole, narrower than an
    // amount's column, so a Penerimaan with its six columns of figures fits its window.
    pickNameColumnWidth: below1240 ? 134 : 152,
    dueDateColumnWidth: below1240 ? 92 : 100,
    pickDeductionColumnWidth: below1240 ? 125 : below1366 ? 130 : below1440 ? 142 : 166,
    dateColumnWidth: below1240 ? 132 : 160,
    quantityColumnWidth: below1366 ? 80 : 88,
    codeColumnWidth: below1240 ? 100 : below1366 ? 104 : 116,
    // A Kode Pajak of 11 letters whole, such as PPN12-PPH23, which its first five do not tell apart.
    // Below 1240px the names beside it have no room left to give.
    taxColumnWidth: below1240 ? 100 : below1366 ? 134 : 142,
    // With the mark of a changed tax beside the code, as on a Tagihan Vendor. Below 1240px it holds
    // "Tanpa pajak", the words of an empty one, beside the room of the mark (#780).
    markedTaxColumnWidth: below1240 ? 116 : below1366 ? 154 : 162,
    // A unit of 11 letters whole, such as Orang/Bulan, with the room its column starts at (#773).
    // Near 1024px the names beside it have no room to give, so it gets the room as the window does.
    unitColumnWidth: below1240 ? 'clamp(58px, 100vw - 966px, 96px)' : below1366 ? 96 : 104,
  };
}

const primary = {
  colorPrimary: purple,
  colorPrimaryHover: purpleDeep,
  colorPrimaryActive: purpleDeep,
  colorPrimaryBg: purpleWash,
  colorPrimaryBgHover: purpleWash,
  colorPrimaryBorder: purple,
};

const popupShadow = '0 0 0 1px rgb(34 24 56 / 14%), 0 16px 40px -12px rgb(34 24 56 / 35%)';

const field = { activeBorderColor: purple, hoverBorderColor: ink };

/** Between a label and its isian under it, in a form and over a list or report alike. */
const labelPadding = '0 0 4px';

/** A menu that fits on neither side of its button moves along it, and is seen whole. */
export const menuOverflow = { adjustX: 1, adjustY: 1, shiftY: true } as const;

/**
 * How far each level of a tree of Akun stands in: its button and the room after it, so a child's
 * button starts under its parent's Kode.
 */
export const treeIndent = 27;

/** The sheet a User signs in on keeps its isian 16px apart, closer than a form of records. */
export const signInTheme: ThemeConfig = { components: { Form: { itemMarginBottom: 16 } } };

/** A master's page: its rows stand closer, so the card of a Pelanggan is seen further (#667). */
export const masterPageTheme: ThemeConfig = { components: { Form: { itemMarginBottom: 16 } } };

/** An aging of 13 digits on A4, whose ten columns are else cut at the edge of the sheet. */
export const longFiguresPaperTheme: ThemeConfig = {
  components: { Table: { cellFontSizeSM: 8.5, cellPaddingInlineSM: 3 } },
};

/** How wide a dialog of isian opens. */
export const dialogWidth = 480;

/** How wide a dialog that shows a table opens. */
export const wideDialogWidth = 960;

/** For the table of a Kredit Pelanggan: its seven columns with amounts of 13 digits (#667). */
export const creditDialogWidth = 1240;

/** How wide the options of a list's filter open: the isian cuts a long name short. */
export const filterPopupWidth = 320;

/**
 * For the choices of a line, whose names often differ only at their end: wide enough for most, and
 * a longer one turns to a second line (#822).
 */
export const lineChoicesWidth = 480;

/**
 * For the choices of a Rekening Kas/Bank, whose code of 12 letters stands before a name of 30, and
 * of an Akun or a Pusat Biaya above the lines.
 */
export const accountPopupWidth = 420;

/** For the choices of a Faktur Penjualan: its number, its Pelanggan and what it still owes. */
export const invoicePopupWidth = 480;

/** Icons are Phosphor's, a little larger than the text beside them. */
export const iconDefaults = { size: 17, weight: 'regular' } as const;

/** The icon of a module in the rail, and of a page in the menu. */
export const moduleIcon = { size: 20, weight: 'fill' } as const;
export const pageIconSize = 18;

// Not AntD tokens: the colour of the icon of each state a record is in; its words are the text's.
const statusColors = {
  colorStatusDraft: muted,
  colorStatusSubmitted: purple,
  colorStatusPosted: green,
  colorStatusAttention: orange,
  colorStatusVoided: muted,
};

// Not AntD tokens: the edge of the yellow button, and the bars that show a share of a whole, the
// second for what is late.
const marks = {
  colorPrimaryEdge: yellowEdge,
  colorMeter: purpleFaint,
  colorMeterLate: redBar,
  // The band under the figures of a total.
  colorTotalsBg: band,
};

/** What a cell of a table keeps at its sides: less below 1440px, where the rail leaves less. */
function cellPaddingInlineAt({ below1440 }: WindowSize): number {
  return below1440 ? 8 : 10;
}

/** The whole application but the rail, in a window of `size`. */
export function contentThemeAt(size: WindowSize): ThemeConfig {
  // A row of one line of text is 36px, or 30px in a short window, its rule included.
  const cellPaddingBlock = size.short ? 4.5 : 7.5;
  const cellPaddingInline = cellPaddingInlineAt(size);
  return {
    // Nothing of the rail around the panel of a module reaches it.
    inherit: false,
    token: {
      ...fonts,
      ...text,
      ...shape,
      ...sized(size),
      ...primary,
      ...statusColors,
      ...marks,
      colorInfo: blue,
      colorInfoBg: band,
      colorInfoBorder: hairline,
      colorLink: purple,
      colorLinkHover: purpleDeep,
      colorLinkActive: purpleDeep,
      colorSuccess: green,
      colorSuccessBg: greenWash,
      colorSuccessBorder: greenEdge,
      colorWarning: orange,
      colorWarningBg: orangeWash,
      colorWarningBorder: orangeEdge,
      colorError: red,
      colorErrorHover: redDeep,
      colorErrorActive: redDeep,
      colorErrorBg: redWash,
      colorErrorBorder: redEdge,
      colorText: ink,
      colorTextHeading: ink,
      colorTextSecondary: muted,
      colorTextTertiary: muted,
      colorTextDescription: muted,
      colorTextQuaternary: muted,
      colorTextPlaceholder: muted,
      colorTextDisabled: muted,
      // A busy button keeps its full colour: faded, the words on the yellow one read at 4:1.
      opacityLoading: 1,
      colorIcon: muted,
      colorIconHover: purpleDeep,
      colorFillTertiary: canvas,
      colorFillSecondary: bone,
      colorBgLayout: canvas,
      colorBgContainer: paper,
      colorBgContainerDisabled: canvas,
      colorBgMask: 'rgb(24 16 40 / 55%)',
      colorBorder: edge,
      colorBorderDisabled: hairline,
      colorBorderSecondary: hairline,
      controlItemBgActive: purpleWash,
      controlItemBgHover: band,
      // The focused isian is ringed twice as thick as its edge, in the edge's own colour.
      controlOutline: purple,
      controlOutlineWidth: 1,
      colorErrorOutline: red,
      colorWarningOutline: orange,
      boxShadow: popupShadow,
      boxShadowSecondary: popupShadow,
    },
    components: {
      Button: {
        // The one yellow button of a screen; what is chosen or focused stays purple.
        colorPrimary: yellow,
        colorPrimaryHover: yellowDeep,
        colorPrimaryActive: yellowDeep,
        primaryColor: ink,
        fontWeight: 500,
        primaryShadow: 'none',
        defaultShadow: 'none',
        dangerShadow: 'none',
        paddingInline: 13,
        defaultHoverBg: band,
        defaultHoverColor: ink,
        defaultHoverBorderColor: purple,
        defaultActiveBg: band,
        defaultActiveColor: ink,
        defaultActiveBorderColor: purple,
        textHoverBg: purpleWash,
      },
      Table: {
        headerBg: band,
        headerColor: muted,
        headerSplitColor: 'transparent',
        headerBorderRadius: 0,
        rowHoverBg: rowTint,
        rowSelectedBg: purpleWash,
        rowSelectedHoverBg: purpleWash,
        cellPaddingBlock,
        cellPaddingInline,
        cellPaddingBlockSM: cellPaddingBlock,
        cellPaddingInlineSM: cellPaddingInline,
        borderColor: hairline,
        // A sorted column says so at its head alone (4B).
        headerSortActiveBg: band,
        headerSortHoverBg: band,
        bodySortBg: 'transparent',
      },
      // The tags without a status colour, such as an inactive record's.
      Tag: { defaultBg: canvas, defaultColor: muted },
      Form: {
        labelFontSize: 13,
        labelColor: muted,
        verticalLabelPadding: labelPadding,
        // Room for a message of one line, nearer its own isian than the next (FieldMessage).
        itemMarginBottom: 28,
      },
      Card: { bodyPadding: 16, headerFontSize: 16 },
      Select: { ...field, optionSelectedBg: purpleWash, optionSelectedColor: ink },
      Input: field,
      Modal: { titleFontSize: text.fontSizeXL },
      InputNumber: field,
      DatePicker: field,
      Checkbox: { colorTextDisabled: faded },
      Pagination: { itemActiveBg: purpleWash },
    },
  };
}

// Not AntD tokens: the rail.
const railColors = {
  colorRailTop: '#221838',
  colorRailFoot: '#181028',
  // Not white: the company's tile above it is the one white thing on the rail.
  colorRailActive: purpleSoft,
  colorRailHover: '#2f2350',
  colorRailTextActive: paper,
  colorRailTextCurrent: purpleDeep,
  colorRailFocus: yellow,
};

/** The rail of modules, the one dark part (ADR 0024). */
export const frameTheme: ThemeConfig = {
  inherit: false,
  token: {
    ...fonts,
    ...text,
    ...shape,
    ...railColors,
    colorText: '#cfc7e0',
    colorTextHeading: ink,
    colorBgContainer: paper,
  },
};

/** A document's lines on its sheet: seven columns and more beside the side column. */
export const sheetLinesTheme: ThemeConfig = {
  components: { Table: { cellPaddingInlineSM: 8 } },
};

/** A line grid: its isian stand in cells, as tall as the line, with nothing kept below them. */
export function lineGridThemeAt(size: WindowSize): ThemeConfig {
  const padding = gridPadding(size);
  return {
    token: {
      controlPaddingHorizontal: padding,
      controlHeight: gridRowHeight(size.short) - 1,
      ...(size.below1366 && { fontSize: text.fontSizeSM, lineHeight: text.lineHeightSM }),
    },
    components: {
      Form: { itemMarginBottom: 0 },
      Input: { paddingInline: padding },
      Select: { paddingSM: padding },
    },
  };
}

/**
 * How wide each kind of column of a list is. An amount's holds 13 digits and the sen; `name` is the
 * least a name keeps, which takes what the others leave.
 */
export function listWidthsAt({ below1366 }: WindowSize) {
  return {
    // The checkbox of a row with the page's own room before it: the page's padding and a large
    // margin, which ListTable.module.css names to keep the Kode beside it.
    check: 40,
    code: 148,
    // Of a number that names its Rekening Kas/Bank, such as PP/BCA1/2026/04/0011.
    longCode: 184,
    name: 138,
    // Under a heading as long as "Tanggal faktur", and as "Tanggal pengembalian".
    date: below1366 ? 112 : 116,
    longDate: below1366 ? 156 : 160,
    // A long heading that sorts, such as "Tanggal pembayaran" in bold beside its mark.
    sortedLongDate: below1366 ? 168 : 170,
    status: below1366 ? 116 : 122,
    // With "Dikembalikan" among them (#532): only while a Draf sent back is on the page.
    returnedStatus: below1366 ? 124 : 128,
    // With "Belum lengkap" among them: only while such a Draf is on the page.
    incompleteStatus: below1366 ? 136 : 140,
    // With "Lunas sebagian" among them.
    settlement: below1366 ? 138 : 141,
    // Of a Tanda Terima Faktur, "Menunggu diterima" beside its icon.
    handoverStatus: below1366 ? 172 : 180,
    taxInvoice: below1366 ? 148 : 156,
    reference: below1366 ? 140 : 142,
    count: 130,
    // A date with its time, as "20 April 2026 pukul 01.30", and a date under a heading as long as
    // "Tanggal rekening koran".
    moment: 208,
    // A date with its time under a short heading, as "20 Apr 2026, 01.30".
    time: 160,
    // Who changed a record and when: the time, "oleh", and a name or email, as
    // "20 Agu 2026, 22.58 oleh admin@jsm.co.id".
    change: below1366 ? 284 : 288,
    // An NPWP of 16 digits.
    taxId: 176,
    // An email address, which is longer than a name.
    email: 176,
    // The buttons of a master's row, such as Kredit Pelanggan or Reset password.
    actions: 152,
    // Days past due, such as "120 hari".
    days: 96,
    // 13 digits and the sen, which 1366px's room for a name is taken from (#711).
    amount: below1366 ? 160 : 164,
  } as const;
}

export type ListColumnWidth = keyof ReturnType<typeof listWidthsAt>;

/** What the window keeps for itself beside a list: the rail, and the bar a mouse scrolls it with. */
export const besideList = shape.railWidth + 17;

/** How far an icon stands from its word. */
export const iconGap = shape.iconGap;

/** The margin at a page's sides, which the first cell of a list keeps too. */
export const pagePadding = shape.pagePadding;

/**
 * The widest a list's column of codes grows for what it holds: a code of 12 letters in a number,
 * the longest of a Rekening Kas/Bank, is whole in it, and a longer one is cut.
 */
export const listCodeMost = 320;

/**
 * What a party's name of 25 letters takes in a list, with its cell's room: a column that gives way
 * does so before such a name is cut (#711).
 */
export const listNameLeast = 192;

/** The most a name, or a number of the other party's, is given of a list's room: about 35 letters. */
export const listNameMost = 300;

/** The bar of a list, whose controls are lower than a form's. */
export const listBarTheme: ThemeConfig = { token: { controlHeight: 32 } };

/**
 * What a list keeps at the sides of a cell, which the sums under it keep too: less below 1366px,
 * where its columns are narrower as well, for they stand beside a column of checkboxes.
 */
export function listCellPaddingAt({ below1366 }: WindowSize): number {
  return below1366 ? 8 : 10;
}

/** The table of a list, and its rows set closer, which the User chose: 30px, or 26px when short. */
export function listThemesAt(size: WindowSize): Record<'medium' | 'compact', ThemeConfig> {
  const cellPaddingInline = listCellPaddingAt(size);
  return {
    medium: { components: { Table: { cellPaddingInline } } },
    compact: {
      components: { Table: { cellPaddingInline, cellPaddingBlock: size.short ? 2.5 : 4.5 } },
    },
  };
}

/** A row of filters: nothing is kept under an isian for a message it does not have. */
export const filterTheme: ThemeConfig = {
  token: { controlHeight: 32 },
  components: { Form: { itemMarginBottom: 0, verticalLabelPadding: labelPadding } },
};

/** A panel of groups of choices, such as Atur kolom's: each title stands clear of its first one. */
export const groupedFilterTheme: ThemeConfig = {
  ...filterTheme,
  components: { Form: { itemMarginBottom: 0, verticalLabelPadding: '0 0 8px' } },
};

/**
 * For a dialog a key opens: it is there at once, gone at once with the focus given back, and above
 * whatever is open, such as the confirmation of a Posting (1060).
 */
export const instantTheme: ThemeConfig = { token: { motion: false, zIndexPopupBase: 1100 } };

/** Marks a focused isian that is wrong, whose edge is red without the focus as well (#324). */
const invalidFocusConfig = { classNames: { root: invalidFocus.field ?? '' } };

/** How the application is set up, but for its theme: the look AntD takes as a prop. */
export const appearance: ConfigProviderProps = {
  // Its edge is no token of AntD's.
  button: { classNames: { root: primaryButton.button ?? '' } },
  // An icon inside an isian stands as far from the text as any icon from its word.
  input: { ...invalidFocusConfig, styles: { prefix: { marginInlineEnd: shape.iconGap } } },
  textArea: invalidFocusConfig,
  inputNumber: invalidFocusConfig,
  inputPassword: invalidFocusConfig,
  select: invalidFocusConfig,
  datePicker: invalidFocusConfig,
  // How far a message stands from its isian is no token of AntD's.
  form: { classNames: { root: fieldMessage.form ?? '' } },
  table: { classNames: { root: look.table ?? '' } },
  typography: { classNames: { root: look.text ?? '' } },
  // Every menu and panel keeps off the edges of the window (Popups.module.css).
  dropdown: { classNames: { root: popups.popup ?? '' } },
  popover: { classNames: { root: popups.popup ?? '' } },
  // A long title turns to a second line instead of being cut off.
  card: { styles: { title: { whiteSpace: 'normal' } } },
};
