// The mechanical half of the UI boundaries in coding-standards.md §3, as an inline ESLint
// plugin with a rule id each, so eslint-suppressions.json can hold the violations that were
// there before a rule without hiding a new one of another kind in the same file.

const letter = /\p{L}/u;

const attribute = (element, name) =>
  element.attributes.find((a) => a.type === 'JSXAttribute' && a.name.name === name);

function rule(message, visitor) {
  return {
    meta: { type: 'problem', schema: [], messages: { refused: message } },
    create: (context) =>
      visitor((node) => {
        context.report({ node, messageId: 'refused' });
      }),
  };
}

// Without `scroll` a table wider than its card pushes past it and scrolls the whole page
// sideways, header and menu with it.
const tableScroll = rule(
  'Beri <Table> prop `scroll`, misalnya scroll={{ x: "max-content" }}, agar tabel lebar bergulir di dalam kartunya (coding-standards.md §3).',
  (report) => ({
    "JSXOpeningElement[name.name='Table']"(node) {
      if (attribute(node, 'scroll') === undefined) {
        report(node);
      }
    },
  }),
);

const spacing = /^(margin|padding)|^(gap|rowGap|columnGap|fontSize|lineHeight|borderRadius)$/;
const color = /color$|^(background|fill|stroke)$/i;
const neutralColors = new Set(['inherit', 'transparent', 'currentColor', 'none']);

function isRawSpacing(value) {
  return typeof value === 'number' ? value !== 0 : /\d(px|rem|em)\b/.test(String(value));
}

const tokenValues = rule(
  'Ambil jarak, ukuran huruf, dan warna dari token Ant Design (theme.useToken()), bukan nilai tetap (coding-standards.md §3).',
  (report) => ({
    "JSXAttribute[name.name='style'] Property[value.type='Literal']"({ key, value }) {
      const name = key.name ?? key.value;
      if (
        (spacing.test(name) && isRawSpacing(value.value)) ||
        (color.test(name) && !neutralColors.has(value.value))
      ) {
        report(value);
      }
    },
    "JSXAttribute[name.name='gap'] > JSXExpressionContainer > Literal"(node) {
      if (isRawSpacing(node.value)) {
        report(node);
      }
    },
  }),
);

const namedButton = rule(
  'Tombol tanpa teks butuh aria-label dari messages.ts (coding-standards.md §3).',
  (report) => ({
    'JSXElement[openingElement.name.name=/^(Button|ButtonLink)$/]'({ openingElement, children }) {
      const readable = children.some(
        (child) => child.type !== 'JSXText' || letter.test(child.value),
      );
      if (!readable && attribute(openingElement, 'aria-label') === undefined) {
        report(openingElement);
      }
    },
  }),
);

const shownAttribute =
  /^(title|label|placeholder|description|extra|help|alt|okText|cancelText|subTitle|aria-label)$/;

const screenText = rule(
  'Teks di layar diambil dari src/lib/messages.ts, dengan Label UI dari GLOSSARY.md (coding-standards.md §3).',
  (report) => ({
    JSXText(node) {
      if (letter.test(node.value)) {
        report(node);
      }
    },
    'JSXAttribute > Literal'(node) {
      if (shownAttribute.test(node.parent.name.name) && letter.test(String(node.value))) {
        report(node);
      }
    },
  }),
);

// Every other style sheet is one more place a page's look can drift from the rest.
const styleFile = rule(
  'Berkas gaya hanya CSS Module milik modul bersama di src/components; halaman tidak punya gaya sendiri (coding-standards.md §3).',
  (report) => ({
    // At the first rule, so the finding points at the styling rather than at a header comment.
    StyleSheet(node) {
      report(node.children[0] ?? node);
    },
  }),
);

// Lengths relative to the box or the viewport lay a page out; every other dimension is a
// spacing, size or duration that belongs to the theme.
const layoutUnits = /^(fr|vw|vh|vmin|vmax|dvw|dvh|svw|svh|lvw|lvh|deg|turn)$/i;
const colorFunctions = /^(rgba?|hsla?|hwb|lab|lch|oklab|oklch|color|color-mix|light-dark)$/i;
const keywords = /^(inherit|initial|unset|revert|revert-layer)$/i;

function isFixed(property, node, lexer) {
  switch (node.type) {
    case 'Hash':
      return true;
    case 'Dimension':
      return Number(node.value) !== 0 && !layoutUnits.test(node.unit);
    case 'Number':
      return property === 'font-weight';
    case 'String':
      return property === 'font-family';
    case 'Identifier':
      if (property === 'font-family') {
        return !keywords.test(node.name);
      }
      if (property === 'font-weight') {
        return !keywords.test(node.name);
      }
      return (
        lexer.matchType('named-color', node.name).matched !== null &&
        node.name.toLowerCase() !== 'transparent'
      );
    case 'Function':
      // var() is how a token arrives; a fallback after its name is a fixed value again.
      if (node.name.toLowerCase() === 'var') {
        return node.children.length > 1;
      }
      if (colorFunctions.test(node.name)) {
        return true;
      }
      break;
  }
  return (node.children ?? []).some((child) => isFixed(property, child, lexer));
}

const styleValues = {
  meta: {
    type: 'problem',
    schema: [],
    messages: {
      refused:
        'Ambil warna, jarak, sudut, huruf, dan durasi dari variabel token: var(--ant-…), bukan nilai tetap atau variabel buatan sendiri (coding-standards.md §3).',
    },
  },
  create: (context) => ({
    Declaration(node) {
      const property = node.property.toLowerCase();
      // A custom property is parsed as raw text, so a fixed value would hide in it.
      if (property.startsWith('--') || isFixed(property, node.value, context.sourceCode.lexer)) {
        context.report({ node, messageId: 'refused' });
      }
    },
  }),
};

export const uiRules = {
  rules: {
    'table-scroll': tableScroll,
    'token-values': tokenValues,
    'named-button': namedButton,
    'screen-text': screenText,
    'style-file': styleFile,
    'style-values': styleValues,
  },
};
