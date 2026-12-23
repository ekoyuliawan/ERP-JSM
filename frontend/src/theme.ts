// The Klasik look (#263): the only place a colour, spacing, radius or font is written down.
// Components read these through `theme.useToken()`, style sheets through `var(--ant-…)`.
import { type ThemeConfig, theme } from 'antd';

const fonts = {
  fontFamily: "'Source Sans 3 Variable', system-ui, sans-serif",
  // Not an AntD token: theme.css gives it to headings. Numbers without a unit are strings,
  // or their CSS variable would get one.
  fontFamilyHeading: "'Source Serif 4 Variable', Georgia, serif",
};

const headings = {
  fontWeightPageTitle: '480',
  fontWeightSectionTitle: '560',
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
  primaryColor: '#ffffff',
  primaryShadow: 'none',
  defaultShadow: 'none',
  dangerShadow: 'none',
  paddingInline: 16,
};

const panelShadow = '0 0 0 1px rgb(33 30 28 / 8%), 0 20px 48px rgb(33 30 28 / 20%)';

const field = {
  activeBorderColor: primary.colorPrimary,
  hoverBorderColor: '#5f5952',
};

const frameSizes = { signInWidth: 380 };

/** Paper, cards and tables: the content of every screen. */
export const contentTheme: ThemeConfig = {
  // Nothing of the frame around it reaches the content.
  inherit: false,
  token: {
    ...fonts,
    ...headings,
    ...shape,
    ...primary,
    colorPrimaryBorder: '#17697a',
    colorInfo: '#125b6b',
    colorInfoBg: '#e2eff1',
    colorLink: '#125b6b',
    colorLinkHover: '#211e1c',
    colorSuccess: '#2e6236',
    colorSuccessBg: '#e8f1e8',
    colorWarning: '#8a4b08',
    colorWarningBg: '#fbeeda',
    colorError: '#a32a21',
    colorErrorBg: '#faebe8',
    colorText: '#211e1c',
    colorTextHeading: '#211e1c',
    colorTextSecondary: '#5f5952',
    colorTextTertiary: '#5f5952',
    colorTextDescription: '#5f5952',
    colorTextQuaternary: '#5f5952',
    colorTextPlaceholder: '#5f5952',
    colorFillTertiary: 'transparent',
    colorFillSecondary: '#e2dfdb',
    colorBgLayout: '#f0efed',
    colorBgContainer: '#ffffff',
    colorBorder: '#8f8982',
    colorBorderSecondary: '#e2dfdb',
    controlItemBgActive: '#e2eff1',
    controlItemBgHover: '#f7f6f4',
    boxShadow: panelShadow,
    boxShadowSecondary: panelShadow,
  },
  components: {
    Button: {
      ...button,
      defaultBorderColor: '#8f8982',
      defaultHoverColor: '#211e1c',
      defaultHoverBorderColor: '#211e1c',
      defaultActiveColor: '#211e1c',
      defaultActiveBorderColor: '#211e1c',
    },
    Table: {
      headerBg: '#ffffff',
      headerColor: '#5f5952',
      headerSplitColor: 'transparent',
      headerBorderRadius: 0,
      rowHoverBg: '#f7f6f4',
      cellPaddingBlockSM: 10,
      cellPaddingInlineSM: 10,
      borderColor: '#e2dfdb',
    },
    // Draf and Dibatalkan, the tags without a status colour.
    Tag: { defaultBg: '#eeecea', defaultColor: '#5f5952' },
    Select: { ...field, optionSelectedBg: '#e2eff1', optionSelectedColor: '#211e1c' },
    Input: field,
    DatePicker: field,
    Alert: { borderRadiusLG: 5 },
    Pagination: { itemActiveBg: '#e2eff1' },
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
    // Brass: the accent of the frame.
    colorPrimaryBorder: '#dcbd84',
    colorLink: '#dcbd84',
    colorText: '#f8f5f1',
    colorTextHeading: '#f8f5f1',
    colorTextSecondary: '#c4bbb1',
    colorTextDescription: '#c4bbb1',
    colorTextPlaceholder: '#c4bbb1',
    colorBgLayout: '#211e1c',
    colorBgContainer: '#2e2a27',
    colorBgElevated: '#2e2a27',
    colorBorder: '#c4bbb1',
    colorBorderSecondary: '#4a443f',
    colorError: '#f5a89c',
    ...frameSizes,
  },
  components: {
    // darkAlgorithm dims colorPrimary, so the primary button states it again.
    Button: {
      ...button,
      defaultBg: 'transparent',
      defaultColor: '#f8f5f1',
      defaultBorderColor: '#c4bbb1',
      defaultHoverBg: '#2e2a27',
      defaultHoverColor: '#f8f5f1',
      defaultHoverBorderColor: '#f8f5f1',
      defaultActiveBg: '#4a443f',
      defaultActiveColor: '#f8f5f1',
      defaultActiveBorderColor: '#f8f5f1',
    },
  },
};
